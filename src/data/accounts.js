// @ts-check
// Accounts, sign-in, and sessions. Everything stays on this device.
//
// PINs are never stored. Each account keeps a random salt and a PBKDF2-SHA256
// hash. A session is one record per device; it ends after a period without
// use, after a maximum length, or when the account is turned off.
import { uuid } from '../lib/ids.js';
import { nowIso } from '../lib/dates.js';
import { now } from '../lib/clock.js';
import { hashSecret, randomHex, safeEqual, PIN_ITERATIONS } from '../lib/crypto.js';
import { validateUser, pinProblem, normalizeUsername } from '../lib/validate.js';
import { ValidationError } from './repo.js';

export const SESSION_IDLE_MINUTES = 30;
export const SESSION_MAX_HOURS = 12;
export const MAX_FAILED_SIGNINS = 5;
export const LOCKOUT_SECONDS = 60;
const SESSION_KEY = 'session';
/** Saves at most one "still active" write per minute. */
const TOUCH_EVERY_MS = 60 * 1000;

/** Thrown when someone is not signed in or not allowed. */
export class AuthError extends Error {
  /** @param {string} message @param {'signed_out'|'expired'|'forbidden'|'locked'|'invalid'} code */
  constructor(message, code) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

/** The account without its secrets. @param {any} u */
export function publicUser(u) {
  if (!u) return null;
  const { pinHash, pinSalt, pinIterations, recoveryHash, recoverySalt, ...rest } = u;
  void pinHash; void pinSalt; void pinIterations; void recoveryHash; void recoverySalt;
  return { ...rest, hasRecoveryCode: !!recoveryHash };
}

/** A recovery code people can write down: 4 groups of 4 letters/digits, no look-alikes. */
export function makeRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-');
}
/** @param {string} code */
const normalizeCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** @param {import('./db.js').Database} db */
export function createAccounts(db) {
  /** @param {string} username */
  async function findByUsername(username) {
    const list = await db.getAllBy('users', 'username', normalizeUsername(username));
    return list[0] || null;
  }

  /** @param {string} pin */
  async function hashPin(pin) {
    const salt = randomHex(16);
    return { pinSalt: salt, pinIterations: PIN_ITERATIONS, pinHash: await hashSecret(pin, salt, PIN_ITERATIONS) };
  }

  /** @param {string} key */
  async function readLock(key) {
    return (await db.get('authState', key)) || { id: key, failures: 0, lockedUntil: 0 };
  }

  const accounts = {
    async countUsers() {
      return (await db.getAll('users')).length;
    },
    /** @param {{includeInactive?: boolean}} [opts] */
    async listUsers({ includeInactive = false } = {}) {
      const all = await db.getAll('users');
      return all
        .filter((u) => includeInactive || u.active !== false)
        .sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name))
        .map(publicUser);
    },
    /** @param {string} id */
    async getUser(id) {
      return publicUser(await db.get('users', id));
    },
    /**
     * @param {{role:string, name:string, username:string, pin:string, pinConfirm?:string}} input
     * @param {{createdBy?: string|null, withRecoveryCode?: boolean}} [opts]
     * @returns {Promise<{user:any, recoveryCode:string|null}>}
     */
    async createUser(input, { createdBy = null, withRecoveryCode = false } = {}) {
      const { ok, errors, value } = validateUser(input);
      if (!ok) throw new ValidationError(errors);
      if (await findByUsername(value.username)) throw new ValidationError({ username: 'That sign-in name is already taken. Choose another.' });
      const ts = nowIso();
      /** @type {any} */
      const user = { id: uuid(), ...value, active: true, createdAt: ts, updatedAt: ts, createdBy, ...(await hashPin(input.pin)) };
      let recoveryCode = null;
      if (withRecoveryCode && value.role === 'teacher') {
        recoveryCode = makeRecoveryCode();
        user.recoverySalt = randomHex(16);
        user.recoveryHash = await hashSecret(normalizeCode(recoveryCode), user.recoverySalt);
      }
      // Check the name again and save in one transaction. Hashing takes a
      // moment, so two quick taps could otherwise both pass the first check.
      await db.tx(['users'], 'readwrite', async (t) => {
        if ((await t.getAllBy('users', 'username', value.username)).length) {
          throw new ValidationError({ username: 'That sign-in name is already taken. Choose another.' });
        }
        await t.put('users', user);
      });
      return { user: publicUser(user), recoveryCode };
    },
    /** @param {string} id @param {{name?: string, active?: boolean}} patch */
    async updateUser(id, patch) {
      const u = await db.get('users', id);
      if (!u) throw new Error('That account no longer exists.');
      const next = { ...u, updatedAt: nowIso() };
      if (patch.name !== undefined) {
        const { ok, errors, value } = validateUser({ ...u, name: patch.name }, { requirePin: false });
        if (!ok) throw new ValidationError(errors);
        next.name = value.name;
      }
      if (patch.active !== undefined) next.active = !!patch.active;
      await db.put('users', next);
      if (next.active === false) {
        const s = await db.get('authState', SESSION_KEY);
        if (s && s.userId === id) await db.delete('authState', SESSION_KEY);
      }
      return publicUser(next);
    },
    /** @param {string} id @param {string} pin @param {string} [pinConfirm] */
    async setPin(id, pin, pinConfirm) {
      const u = await db.get('users', id);
      if (!u) throw new Error('That account no longer exists.');
      const problem = pinProblem(pin, u.role);
      if (problem) throw new ValidationError({ pin: problem });
      if (pinConfirm !== undefined && pinConfirm !== pin) throw new ValidationError({ pinConfirm: 'The two PINs do not match.' });
      await db.put('users', { ...u, ...(await hashPin(pin)), updatedAt: nowIso() });
      await db.delete('authState', `lock:${u.username}`);
    },
    /** Checks a PIN without signing in. @param {string} id @param {string} pin */
    async checkPin(id, pin) {
      const u = await db.get('users', id);
      if (!u) return false;
      return safeEqual(await hashSecret(String(pin || ''), u.pinSalt, u.pinIterations || PIN_ITERATIONS), u.pinHash);
    },
    /**
     * Checks the signed-in person's current PIN before a change, with the same
     * limit as signing in: 5 wrong tries lock the account for a minute. This
     * stops someone at an unattended device from guessing the PIN.
     * @param {string} id @param {string} pin
     */
    async verifyOwnPin(id, pin) {
      const u = await db.get('users', id);
      if (!u) throw new AuthError('That account no longer exists.', 'signed_out');
      const lockKey = `lock:${u.username}`;
      const lock = await readLock(lockKey);
      const t = now().getTime();
      if (lock.lockedUntil > t) throw new AuthError('Too many tries. Wait a minute, then try again.', 'locked');
      const ok = safeEqual(await hashSecret(String(pin || ''), u.pinSalt, u.pinIterations || PIN_ITERATIONS), u.pinHash);
      if (ok) {
        await db.delete('authState', lockKey);
        return true;
      }
      const failures = (lock.failures || 0) + 1;
      const locked = failures >= MAX_FAILED_SIGNINS;
      await db.put('authState', { id: lockKey, failures: locked ? 0 : failures, lockedUntil: locked ? t + LOCKOUT_SECONDS * 1000 : 0 });
      if (locked) throw new AuthError(`Too many tries. Wait ${LOCKOUT_SECONDS} seconds, then try again.`, 'locked');
      return false;
    },
    /** Issues a new recovery code for a teacher; the old one stops working. @param {string} id */
    async newRecoveryCode(id) {
      const u = await db.get('users', id);
      if (!u || u.role !== 'teacher') throw new Error('Only teacher accounts have recovery codes.');
      const code = makeRecoveryCode();
      const recoverySalt = randomHex(16);
      await db.put('users', { ...u, recoverySalt, recoveryHash: await hashSecret(normalizeCode(code), recoverySalt), updatedAt: nowIso() });
      return code;
    },

    /**
     * Verifies a sign-in for the chosen role. The role on the account decides
     * what the person can do; picking "Teacher Login" never grants anything.
     * Unknown names, wrong PINs, wrong roles, and turned-off accounts all get
     * the same message so the screen does not reveal which accounts exist.
     * @param {'student'|'teacher'} role @param {string} username @param {string} pin
     */
    async authenticate(role, username, pin) {
      const name = normalizeUsername(username);
      const lockKey = `lock:${name || '-'}`;
      const lock = await readLock(lockKey);
      const t = now().getTime();
      if (lock.lockedUntil > t) {
        const secs = Math.ceil((lock.lockedUntil - t) / 1000);
        throw new AuthError(`Too many tries. Wait ${secs} second${secs === 1 ? '' : 's'}, then try again.`, 'locked');
      }
      const u = name ? await findByUsername(name) : null;
      // Hash even when the account is missing so timing does not reveal it.
      const hash = await hashSecret(String(pin || ''), u ? u.pinSalt : '00'.repeat(16), u ? (u.pinIterations || PIN_ITERATIONS) : PIN_ITERATIONS);
      const ok = !!u && u.active !== false && u.role === role && safeEqual(hash, u.pinHash);
      if (!ok) {
        const failures = (lock.failures || 0) + 1;
        const locked = failures >= MAX_FAILED_SIGNINS;
        await db.put('authState', { id: lockKey, failures: locked ? 0 : failures, lockedUntil: locked ? t + LOCKOUT_SECONDS * 1000 : 0 });
        const who = role === 'teacher' ? 'a teacher' : 'a student';
        throw new AuthError(
          locked
            ? `Too many tries. Wait ${LOCKOUT_SECONDS} seconds, then try again.`
            : `That sign-in name and PIN don't match ${who} account. Check both and try again.`,
          locked ? 'locked' : 'invalid',
        );
      }
      await db.delete('authState', lockKey);
      const ts = nowIso();
      const session = { id: SESSION_KEY, userId: u.id, role: u.role, startedAt: ts, lastActiveAt: ts };
      await db.put('authState', session);
      return { user: publicUser(u), session };
    },

    /** Resets a teacher's PIN with their recovery code and signs nobody in. @param {string} username @param {string} code @param {string} pin @param {string} [pinConfirm] */
    async recoverWithCode(username, code, pin, pinConfirm) {
      const name = normalizeUsername(username);
      const lockKey = `lock:${name || '-'}`;
      const lock = await readLock(lockKey);
      const t = now().getTime();
      if (lock.lockedUntil > t) throw new AuthError(`Too many tries. Wait a minute, then try again.`, 'locked');
      const u = name ? await findByUsername(name) : null;
      // Always hash, as authenticate() does, so the time taken does not show
      // which names are teacher accounts with a recovery code.
      const hasCode = !!u && u.role === 'teacher' && !!u.recoveryHash;
      const hash = await hashSecret(normalizeCode(code), hasCode ? u.recoverySalt : '00'.repeat(16));
      const valid = hasCode && safeEqual(hash, u.recoveryHash);
      if (!valid) {
        const failures = (lock.failures || 0) + 1;
        const locked = failures >= MAX_FAILED_SIGNINS;
        await db.put('authState', { id: lockKey, failures: locked ? 0 : failures, lockedUntil: locked ? t + LOCKOUT_SECONDS * 1000 : 0 });
        throw new AuthError("That sign-in name and recovery code don't match a teacher account.", locked ? 'locked' : 'invalid');
      }
      await accounts.setPin(u.id, pin, pinConfirm);
      // The code works once: issue a fresh one the teacher must write down.
      return accounts.newRecoveryCode(u.id);
    },

    /**
     * The signed-in person, or a reason there is none. Reads storage every time,
     * so a sign-out or role change in another tab takes effect immediately.
     * @returns {Promise<{user:any, session:any} | {user:null, reason:'signed_out'|'expired'}>}
     */
    async currentSession() {
      const s = await db.get('authState', SESSION_KEY);
      if (!s) return { user: null, reason: 'signed_out' };
      const u = await db.get('users', s.userId);
      const t = now().getTime();
      const idle = t - Date.parse(s.lastActiveAt);
      const age = t - Date.parse(s.startedAt);
      if (!u || u.active === false || u.role !== s.role) {
        await db.delete('authState', SESSION_KEY);
        return { user: null, reason: 'signed_out' };
      }
      if (!(idle <= SESSION_IDLE_MINUTES * 60000) || !(age <= SESSION_MAX_HOURS * 3600000)) {
        await db.delete('authState', SESSION_KEY);
        return { user: null, reason: 'expired' };
      }
      // Reading the session never counts as activity. Only touch() does, and it
      // is called for real taps and key presses, so the once-a-minute check
      // below can actually notice an idle device.
      return { user: publicUser(u), session: s };
    },
    /** Marks the session as in use now (called on taps and key presses). */
    async touch() {
      // Read and write in one transaction. A sign-out queued behind it then
      // runs after the write, so a tap on Sign out can never bring the
      // session back.
      await db.tx(['authState'], 'readwrite', async (tx) => {
        const s = await tx.get('authState', SESSION_KEY);
        if (!s) return;
        const t = now().getTime();
        const idle = t - Date.parse(s.lastActiveAt);
        // A session that has already run out is never brought back by a tap;
        // currentSession() ends it on the next check.
        if (!(idle <= SESSION_IDLE_MINUTES * 60000) || !(t - Date.parse(s.startedAt) <= SESSION_MAX_HOURS * 3600000)) return;
        if (idle > TOUCH_EVERY_MS) await tx.put('authState', { ...s, lastActiveAt: nowIso() });
      });
    },
    async signOut() {
      await db.delete('authState', SESSION_KEY);
    },
  };
  return accounts;
}

/** @typedef {ReturnType<typeof createAccounts>} Accounts */
