// @ts-check
// Loads training content packs (the built-in samples use the same format).
import { nowIso } from '../lib/dates.js';
import { validateCommand, CARE_ITEM_IDS, careItemLabel, MANUAL_PREVENTION_RULE } from '../lib/validate.js';

export const PACK_FORMAT = 'sdc-content-pack';
const SEED_URL = new URL('../content/seed.json', import.meta.url);
const BLUE_STAR_URL = new URL('../content/blue-star.json', import.meta.url);
export const BLUE_STAR_FORMAT = 'sdc-blue-star-pack';
export const MANUAL_PACK_FORMAT = 'sdc-manual-pack';

/** @param {any} pack */
export function validatePack(pack) {
  if (!pack || pack.format !== PACK_FORMAT) return "This file isn't a training content pack.";
  if (!Array.isArray(pack.categories) || !Array.isArray(pack.commands)) return 'This content pack is missing its categories or commands.';
  for (const c of pack.categories) {
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string') return 'A category in this pack is missing its ID or name.';
  }
  for (const c of pack.commands) {
    if (!c || typeof c.id !== 'string') return 'A command in this pack is missing its ID.';
  }
  return null;
}

/**
 * The Handler Manual pages a pack command comes from ("71-72"), as the
 * fields a stored command keeps, or null for a command that is not from the
 * manual. Such commands are Blue Star's own instructions, not samples.
 * @param {any} c a pack command
 * @returns {{manualPages: string, source: 'blue-star'}|null}
 */
export function manualFields(c) {
  const pages = c && (typeof c.manualPages === 'string' || typeof c.manualPages === 'number')
    ? String(c.manualPages).replace(/[^0-9-]/g, '').slice(0, 12) : '';
  return /\d/.test(pages) ? { manualPages: pages, source: 'blue-star' } : null;
}

/**
 * Inserts categories and commands that are not already present. Never
 * overwrites existing records or anyone's progress.
 * @param {import('./repo.js').Repo} repo @param {any} pack @param {{markSample?: boolean, skipIds?: string[]}} [opts] skipIds: sample IDs the user deleted
 */
export async function applyContentPack(repo, pack, { markSample = true, skipIds = [] } = {}) {
  const problem = validatePack(pack);
  if (problem) throw new Error(problem);
  const db = repo.db;
  const existingCats = await db.getAll('trainingCategories');
  const existingCmds = new Set((await db.getAll('trainingCommands')).map((c) => c.id));
  const skip = new Set(skipIds);
  /** @type {Map<string,string>} pack category id -> stored category id */
  const catMap = new Map();
  let categoriesAdded = 0;
  let commandsAdded = 0;
  const skipped = [];
  const ts = nowIso();

  const newCats = [];
  for (const c of pack.categories) {
    const byId = existingCats.find((e) => e.id === c.id);
    const byName = existingCats.find((e) => e.name.toLowerCase() === String(c.name).trim().toLowerCase());
    const match = byId || byName;
    if (match) { catMap.set(c.id, match.id); continue; }
    if (skip.has(c.id)) continue;
    const cat = { id: c.id, name: String(c.name).trim(), sortOrder: Number(c.sortOrder) || existingCats.length + newCats.length + 1, isSample: markSample };
    newCats.push(cat);
    catMap.set(c.id, cat.id);
  }

  const newCmds = [];
  for (const [i, c] of pack.commands.entries()) {
    if (existingCmds.has(c.id) || skip.has(c.id)) continue;
    const categoryId = catMap.get(c.categoryId);
    const { ok, errors, value } = validateCommand({ ...c, categoryId: categoryId || '' });
    if (!ok || !categoryId) {
      skipped.push({ id: c.id, name: c.name, reason: Object.values(errors)[0] || 'Unknown category' });
      continue;
    }
    if (value.video.type === 'file') value.video = { type: 'none' };
    const fromManual = manualFields(c);
    newCmds.push({
      id: c.id, ...value, categoryId, sortOrder: Number(c.sortOrder) || i + 1,
      // Commands from Blue Star's Handler Manual are Blue Star's own, not samples.
      isSample: markSample && !fromManual, ...(fromManual || {}), createdAt: ts, updatedAt: ts,
    });
  }

  await db.tx(['trainingCategories', 'trainingCommands'], 'readwrite', async (t) => {
    for (const cat of newCats) { await t.put('trainingCategories', cat); categoriesAdded++; }
    for (const cmd of newCmds) { await t.put('trainingCommands', cmd); commandsAdded++; }
  });
  return { categoriesAdded, commandsAdded, skipped };
}

export async function fetchSeedPack() {
  const res = await fetch(SEED_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Sample content could not be loaded (${res.status}).`);
  return res.json();
}

/**
 * Loads the built-in sample pack once per pack version.
 * @param {import('./repo.js').Repo} repo
 */
/**
 * Compares dotted version numbers such as "2026.11.2".
 * @param {string} a @param {string} b
 * @returns {number|null} below 0, 0, or above 0; null when either is not one
 */
export function compareVersions(a, b) {
  const parse = (/** @type {string} */ v) => (/^\d+(\.\d+)*$/.test(String(v)) ? String(v).split('.').map(Number) : null);
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

/**
 * The pack's categories and commands an earlier pack already had (`since`
 * is the pack version that first had it; none means the first pack). A
 * device that applied that earlier pack and no longer has one of these, has
 * deleted it.
 * @param {any} pack @param {string} applied the pack version this device applied
 */
function inEarlierPack(pack, applied) {
  /** @param {any} x */
  const earlier = (x) => !x.since || (compareVersions(x.since, applied) ?? 1) <= 0;
  return [...pack.categories.filter(earlier), ...pack.commands.filter(earlier)].map((x) => String(x.id));
}

/**
 * A short fingerprint of a command's content (name, summary, steps, success
 * criteria, troubleshooting, safety note, video). The pack lists the
 * fingerprints of the sample text it replaces under `replaces`, so a device
 * can tell an old, unchanged sample from one somebody wrote or edited.
 * @param {any} cmd a pack command or a stored command
 * @returns {string}
 */
export function sampleFingerprint(cmd) {
  const v = validateCommand({ ...cmd, categoryId: 'x' }).value;
  const text = JSON.stringify([v.name, v.summary, v.steps, v.successCriteria,
    v.troubleshooting.map((/** @type {any} */ t) => [t.problem, t.fix]), v.safetyNote, v.video]);
  // cyrb53: a small, fast string hash. Collisions do not matter here, since
  // only unedited samples with the same id are ever compared.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * Brings unedited built-in commands up to the pack's current text. A stored
 * command is refreshed only when it is built in (a sample, or one of Blue
 * Star's Handler Manual commands), nobody has saved
 * it since it was added (updatedAt === createdAt), and its content matches a
 * fingerprint the pack's command lists under `replaces`. Only the content
 * fields change: id, category, order and createdAt stay (a sample whose new
 * text is from the Handler Manual stops being a sample), and
 * updatedAt is set back to createdAt so it still counts as unedited. Nothing
 * is added or deleted, so a sample the user deleted stays deleted.
 * @param {import('./repo.js').Repo} repo @param {any} pack
 * @returns {Promise<number>} how many commands were refreshed
 */
export async function refreshUneditedSamples(repo, pack) {
  const byId = new Map((pack.commands || [])
    .filter((/** @type {any} */ c) => c && Array.isArray(c.replaces) && c.replaces.length)
    .map((/** @type {any} */ c) => [c.id, c]));
  if (!byId.size) return 0;
  let refreshed = 0;
  await repo.db.tx(['trainingCommands'], 'readwrite', async (t) => {
    for (const cmd of await t.getAll('trainingCommands')) {
      const next = byId.get(cmd.id);
      const builtIn = cmd.isSample === true || cmd.source === 'blue-star';
      if (!next || !builtIn || !cmd.createdAt || cmd.updatedAt !== cmd.createdAt) continue;
      if (!next.replaces.includes(sampleFingerprint(cmd))) continue;
      const { ok, value } = validateCommand({ ...next, categoryId: cmd.categoryId });
      if (!ok) continue;
      const { categoryId, ...content } = value;
      if (content.video.type === 'file') content.video = { type: 'none' };
      // A sample whose new text comes from the Handler Manual becomes Blue Star's own.
      const fromManual = manualFields(next);
      const kind = fromManual ? { isSample: false, ...fromManual } : {};
      await t.put('trainingCommands', { ...cmd, ...content, ...kind, updatedAt: cmd.createdAt });
      refreshed++;
    }
  });
  return refreshed;
}

export async function ensureSeed(repo) {
  const settings = await repo.getSettings();
  const pack = await fetchSeedPack();
  if (settings.seedVersionApplied === pack.version) return null;
  // Samples the user deleted stay deleted; Settings → Restore sample commands brings them back.
  const deleted = new Set(settings.deletedSampleIds || []);
  if (settings.seedVersionApplied) {
    // Versions before deleted samples were tracked: a sample from the pack
    // this device applied that is gone now was deleted by the user.
    const [cats, cmds] = await Promise.all([repo.db.getAll('trainingCategories'), repo.db.getAll('trainingCommands')]);
    const have = new Set([...cats, ...cmds].map((x) => x.id));
    const names = new Set(cats.map((c) => String(c.name).trim().toLowerCase()));
    for (const id of inEarlierPack(pack, settings.seedVersionApplied)) {
      const cat = pack.categories.find((/** @type {any} */ c) => c.id === id);
      if (!have.has(id) && !(cat && names.has(String(cat.name).trim().toLowerCase()))) deleted.add(id);
    }
  }
  const res = await applyContentPack(repo, pack, { markSample: true, skipIds: [...deleted] });
  // Samples nobody has edited get the corrected text; edited ones are left alone.
  const commandsRefreshed = await refreshUneditedSamples(repo, pack);
  await repo.updateSettings({ seedVersionApplied: pack.version, deletedSampleIds: [...deleted] });
  return { ...res, commandsRefreshed };
}

export async function fetchBlueStarPack() {
  const res = await fetch(BLUE_STAR_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Blue Star content could not be loaded (${res.status}).`);
  return res.json();
}

/**
 * Adds Blue Star's Standard Task List to the Library once per pack version.
 * Entries that already exist (same id) are left exactly as they are, so a
 * teacher's edits are never overwritten.
 * @param {import('./repo.js').Repo} repo @param {any} [pack]
 */
export async function ensureBlueStarContent(repo, pack) {
  const settings = await repo.getSettings();
  const p = pack || await fetchBlueStarPack();
  if (!p || p.format !== BLUE_STAR_FORMAT || !Array.isArray(p.standardTasks)) throw new Error("This isn't a Blue Star content file.");
  if (settings.blueStarContentApplied === p.version) return 0;
  const db = repo.db;
  const ts = nowIso();
  let added = 0;
  await db.tx(['standardTasks'], 'readwrite', async (t) => {
    for (const st of p.standardTasks) {
      if (!st || typeof st.id !== 'string' || typeof st.name !== 'string') continue;
      if (await t.get('standardTasks', st.id)) continue;
      await t.put('standardTasks', {
        id: st.id, name: String(st.name).trim(), description: String(st.description || '').trim(),
        commandId: null, sortOrder: Number(st.sortOrder) || 999, source: 'blue-star', createdAt: ts, updatedAt: ts,
      });
      added++;
    }
  });
  await repo.updateSettings({ blueStarContentApplied: p.version });
  return added;
}

/**
 * Checks a handler-manual file (format sdc-manual-pack) before importing it.
 * @param {any} pack @returns {string|null} a problem, or null when it looks right
 */
export function validateManualPack(pack) {
  if (!pack || pack.format !== MANUAL_PACK_FORMAT) return "This file isn't a handler manual file.";
  if (!Array.isArray(pack.sections) || !pack.sections.length) return 'This manual file has no sections.';
  for (const [i, s] of pack.sections.entries()) {
    if (!s || typeof s.id !== 'string' || typeof s.title !== 'string' || typeof s.body !== 'string') return `Section ${i + 1} is missing its ID, title, or text.`;
  }
  return null;
}

/**
 * A monthly prevention task, from the handler manual's rule that heartworm and
 * flea prevention must be given monthly: Medication, for everyone, repeating
 * on the start date's day of the month, and counted under "Monthly
 * prevention" on Home. Home's "Add to calendar" and first-run setup use it.
 * @param {string} careItem one of CARE_ITEM_IDS @param {string} startDate
 */
export function preventionTask(careItem, startDate) {
  if (!CARE_ITEM_IDS.includes(careItem)) throw new Error(`Unknown prevention item: ${careItem}`);
  return {
    title: careItemLabel(careItem),
    category: 'medication',
    startDate,
    time: null,
    careItem,
    notes: `${MANUAL_PREVENTION_RULE} (Blue Star handler manual)`,
    recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: Number(startDate.slice(8, 10)), endDate: null },
  };
}

/** Sample daily routine offered on first run. @param {string} startDate */
export function starterRoutine(startDate) {
  const daily = { frequency: 'daily', interval: 1, endDate: null };
  // Feeding and brushing notes follow the handler manual ("Feeding" and CGC
  // Test Item 3). Only new setups get them; existing tasks are left alone.
  const handFeeding = 'Feed by hand, twice a day, for the first couple of months, and only handlers give food and treats, unless your trainer says otherwise.';
  return [
    { title: 'Breakfast', category: 'feeding', startDate, time: '07:00', recurrence: daily, notes: `1 cup of food. ${handFeeding} Plus 1 cup of treats or food during the day. (Blue Star handler manual)` },
    { title: 'Morning walk', category: 'walk', startDate, time: '07:30', durationMinutes: 30, recurrence: daily },
    { title: 'Training practice', category: 'training', startDate, time: '17:00', durationMinutes: 10, recurrence: daily, notes: 'Short, upbeat sessions work best.' },
    { title: 'Dinner', category: 'feeding', startDate, time: '18:00', recurrence: daily, notes: `1 cup of food. ${handFeeding} (Blue Star handler manual)` },
    { title: 'Evening walk', category: 'walk', startDate, time: '19:30', durationMinutes: 20, recurrence: daily },
    { title: 'Brush coat', category: 'grooming', startDate, time: null, recurrence: daily, notes: 'Daily brushing and handling is the goal, so work up to it. Start where your dog is happy to be touched, and give lots of praise and treats. (Blue Star handler manual)' },
  ];
}
