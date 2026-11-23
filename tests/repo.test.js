// Integration tests: the repository and backup against real IndexedDB.
// Each test uses its own throwaway database and deletes it afterwards.
import { describe, test, assert } from './runner.js';
import { openDatabase, deleteDatabase, STORE_NAMES } from '../src/data/db.js';
import { createRepo } from '../src/data/repo.js';
import { applyContentPack, fetchSeedPack, ensureSeed } from '../src/data/seed.js';
import { buildExport, importBackup, validateBackup, previewImport } from '../src/data/backup.js';
import { setNow } from '../src/lib/clock.js';
import { addDays } from '../src/lib/dates.js';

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
    assert.equal((await db.getAll('trainingCommands')).length, 32, 'shared commands stay');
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
});

describe('repository: training', () => {
  test('sample content pack loads once and never duplicates', () => withRepo(async (repo, db) => {
    const first = await ensureSeed(repo);
    assert.equal(first.categoriesAdded, 8);
    assert.equal(first.commandsAdded, 32);
    assert.equal(first.skipped.length, 0);
    assert.equal(await ensureSeed(repo), null, 'same version is not reapplied');
    const again = await applyContentPack(repo, await fetchSeedPack());
    assert.equal(again.commandsAdded, 0);
    const cmds = await db.getAll('trainingCommands');
    assert.ok(cmds.every((c) => c.isSample && c.video.type === 'none'), 'samples are labeled and have no invented videos');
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
    });
    await withRepo(async (repo, db) => {
      const res = await importBackup(db, exported, 'replace');
      assert.ok(res.added > 0);
      for (const store of STORE_NAMES) {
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

describe('training program', () => {
  test('the sample pack adds the standard task list and the behavior checklist', () => withRepo(async (repo, db) => {
    const pack = await fetchSeedPack();
    const res = await applyContentPack(repo, pack);
    assert.equal(res.behaviorsAdded, 12);
    const behaviors = await repo.listBehaviors();
    assert.equal(behaviors.length, 12);
    assert.ok(behaviors.every((b) => b.isSample));
    for (const id of ['wait', 'watch-me', 'block', 'retrieve-named', 'lights', 'alert-sound', 'dpt', 'load-car']) {
      assert.ok(await repo.getCommand(id), `standard task ${id}`);
    }
    // A removed behavior is not brought back when the pack is applied again.
    await repo.archiveBehavior('toilet-cue');
    assert.equal((await applyContentPack(repo, pack)).behaviorsAdded, 0);
    assert.equal((await repo.listBehaviors()).length, 11);
    assert.equal((await db.getAll('behaviors')).length, 12);
  }));

  test('an existing version 1 database upgrades and keeps its data', async () => {
    const name = `sdc-test-upgrade-${Date.now()}`;
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        const old = req.result;
        for (const s of ['dogs', 'careTasks', 'taskOverrides', 'taskCompletions', 'trainingCategories', 'trainingCommands', 'videoAssets', 'commandProgress', 'trainingSessions', 'settings']) {
          old.createObjectStore(s, { keyPath: 'id' });
        }
        req.transaction.objectStore('dogs').put({ id: 'd1', name: 'Old Rex', createdAt: '2026-01-01T00:00:00Z', archivedAt: null });
      };
      req.onsuccess = () => { req.result.close(); resolve(undefined); };
      req.onerror = () => reject(req.error);
    });
    const db = await openDatabase(name);
    try {
      for (const s of ['people', 'behaviors', 'behaviorChecks']) assert.ok(db.idb.objectStoreNames.contains(s), s);
      const repo = createRepo(db);
      assert.equal((await repo.listDogs())[0].name, 'Old Rex');
      await repo.savePerson({ name: 'Sam', role: 'handler' });
      assert.equal((await repo.listPeople()).length, 1);
    } finally {
      db.close();
      await deleteDatabase(name);
    }
  });

  test('handlers and trainers are saved, assigned, and recorded on practice', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    await assert.rejects(() => repo.savePerson({ name: '', role: 'handler' }), /name/);
    const sam = await repo.savePerson({ name: 'Sam', role: 'handler' });
    const lee = await repo.savePerson({ name: 'Ms. Lee', role: 'trainer' });
    const dog = await repo.saveDog({ name: 'Rex', handlerId: sam.id, trainerId: lee.id });
    assert.equal(dog.handlerId, sam.id);
    assert.equal(await repo.currentPersonId(dog), sam.id, "defaults to the dog's handler");
    await repo.updateSettings({ activePersonId: lee.id });
    assert.equal(await repo.currentPersonId(dog), lee.id, 'the chosen person wins');
    const s = await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good', reps: 8, handlerId: sam.id });
    assert.equal(s.reps, 8);
    assert.equal(s.handlerNameSnapshot, 'Sam');
    const ghost = await repo.logSession(dog.id, 'sit', { practicedOn: TODAY, result: 'good', handlerId: 'nobody' });
    assert.equal(ghost.handlerId, null, 'unknown people are not recorded');
    // Renaming keeps the name that was on the record; removing clears the active person.
    await repo.savePerson({ ...sam, name: 'Samuel' });
    await repo.archivePerson(lee.id);
    assert.equal((await repo.getSettings()).activePersonId, null);
    assert.equal(await repo.currentPersonId(dog), sam.id);
    assert.equal((await repo.listPeople()).length, 1);
    const history = await repo.getHistory(dog.id, TODAY, TODAY);
    assert.ok(history.some((x) => x.handlerName === 'Sam' && x.reps === 8));
  }));

  test('homework can be assigned and removed, and sign-off never changes progress', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    const err = await assert.rejects(() => repo.setHomework(dog.id, 'sit', { repsPerDay: '', minutesPerDay: '' }));
    assert.ok(err.errors.repsPerDay);
    await repo.setHomework(dog.id, 'sit', { repsPerDay: '10', minutesPerDay: '5' });
    assert.deepEqual((await repo.getProgress(dog.id, 'sit')).homework, { repsPerDay: 10, minutesPerDay: 5 });
    await repo.setHomework(dog.id, 'sit', null);
    assert.equal((await repo.getProgress(dog.id, 'sit')).homework, null);
    await assert.rejects(() => repo.setHomework(dog.id, 'no-such-command', { repsPerDay: 1 }), /no longer exists/);

    await repo.updateProgress(dog.id, 'sit', { state: 'practicing' });
    const handler = await repo.savePerson({ name: 'Sam', role: 'handler' });
    await assert.rejects(() => repo.signOff(dog.id, 'sit', handler.id), /trainer/);
    const lee = await repo.savePerson({ name: 'Ms. Lee', role: 'trainer' });
    const p = await repo.signOff(dog.id, 'sit', lee.id);
    assert.deepEqual(p.signOff, { trainerId: lee.id, trainerName: 'Ms. Lee', signedOn: TODAY });
    assert.equal(p.state, 'practicing', 'sign-off does not move the progress level');
    assert.equal((await repo.signOff(dog.id, 'sit', null)).signOff, null);
  }));

  test('behavior checks tick, untick, refuse future days, and go with the dog', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    await repo.setBehaviorCheck(dog.id, 'loose-leash', TODAY, true, null);
    await repo.setBehaviorCheck(dog.id, 'loose-leash', addDays(TODAY, -1), true, null);
    await repo.setBehaviorCheck(dog.id, 'ignores-food', TODAY, true, null);
    assert.equal((await repo.listBehaviorChecks(dog.id, TODAY, TODAY)).length, 2);
    assert.equal((await repo.listBehaviorChecks(dog.id, addDays(TODAY, -6), TODAY)).length, 3);
    await repo.setBehaviorCheck(dog.id, 'ignores-food', TODAY, false);
    assert.equal((await repo.listBehaviorChecks(dog.id, TODAY, TODAY)).length, 1);
    await assert.rejects(() => repo.setBehaviorCheck(dog.id, 'loose-leash', addDays(TODAY, 1), true), /not happened/);
    await assert.rejects(() => repo.saveBehavior({ name: 'walks on a LOOSE leash' }), /already/);
    const mine = await repo.saveBehavior({ name: 'Settles on a mat during meals' });
    assert.equal(mine.isSample, false);
    await repo.deleteDogPermanently(dog.id);
    assert.equal((await db.getAll('behaviorChecks')).length, 0);
    assert.ok((await db.getAll('behaviors')).length >= 13, 'the checklist itself is shared and stays');
  }));

  test('program data survives export and import, and older backups still import', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const sam = await repo.savePerson({ name: 'Sam', role: 'handler' });
    const dog = await repo.saveDog({ name: 'Rex', handlerId: sam.id });
    await repo.setBehaviorCheck(dog.id, 'loose-leash', TODAY, true, sam.id);
    await repo.setHomework(dog.id, 'sit', { repsPerDay: 10 });
    const data = await buildExport(db);
    assert.equal(data.schemaVersion, 2);
    await repo.deleteAllData();
    await importBackup(db, JSON.parse(JSON.stringify(data)), 'replace');
    assert.equal((await repo.listPeople())[0].name, 'Sam');
    assert.equal((await repo.listBehaviorChecks(dog.id, TODAY, TODAY))[0].personId, sam.id);
    assert.equal((await repo.getProgress(dog.id, 'sit')).homework.repsPerDay, 10);

    const v1 = JSON.parse(JSON.stringify(data));
    v1.schemaVersion = 1;
    for (const s of ['people', 'behaviors', 'behaviorChecks']) delete v1.stores[s];
    assert.ok(validateBackup(v1).ok, 'a backup from before this update is accepted');
    await importBackup(db, v1, 'replace');
    assert.equal((await repo.listDogs())[0].name, 'Rex');
    assert.equal((await repo.listPeople()).length, 0);
  }));
});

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

  test('sign-off refuses a removed trainer, and backups need names on people and behaviors', () => withRepo(async (repo, db) => {
    await ensureSeed(repo);
    const dog = await repo.saveDog({ name: 'Rex' });
    const lee = await repo.savePerson({ name: 'Ms. Lee', role: 'trainer' });
    await repo.archivePerson(lee.id);
    await assert.rejects(() => repo.signOff(dog.id, 'sit', lee.id), /trainer/);

    const rec = await repo.setBehaviorCheck(dog.id, 'loose-leash', TODAY, true);
    assert.equal(rec.updatedAt, rec.checkedAt, 'ticks carry updatedAt for merge imports');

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
});
