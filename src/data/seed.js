// @ts-check
// Loads training content packs (the built-in samples use the same format).
import { nowIso } from '../lib/dates.js';
import { validateCommand } from '../lib/validate.js';

export const PACK_FORMAT = 'sdc-content-pack';
const SEED_URL = new URL('../content/seed.json', import.meta.url);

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
 * Inserts categories and commands that are not already present. Never
 * overwrites existing records or anyone's progress.
 * @param {import('./repo.js').Repo} repo @param {any} pack @param {{markSample?: boolean}} [opts]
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
    newCmds.push({ id: c.id, ...value, categoryId, sortOrder: Number(c.sortOrder) || i + 1, isSample: markSample, createdAt: ts, updatedAt: ts });
  }

  // Optional behavior checklist items. Matched by ID or name, never overwritten.
  const existingBehaviors = await db.getAll('behaviors');
  const newBehaviors = [];
  for (const [i, b] of (Array.isArray(pack.behaviors) ? pack.behaviors : []).entries()) {
    const name = typeof b?.name === 'string' ? b.name.trim().slice(0, 80) : '';
    if (typeof b?.id !== 'string' || !name) continue;
    if (existingBehaviors.some((e) => e.id === b.id || e.name.toLowerCase() === name.toLowerCase())) continue;
    newBehaviors.push({ id: b.id, name, sortOrder: Number(b.sortOrder) || existingBehaviors.length + i + 1, isSample: markSample, archivedAt: null, updatedAt: ts });
  }
  let behaviorsAdded = 0;

  await db.tx(['trainingCategories', 'trainingCommands', 'behaviors'], 'readwrite', async (t) => {
    for (const cat of newCats) { await t.put('trainingCategories', cat); categoriesAdded++; }
    for (const cmd of newCmds) { await t.put('trainingCommands', cmd); commandsAdded++; }
    for (const b of newBehaviors) { await t.put('behaviors', b); behaviorsAdded++; }
  });
  return { categoriesAdded, commandsAdded, behaviorsAdded, skipped };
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
export async function ensureSeed(repo) {
  const settings = await repo.getSettings();
  const pack = await fetchSeedPack();
  if (settings.seedVersionApplied === pack.version) return null;
  // Samples the user deleted stay deleted; Settings → Restore sample commands brings them back.
  const res = await applyContentPack(repo, pack, { markSample: true, skipIds: settings.deletedSampleIds || [] });
  await repo.updateSettings({ seedVersionApplied: pack.version });
  return res;
}

/** Monthly parasite-prevention reminders. Dose and product come from the dog's veterinarian. */
export const MED_PRESETS = [
  { id: 'flea-tick', title: 'Flea and tick prevention', label: 'Flea and tick (monthly)' },
  { id: 'heartworm', title: 'Heartworm prevention', label: 'Heartworm (monthly)' },
  { id: 'combo', title: 'Flea, tick, and heartworm prevention', label: 'All-in-one (monthly)' },
];

/**
 * A monthly medication task for a preset, repeating on the start date's day of the month.
 * @param {string} presetId @param {string} startDate
 */
export function medPresetTask(presetId, startDate) {
  const preset = MED_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown medication preset: ${presetId}`);
  return {
    title: preset.title,
    category: 'medication',
    startDate,
    time: null,
    recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: Number(startDate.slice(8, 10)), endDate: null },
    notes: 'Product and dose from your veterinarian: ',
  };
}

/** Sample daily routine offered on first run. @param {string} startDate */
export function starterRoutine(startDate) {
  const daily = { frequency: 'daily', interval: 1, endDate: null };
  return [
    { title: 'Breakfast', category: 'feeding', startDate, time: '07:00', recurrence: daily, notes: 'Adjust the time and amount to your feeding plan.' },
    { title: 'Morning walk', category: 'walk', startDate, time: '07:30', durationMinutes: 30, recurrence: daily },
    { title: 'Training practice', category: 'training', startDate, time: '17:00', durationMinutes: 10, recurrence: daily, notes: 'Short, upbeat sessions work best.' },
    { title: 'Dinner', category: 'feeding', startDate, time: '18:00', recurrence: daily },
    { title: 'Evening walk', category: 'walk', startDate, time: '19:30', durationMinutes: 20, recurrence: daily },
    { title: 'Brush coat', category: 'grooming', startDate, time: null, recurrence: { frequency: 'weekly', interval: 1, weekdays: [0], endDate: null } },
  ];
}
