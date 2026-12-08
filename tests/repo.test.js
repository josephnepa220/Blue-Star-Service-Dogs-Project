// Integration tests: the repository and backup against real IndexedDB.
// Each test uses its own throwaway database and deletes it afterwards.
import { describe, test, assert } from './runner.js';
import { openDatabase, deleteDatabase, STORE_NAMES, BACKUP_STORE_NAMES } from '../src/data/db.js';
import { createRepo } from '../src/data/repo.js';
import { applyContentPack, fetchSeedPack, ensureSeed, compareVersions, sampleFingerprint, refreshUneditedSamples, manualFields } from '../src/data/seed.js';
import { buildExport, importBackup, validateBackup, previewImport } from '../src/data/backup.js';
import { setNow } from '../src/lib/clock.js';
import { addDays } from '../src/lib/dates.js';
import { CARE_ITEM_BOTH, careItemCovers } from '../src/lib/validate.js';

const TODAY = '2026-11-02';
let counter = 0;

/** Runs fn with a fresh database and a clock pinned to 10:00 on TODAY. */
async function withRepo(fn, { now = `${TODAY}T10:00:00` } = {}) {
  const name = `sdc-test-${Date.now()}-${++counter}`;
  const db = await openDatabase(name);
  const repo = createRepo(db);
  setNow(now);
  try {
    await fn(repo, db);
  } finally {
    setNow(null);
    db.close();
    await deleteDatabase(name);
  }
}

async function dogWithTask(repo, taskInput = {}) {
  const dog = await repo.saveDog({ name: 'Rex' });
  const task = await repo.createTask(dog.id, {
    title: 'Feed', category: 'feeding', startDate: TODAY, time: '07:00',
    recurrence: { frequency: 'daily', interval: 1 }, ...taskInput,
  });
  return { dog, task };
}

describe('repository: settings and dogs', () => {
  test('settings have defaults and persist updates', () => withRepo(async (repo) => {
    const s = await repo.getSettings();
    assert.equal(s.textSize, 'normal');
    assert.equal(s.showSampleContent, true);
    await repo.updateSettings({ textSize: 'large' });
    assert.equal((await repo.getSettings()).textSize, 'large');
  }));

  test('dogs validate, archive, and fall back to the first active dog', () => withRepo(async (repo) => {
    await assert.rejects(() => repo.saveDog({ name: '' }), /name/);
    const a = await repo.saveDog({ name: 'Rex' });
    setNow(`${TODAY}T10:00:05`);
    const b = await repo.saveDog({ name: 'Luna' });
    assert.equal((await repo.getActiveDog()).id, a.id);
    await repo.updateSettings({ activeDogId: b.id });
    assert.equal((await repo.getActiveDog()).id, b.id);
    await repo.archiveDog(b.id);
    assert.equal((await repo.getActiveDog()).id, a.id, 'archived dog no longer active');
    assert.equal((await repo.listDogs()).length, 1);
    assert.equal((await repo.listDogs({ includeArchived: true })).length, 2);
  }));

  test('deleting a dog permanently removes all of its records', () => withRepo(async (repo, db) => {
    const { dog, task } = await dogWithTask(repo);
    await repo.setStatus(task.id, TODAY, 'completed');
    await repo.reschedule(task.id, addDays(TODAY, 1), addDays(TODAY, 3), null);
    await applyContentPack(repo, await fetchSeedPack());
    await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good' });
    await repo.updateProgress(dog.id, 'sit', { state: 'learning' });
    await repo.deleteDogPermanently(dog.id);
    for (const store of ['dogs', 'careTasks', 'taskOverrides', 'taskCompletions', 'commandProgress', 'trainingSessions']) {
      assert.equal((await db.getAll(store)).length, 0, store);
    }
    assert.equal((await db.getAll('trainingCommands')).length, 64, 'shared commands stay');
  }));
});

describe('repository: care tasks', () => {
  test('creating a task validates input', () => withRepo(async (repo) => {
    const dog = await repo.saveDog({ name: 'Rex' });
    const err = await assert.rejects(() => repo.createTask(dog.id, { title: '', category: 'walk', startDate: TODAY }));
    assert.ok(err.errors.title);
    assert.equal((await repo.listTasks(dog.id)).length, 0, 'nothing saved');
  }));

  test('a recurring daily task completes for one day only and survives reopening', () => withRepo(async (repo, db) => {
    const { dog, task } = await dogWithTask(repo);
    await repo.setStatus(task.id, TODAY, 'completed', 'ate well');
    // Reopen the same database, like a page refresh.
    const db2 = await openDatabase(db.name);
    const repo2 = createRepo(db2);
    const occ = await repo2.getOccurrences(dog.id, TODAY, addDays(TODAY, 1));
    db2.close();
    assert.equal(occ.length, 2);
    assert.equal(occ[0].status, 'completed');
    assert.equal(occ[0].completion.note, 'ate well');
    assert.equal(occ[0].completion.titleSnapshot, 'Feed');
    assert.equal(occ[1].status, 'pending');
  }));

  test('undo removes the completion', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo);
    await repo.setStatus(task.id, TODAY, 'skipped');
    await repo.clearStatus(task.id, TODAY);
    const [occ] = await repo.getOccurrences(dog.id, TODAY, TODAY);
    assert.equal(occ.status, 'pending');
  }));

  test('cannot complete a day the task is not scheduled', () => withRepo(async (repo) => {
    const { task } = await dogWithTask(repo, { recurrence: null });
    await assert.rejects(() => repo.setStatus(task.id, addDays(TODAY, 1), 'completed'), /not scheduled/);
  }));

  test('overdue covers the last 7 days but not days before the task existed', () => withRepo(async (repo) => {
    setNow('2026-10-20T09:00:00');
    const { dog, task } = await dogWithTask(repo, { startDate: '2026-10-20' });
    setNow(`${TODAY}T10:00:00`);
    await repo.setStatus(task.id, '2026-11-01', 'completed');
    await repo.setStatus(task.id, '2026-10-31', 'skipped');
    const overdue = await repo.getOverdue(dog.id, TODAY);
    assert.deepEqual(overdue.map((o) => o.date), ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']);
    // A task created today with a start date in the past is not overdue.
    await repo.createTask(dog.id, { title: 'Brush', category: 'grooming', startDate: '2026-10-01', recurrence: { frequency: 'daily', interval: 1 } });
    assert.equal((await repo.getOverdue(dog.id, TODAY)).length, 5);
  }));

  test('rescheduling a repeating task moves only that day', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo);
    const tomorrow = addDays(TODAY, 1);
    await repo.reschedule(task.id, tomorrow, addDays(TODAY, 4), '09:30');
    const occ = await repo.getOccurrences(dog.id, TODAY, addDays(TODAY, 4));
    assert.deepEqual(occ.map((o) => `${o.date} ${o.time}`), [
      `${TODAY} 07:00`, `${addDays(TODAY, 2)} 07:00`, `${addDays(TODAY, 3)} 07:00`, `${addDays(TODAY, 4)} 07:00`, `${addDays(TODAY, 4)} 09:30`,
    ]);
    // Moving it back to its original date and time removes the override.
    await repo.reschedule(task.id, tomorrow, tomorrow, '07:00');
    assert.equal((await repo.getOccurrences(dog.id, tomorrow, tomorrow)).length, 1);
  }));

  test('rescheduling a one-off task moves the task, unless it is completed', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo, { title: 'Vet', category: 'appointment', recurrence: null, startDate: addDays(TODAY, 3), time: '10:00' });
    const res = await repo.reschedule(task.id, addDays(TODAY, 3), addDays(TODAY, 5), '14:30');
    assert.equal(res.originalDate, addDays(TODAY, 5));
    const occ = await repo.getOccurrences(dog.id, TODAY, addDays(TODAY, 10));
    assert.deepEqual(occ.map((o) => `${o.date} ${o.time}`), [`${addDays(TODAY, 5)} 14:30`]);
    await repo.setStatus(task.id, addDays(TODAY, 5), 'completed');
    await assert.rejects(() => repo.reschedule(task.id, addDays(TODAY, 5), addDays(TODAY, 6), null), /not done/);
  }));

  test('editing "this day only" changes one occurrence', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo);
    const d = addDays(TODAY, 2);
    await repo.editOccurrence(task.id, d, 'one', { title: 'Feed half portion', startDate: d, time: '08:00' });
    const occ = await repo.getOccurrences(dog.id, addDays(TODAY, 1), addDays(TODAY, 3));
    assert.deepEqual(occ.map((o) => o.title), ['Feed', 'Feed half portion', 'Feed']);
    assert.equal(occ[1].time, '08:00');
    assert.equal((await repo.getTask(task.id)).title, 'Feed', 'series unchanged');
  }));

  test('editing "this and future" splits the series and keeps history', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo);
    await repo.setStatus(task.id, TODAY, 'completed');
    const tomorrow = addDays(TODAY, 1);
    await repo.setStatus(task.id, addDays(TODAY, 2), 'completed'); // done in advance, should carry over
    const res = await repo.editOccurrence(task.id, tomorrow, 'future', { title: 'Breakfast', startDate: tomorrow });
    assert.ok(res.taskId !== task.id);
    const occ = await repo.getOccurrences(dog.id, TODAY, addDays(TODAY, 3));
    assert.deepEqual(occ.map((o) => `${o.date} ${o.title} ${o.status}`), [
      `${TODAY} Feed completed`, `${tomorrow} Breakfast pending`, `${addDays(TODAY, 2)} Breakfast completed`, `${addDays(TODAY, 3)} Breakfast pending`,
    ]);
    const history = await repo.getHistory(dog.id, TODAY, TODAY);
    assert.equal(history[0].title, 'Feed', 'history keeps the title it had');
    // Renaming the whole new series does not touch earlier history.
    await repo.editOccurrence(res.taskId, tomorrow, 'all', { title: 'Morning meal' });
    assert.equal((await repo.getHistory(dog.id, TODAY, TODAY))[0].title, 'Feed');
  }));

  test('delete scopes: one day, this and future, whole series', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo);
    await repo.setStatus(task.id, TODAY, 'completed');
    const range = async () => (await repo.getOccurrences(dog.id, TODAY, addDays(TODAY, 4))).map((o) => o.date);
    await repo.deleteOccurrence(task.id, addDays(TODAY, 1), 'one');
    assert.deepEqual(await range(), [TODAY, addDays(TODAY, 2), addDays(TODAY, 3), addDays(TODAY, 4)]);
    await repo.deleteOccurrence(task.id, addDays(TODAY, 3), 'future');
    assert.deepEqual(await range(), [TODAY, addDays(TODAY, 2)]);
    await repo.deleteOccurrence(task.id, TODAY, 'all');
    assert.deepEqual(await range(), []);
    const history = await repo.getHistory(dog.id, TODAY, TODAY);
    assert.equal(history.length, 1, 'completion stays in history');
    assert.equal(history[0].title, 'Feed');
  }));

  test('care statistics count finished days per category', () => withRepo(async (repo) => {
    setNow('2026-10-30T08:00:00');
    const { dog, task } = await dogWithTask(repo, { startDate: '2026-10-30' });
    setNow(`${TODAY}T10:00:00`);
    await repo.setStatus(task.id, '2026-10-30', 'completed');
    await repo.setStatus(task.id, '2026-10-31', 'skipped');
    const stats = await repo.careStats(dog.id, '2026-10-30', TODAY);
    // Oct 30, Oct 31, Nov 1 are finished days; today is still in progress.
    assert.deepEqual(stats.feeding, { total: 3, completed: 1, skipped: 1 });
  }));

  test('a monthly prevention task keeps its prevention item through every kind of edit', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo, {
      title: 'Heartworm prevention', category: 'medication', time: null, careItem: 'heartworm-prevention',
      recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: 2 },
    });
    assert.equal(task.careItem, 'heartworm-prevention');
    // Whole series, without sending the item again (as the edit form does).
    await repo.editOccurrence(task.id, TODAY, 'all', { title: 'Heartworm pill', category: 'medication', startDate: TODAY, recurrence: task.recurrence });
    assert.equal((await repo.getTask(task.id)).careItem, 'heartworm-prevention', 'kept on a whole-series edit');
    // One day only.
    await repo.editOccurrence(task.id, '2026-12-02', 'one', { title: 'Heartworm pill (with food)', startDate: '2026-12-02' });
    assert.equal((await repo.getTask(task.id)).careItem, 'heartworm-prevention', 'kept on a one-day edit');
    const occ = (await repo.getOccurrences(dog.id, '2026-12-02', '2026-12-02'))[0];
    assert.equal(occ.task.careItem, 'heartworm-prevention', 'days carry the item for Home');
    // This and future days: the new series carries it too.
    const res = await repo.editOccurrence(task.id, '2027-01-02', 'future', { title: 'Heartworm chew', category: 'medication', startDate: '2027-01-02', recurrence: task.recurrence });
    assert.ok(res.taskId !== task.id, 'a new series starts');
    assert.equal((await repo.getTask(res.taskId)).careItem, 'heartworm-prevention', 'kept on the new series');
    // A whole-series edit can clear it.
    await repo.editOccurrence(res.taskId, '2027-01-02', 'all', { title: 'Heartworm chew', category: 'medication', startDate: '2027-01-02', recurrence: task.recurrence, careItem: null });
    assert.equal((await repo.getTask(res.taskId)).careItem, null);
  }));
});

describe('repository: training', () => {
  test('sample content pack loads once and never duplicates', () => withRepo(async (repo, db) => {
    const first = await ensureSeed(repo);
    assert.equal(first.categoriesAdded, 9);
    assert.equal(first.commandsAdded, 64);
    assert.equal(first.skipped.length, 0);
    assert.equal(first.commandsRefreshed, 0, 'a fresh device has nothing to refresh');
    assert.equal(await ensureSeed(repo), null, 'same version is not reapplied');
    const again = await applyContentPack(repo, await fetchSeedPack());
    assert.equal(again.commandsAdded, 0);
    const cmds = await db.getAll('trainingCommands');
    assert.ok(cmds.every((c) => c.video.type === 'none'), 'no invented videos');
    const manual = cmds.filter((c) => c.manualPages);
    assert.equal(manual.length, 51, "the Handler Manual's commands");
    assert.ok(manual.every((c) => !c.isSample && c.source === 'blue-star'), "they are Blue Star's own, not samples");
    assert.ok(cmds.filter((c) => !c.manualPages).every((c) => c.isSample), 'the rest are labeled as samples');
  }));

  test('progress is only changed by the user, never by logging practice', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    await repo.updateProgress(dog.id, 'sit', { state: 'learning', notes: ' Holds 5 seconds ' });
    await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good', durationMinutes: '10', note: 'great' });
    await repo.logSession(dog.id, 'sit', { practicedOn: addDays(TODAY, -2), result: 'okay' });
    const p = await repo.getProgress(dog.id, 'sit');
    assert.equal(p.state, 'learning');
    assert.equal(p.notes, 'Holds 5 seconds');
    const sessions = await repo.listSessions(dog.id, { commandId: 'sit' });
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].practicedOn, TODAY, 'newest first');
    assert.equal((await repo.lastPracticedMap(dog.id)).get('sit'), TODAY);
    await assert.rejects(() => repo.updateProgress(dog.id, 'sit', { state: 'expert' }), /progress/);
    await assert.rejects(() => repo.logSession(dog.id, 'sit', { practicedOn: addDays(TODAY, 1), result: 'good' }), /future/);
  }));

  test('Needs improvement is saved like any level, and unknown levels are still refused', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    await repo.updateProgress(dog.id, 'sit', { state: 'mastered', notes: 'Solid', isFavorite: true });
    const saved = await repo.updateProgress(dog.id, 'sit', { state: 'needs_improvement' });
    assert.equal(saved.state, 'needs_improvement');
    assert.equal(saved.notes, 'Solid', 'notes are kept');
    assert.equal(saved.isFavorite, true, 'the favorite is kept');
    assert.equal((await repo.getProgress(dog.id, 'sit')).state, 'needs_improvement');
    assert.equal((await repo.progressMap(dog.id)).get('sit').state, 'needs_improvement');
    // Stored under the same field and record as every other level.
    const raw = (await db.getAll('commandProgress')).filter((p) => p.commandId === 'sit');
    assert.equal(raw.length, 1, 'one record per command');
    assert.equal(raw[0].state, 'needs_improvement');
    for (const bad of ['expert', 'Needs improvement', 'needs-improvement', '', null, 3]) {
      await assert.rejects(() => repo.updateProgress(dog.id, 'sit', { state: bad }), /progress level/, String(bad));
    }
    assert.equal((await repo.getProgress(dog.id, 'sit')).state, 'needs_improvement', 'a refused level changes nothing');
    // Logging practice never moves it, as with the other levels.
    await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good' });
    assert.equal((await repo.getProgress(dog.id, 'sit')).state, 'needs_improvement');
    await repo.updateProgress(dog.id, 'sit', { state: 'practicing' });
    assert.equal((await repo.getProgress(dog.id, 'sit')).state, 'practicing', 'and it can move back');
  }));

  test('the date next to a training note moves only when the note text changes', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    try {
      setNow(`${addDays(TODAY, -20)}T09:00:00`);
      const first = await repo.updateProgress(dog.id, 'heel', { state: 'learning', notes: 'Forges ahead on turns.' });
      assert.ok(first.notesUpdatedAt, 'writing a note dates it');
      const noteDate = first.notesUpdatedAt;
      setNow(`${addDays(TODAY, -2)}T09:00:00`);
      // A star, a level change and saving the same text again leave the note's date alone.
      await repo.updateProgress(dog.id, 'heel', { isFavorite: true });
      await repo.updateProgress(dog.id, 'heel', { state: 'needs_improvement' });
      const same = await repo.updateProgress(dog.id, 'heel', { notes: ' Forges ahead on turns. ' });
      assert.equal(same.notesUpdatedAt, noteDate);
      assert.ok(same.updatedAt > noteDate, 'the record itself still shows a change');
      assert.equal((await repo.progressMap(dog.id)).get('heel').notesUpdatedAt, noteDate, 'Progress shows the note\'s own date');
      // Editing the text dates it again.
      const edited = await repo.updateProgress(dog.id, 'heel', { notes: 'Better on left turns.' });
      assert.equal(edited.notesUpdatedAt, edited.updatedAt);
    } finally {
      setNow(null);
    }
  }));

  test('stored video files are saved, replaced, and deleted with the command', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    const sit = await repo.getCommand('sit');
    const file1 = new File([new Uint8Array([1, 2, 3])], 'sit.webm', { type: 'video/webm' });
    const saved = await repo.saveCommand({ ...sit, video: { type: 'file', pendingFile: file1 }, verified: true });
    assert.equal(saved.video.type, 'file');
    assert.equal(saved.isSample, false);
    const asset1 = await repo.getVideoAsset(saved.video.assetId);
    assert.equal(asset1.sizeBytes, 3);
    // Saving again without a new file keeps the same asset.
    const kept = await repo.saveCommand({ ...saved, video: saved.video });
    assert.equal(kept.video.assetId, saved.video.assetId);
    // Replacing with a link removes the stored file.
    await repo.saveCommand({ ...kept, video: { type: 'link', raw: 'https://youtu.be/dQw4w9WgXcQ' } });
    assert.equal(await repo.getVideoAsset(saved.video.assetId), undefined);
    // Non-video files are rejected.
    const err = await assert.rejects(() => repo.saveCommand({ ...kept, video: { type: 'file', pendingFile: new File(['x'], 'a.txt', { type: 'text/plain' }) } }));
    assert.ok(err.errors.video);
    // Deleting removes progress and sessions too.
    await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good' });
    await repo.updateProgress(dog.id, 'sit', { notes: 'x' });
    assert.deepEqual(await repo.commandDeletionCounts('sit'), { sessions: 1, notes: 1 });
    await repo.deleteCommand('sit');
    assert.equal(await repo.getCommand('sit'), undefined);
    assert.equal((await db.getAll('trainingSessions')).length, 0);
    assert.equal((await db.getAll('commandProgress')).length, 0);
  }));

  test('new commands can create a category; categories with commands cannot be deleted', () => withRepo(async (repo) => {
    const cmd = await repo.saveCommand({
      name: 'Light switch', categoryId: '__new__', newCategoryName: 'Household', summary: 'Turns on a light.',
      steps: 'Target the switch\nPush up', successCriteria: 'Light turns on', video: { type: 'none' }, verified: true,
    });
    const cats = await repo.listCategories();
    assert.equal(cats.length, 1);
    assert.equal(cmd.categoryId, cats[0].id);
    await assert.rejects(() => repo.deleteCategory(cats[0].id), /first/);
  }));
});

describe('backup', () => {
  test('export then import (replace) restores identical data, including video bytes', async () => {
    let exported;
    await withRepo(async (repo, db) => {
      await ensureSeed(repo);
      const { dog, task } = await dogWithTask(repo);
      await repo.setStatus(task.id, TODAY, 'completed', 'note');
      await repo.reschedule(task.id, addDays(TODAY, 1), addDays(TODAY, 2), null);
      await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good' });
      const sit = await repo.getCommand('sit');
      await repo.saveCommand({ ...sit, video: { type: 'file', pendingFile: new File([new Uint8Array([9, 8, 7, 6])], 'v.webm', { type: 'video/webm' }) } });
      exported = JSON.parse(JSON.stringify(await buildExport(db)));
      assert.ok(validateBackup(exported).ok);
      // Sign-in sessions and lockouts stay on the device they belong to.
      assert.equal(exported.stores.authState, undefined);
    });
    await withRepo(async (repo, db) => {
      const res = await importBackup(db, exported, 'replace');
      assert.ok(res.added > 0);
      for (const store of BACKUP_STORE_NAMES) {
        assert.equal((await db.getAll(store)).length, exported.stores[store].length, store);
      }
      const dog = await repo.getActiveDog();
      assert.equal(dog.name, 'Rex');
      const occ = await repo.getOccurrences(dog.id, TODAY, addDays(TODAY, 2));
      assert.deepEqual(occ.map((o) => `${o.date} ${o.status}`), [`${TODAY} completed`, `${addDays(TODAY, 2)} pending`, `${addDays(TODAY, 2)} pending`]);
      const sit = await repo.getCommand('sit');
      const asset = await repo.getVideoAsset(sit.video.assetId);
      assert.deepEqual([...new Uint8Array(await asset.blob.arrayBuffer())], [9, 8, 7, 6]);
    });
  });

  test('a Needs improvement level survives export and import, by replace and by merge', async () => {
    let exported;
    let dogId;
    await withRepo(async (repo, db) => {
      await ensureSeed(repo);
      const dog = await repo.saveDog({ name: 'Rex' });
      dogId = dog.id;
      await repo.updateProgress(dog.id, 'sit', { state: 'needs_improvement', notes: 'Breaks the sit when a cart goes by' });
      await repo.updateProgress(dog.id, 'down', { state: 'mastered' });
      exported = JSON.parse(JSON.stringify(await buildExport(db)));
      assert.ok(validateBackup(exported).ok, 'the backup with the new level is valid');
      const rec = exported.stores.commandProgress.find((p) => p.commandId === 'sit');
      assert.equal(rec.state, 'needs_improvement', 'written to the file under the usual field');
    });
    await withRepo(async (repo, db) => {
      const preview = await previewImport(db, exported, 'replace');
      assert.equal(preview.commandProgress.added, 2);
      await importBackup(db, exported, 'replace');
      const p = await repo.getProgress(dogId, 'sit');
      assert.equal(p.state, 'needs_improvement');
      assert.equal(p.notes, 'Breaks the sit when a cart goes by');
      assert.equal((await repo.getProgress(dogId, 'down')).state, 'mastered');
    });
    await withRepo(async (repo, db) => {
      // A device with an older copy of the same record takes the backup's level.
      await ensureSeed(repo);
      await importBackup(db, exported, 'replace');
      setNow(`${TODAY}T09:00:00`);
      await repo.updateProgress(dogId, 'sit', { state: 'learning' });
      await importBackup(db, exported, 'merge');
      assert.equal((await repo.getProgress(dogId, 'sit')).state, 'needs_improvement', 'the newer copy wins');
      const again = JSON.parse(JSON.stringify(await buildExport(db)));
      assert.equal(again.stores.commandProgress.find((x) => x.commandId === 'sit').state, 'needs_improvement', 'and a second export still has it');
    });
  });

  test('merge adds missing records and keeps the newer copy', async () => {
    let exported;
    let dogId;
    await withRepo(async (repo, db) => {
      const { dog } = await dogWithTask(repo);
      dogId = dog.id;
      exported = JSON.parse(JSON.stringify(await buildExport(db)));
    });
    await withRepo(async (repo, db) => {
      // Same dog id, edited later on this device.
      await importBackup(db, exported, 'replace');
      setNow(`${TODAY}T12:00:00`);
      await repo.saveDog({ id: dogId, name: 'Rex Jr' });
      await repo.saveDog({ name: 'Second dog' });
      const preview = await previewImport(db, exported, 'merge');
      assert.equal(preview.dogs.added, 0);
      assert.equal(preview.dogs.updated, 0, 'older copy does not win');
      await importBackup(db, exported, 'merge');
      const dogs = await repo.listDogs();
      assert.equal(dogs.length, 2);
      assert.equal(dogs.find((d) => d.id === dogId).name, 'Rex Jr');
    });
  });

  test("a backup's prevention items are kept, and unknown ones are cleared", () => withRepo(async (repo, db) => {
    const { dog } = await dogWithTask(repo);
    const data = JSON.parse(JSON.stringify(await buildExport(db)));
    const base = data.stores.careTasks[0];
    data.stores.careTasks.push(
      { ...base, id: 'hw', title: 'Heartworm prevention', careItem: 'heartworm-prevention' },
      { ...base, id: 'odd', title: 'Dewormer', careItem: 'dewormer' },
    );
    await importBackup(db, data, 'merge');
    assert.equal((await repo.getTask('hw')).careItem, 'heartworm-prevention');
    assert.equal((await repo.getTask('odd')).careItem, null);
    assert.equal(dog.name, 'Rex');
  }));

  test('invalid backups are rejected and change nothing', () => withRepo(async (repo, db) => {
    await repo.saveDog({ name: 'Rex' });
    assert.ok(!validateBackup({ hello: 'world' }).ok);
    assert.match(validateBackup({ app: 'service-dog-companion', schemaVersion: 99, stores: {} }).error, /newer version/);
    const broken = { app: 'service-dog-companion', schemaVersion: 1, stores: { careTasks: [{ id: 'x', title: 'T', dogId: 'd', startDate: 'bad' }] } };
    await assert.rejects(() => importBackup(db, broken, 'replace'), /invalid date/);
    assert.equal((await repo.listDogs()).length, 1, 'existing data untouched');
  }));

  test('videos too large for the backup are listed as omitted', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const sit = await repo.getCommand('sit');
    await repo.saveCommand({ ...sit, video: { type: 'file', pendingFile: new File([new Uint8Array(2048)], 'big.webm', { type: 'video/webm' }) } });
    const data = await buildExport(db, { maxEmbeddedBytes: 1024 });
    assert.equal(data.stores.videoAssets.length, 0);
    assert.equal(data.omittedVideoAssets.length, 1);
    assert.equal(data.omittedVideoAssets[0].fileName, 'big.webm');
  }));

  test('delete all data clears every store', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    await dogWithTask(repo);
    await repo.deleteAllData();
    for (const store of STORE_NAMES) assert.equal((await db.getAll(store)).length, 0, store);
  }));
});

// From the training-program release, combined with accounts: its extra
// sample commands, repetitions on practice logs, trainer sign-off (now by a
// teacher account), deleted samples staying deleted, and every record it
// saved staying on the device and in backups.

/** Opens a database as an older version of the app left it. */
function makeOldDatabase(name, version, stores, records = {}) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => {
      const old = req.result;
      for (const [s, indexes] of Object.entries(stores)) {
        const os = old.createObjectStore(s, { keyPath: 'id' });
        for (const ix of indexes) os.createIndex(ix, ix, { unique: false });
      }
      for (const [s, list] of Object.entries(records)) for (const rec of list) req.transaction.objectStore(s).put(rec);
    };
    req.onsuccess = () => { req.result.close(); resolve(undefined); };
    req.onerror = () => reject(req.error);
  });
}
const V1_STORES = {
  dogs: [], careTasks: ['dogId'], taskOverrides: ['taskId'], taskCompletions: ['taskId', 'dogId'], trainingCategories: [],
  trainingCommands: ['categoryId'], videoAssets: [], commandProgress: ['dogId', 'commandId'], trainingSessions: ['dogId', 'commandId'], settings: [],
};

describe('training program', () => {
  test('the sample pack adds the training program commands, and no behavior list', () => withRepo(async (repo, db) => {
    const pack = await fetchSeedPack();
    assert.equal(pack.behaviors, undefined, 'the made-up behavior list is not in the pack');
    await applyContentPack(repo, pack);
    for (const id of ['wait', 'watch-me', 'block', 'retrieve-named', 'lights', 'alert-sound', 'dpt', 'load-car']) {
      assert.ok(await repo.getCommand(id), `standard task ${id}`);
    }
    assert.equal((await db.getAll('behaviors')).length, 0);
  }));

  test('the sample commands use the handler manual\'s cues and rules', async () => {
    const pack = await fetchSeedPack();
    const by = new Map(pack.commands.map((/** @type {any} */ c) => [c.id, c]));
    const all = (/** @type {string} */ id) => JSON.stringify(by.get(id));
    assert.equal(by.get('block').name, 'Stand', 'Blue Star calls it Stand');
    assert.ok(all('block').includes('\\"Stand\\"') && !all('block').includes('\\"Block\\"'));
    assert.ok(/sitting and facing you/.test(all('block')), "the manual's positioning");
    assert.ok(by.get('cover').name.startsWith('Near'), 'Blue Star calls it Near');
    assert.ok(all('cover').includes('\\"Near\\"') && /comes up from behind/.test(all('cover')), 'with its alert');
    assert.equal(by.get('find-exit').name, 'Find an Exit');
    assert.ok(all('find-exit').includes('\\"Find Exit\\"') && /exit sign/.test(all('find-exit')) && /nearest exit/.test(all('find-exit')));
    assert.ok(!/came in by|Find the door/.test(all('find-exit')), 'no longer rewards the way in');
    const brace = by.get('brace');
    assert.ok(/shoulders only, never on a harness handle/.test(brace.summary));
    assert.ok(!/brace handle|rigid handle/.test(all('brace')));
    for (const rule of ['25" at the shoulder', 'large breed', '1/3 of your body weight', '2 years old']) assert.ok(brace.safetyNote.includes(rule), rule);
    for (const id of ['open-door', 'tug-open']) assert.ok(/Only teach this when Blue Star's trainers advise it/.test(by.get(id).safetyNote), id);
    assert.ok(all('sit').includes('\\"okay\\"') && !all('sit').includes('Free'), 'release word okay');
    assert.ok(/dog's name before the cue/.test(all('sit')));
    assert.ok(all('take-hold').includes('\\"Hold\\"'));
    assert.ok(all('visit').includes('\\"Chin\\"') && !all('visit').includes('\\"Visit\\"'));
    assert.ok(!all('dpt').includes('Press'));
    assert.ok(/right side/.test(all('heel')) && /tap the side of your leg/.test(all('heel')) && !/Choose a side/.test(all('heel')));
    assert.ok(/command tone/.test(all('come')) && all('come').includes('\\"Yes\\"') && !/\\"Come\\" in a happy voice/.test(all('come')));
    assert.ok(!/veterinar/i.test(JSON.stringify(pack.commands)), 'health worries go to Blue Star staff, not a vet');
    assert.ok(/report it to Blue Star staff/.test(all('brace')) && /Blue Star trainer/.test(by.get('lights').safetyNote));
  });

  test('a version 1 database upgrades, keeps its data, and gets every store', async () => {
    const name = `sdc-test-upgrade-${Date.now()}`;
    await makeOldDatabase(name, 1, V1_STORES, { dogs: [{ id: 'd1', name: 'Old Rex', createdAt: '2026-01-01T00:00:00Z', archivedAt: null }] });
    const db = await openDatabase(name);
    try {
      for (const s of STORE_NAMES) assert.ok(db.idb.objectStoreNames.contains(s), s);
      assert.equal(db.idb.version, 3);
      assert.equal((await createRepo(db).listDogs())[0].name, 'Old Rex');
    } finally {
      db.close();
      await deleteDatabase(name);
    }
  });

  test("a device on the training-program release upgrades and keeps that release's records", async () => {
    const name = `sdc-test-upgrade-tp-${Date.now()}`;
    await makeOldDatabase(name, 2, { ...V1_STORES, people: [], behaviors: [], behaviorChecks: ['dogId'] }, {
      dogs: [{ id: 'd1', name: 'Rex', handlerId: 'p1', trainerId: 'p2', createdAt: '2026-01-01T00:00:00Z', archivedAt: null }],
      people: [{ id: 'p1', name: 'Sam', role: 'handler', archivedAt: null }, { id: 'p2', name: 'Ms. Lee', role: 'trainer', archivedAt: null }],
      behaviors: [{ id: 'loose-leash', name: 'Walks on a loose leash', sortOrder: 1 }],
      behaviorChecks: [{ id: 'd1|loose-leash|2026-11-01', dogId: 'd1', behaviorId: 'loose-leash', date: '2026-11-01', personId: 'p1' }],
      commandProgress: [{ id: 'd1|sit', dogId: 'd1', commandId: 'sit', state: 'practicing', homework: { repsPerDay: 10, minutesPerDay: null }, signOff: { trainerId: 'p2', trainerName: 'Ms. Lee', signedOn: '2026-11-01' } }],
      trainingSessions: [{ id: 's1', dogId: 'd1', commandId: 'sit', practicedOn: '2026-11-01', result: 'good', reps: 8, handlerId: 'p1', handlerNameSnapshot: 'Sam', loggedAt: '2026-11-01T10:00:00Z', commandNameSnapshot: 'Sit' }],
    });
    const db = await openDatabase(name);
    try {
      for (const s of STORE_NAMES) assert.ok(db.idb.objectStoreNames.contains(s), s);
      assert.equal((await db.getAll('people')).length, 2, 'handlers and trainers are kept');
      assert.equal((await db.getAll('behaviors')).length, 1);
      assert.equal((await db.getAll('behaviorChecks')).length, 1);
      const repo = createRepo(db);
      const p = await repo.getProgress('d1', 'sit');
      assert.equal(p.signOff.trainerName, 'Ms. Lee', 'its sign-offs still read right');
      assert.equal(p.homework.repsPerDay, 10);
      // Saving the dog keeps its handler and trainer.
      const dog = await repo.saveDog({ id: 'd1', name: 'Rex B.' });
      assert.equal(dog.handlerId, 'p1');
      assert.equal(dog.trainerId, 'p2');
      const history = await repo.getHistory('d1', '2026-11-01', '2026-11-01');
      assert.ok(history.some((x) => x.reps === 8 && x.handlerName === 'Sam'), 'its practice log still names the handler');
    } finally {
      db.close();
      await deleteDatabase(name);
    }
  });

  test('a device on the accounts release upgrades and keeps its accounts and homework', async () => {
    const name = `sdc-test-upgrade-acc-${Date.now()}`;
    await makeOldDatabase(name, 2, {
      ...V1_STORES, users: ['username'], authState: [], taskFeedback: ['taskId', 'dogId', 'studentId'], standardTasks: [], manualSections: [], homework: ['dogId', 'studentId'],
    }, {
      users: [{ id: 'u1', username: 'teacher1', name: 'Teacher', role: 'teacher', pinHash: 'x', pinSalt: 'y', active: true }],
      homework: [{ id: 'h1', dogId: 'd1', studentId: 'u2', weekStart: '2026-11-02', rows: [] }],
    });
    const db = await openDatabase(name);
    try {
      for (const s of STORE_NAMES) assert.ok(db.idb.objectStoreNames.contains(s), s);
      assert.equal((await db.getAll('users')).length, 1);
      assert.equal((await db.getAll('homework')).length, 1);
    } finally {
      db.close();
      await deleteDatabase(name);
    }
  });

  test('practice records repetitions and who logged it', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    const s = await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good', reps: '8', handlerId: 'p1' }, { loggedBy: 'u1' });
    assert.equal(s.reps, 8);
    assert.equal(s.loggedBy, 'u1');
    assert.equal(s.handlerId, undefined, 'who practiced is the signed-in account, not a picked name');
    const none = await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good' });
    assert.equal(none.reps, null);
    const history = await repo.getHistory(dog.id, TODAY, TODAY);
    assert.ok(history.some((x) => x.reps === 8 && x.loggedBy === 'u1'));
  }));

  test('history says who marked each care day, so Progress can show one student', () => withRepo(async (repo) => {
    const { dog, task } = await dogWithTask(repo, { startDate: addDays(TODAY, -1) });
    await repo.setStatus(task.id, addDays(TODAY, -1), 'completed', '', { completedBy: 'u1' });
    await repo.setStatus(task.id, TODAY, 'skipped');
    const care = (await repo.getHistory(dog.id, addDays(TODAY, -1), TODAY)).filter((x) => x.kind === 'care');
    assert.deepEqual(care.map((x) => [x.date, x.completedBy]), [[TODAY, null], [addDays(TODAY, -1), 'u1']], 'a mark with no account says null');
  }));

  test('a sign-off records the teacher and never changes progress', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    await repo.updateProgress(dog.id, 'sit', { state: 'practicing' });
    const p = await repo.signOff(dog.id, 'sit', { id: 'u1', name: 'Ms. Lee' });
    assert.deepEqual(p.signOff, { trainerId: 'u1', trainerName: 'Ms. Lee', signedOn: TODAY });
    assert.equal(p.state, 'practicing', 'sign-off does not move the progress level');
    await assert.rejects(() => repo.signOff(dog.id, 'sit', /** @type {any} */ ({ id: 'u1' })), /teacher/);
    await assert.rejects(() => repo.signOff(dog.id, 'no-such-command', { id: 'u1', name: 'Ms. Lee' }), /no longer exists/);
    assert.equal((await repo.signOff(dog.id, 'sit', null)).signOff, null);
    assert.equal((await repo.getProgress(dog.id, 'sit')).state, 'practicing');
  }));

  test("deleting a dog removes its old behavior checks; the list itself stays", () => withRepo(async (repo, db) => {
    const dog = await repo.saveDog({ name: 'Rex' });
    const other = await repo.saveDog({ name: 'Max' });
    await db.put('behaviors', { id: 'loose-leash', name: 'Walks on a loose leash' });
    await db.put('behaviorChecks', { id: `${dog.id}|loose-leash|${TODAY}`, dogId: dog.id, behaviorId: 'loose-leash', date: TODAY });
    await db.put('behaviorChecks', { id: `${other.id}|loose-leash|${TODAY}`, dogId: other.id, behaviorId: 'loose-leash', date: TODAY });
    await repo.deleteDogPermanently(dog.id);
    const left = await db.getAll('behaviorChecks');
    assert.equal(left.length, 1);
    assert.equal(left[0].dogId, other.id, "another dog's checks stay");
    assert.equal((await db.getAll('behaviors')).length, 1);
  }));

  test('training program records survive export and import, and older backups still import', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    await db.put('people', { id: 'p1', name: 'Sam', role: 'handler', archivedAt: null });
    await db.put('behaviors', { id: 'loose-leash', name: 'Walks on a loose leash' });
    await db.put('behaviorChecks', { id: `${dog.id}|loose-leash|${TODAY}`, dogId: dog.id, behaviorId: 'loose-leash', date: TODAY, personId: 'p1', updatedAt: `${TODAY}T10:00:00` });
    await repo.signOff(dog.id, 'sit', { id: 'u1', name: 'Ms. Lee' });
    const data = await buildExport(db);
    assert.equal(data.schemaVersion, 3);
    await repo.deleteAllData();
    await importBackup(db, JSON.parse(JSON.stringify(data)), 'replace');
    assert.equal((await db.getAll('people'))[0].name, 'Sam');
    assert.equal((await db.getAll('behaviorChecks'))[0].personId, 'p1');
    assert.equal((await repo.getProgress(dog.id, 'sit')).signOff.trainerName, 'Ms. Lee');

    // A backup from the training-program release (version 2, no accounts).
    const tp = JSON.parse(JSON.stringify(data));
    tp.schemaVersion = 2;
    for (const s of ['users', 'taskFeedback', 'standardTasks', 'manualSections', 'homework']) delete tp.stores[s];
    assert.ok(validateBackup(tp).ok, 'a training-program backup is accepted');
    await importBackup(db, tp, 'replace');
    assert.equal((await db.getAll('people')).length, 1);

    const v1 = JSON.parse(JSON.stringify(data));
    v1.schemaVersion = 1;
    for (const s of ['people', 'behaviors', 'behaviorChecks', 'users', 'taskFeedback', 'standardTasks', 'manualSections', 'homework']) delete v1.stores[s];
    assert.ok(validateBackup(v1).ok, 'a backup from before both updates is accepted');
    const preview = await previewImport(db, v1, 'replace');
    assert.ok(!preview.people.kept && !preview.behaviorChecks.kept, 'only accounts are ever kept');
    await importBackup(db, v1, 'replace');
    assert.equal((await repo.listDogs())[0].name, 'Rex');
    // Replace means everything, as its dialog says: the file has none, so none are left.
    assert.equal((await db.getAll('people')).length, 0);
    assert.equal((await db.getAll('behaviors')).length, 0);
    assert.equal((await db.getAll('behaviorChecks')).length, 0);
    // Merge leaves them alone.
    await importBackup(db, JSON.parse(JSON.stringify(data)), 'replace');
    await importBackup(db, v1, 'merge');
    assert.equal((await db.getAll('people')).length, 1);
    assert.equal((await db.getAll('behaviorChecks')).length, 1);
  }));

  test("the training program's medication presets count as monthly prevention", () => withRepo(async (repo, db) => {
    const dog = await repo.saveDog({ name: 'Rex' });
    const monthly = { frequency: 'monthly', interval: 1, dayOfMonth: 1, endDate: null };
    const base = { dogId: dog.id, category: 'medication', startDate: '2026-11-01', time: null, recurrence: monthly, archivedAt: null };
    // What the training-program release saved: no careItem field at all.
    await db.put('careTasks', { ...base, id: 't-hw', title: 'Heartworm prevention' });
    await db.put('careTasks', { ...base, id: 't-ft', title: 'Flea and tick prevention' });
    await db.put('careTasks', { ...base, id: 't-both', title: 'Flea, tick, and heartworm prevention', archivedAt: '2026-11-20T00:00:00' });
    await db.put('careTasks', { ...base, id: 't-other', title: 'Heartworm prevention', category: 'vet' });
    await db.put('careTasks', { ...base, id: 't-weekly', title: 'Flea and tick prevention', recurrence: { frequency: 'weekly', interval: 1, daysOfWeek: [1], endDate: null } });
    await db.put('careTasks', { ...base, id: 't-unlinked', title: 'Heartworm prevention', careItem: null });
    await db.put('careTasks', { ...base, id: 't-quarterly', title: 'Heartworm prevention', recurrence: { ...monthly, interval: 3 } });
    await db.put('careTasks', { ...base, id: 't-typed', title: '  heartworm PREVENTION ' });
    assert.equal(await repo.linkTrainingProgramPresets(), 4);
    const by = new Map((await db.getAll('careTasks')).map((t) => [t.id, t]));
    assert.equal(by.get('t-hw').careItem, 'heartworm-prevention');
    assert.equal(by.get('t-ft').careItem, 'flea-tick-prevention');
    assert.equal(by.get('t-both').careItem, CARE_ITEM_BOTH.id, 'the all-in-one preset counts for both, archived or not');
    assert.ok(!('careItem' in by.get('t-other')), 'not medication: left alone');
    assert.ok(!('careItem' in by.get('t-weekly')), 'not monthly: left alone');
    assert.equal(by.get('t-unlinked').careItem, null, 'a task already marked Nothing stays that way');
    assert.ok(!('careItem' in by.get('t-quarterly')), 'not every month: left alone');
    assert.equal(by.get('t-typed').careItem, 'heartworm-prevention', 'capitals and outer spaces do not matter');
    assert.equal(await repo.linkTrainingProgramPresets(), 0, 'running it again changes nothing');
    assert.ok(careItemCovers(CARE_ITEM_BOTH.id, 'heartworm-prevention') && careItemCovers(CARE_ITEM_BOTH.id, 'flea-tick-prevention'));
    assert.ok(!careItemCovers('heartworm-prevention', 'flea-tick-prevention'));
    assert.ok(!careItemCovers(CARE_ITEM_BOTH.id, CARE_ITEM_BOTH.id), 'Home has no separate all-in-one row');

    // A restore links them straight away, Merge as well as Replace.
    for (const mode of ['merge', 'replace']) {
      const data = await buildExport(db);
      data.stores.careTasks = data.stores.careTasks.map((x) => {
        if (x.id !== 't-hw') return x;
        const { careItem, ...old } = x;
        return { ...old, updatedAt: '2099-01-01T00:00:00' };
      });
      await importBackup(db, data, mode);
      assert.equal((await db.get('careTasks', 't-hw')).careItem, 'heartworm-prevention', mode);
    }
  }));
});

/** Sample text as pack 2026.11.2 shipped it, before the handler-manual corrections. */
const OLD_SAMPLE_TEXT = {
  brace: {
    name: 'Brace',
    summary: 'The dog stands still and steady so a handler can use a rigid handle for balance.',
    steps: ["Get your veterinarian's approval of the dog's size, age, and joints before starting.", 'Teach a solid, square stand-stay.', 'Introduce the brace handle and reward calm acceptance.', 'Apply gentle downward pressure and reward stillness.', "Increase pressure very gradually under your trainer's guidance."],
    successCriteria: ['Holds a square stand under light pressure for 10 seconds.', 'Does not shift or step.', 'Shows no signs of discomfort.'],
    troubleshooting: [{ problem: 'The dog shifts its weight or steps away.', fix: 'Reduce pressure and reward stillness at the earlier level.' }, { problem: 'The dog seems uncomfortable.', fix: 'Stop and consult your veterinarian and trainer before continuing.' }],
    safetyNote: 'Mobility work can injure a dog if done incorrectly. Only train this with a qualified professional and veterinary clearance.',
    video: { type: 'none' },
  },
  block: {
    name: 'Block',
    summary: 'The dog stands across the front of the handler to create space from other people.',
    steps: ['Start with the dog at heel.', 'Lure it to stand sideways directly in front of your legs.', 'Mark and reward while it is in position.', 'Add the cue "Block" and build up a few seconds of holding.', 'Practice with a helper slowly walking near.'],
    successCriteria: ['Moves into a sideways stand in front of the handler on one cue.', 'Holds the position for 10 seconds.', 'Stays calm and does not bark at or touch the helper.'],
    troubleshooting: [{ problem: 'The dog faces you instead of standing sideways.', fix: 'Use a lure that moves across in front of your legs.' }, { problem: 'The dog reacts to the helper.', fix: 'Ask the helper to stay farther away and come closer only as the dog stays calm.' }],
    safetyNote: 'Blocking is about space, not protection. It must never be taught as guarding or aggression.',
    video: { type: 'none' },
  },
};

describe('training program: review fixes', () => {
  test('a deleted sample stays deleted when a new sample pack arrives, until restored', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    await repo.deleteCommand('sit');
    const cat = (await repo.listCommands()).find((c) => c.id === 'dpt').categoryId;
    for (const c of (await repo.listCommands()).filter((x) => x.categoryId === cat)) await repo.deleteCommand(c.id);
    await repo.deleteCategory(cat);
    const mine = await repo.saveCommand({ name: 'My own cue', summary: 'A cue of my own.', steps: 'Say it.', successCriteria: 'Dog responds.', categoryId: (await repo.listCategories())[0].id });
    await repo.deleteCommand(mine.id);
    assert.ok((await repo.getSettings()).deletedSampleIds.includes('sit'));
    assert.ok(!(await repo.getSettings()).deletedSampleIds.includes(mine.id), 'only samples are tracked');

    await repo.updateSettings({ seedVersionApplied: 'older-pack' });
    await ensureSeed(repo);
    assert.ok(!(await repo.getCommand('sit')), 'not brought back by a pack update');
    assert.ok(!(await repo.getCommand('dpt')));
    assert.ok(!(await repo.listCategories()).some((c) => c.id === cat));

    const res = await applyContentPack(repo, await fetchSeedPack(), { markSample: true });
    assert.ok(res.commandsAdded >= 2, 'Restore sample commands still brings them back');
    assert.ok(await repo.getCommand('sit'));
  }));

  test('samples deleted before deleted samples were tracked stay deleted', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const pack = await fetchSeedPack();
    // A device on the version before this one: it never had the newer samples,
    // and deleting a sample did not record it.
    const newer = pack.commands.filter((c) => c.since).map((c) => c.id);
    assert.ok(newer.includes('wait') && newer.length === 16 + 32, 'the newer samples are marked');
    for (const id of newer) await db.delete('trainingCommands', id);
    await db.delete('trainingCategories', 'calming-medical');
    await db.delete('trainingCommands', 'sit');
    await repo.updateSettings({ seedVersionApplied: '2026.11.1', deletedSampleIds: [] });
    await ensureSeed(repo);
    assert.ok(!(await repo.getCommand('sit')), 'the sample deleted on that version stays deleted');
    assert.ok(await repo.getCommand('wait'), 'the newer samples arrive');
    assert.ok(await repo.getCommand('dpt'));
    assert.ok((await repo.listCategories()).some((c) => c.id === 'calming-medical'));
    assert.deepEqual((await repo.getSettings()).deletedSampleIds, ['sit'], 'and is now tracked');
    assert.equal((await repo.getSettings()).seedVersionApplied, pack.version);
    // A fresh device gets everything.
    await repo.deleteAllData();
    await ensureSeed(repo);
    assert.equal((await repo.listCommands()).length, 64);
    assert.ok(compareVersions('2026.11.1', '2026.11.2') < 0 && compareVersions('2026.11.10', '2026.11.2') > 0);
    assert.equal(compareVersions('2026.11.2', '2026.11.2'), 0);
    assert.equal(compareVersions('older-pack', '2026.11.2'), null);
  }));

  test('an unedited sample with the old text gets the corrected text when the pack updates', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const pack = await fetchSeedPack();
    // A device that loaded the earlier pack still holds the old text.
    for (const [id, old] of Object.entries(OLD_SAMPLE_TEXT)) {
      const cur = await db.get('trainingCommands', id);
      await db.put('trainingCommands', { ...cur, ...old, sortOrder: 42, updatedAt: cur.createdAt });
      assert.ok(pack.commands.find((/** @type {any} */ c) => c.id === id).replaces.includes(sampleFingerprint(old)), `${id}: the pack knows its old text`);
    }
    const before = await db.get('trainingCommands', 'brace');
    await repo.updateSettings({ seedVersionApplied: '2026.11.2' });
    const res = await ensureSeed(repo);
    assert.equal(res.commandsRefreshed, 2);
    assert.equal(res.commandsAdded, 0, 'nothing is added');
    const brace = await db.get('trainingCommands', 'brace');
    const shipped = pack.commands.find((/** @type {any} */ c) => c.id === 'brace');
    for (const k of ['name', 'summary', 'steps', 'successCriteria', 'troubleshooting', 'safetyNote']) assert.deepEqual(brace[k], shipped[k], k);
    assert.deepEqual(brace.video, { type: 'none' });
    for (const k of ['id', 'categoryId', 'sortOrder', 'isSample', 'createdAt']) assert.deepEqual(brace[k], before[k], `${k} is kept`);
    assert.equal(brace.updatedAt, brace.createdAt, 'still counts as unedited');
    assert.equal((await db.get('trainingCommands', 'block')).name, 'Stand');
    assert.equal((await repo.listCommands()).length, 64);
  }));

  test('the sample refresh never touches edited samples or teachers\' own commands', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const cur = await db.get('trainingCommands', 'brace');
    const block = await db.get('trainingCommands', 'block');
    // Old text, but saved since it was added.
    await db.put('trainingCommands', { ...cur, ...OLD_SAMPLE_TEXT.brace, updatedAt: '2026-11-02T11:00:00' });
    // Unedited timestamps, but the text was changed (a save within the same second).
    await db.put('trainingCommands', { ...block, ...OLD_SAMPLE_TEXT.block, summary: 'Our own words.', updatedAt: block.createdAt });
    // A teacher's own command, and a sample a teacher marked as checked, both with the old text.
    const mine = await repo.saveCommand({ ...OLD_SAMPLE_TEXT.brace, categoryId: cur.categoryId });
    const lights = await db.get('trainingCommands', 'lights');
    await db.put('trainingCommands', { ...lights, isSample: false, safetyNote: 'Make sure the dog can reach the switch without jumping hard on its back legs. Ask your veterinarian if unsure.', updatedAt: lights.createdAt });
    const snapshot = JSON.stringify(await db.getAll('trainingCommands'));
    await repo.updateSettings({ seedVersionApplied: '2026.11.2' });
    const res = await ensureSeed(repo);
    assert.equal(res.commandsRefreshed, 0);
    assert.equal(JSON.stringify(await db.getAll('trainingCommands')), snapshot, 'every command is exactly as it was');
    assert.equal((await repo.getCommand(mine.id)).name, 'Brace');
  }));

  test('a deleted sample stays deleted through the sample refresh, and the refresh runs once', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const cur = await db.get('trainingCommands', 'brace');
    await db.put('trainingCommands', { ...cur, ...OLD_SAMPLE_TEXT.brace, updatedAt: cur.createdAt });
    await repo.deleteCommand('block');
    await repo.updateSettings({ seedVersionApplied: '2026.11.2' });
    assert.equal((await ensureSeed(repo)).commandsRefreshed, 1);
    assert.ok(!(await repo.getCommand('block')), 'not brought back');
    const after = JSON.stringify(await db.getAll('trainingCommands'));
    // Running it again changes nothing, with or without a version change.
    const pack = await fetchSeedPack();
    assert.equal(await refreshUneditedSamples(repo, pack), 0);
    await repo.updateSettings({ seedVersionApplied: '2026.11.2' });
    assert.equal((await ensureSeed(repo)).commandsRefreshed, 0);
    assert.equal(JSON.stringify(await db.getAll('trainingCommands')), after);
    assert.ok(!(await repo.getCommand('block')));
    // The pack never lists its own current text as old text.
    for (const c of pack.commands.filter((/** @type {any} */ x) => x.replaces)) {
      assert.ok(c.replaces.every((/** @type {string} */ f) => /^[0-9a-f]{14}$/.test(f)), c.id);
      assert.ok(!c.replaces.includes(sampleFingerprint(c)), c.id);
    }
  }));

  test('backups need names on people and behaviors', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const data = await buildExport(db);
    for (const store of ['people', 'behaviors']) {
      const bad = JSON.parse(JSON.stringify(data));
      bad.stores[store] = [{ id: 'x1' }];
      const v = validateBackup(bad);
      assert.equal(v.ok, false, store);
      assert.ok(/name/.test(v.error), store);
    }
    assert.equal(validateBackup(JSON.parse(JSON.stringify(data))).ok, true);
  }));

  test('a fresh device still takes a backup\'s settings with the deleted-samples list in place', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    await repo.updateSettings({ theme: 'dark' });
    const data = JSON.parse(JSON.stringify(await buildExport(db)));
    await repo.deleteAllData();
    await ensureSeed(repo);
    assert.deepEqual((await repo.getSettings()).deletedSampleIds, []);
    await importBackup(db, data, 'merge');
    assert.equal((await repo.getSettings()).theme, 'dark');
  }));
});

// Sit as the 2026.11.3 pack shipped it, before the Handler Manual's text.
const SIT_2026_11_3 = {
  name: 'Sit',
  summary: 'The dog lowers its hindquarters to the ground on one cue and stays seated until released.',
  steps: [
    "Hold a small treat at the dog's nose while it is standing.",
    'Slowly move the treat up and slightly back over its head so its rear lowers.',
    'The moment its rear touches the ground, mark with "Yes" and give the treat.',
    'Repeat until the dog sits easily, then say the dog\'s name and "Sit" in your command tone, just before the hand motion. Always say the dog\'s name before the cue.',
    'Gradually make the hand motion smaller until the word alone works.',
    'Use the release word "okay" so the dog learns when the sit is over.',
  ],
  successCriteria: ['Sits within 2 seconds of a single verbal cue.', 'Holds the sit until released in at least 4 of 5 tries.', 'Works in three different rooms or places.'],
  troubleshooting: [
    { problem: 'The dog jumps up for the treat.', fix: 'Hold the treat lower, closer to the nose, and move it more slowly.' },
    { problem: 'The dog backs up instead of sitting.', fix: "Practice with the dog's rear near a wall or in a corner." },
  ],
  safetyNote: '',
  video: { type: 'none' },
};

describe("Library: the Handler Manual's training commands", () => {
  test('the pack has the manual\'s commands from page 67 on, each valid, with its pages', async () => {
    const pack = await fetchSeedPack();
    const ids = pack.commands.map((/** @type {any} */ c) => c.id);
    assert.equal(new Set(ids).size, ids.length, 'every id is used once');
    const manual = pack.commands.filter((/** @type {any} */ c) => c.manualPages);
    assert.equal(manual.length, 51);
    for (const id of ['name-recall', 'luring', 'sit', 'down', 'push-ups', 'stay', 'step-over', 'place', 'come', 'heel', 'turns', 'take-it', 'leave-it', 'settle', 'enough', 'lets-play', 'under', 'touch', 'back-up', 'take-hold', 'fetch', 'pull',
      'cover', 'find-exit', 'excuse-to-leave', 'retrieve-dropped', 'hugs', 'kisses', 'post', 'back-up-stairs', 'close-door', 'open-door', 'lights', 'brace', 'dpt', 'visit', 'alert-scent', 'alert-visual', 'pull-chair', 'block', 'stay-close']) {
      assert.ok(manual.some((/** @type {any} */ c) => c.id === id), id);
    }
    for (let n = 1; n <= 10; n++) assert.ok(manual.some((/** @type {any} */ c) => c.id === `cgc-${n}` && c.categoryId === 'cgc' && c.name.startsWith(`CGC ${n}:`)), `Canine Good Citizen item ${n}`);
    assert.ok(pack.categories.some((/** @type {any} */ c) => c.id === 'cgc' && c.since === '2026.12.1'), 'added with the 2026.12.1 pack');
    for (const c of manual) {
      assert.match(c.manualPages, /^\d{2,3}(-\d{2,3})?$/, `${c.id}: pages`);
      const [from, to = from] = c.manualPages.split('-').map(Number);
      assert.ok(from >= 67 && to <= 117 && from <= to, `${c.id}: pages ${c.manualPages} are in the commands part of the manual`);
      assert.deepEqual(manualFields(c), { manualPages: c.manualPages, source: 'blue-star' });
      assert.ok(!/Sarge|Cadet/.test(JSON.stringify(c)), `${c.id}: says "the dog", not the manual's example name`);
      assert.ok(!c.since || c.since === '2026.12.1' || c.replaces, `${c.id}: new with the manual's commands, or replaces the text it had`);
    }
    // Nothing private: no phone numbers or e-mail addresses anywhere in the pack.
    const all = JSON.stringify(pack);
    assert.ok(!/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/.test(all), 'no phone numbers');
    assert.ok(!/@[a-z0-9-]+\./i.test(all), 'no e-mail addresses');
    assert.equal(manualFields({ manualPages: 'x' }), null);
    assert.equal(manualFields({}), null);
    assert.deepEqual(manualFields({ manualPages: '<b>71</b>-72' }), { manualPages: '71-72', source: 'blue-star' }, 'only digits and a dash are kept');
  });

  test('a device with the earlier, unedited Sit gets the manual\'s text and keeps its progress', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const fresh = await db.get('trainingCommands', 'sit');
    // A device on the 2026.11.3 pack: Sit is a sample with the old text.
    const { manualPages, source, ...rest } = fresh;
    await db.put('trainingCommands', { ...rest, ...SIT_2026_11_3, isSample: true, sortOrder: 7, updatedAt: fresh.createdAt });
    const dog = await repo.saveDog({ name: 'Rex' });
    await repo.updateProgress(dog.id, 'sit', { state: 'learning', notes: 'Holds 5 seconds' });
    await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good' });
    // And it never had the commands this pack adds.
    const pack = await fetchSeedPack();
    for (const c of pack.commands.filter((/** @type {any} */ x) => x.since === '2026.12.1')) await db.delete('trainingCommands', c.id);
    await db.delete('trainingCategories', 'cgc');
    await repo.updateSettings({ seedVersionApplied: '2026.11.3' });

    const res = await ensureSeed(repo);
    assert.ok(res.commandsRefreshed >= 1);
    assert.equal(res.commandsAdded, 32, 'the new commands arrive');
    assert.equal(res.categoriesAdded, 1, 'with the Canine Good Citizen category');
    const sit = await db.get('trainingCommands', 'sit');
    const shipped = pack.commands.find((/** @type {any} */ c) => c.id === 'sit');
    assert.deepEqual(sit.steps, shipped.steps, "the manual's steps");
    assert.equal(sit.isSample, false, "it is Blue Star's own now");
    assert.equal(sit.source, 'blue-star');
    assert.equal(sit.manualPages, '69-70');
    assert.equal(sit.sortOrder, 7, 'its place in the list is kept');
    assert.equal(sit.updatedAt, sit.createdAt, 'still counts as unedited');
    const p = await repo.getProgress(dog.id, 'sit');
    assert.equal(p.state, 'learning', 'progress is kept');
    assert.equal(p.notes, 'Holds 5 seconds');
    assert.equal((await repo.listSessions(dog.id, { commandId: 'sit' })).length, 1, 'the practice log is kept');
    assert.equal((await repo.listCommands()).length, 64);
  }));

  test("a device on the 2026.12.1 pack gets the manual's other uses of Touch, unless its Touch was edited", () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const now = await db.get('trainingCommands', 'touch');
    assert.equal(now.steps.length, 9);
    assert.ok(now.steps.some((/** @type {string} */ s) => s.startsWith('Tricks:')) && now.steps.some((/** @type {string} */ s) => s.includes('ring') || s.includes('bell')), 'positions, manners, and tricks');
    // As 1.5.1 shipped it: the first seven steps.
    const before = { ...now, steps: now.steps.slice(0, 7) };
    await db.put('trainingCommands', before);
    const dog = await repo.saveDog({ name: 'Rex' });
    await repo.updateProgress(dog.id, 'touch', { state: 'learning' });
    await repo.updateSettings({ seedVersionApplied: '2026.12.1' });
    const res = await ensureSeed(repo);
    assert.equal(res.commandsRefreshed, 1, 'only Touch changed');
    assert.equal(res.commandsAdded, 0);
    const after = await db.get('trainingCommands', 'touch');
    assert.deepEqual(after.steps, now.steps);
    assert.equal(after.source, 'blue-star');
    assert.equal((await repo.getProgress(dog.id, 'touch')).state, 'learning', 'progress is kept');
    // Edited on the device: left alone.
    await db.put('trainingCommands', { ...before, updatedAt: '2026-12-08T09:00:00' });
    await repo.updateSettings({ seedVersionApplied: '2026.12.1' });
    await ensureSeed(repo);
    assert.equal((await db.get('trainingCommands', 'touch')).steps.length, 7, 'an edited Touch is never changed');
  }));

  test('an edited Sit keeps its text; a deleted manual command stays deleted', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const sit = await db.get('trainingCommands', 'sit');
    await db.put('trainingCommands', { ...sit, ...SIT_2026_11_3, summary: 'Our own words.', isSample: true, updatedAt: '2026-11-02T11:00:00' });
    await repo.deleteCommand('touch');
    assert.ok((await repo.getSettings()).deletedSampleIds.includes('touch'), 'a deleted manual command is remembered');
    await repo.updateSettings({ seedVersionApplied: '2026.11.3' });
    await ensureSeed(repo);
    assert.equal((await db.get('trainingCommands', 'sit')).summary, 'Our own words.', 'an edited command is never changed');
    assert.ok(!(await repo.getCommand('touch')), 'not brought back by a pack update');
    await applyContentPack(repo, await fetchSeedPack(), { markSample: true });
    const touch = await repo.getCommand('touch');
    assert.ok(touch, 'Restore sample commands brings it back');
    assert.equal(touch.isSample, false, "as Blue Star's own command");
    assert.equal(touch.manualPages, '80-81');
  }));
});
