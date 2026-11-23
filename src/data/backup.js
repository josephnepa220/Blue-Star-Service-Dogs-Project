// @ts-check
// Export and import of all app data as one JSON file. See docs/DATA_MODEL.md.
import { BACKUP_STORE_NAMES } from './db.js';
import { nowIso, isValidDate } from '../lib/dates.js';
import { DEFAULT_SETTINGS } from './repo.js';
import { CARE_ITEM_IDS } from '../lib/validate.js';

export const APP_ID = 'service-dog-companion';
/**
 * 3 has every store of both version 2 releases: accounts, task feedback, the
 * Library subsections, and the training program's people, behaviors, and
 * behavior checks. Files from versions 1 and 2 still restore.
 */
export const SCHEMA_VERSION = 3;
const STORE_NAMES = BACKUP_STORE_NAMES;
export const MAX_EMBEDDED_BYTES = 100 * 1024 * 1024;

/** @param {Blob} blob */
export function blobToJson(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result);
      resolve({ __blob: true, type: blob.type, base64: s.slice(s.indexOf(',') + 1) });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** @param {{type:string, base64:string}} obj */
export function jsonToBlob(obj) {
  const bin = atob(obj.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: obj.type || 'application/octet-stream' });
}

/** @param {any} v */
const isBlobJson = (v) => v && typeof v === 'object' && v.__blob === true && typeof v.base64 === 'string';

/**
 * Collects every store into an export object.
 * @param {import('./db.js').Database} db
 * @param {{maxEmbeddedBytes?: number}} [opts]
 */
export async function buildExport(db, { maxEmbeddedBytes = MAX_EMBEDDED_BYTES } = {}) {
  /** @type {Record<string, any[]>} */
  const stores = {};
  for (const name of STORE_NAMES) stores[name] = await db.getAll(name);

  let budget = maxEmbeddedBytes;
  const omittedVideoAssets = [];

  const dogs = [];
  for (const d of stores.dogs) {
    if (d.photo instanceof Blob && d.photo.size <= budget) {
      budget -= d.photo.size;
      dogs.push({ ...d, photo: await blobToJson(d.photo) });
    } else {
      dogs.push({ ...d, photo: null });
    }
  }
  stores.dogs = dogs;

  const assets = [];
  for (const a of stores.videoAssets) {
    if (a.blob instanceof Blob && a.blob.size <= budget) {
      budget -= a.blob.size;
      assets.push({ ...a, blob: await blobToJson(a.blob) });
    } else {
      omittedVideoAssets.push({ id: a.id, fileName: a.fileName, sizeBytes: a.sizeBytes });
    }
  }
  stores.videoAssets = assets;

  return { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: nowIso(), stores, omittedVideoAssets };
}

/** @param {string} dateStr */
export function backupFileName(dateStr) {
  return `service-dog-companion-backup-${dateStr}.json`;
}

/**
 * Checks structure before anything is written.
 * @param {any} data
 * @returns {{ok:true, counts:Record<string,number>} | {ok:false, error:string}}
 */
export function validateBackup(data) {
  if (!data || typeof data !== 'object' || data.app !== APP_ID) {
    return { ok: false, error: "This file isn't a Service Dog Companion backup." };
  }
  if (!Number.isInteger(data.schemaVersion) || data.schemaVersion < 1) {
    return { ok: false, error: 'This backup is missing its version number, so it cannot be read safely.' };
  }
  if (data.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: 'This backup was made by a newer version of the app. Update the app, then try again.' };
  }
  if (!data.stores || typeof data.stores !== 'object') {
    return { ok: false, error: 'This backup has no data in it.' };
  }
  /** @type {Record<string,number>} */
  const counts = {};
  for (const name of STORE_NAMES) {
    const list = data.stores[name] ?? [];
    if (!Array.isArray(list)) return { ok: false, error: `The "${name}" section of the backup is damaged.` };
    for (let i = 0; i < list.length; i++) {
      const rec = list[i];
      if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || !rec.id) {
        return { ok: false, error: `Record ${i + 1} in "${name}" is missing its ID.` };
      }
      if (name === 'careTasks' && (!isValidDate(rec.startDate) || typeof rec.dogId !== 'string' || typeof rec.title !== 'string')) {
        return { ok: false, error: `Task ${i + 1} in the backup has a missing or invalid date, title, or dog.` };
      }
      if (name === 'trainingCommands' && (typeof rec.name !== 'string' || typeof rec.categoryId !== 'string')) {
        return { ok: false, error: `Command ${i + 1} in the backup is missing its name or category.` };
      }
      if (name === 'users' && (typeof rec.username !== 'string' || !['student', 'teacher'].includes(rec.role)
        || typeof rec.name !== 'string' || typeof rec.pinHash !== 'string' || typeof rec.pinSalt !== 'string')) {
        return { ok: false, error: `Account ${i + 1} in the backup is damaged.` };
      }
      if (name === 'taskFeedback' && (typeof rec.taskId !== 'string' || typeof rec.body !== 'string')) {
        return { ok: false, error: `Feedback ${i + 1} in the backup is missing its task or text.` };
      }
      if (name === 'homework' && (typeof rec.dogId !== 'string' || typeof rec.studentId !== 'string' || !isValidDate(rec.weekStart))) {
        return { ok: false, error: `Homework sheet ${i + 1} in the backup is missing its dog, student, or week.` };
      }
      if ((name === 'people' || name === 'behaviors') && (typeof rec.name !== 'string' || !rec.name.trim())) {
        return { ok: false, error: `Record ${i + 1} in "${name}" is missing its name.` };
      }
    }
    counts[name] = list.length;
  }
  return { ok: true, counts };
}

/** Converts JSON blob placeholders back into Blobs. @param {Record<string, any[]>} stores */
function reviveStores(stores) {
  /** @type {Record<string, any[]>} */
  const out = {};
  for (const name of STORE_NAMES) {
    out[name] = (stores[name] ?? []).map((rec) => {
      const copy = { ...rec };
      if (name === 'dogs') copy.photo = isBlobJson(rec.photo) ? jsonToBlob(rec.photo) : null;
      if (name === 'videoAssets') copy.blob = isBlobJson(rec.blob) ? jsonToBlob(rec.blob) : null;
      if (name === 'careTasks' && 'careItem' in copy && !CARE_ITEM_IDS.includes(copy.careItem)) copy.careItem = null;
      return copy;
    }).filter((rec) => name !== 'videoAssets' || rec.blob);
  }
  return out;
}

/** Fields in each store that hold an account id. */
const ACCOUNT_REFS = {
  careTasks: ['assigneeId', 'createdBy'],
  taskCompletions: ['completedBy'],
  trainingSessions: ['loggedBy'],
  taskFeedback: ['studentId', 'authorId'],
  homework: ['studentId', 'reviewedBy', 'updatedBy'],
  users: ['createdBy'],
};

/**
 * Matches incoming accounts to accounts already on this device by sign-in
 * name. Same name and same role: the person is the same, so the backup's
 * records are moved onto the account here. Same name but a different role:
 * the incoming account is left out and listed as a conflict.
 * @param {any[]} localUsers @param {any[]} incomingUsers
 */
function matchAccounts(localUsers, incomingUsers) {
  const byName = new Map(localUsers.map((u) => [u.username, u]));
  const localIds = new Set(localUsers.map((u) => u.id));
  /** @type {Map<string,string>} */
  const remap = new Map();
  /** @type {string[]} */
  const conflicts = [];
  for (const u of incomingUsers) {
    if (localIds.has(u.id)) continue;
    const local = byName.get(u.username);
    if (!local) continue;
    if (local.role === u.role) remap.set(u.id, local.id);
    else conflicts.push(u.username);
  }
  return { remap, conflicts };
}

/** Rewrites account ids in incoming records. @param {Record<string, any[]>} stores @param {Map<string,string>} remap */
function applyRemap(stores, remap) {
  if (!remap.size) return stores;
  /** @type {Record<string, any[]>} */
  const out = { ...stores };
  for (const [name, fields] of Object.entries(ACCOUNT_REFS)) {
    out[name] = (stores[name] ?? []).map((rec) => {
      let copy = rec;
      for (const f of fields) {
        if (rec[f] && remap.has(rec[f])) {
          if (copy === rec) copy = { ...rec };
          copy[f] = remap.get(rec[f]);
        }
      }
      // Homework is keyed by dog, student, and week.
      if (name === 'homework' && copy !== rec) copy.id = `${copy.dogId}|${copy.studentId}|${copy.weekStart}`;
      return copy;
    });
  }
  return out;
}

/** @param {any} a @param {any} b true when a is newer than b */
/**
 * A built-in Library entry nobody has changed since it was added: a Blue Star
 * standard task, a section loaded from the manual file, or a sample command.
 * Its updatedAt only says when this device added it, so in a merge it must
 * never replace a copy here (which may hold a teacher's edits).
 * @param {any} rec
 */
function isUntouchedBuiltIn(rec) {
  return !!rec && (rec.source === 'blue-star' || rec.source === 'manual-pack' || rec.isSample === true)
    && !!rec.createdAt && rec.createdAt === rec.updatedAt;
}

/**
 * Merge keeps the newer copy of a record, with one exception for built-in
 * Library entries: an untouched copy never replaces anything, and an edited
 * copy always replaces an untouched one, whatever the timestamps say.
 * @param {any} rec incoming @param {any} cur on this device
 */
function shouldReplace(rec, cur) {
  if (isUntouchedBuiltIn(rec)) return false;
  return isUntouchedBuiltIn(cur) || isNewer(rec, cur);
}

/** Flags that record which built-in content this device already added. */
const SEED_FLAGS = ['seedVersionApplied', 'blueStarContentApplied'];

/**
 * Merges the backup's settings into this device's. Settings nobody has
 * changed here (a new or just-wiped device) take the backup's values. On a
 * device that has its own settings, those are kept and only empty values
 * (such as the handler manual's notice) are filled in from the backup.
 * The device's own seed flags are kept, because its built-in content is
 * already there.
 * @param {any} cur @param {any} rec
 * @returns {any} the merged record, or null when nothing changes
 */
export function mergeSettings(cur, rec) {
  if (!rec) return null;
  // Compared as JSON, so a default list (no deleted samples yet) counts as unchanged.
  const pristine = Object.entries(cur || {}).every(([k, v]) => k === 'id' || SEED_FLAGS.includes(k)
    || (k in DEFAULT_SETTINGS && JSON.stringify(v) === JSON.stringify(/** @type {any} */ (DEFAULT_SETTINGS)[k])));
  /** @type {any} */
  const next = pristine ? { ...(cur || {}), ...rec } : { ...(cur || {}) };
  if (!pristine) {
    for (const [k, v] of Object.entries(rec)) {
      if (k === 'id' || SEED_FLAGS.includes(k)) continue;
      if ((next[k] === undefined || next[k] === null) && v !== undefined && v !== null) next[k] = v;
    }
  }
  for (const k of SEED_FLAGS) next[k] = (cur && cur[k]) || rec[k] || null;
  next.id = 'app';
  const changed = Object.keys({ ...(cur || {}), ...next }).some((k) => (cur || {})[k] !== next[k]);
  return changed ? next : null;
}

function isNewer(a, b) {
  const ta = Date.parse(a?.updatedAt || '');
  const tb = Date.parse(b?.updatedAt || '');
  return Number.isFinite(ta) && (!Number.isFinite(tb) || ta > tb);
}

/**
 * Stores only the training-program release wrote (handlers and trainers, its
 * behavior list and ticks). No screen shows or recreates them now, so a
 * backup with no section for one (made by a version that never had it)
 * leaves that store as it is, even when replacing.
 */
const PROGRAM_STORES = ['people', 'behaviors', 'behaviorChecks'];
/** @param {any} data */
const programStoresKept = (data) => new Set(PROGRAM_STORES.filter((n) => !Array.isArray(data.stores[n])));

/**
 * Counts what an import would change, without writing.
 * @param {import('./db.js').Database} db @param {any} data @param {'replace'|'merge'} mode
 */
export async function previewImport(db, data, mode) {
  const check = validateBackup(data);
  if (!check.ok) throw new Error(check.error);
  /** @type {Record<string,{incoming:number, added:number, updated:number, kept?:boolean, matched?:number, conflicts?:string[]}>} */
  const summary = {};
  let source = data.stores;
  /** @type {{remap: Map<string,string>, conflicts: string[]}} */
  let match = { remap: new Map(), conflicts: [] };
  if (mode === 'merge') {
    match = matchAccounts(await db.getAll('users'), data.stores.users ?? []);
    source = applyRemap(data.stores, match.remap);
  }
  const programKept = programStoresKept(data);
  for (const name of STORE_NAMES) {
    const incoming = source[name] ?? [];
    if (mode === 'replace') {
      const kept = (name === 'users' && incoming.length === 0) || programKept.has(name);
      summary[name] = { incoming: incoming.length, added: incoming.length, updated: 0, ...(kept ? { kept: true } : {}) };
      continue;
    }
    const all = await db.getAll(name);
    const existing = new Map(all.map((r) => [r.id, r]));
    const usernames = new Set(name === 'users' ? all.map((u) => u.username) : []);
    let added = 0;
    let updated = 0;
    for (const rec of incoming) {
      const cur = existing.get(rec.id);
      if (!cur && name === 'users' && usernames.has(rec.username)) continue;
      if (!cur) added++;
      else if (name === 'settings' ? mergeSettings(cur, rec) : shouldReplace(rec, cur)) updated++;
    }
    summary[name] = { incoming: incoming.length, added, updated };
  }
  if (mode === 'merge') {
    summary.users.matched = match.remap.size;
    summary.users.conflicts = match.conflicts;
  }
  return summary;
}

/**
 * Writes a backup into the database in one transaction.
 * replace: clears everything first. merge: adds missing records and keeps the
 * newer copy of records found in both; current settings are kept.
 * Accounts: a backup with no accounts (for example one made before sign-in
 * existed) never removes the accounts on this device. Merge skips an incoming
 * account whose sign-in name is already used here; when the role matches, the
 * backup's tasks, feedback, homework, and history for that person are moved
 * onto the account here so nothing is left pointing at a missing account.
 * Sign-in sessions are never part of a backup. The training program's people,
 * behaviors, and behavior ticks are kept when the backup has no section for
 * them (see PROGRAM_STORES).
 * @param {import('./db.js').Database} db @param {any} data @param {'replace'|'merge'} mode
 */
export async function importBackup(db, data, mode) {
  const check = validateBackup(data);
  if (!check.ok) throw new Error(check.error);
  let stores = reviveStores(data.stores);
  let added = 0;
  let updated = 0;
  /** @type {{remap: Map<string,string>, conflicts: string[]}} */
  let match = { remap: new Map(), conflicts: [] };
  const keepUsers = stores.users.length === 0;
  const programKept = programStoresKept(data);
  await db.tx(STORE_NAMES, 'readwrite', async (t) => {
    if (mode === 'replace') {
      for (const name of STORE_NAMES) {
        if (name === 'users' && keepUsers) continue;
        if (programKept.has(name)) continue;
        await t.clear(name);
      }
    }
    const localUsers = await t.getAll('users');
    if (mode === 'merge') {
      match = matchAccounts(localUsers, stores.users);
      stores = applyRemap(stores, match.remap);
    }
    const usernames = new Set(localUsers.map((u) => u.username));
    for (const name of STORE_NAMES) {
      for (const rec of stores[name]) {
        if (mode === 'replace') {
          await t.put(name, rec);
          added++;
          continue;
        }
        const cur = await t.get(name, rec.id);
        if (!cur && name === 'users' && usernames.has(rec.username)) continue;
        if (!cur) {
          await t.put(name, rec);
          added++;
        } else if (name === 'settings') {
          const merged = mergeSettings(cur, rec);
          if (merged) {
            await t.put(name, merged);
            updated++;
          }
        } else if (shouldReplace(rec, cur)) {
          await t.put(name, rec);
          updated++;
        }
      }
    }
  });
  return {
    added,
    updated,
    matchedAccounts: match.remap.size,
    skippedAccounts: match.conflicts,
    omittedVideoAssets: Array.isArray(data.omittedVideoAssets) ? data.omittedVideoAssets : [],
  };
}
