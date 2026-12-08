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
import { validateUser, pinProblem, passwordProblem, normalizeUsername, checkEmail } from '../lib/validate.js';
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
  /** @param {string} message @param {'signed_out'|'expired'|'forbidden'|'locked'|'invalid'|'needs_password'} code */
  constructor(message, code) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

/** Secret fields an account may hold. None of them ever leaves this module. */
const SECRET_FIELDS = ['pinHash', 'pinSalt', 'pinIterations', 'pinOneTime', 'passwordHash', 'passwordSalt', 'passwordIterations', 'recoveryHash', 'recoverySalt'];

/**
 * The secret a person signs in with every day: the password they chose, or,
 * for an account made before one-time PINs, the PIN or password it was made
 * with (that one keeps working). Null when the account only has a one-time PIN.
 * @param {any} u
 * @returns {{hash:string, salt:string, iterations:number, legacy:boolean}|null}
 */
export function passwordOf(u) {
  if (!u) return null;
  const pin = u.pinHash && !u.pinOneTime
    ? { hash: u.pinHash, salt: u.pinSalt, iterations: u.pinIterations || PIN_ITERATIONS, legacy: true }
    : null;
  if (u.passwordHash) {
    // An account from before one-time PINs keeps its PIN next to the copy in
    // its password, so the device can go back to the older version. This
    // version never lets the two differ (a new password or PIN replaces
    // both), so if they do, the older version changed the PIN after the copy
    // was made: that newer PIN is the one that works, and the next sign-in
    // copies it into the password again.
    if (pin && (u.pinHash !== u.passwordHash || u.pinSalt !== u.passwordSalt)) return pin;
    return { hash: u.passwordHash, salt: u.passwordSalt, iterations: u.passwordIterations || PIN_ITERATIONS, legacy: false };
  }
  return pin;
}
/** The one-time PIN a teacher handed out, if it has not been used yet. @param {any} u */
export function oneTimePinOf(u) {
  if (!u || !u.pinOneTime || !u.pinHash) return null;
  return { hash: u.pinHash, salt: u.pinSalt, iterations: u.pinIterations || PIN_ITERATIONS };
}

/** The account without its secrets. @param {any} u */
export function publicUser(u) {
  if (!u) return null;
  /** @type {any} */
  const rest = { ...u };
  for (const k of SECRET_FIELDS) delete rest[k];
  return {
    ...rest,
    email: typeof u.email === 'string' ? u.email : '',
    dogIds: Array.isArray(u.dogIds) ? u.dogIds : [],
    hasRecoveryCode: !!u.recoveryHash,
    hasPassword: !!passwordOf(u),
    hasOneTimePin: !!oneTimePinOf(u),
    // Signed in with a one-time PIN: the person must choose a password before anything else.
    needsPassword: !passwordOf(u),
  };
}

/** "jo•••@example.com", so a screen can say where a code went without showing the address. @param {string} email */
export function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  if (!name || !domain) return '';
  return `${name.slice(0, Math.min(2, name.length))}•••@${domain}`;
}

/** How long an emailed reset code works. */
export const RESET_CODE_MINUTES = 15;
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

  /** @param {string} secret */
  async function hashNew(secret) {
    const salt = randomHex(16);
    return { salt, iterations: PIN_ITERATIONS, hash: await hashSecret(secret, salt, PIN_ITERATIONS) };
  }
  /** @param {string} secret @param {{hash:string, salt:string, iterations:number}|null} stored */
  async function matches(secret, stored) {
    // Hash even when there is nothing stored, so timing does not reveal it.
    const hash = await hashSecret(String(secret || ''), stored ? stored.salt : '00'.repeat(16), stored ? stored.iterations : PIN_ITERATIONS);
    return !!stored && safeEqual(hash, stored.hash);
  }
  /** Fields that store a new one-time PIN (and drop the old password). @param {string} pin */
  async function oneTimePinFields(pin) {
    const h = await hashNew(pin);
    return { pinHash: h.hash, pinSalt: h.salt, pinIterations: h.iterations, pinOneTime: true };
  }
  /** Fields that store a password the person chose. @param {string} password */
  async function passwordFields(password) {
    const h = await hashNew(password);
    return { passwordHash: h.hash, passwordSalt: h.salt, passwordIterations: h.iterations };
  }
  /** @param {any} u @param {string[]} keys */
  const without = (u, keys) => {
    const copy = { ...u };
    for (const k of keys) delete copy[k];
    return copy;
  };
  const PIN_KEYS = ['pinHash', 'pinSalt', 'pinIterations', 'pinOneTime'];
  const PASSWORD_KEYS = ['passwordHash', 'passwordSalt', 'passwordIterations'];

  /** @param {string} key */
  async function readLock(key) {
    return (await db.get('authState', key)) || { id: key, failures: 0, lockedUntil: 0 };
  }
  /** Counts a wrong try; returns true when this try locked the name. @param {string} key @param {any} lock @param {number} t */
  async function countFailure(key, lock, t) {
    const failures = (lock.failures || 0) + 1;
    const locked = failures >= MAX_FAILED_SIGNINS;
    await db.put('authState', { id: key, failures: locked ? 0 : failures, lockedUntil: locked ? t + LOCKOUT_SECONDS * 1000 : 0 });
    return locked;
  }

  /**
   * Checks a new password against the account: the rules, the confirmation,
   * and that it does not repeat the sign-in name or the one-time PIN.
   * @param {any} u @param {string} password @param {string} [confirm]
   */
  async function checkNewPassword(u, password, confirm) {
    const problem = passwordProblem(password);
    if (problem) throw new ValidationError({ password: problem });
    if (confirm !== undefined && confirm !== password) throw new ValidationError({ passwordConfirm: 'The two passwords do not match.' });
    if (normalizeUsername(password) === u.username) throw new ValidationError({ password: 'Your password cannot be your sign-in name.' });
    if (await matches(password, oneTimePinOf(u))) throw new ValidationError({ password: 'Choose a password that is different from the PIN your teacher gave you.' });
  }

  /**
   * Makes the demo accounts inactive. Their sign-in details are public (they
   * are in the app's code and guides), so they go off once a teacher's own
   * account has a password that works. Returns how many were turned off.
   */
  async function turnOffDemoAccounts() {
    let n = 0;
    await db.tx(['users'], 'readwrite', async (t) => {
      for (const x of await t.getAll('users')) {
        if (x.demo === true && x.active !== false) {
          await t.put('users', { ...x, active: false, updatedAt: nowIso() });
          n += 1;
        }
      }
    });
    return n;
  }

  const accounts = {
    turnOffDemoAccounts,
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
     * @param {{role:string, name:string, username:string, pin?:string, pinConfirm?:string, password?:string, passwordConfirm?:string, email?:string}} input
     * @param {{createdBy?: string|null, withRecoveryCode?: boolean, secret?: 'pin'|'password'|'legacy', demo?: boolean}} [opts]
     *   secret 'pin': a one-time PIN a teacher hands out; the person makes a
     *   password the first time they sign in. 'password': a password the
     *   person chose. 'legacy': a reusable PIN or password (older accounts).
     * @returns {Promise<{user:any, recoveryCode:string|null}>}
     */
    async createUser(input, { createdBy = null, withRecoveryCode = false, secret = 'legacy', demo = false } = {}) {
      const { ok, errors, value } = validateUser(input, { secret });
      if (!ok) throw new ValidationError(errors);
      if (await findByUsername(value.username)) throw new ValidationError({ username: 'That sign-in name is already taken. Choose another.' });
      const ts = nowIso();
      /** @type {any} */
      const user = { id: uuid(), ...value, dogIds: [], photo: null, active: true, createdAt: ts, updatedAt: ts, createdBy };
      if (demo) user.demo = true;
      if (secret === 'password') Object.assign(user, await passwordFields(String(input.password)));
      else if (secret === 'pin') Object.assign(user, await oneTimePinFields(String(input.pin).trim()));
      else {
        const h = await hashNew(String(input.pin));
        Object.assign(user, { pinHash: h.hash, pinSalt: h.salt, pinIterations: h.iterations });
      }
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
    /**
     * @param {string} id
     * @param {{name?: string, active?: boolean, email?: string, photo?: string|null, dogIds?: string[]}} patch
     *   photo is a small image as a data: URL, or null to remove it.
     */
    async updateUser(id, patch) {
      const u = await db.get('users', id);
      if (!u) throw new Error('That account no longer exists.');
      const next = { ...u, updatedAt: nowIso() };
      if (patch.name !== undefined) {
        const { ok, errors, value } = validateUser({ ...u, name: patch.name, email: '' }, { requirePin: false });
        if (!ok) throw new ValidationError(errors);
        next.name = value.name;
      }
      if (patch.email !== undefined) {
        const { problem, value } = checkEmail(patch.email);
        if (problem) throw new ValidationError({ email: problem });
        next.email = value;
      }
      if (patch.photo !== undefined) {
        const photo = patch.photo;
        if (photo !== null && (typeof photo !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(photo))) throw new ValidationError({ photo: 'Choose a photo (JPEG or PNG).' });
        if (photo && photo.length > 400000) throw new ValidationError({ photo: 'That photo is too large. Choose a smaller one.' });
        next.photo = photo;
      }
      if (patch.dogIds !== undefined) {
        const dogs = new Set((await db.getAll('dogs')).map((d) => d.id));
        next.dogIds = [...new Set((Array.isArray(patch.dogIds) ? patch.dogIds : []).filter((d) => typeof d === 'string' && dogs.has(d)))];
      }
      if (patch.active !== undefined) next.active = !!patch.active;
      await db.put('users', next);
      if (next.active === false) {
        const s = await db.get('authState', SESSION_KEY);
        if (s && s.userId === id) await db.delete('authState', SESSION_KEY);
      }
      return publicUser(next);
    },
    /**
     * A teacher gives someone a new one-time PIN. Their old password stops
     * working; the next time they sign in (with the PIN) they choose a new one.
     * @param {string} id @param {string} pin @param {string} [pinConfirm]
     */
    async setPin(id, pin, pinConfirm) {
      const u = await db.get('users', id);
      if (!u) throw new Error('That account no longer exists.');
      const p = String(pin || '').trim();
      const problem = pinProblem(p, u.role);
      if (problem) throw new ValidationError({ pin: problem });
      if (pinConfirm !== undefined && String(pinConfirm).trim() !== p) throw new ValidationError({ pinConfirm: 'The two PINs do not match.' });
      await db.put('users', { ...without(u, [...PIN_KEYS, ...PASSWORD_KEYS]), ...(await oneTimePinFields(p)), updatedAt: nowIso() });
      await db.delete('authState', `lock:${u.username}`);
      await db.delete('authState', `reset:${u.username}`);
    },
    /**
     * Saves the password a person chose. The one-time PIN stops working.
     * @param {string} id @param {string} password @param {string} [confirm]
     */
    async setPassword(id, password, confirm) {
      const u = await db.get('users', id);
      if (!u) throw new Error('That account no longer exists.');
      await checkNewPassword(u, password, confirm);
      await db.put('users', { ...without(u, [...PIN_KEYS, ...PASSWORD_KEYS]), ...(await passwordFields(password)), updatedAt: nowIso() });
      await db.delete('authState', `lock:${u.username}`);
      await db.delete('authState', `reset:${u.username}`);
    },
    /** Checks a password without signing in. @param {string} id @param {string} password */
    async checkPin(id, password) {
      const u = await db.get('users', id);
      return matches(password, passwordOf(u));
    },
    /**
     * Checks the signed-in person's current password before a change, with
     * the same limit as signing in: 5 wrong tries lock the account for a
     * minute. This stops someone at an unattended device from guessing it.
     * @param {string} id @param {string} password
     */
    async verifyOwnPin(id, password) {
      const u = await db.get('users', id);
      if (!u) throw new AuthError('That account no longer exists.', 'signed_out');
      const lockKey = `lock:${u.username}`;
      const lock = await readLock(lockKey);
      const t = now().getTime();
      if (lock.lockedUntil > t) throw new AuthError('Too many tries. Wait a minute, then try again.', 'locked');
      if (await matches(password, passwordOf(u))) {
        await db.delete('authState', lockKey);
        return true;
      }
      if (await countFailure(lockKey, lock, t)) throw new AuthError(`Too many tries. Wait ${LOCKOUT_SECONDS} seconds, then try again.`, 'locked');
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
     * Verifies a sign-in for the chosen role, with the person's password or
     * the one-time PIN a teacher gave them. The role on the account decides
     * what the person can do; picking "Teacher Login" never grants anything.
     * Unknown names, wrong secrets, wrong roles, and turned-off accounts all
     * get the same message so the screen does not reveal which accounts exist.
     * After a one-time PIN, the account has no password yet (needsPassword),
     * so the app asks for one before showing anything else.
     * @param {'student'|'teacher'} role @param {string} username @param {string} secret
     */
    async authenticate(role, username, secret) {
      const name = normalizeUsername(username);
      const lockKey = `lock:${name || '-'}`;
      const lock = await readLock(lockKey);
      const t = now().getTime();
      if (lock.lockedUntil > t) {
        const secs = Math.ceil((lock.lockedUntil - t) / 1000);
        throw new AuthError(`Too many tries. Wait ${secs} second${secs === 1 ? '' : 's'}, then try again.`, 'locked');
      }
      const u = name ? await findByUsername(name) : null;
      const usable = !!u && u.active !== false && u.role === role;
      const pw = passwordOf(u);
      const viaPassword = await matches(secret, pw);
      // A PIN has spaces trimmed, as when it was set.
      const viaPin = !viaPassword && await matches(String(secret || '').trim(), oneTimePinOf(u));
      if (!usable || (!viaPassword && !viaPin)) {
        const locked = await countFailure(lockKey, lock, t);
        const who = role === 'teacher' ? 'a teacher' : 'a student';
        throw new AuthError(
          locked
            ? `Too many tries. Wait ${LOCKOUT_SECONDS} seconds, then try again.`
            : `That sign-in name and PIN or password don't match ${who} account. Check both and try again.`,
          locked ? 'locked' : 'invalid',
        );
      }
      await db.delete('authState', lockKey);
      let stored = u;
      if (viaPassword && pw && pw.legacy) {
        // An account from before one-time PINs: its PIN becomes its password.
        // The old PIN fields stay (they hold the same secret), so the account
        // still signs in if the device goes back to the version before
        // one-time PINs. A new password or a new PIN replaces both.
        stored = { ...u, passwordHash: pw.hash, passwordSalt: pw.salt, passwordIterations: pw.iterations, updatedAt: nowIso() };
        await db.put('users', stored);
      }
      const ts = nowIso();
      const session = { id: SESSION_KEY, userId: u.id, role: u.role, startedAt: ts, lastActiveAt: ts };
      await db.put('authState', session);
      // A teacher's own account just signed in with its password, so it works:
      // the demo accounts, whose sign-in details are public, go off.
      const demoTurnedOff = viaPassword && u.role === 'teacher' && u.demo !== true ? await turnOffDemoAccounts() : 0;
      return { user: publicUser(stored), session, viaPin, demoTurnedOff };
    },

    /** Resets a teacher's password with their recovery code and signs nobody in. @param {string} username @param {string} code @param {string} password @param {string} [confirm] */
    async recoverWithCode(username, code, password, confirm) {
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
        const locked = await countFailure(lockKey, lock, t);
        throw new AuthError("That sign-in name and recovery code don't match a teacher account.", locked ? 'locked' : 'invalid');
      }
      await accounts.setPassword(u.id, password, confirm);
      // The code works once: issue a fresh one the teacher must write down.
      return accounts.newRecoveryCode(u.id);
    },

    /**
     * "Forgot my password" by email, step 1: makes a 6-digit code that works
     * for RESET_CODE_MINUTES. Returns where to send it, or null when the
     * account has no email address (or does not exist, or is turned off).
     * The caller emails the code; it is never shown on screen.
     * @param {string} username
     * @returns {Promise<{to:string, name:string, code:string}|null>}
     */
    async startEmailReset(username) {
      const u = await findByUsername(username);
      if (!u || u.active === false || !u.email) return null;
      const bytes = new Uint32Array(1);
      crypto.getRandomValues(bytes);
      const code = String(bytes[0] % 1000000).padStart(6, '0');
      const salt = randomHex(16);
      await db.put('authState', {
        id: `reset:${u.username}`, salt, hash: await hashSecret(code, salt, 1000), tries: 0,
        expiresAt: now().getTime() + RESET_CODE_MINUTES * 60000,
      });
      return { to: u.email, name: u.name, code };
    },
    /**
     * Step 2: the emailed code and a new password. Five wrong codes, or an
     * expired one, mean starting again.
     * @param {string} username @param {string} code @param {string} password @param {string} [confirm]
     */
    async finishEmailReset(username, code, password, confirm) {
      const u = await findByUsername(username);
      const key = `reset:${u ? u.username : normalizeUsername(username)}`;
      const r = await db.get('authState', key);
      const t = now().getTime();
      if (!u || !r || r.expiresAt < t) {
        if (r) await db.delete('authState', key);
        throw new ValidationError({ code: 'That code has run out or was already used. Ask for a new one.' });
      }
      const hash = await hashSecret(String(code || '').replace(/\D/g, ''), r.salt, 1000);
      if (!safeEqual(hash, r.hash)) {
        const tries = (r.tries || 0) + 1;
        if (tries >= MAX_FAILED_SIGNINS) {
          await db.delete('authState', key);
          throw new ValidationError({ code: 'Too many wrong codes. Ask for a new one.' });
        }
        await db.put('authState', { ...r, tries });
        throw new ValidationError({ code: "That code doesn't match. Check the email and try again." });
      }
      await accounts.setPassword(u.id, password, confirm);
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
