// @ts-check
// Domain operations. Views call these; nothing outside src/data touches IndexedDB.
import { uuid, occurrenceKey } from '../lib/ids.js';
import {
  nowIso, today, addDays, compare, isValidDate, isValidTime, isoToLocalDate,
} from '../lib/dates.js';
import {
  buildOccurrences, makeOccurrence, isOccurrence,
} from '../lib/recurrence.js';
import {
  validateTask, validateDog, validateCommand, validateSession, validatePerson, validateHomework, validateBehavior,
  PROGRESS_STATES, CATEGORY_IDS,
} from '../lib/validate.js';
import { MAX_VIDEO_BYTES } from '../lib/video.js';
import { STORE_NAMES } from './db.js';

export const DEFAULT_SETTINGS = Object.freeze({
  id: 'app',
  activeDogId: null,
  textSize: 'normal',
  theme: 'system',
  firstDayOfWeek: 0,
  hour12: true,
  showSampleContent: true,
  lastExportAt: null,
  seedVersionApplied: null,
  activePersonId: null,
  /** sample command and category IDs the user deleted, so a new sample pack does not bring them back */
  deletedSampleIds: /** @type {string[]} */ ([]),
});

export const OVERDUE_LOOKBACK_DAYS = 7;

export class ValidationError extends Error {
  /** @param {Record<string,string>} errors */
  constructor(errors) {
    super(Object.values(errors)[0] || 'Please check the form.');
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

/** Remove keys whose value is undefined so stored records stay tidy. @param {any} o */
function compact(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

/** @param {import('./db.js').Database} db */
export function createRepo(db) {
  /** @param {string} id */
  const rememberDeletedSample = async (id) => {
    const s = await repo.getSettings();
    const ids = Array.isArray(s.deletedSampleIds) ? s.deletedSampleIds : [];
    if (!ids.includes(id)) await repo.updateSettings({ deletedSampleIds: [...ids, id] });
  };
  const repo = {
    db,

    // ---------------- Settings ----------------
    async getSettings() {
      const s = await db.get('settings', 'app');
      return { ...DEFAULT_SETTINGS, ...(s || {}) };
    },
    /** @param {Partial<typeof DEFAULT_SETTINGS>} patch */
    async updateSettings(patch) {
      const next = { ...(await repo.getSettings()), ...patch, id: 'app' };
      await db.put('settings', next);
      return next;
    },

    // ---------------- Dogs ----------------
    async listDogs({ includeArchived = false } = {}) {
      const all = await db.getAll('dogs');
      return all
        .filter((d) => includeArchived || !d.archivedAt)
        .sort((a, b) => compare(a.createdAt, b.createdAt));
    },
    /** @param {string} id */
    getDog(id) { return db.get('dogs', id); },
    /** @param {any} input */
    async saveDog(input) {
      const { ok, errors, value } = validateDog(input);
      if (!ok) throw new ValidationError(errors);
      const existing = input.id ? await db.get('dogs', input.id) : null;
      const ts = nowIso();
      const dog = {
        id: uuid(), createdAt: ts, archivedAt: null, isSample: false,
        ...(existing || {}),
        ...value,
        ...(input.isSample !== undefined ? { isSample: !!input.isSample } : {}),
        updatedAt: ts,
      };
      if (input.photo === undefined && existing) dog.photo = existing.photo ?? null;
      await db.put('dogs', dog);
      return dog;
    },
    /** @param {string} id @param {boolean} [archived] */
    async archiveDog(id, archived = true) {
      const dog = await db.get('dogs', id);
      if (!dog) throw new Error('That dog profile no longer exists.');
      dog.archivedAt = archived ? nowIso() : null;
      dog.updatedAt = nowIso();
      await db.put('dogs', dog);
      return dog;
    },
    /** @param {string} id */
    async deleteDogPermanently(id) {
      await db.tx(['dogs', 'careTasks', 'taskOverrides', 'taskCompletions', 'commandProgress', 'trainingSessions', 'behaviorChecks', 'settings'], 'readwrite', async (t) => {
        for (const b of await t.getAllBy('behaviorChecks', 'dogId', id)) await t.delete('behaviorChecks', b.id);
        const tasks = await t.getAllBy('careTasks', 'dogId', id);
        for (const task of tasks) {
          for (const ov of await t.getAllBy('taskOverrides', 'taskId', task.id)) await t.delete('taskOverrides', ov.id);
          await t.delete('careTasks', task.id);
        }
        for (const c of await t.getAllBy('taskCompletions', 'dogId', id)) await t.delete('taskCompletions', c.id);
        for (const p of await t.getAllBy('commandProgress', 'dogId', id)) await t.delete('commandProgress', p.id);
        for (const s of await t.getAllBy('trainingSessions', 'dogId', id)) await t.delete('trainingSessions', s.id);
        await t.delete('dogs', id);
        const settings = await t.get('settings', 'app');
        if (settings && settings.activeDogId === id) await t.put('settings', { ...settings, activeDogId: null });
      });
    },
    /** The dog the app is showing; falls back to the first active dog. */
    async getActiveDog() {
      const s = await repo.getSettings();
      const dogs = await repo.listDogs();
      const dog = dogs.find((d) => d.id === s.activeDogId) || dogs[0] || null;
      if ((dog?.id ?? null) !== s.activeDogId) await repo.updateSettings({ activeDogId: dog ? dog.id : null });
      return dog;
    },

    // ---------------- Care tasks ----------------
    /** @param {string} dogId */
    async listTasks(dogId, { includeArchived = false } = {}) {
      const all = await db.getAllBy('careTasks', 'dogId', dogId);
      return includeArchived ? all : all.filter((t) => !t.archivedAt);
    },
    /** @param {string} id */
    getTask(id) { return db.get('careTasks', id); },
    /** @param {string} dogId @param {any} input */
    async createTask(dogId, input) {
      if (!dogId) throw new Error('Add a dog before adding tasks.');
      const { ok, errors, value } = validateTask(input);
      if (!ok) throw new ValidationError(errors);
      const ts = nowIso();
      const task = { id: uuid(), dogId, ...value, archivedAt: null, createdAt: ts, updatedAt: ts };
      await db.put('careTasks', task);
      return task;
    },
    /** Replace a task's fields (whole series). @param {string} id @param {any} input */
    async updateTask(id, input) {
      const existing = await db.get('careTasks', id);
      if (!existing) throw new Error('This task no longer exists.');
      const { ok, errors, value } = validateTask({ ...existing, ...input });
      if (!ok) throw new ValidationError(errors);
      const task = { ...existing, ...value, updatedAt: nowIso() };
      await db.put('careTasks', task);
      return task;
    },

    /** @param {string} dogId */
    async loadSchedule(dogId) {
      const [tasks, overrides, completions] = await Promise.all([
        db.getAllBy('careTasks', 'dogId', dogId),
        db.getAll('taskOverrides'),
        db.getAllBy('taskCompletions', 'dogId', dogId),
      ]);
      const ids = new Set(tasks.map((t) => t.id));
      return { tasks, overrides: overrides.filter((o) => ids.has(o.taskId)), completions };
    },
    /** @param {string} dogId @param {string} from @param {string} to */
    async getOccurrences(dogId, from, to) {
      const s = await repo.loadSchedule(dogId);
      return buildOccurrences({ ...s, from, to });
    },
    /**
     * Pending occurrences from the last few days, ignoring days before the task existed.
     * @param {string} dogId @param {string} [ref]
     */
    async getOverdue(dogId, ref = today()) {
      const s = await repo.loadSchedule(dogId);
      const occ = buildOccurrences({ ...s, from: addDays(ref, -OVERDUE_LOOKBACK_DAYS), to: addDays(ref, -1) });
      return occ.filter((o) => o.status === 'pending' && compare(o.date, isoToLocalDate(o.task.createdAt)) >= 0);
    },
    /** One occurrence, or null if it does not exist or was cancelled. @param {string} taskId @param {string} originalDate */
    async getOccurrence(taskId, originalDate) {
      const task = await db.get('careTasks', taskId);
      if (!task || !isValidDate(originalDate) || !isOccurrence(task, originalDate)) return null;
      const key = occurrenceKey(taskId, originalDate);
      const [ov, c] = await Promise.all([db.get('taskOverrides', key), db.get('taskCompletions', key)]);
      return makeOccurrence(task, originalDate, ov, c);
    },
    /** @param {string} taskId */
    async listCompletionsForTask(taskId) {
      const list = await db.getAllBy('taskCompletions', 'taskId', taskId);
      return list.sort((a, b) => compare(b.occurrenceDate, a.occurrenceDate));
    },

    /**
     * Mark an occurrence completed or skipped, keeping a snapshot for history.
     * @param {string} taskId @param {string} originalDate @param {'completed'|'skipped'} status @param {string} [note]
     */
    async setStatus(taskId, originalDate, status, note = '') {
      const task = await db.get('careTasks', taskId);
      if (!task) throw new Error('This task no longer exists.');
      if (!isOccurrence(task, originalDate)) throw new Error('This task is not scheduled on that day.');
      const key = occurrenceKey(taskId, originalDate);
      const ov = await db.get('taskOverrides', key);
      const occ = makeOccurrence(task, originalDate, ov, null);
      if (!occ) throw new Error('This day was removed from the schedule.');
      const record = {
        id: key,
        taskId,
        dogId: task.dogId,
        occurrenceDate: originalDate,
        status,
        completedAt: nowIso(),
        note: String(note || '').trim().slice(0, 1000),
        titleSnapshot: occ.title,
        categorySnapshot: task.category,
        scheduledDateSnapshot: occ.date,
      };
      await db.put('taskCompletions', record);
      return record;
    },
    /** Undo complete/skip. @param {string} taskId @param {string} originalDate */
    clearStatus(taskId, originalDate) {
      return db.delete('taskCompletions', occurrenceKey(taskId, originalDate));
    },
    /** @param {string} taskId @param {string} originalDate @param {string} note */
    async setCompletionNote(taskId, originalDate, note) {
      const key = occurrenceKey(taskId, originalDate);
      const c = await db.get('taskCompletions', key);
      if (!c) throw new Error('Mark the task done or skipped before adding a note.');
      const text = String(note || '').trim();
      if (text.length > 1000) throw new ValidationError({ note: 'Keep the note to 1000 characters or fewer.' });
      c.note = text;
      await db.put('taskCompletions', c);
      return c;
    },

    /**
     * Move one occurrence. One-off tasks move the task itself.
     * Returns the occurrence's identity afterwards.
     * @param {string} taskId @param {string} originalDate @param {string} newDate @param {string|null} newTime
     */
    async reschedule(taskId, originalDate, newDate, newTime) {
      /** @type {Record<string,string>} */
      const errors = {};
      if (!isValidDate(newDate)) errors.date = 'Choose a valid date.';
      if (newTime && !isValidTime(newTime)) errors.time = 'Enter a valid time, or tick "Any time".';
      if (Object.keys(errors).length) throw new ValidationError(errors);
      const task = await db.get('careTasks', taskId);
      if (!task) throw new Error('This task no longer exists.');
      const time = newTime || null;

      if (!task.recurrence) {
        const done = await db.get('taskCompletions', occurrenceKey(taskId, task.startDate));
        if (done) throw new Error('Mark this task as not done before rescheduling it.');
        await repo.updateTask(taskId, { startDate: newDate, time });
        return { taskId, originalDate: newDate };
      }

      const key = occurrenceKey(taskId, originalDate);
      const ov = (await db.get('taskOverrides', key)) || { id: key, taskId, originalDate };
      ov.newDate = newDate !== originalDate ? newDate : undefined;
      ov.newTime = time !== (task.time || null) ? time : undefined;
      ov.updatedAt = nowIso();
      await saveOrDropOverride(compact(ov));
      return { taskId, originalDate };
    },

    /**
     * Edit with scope: 'one' (this day), 'future' (this and later), 'all' (whole series).
     * @param {string} taskId @param {string} originalDate @param {'one'|'future'|'all'} scope @param {any} input
     * @returns {Promise<{taskId:string, originalDate:string}>}
     */
    async editOccurrence(taskId, originalDate, scope, input) {
      const task = await db.get('careTasks', taskId);
      if (!task) throw new Error('This task no longer exists.');

      if (!task.recurrence || scope === 'all' || (scope === 'future' && originalDate === task.startDate)) {
        const updated = await repo.updateTask(taskId, input);
        if (!updated.recurrence) return { taskId, originalDate: updated.startDate };
        return { taskId, originalDate: isOccurrence(updated, originalDate) ? originalDate : updated.startDate };
      }

      if (scope === 'one') {
        const key = occurrenceKey(taskId, originalDate);
        const ov = (await db.get('taskOverrides', key)) || { id: key, taskId, originalDate };
        // Defaults come from this day's current state, not the series start.
        const base = { ...task, startDate: ov.newDate || originalDate, time: ov.newTime !== undefined ? ov.newTime : task.time, ...(ov.changes || {}) };
        const { ok, errors, value } = validateTask({ ...base, ...input, recurrence: null });
        if (!ok) throw new ValidationError(errors);
        /** @type {any} */
        const changes = {};
        for (const f of ['title', 'notes', 'location', 'durationMinutes']) {
          if ((value[f] ?? null) !== (task[f] ?? null)) changes[f] = value[f];
        }
        ov.changes = Object.keys(changes).length ? changes : undefined;
        ov.newDate = value.startDate !== originalDate ? value.startDate : undefined;
        ov.newTime = (value.time || null) !== (task.time || null) ? value.time || null : undefined;
        ov.updatedAt = nowIso();
        await saveOrDropOverride(compact(ov));
        return { taskId, originalDate };
      }

      // scope === 'future': end the old series the day before and start a new one.
      const { ok, errors, value } = validateTask({ ...task, ...input, startDate: input.startDate || originalDate });
      if (!ok) throw new ValidationError(errors);
      if (compare(value.startDate, originalDate) < 0) {
        throw new ValidationError({ startDate: 'For "this and future days", the start date cannot be earlier than the day you are editing.' });
      }
      const ts = nowIso();
      const newTask = { ...value, id: uuid(), dogId: task.dogId, archivedAt: null, createdAt: ts, updatedAt: ts };
      const oldTask = { ...task, recurrence: { ...task.recurrence, endDate: addDays(originalDate, -1) }, updatedAt: ts };
      await db.tx(['careTasks', 'taskOverrides', 'taskCompletions'], 'readwrite', async (t) => {
        await t.put('careTasks', oldTask);
        await t.put('careTasks', newTask);
        // Carry later per-day changes and completions over when the new series still has that day.
        for (const ov of await t.getAllBy('taskOverrides', 'taskId', taskId)) {
          if (compare(ov.originalDate, originalDate) < 0) continue;
          await t.delete('taskOverrides', ov.id);
          if (isOccurrence(newTask, ov.originalDate)) {
            await t.put('taskOverrides', { ...ov, id: occurrenceKey(newTask.id, ov.originalDate), taskId: newTask.id });
          }
        }
        for (const c of await t.getAllBy('taskCompletions', 'taskId', taskId)) {
          if (compare(c.occurrenceDate, originalDate) < 0) continue;
          if (isOccurrence(newTask, c.occurrenceDate)) {
            await t.delete('taskCompletions', c.id);
            await t.put('taskCompletions', { ...c, id: occurrenceKey(newTask.id, c.occurrenceDate), taskId: newTask.id });
          }
        }
      });
      const nextDate = isOccurrence(newTask, originalDate) ? originalDate : newTask.startDate;
      return { taskId: newTask.id, originalDate: nextDate };
    },

    /**
     * Delete with scope. Completions always stay in history.
     * @param {string} taskId @param {string} originalDate @param {'one'|'future'|'all'} scope
     */
    async deleteOccurrence(taskId, originalDate, scope) {
      const task = await db.get('careTasks', taskId);
      if (!task) return;
      const ts = nowIso();
      if (!task.recurrence || scope === 'all' || (scope === 'future' && compare(originalDate, task.startDate) <= 0)) {
        await db.put('careTasks', { ...task, archivedAt: ts, updatedAt: ts });
        return;
      }
      if (scope === 'one') {
        const key = occurrenceKey(taskId, originalDate);
        const ov = (await db.get('taskOverrides', key)) || { id: key, taskId, originalDate };
        await db.put('taskOverrides', { ...ov, cancelled: true, updatedAt: ts });
        return;
      }
      await db.tx(['careTasks', 'taskOverrides'], 'readwrite', async (t) => {
        await t.put('careTasks', { ...task, recurrence: { ...task.recurrence, endDate: addDays(originalDate, -1) }, updatedAt: ts });
        for (const ov of await t.getAllBy('taskOverrides', 'taskId', taskId)) {
          if (compare(ov.originalDate, originalDate) >= 0) await t.delete('taskOverrides', ov.id);
        }
      });
    },

    // ---------------- Training ----------------
    async listCategories() {
      const all = await db.getAll('trainingCategories');
      return all.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
    },
    /** @param {string} name */
    async createCategory(name) {
      const clean = String(name || '').trim();
      if (!clean) throw new ValidationError({ newCategoryName: 'Enter a name for the new category.' });
      if (clean.length > 40) throw new ValidationError({ newCategoryName: 'Keep the category name to 40 characters or fewer.' });
      const all = await repo.listCategories();
      const existing = all.find((c) => c.name.toLowerCase() === clean.toLowerCase());
      if (existing) return existing;
      const cat = { id: uuid(), name: clean, sortOrder: all.length + 1, isSample: false };
      await db.put('trainingCategories', cat);
      return cat;
    },
    /** @param {string} id */
    async deleteCategory(id) {
      const cmds = await db.getAllBy('trainingCommands', 'categoryId', id);
      if (cmds.length) throw new Error('Move or delete the commands in this category first.');
      const cat = await db.get('trainingCategories', id);
      await db.delete('trainingCategories', id);
      if (cat?.isSample) await rememberDeletedSample(id);
    },
    async listCommands() {
      const all = await db.getAll('trainingCommands');
      return all.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
    },
    /** @param {string} id */
    getCommand(id) { return db.get('trainingCommands', id); },
    /** @param {string} id */
    getVideoAsset(id) { return db.get('videoAssets', id); },

    /**
     * Create or update a command. input.video may be {type:'file', pendingFile: File}
     * to store a new video; the previous stored video is removed when replaced.
     * input.newCategoryName creates a category first.
     * @param {any} input
     */
    async saveCommand(input) {
      let categoryId = input.categoryId;
      if (categoryId === '__new__') {
        if (!String(input.newCategoryName || '').trim()) throw new ValidationError({ newCategoryName: 'Enter a name for the new category.' });
        categoryId = '__pending__';
      }
      const { ok, errors, value } = validateCommand({ ...input, categoryId });
      const file = input.video && input.video.type === 'file' ? input.video.pendingFile : null;
      if (file) {
        if (!(file.type || '').startsWith('video/')) errors.video = 'Choose a video file (for example .mp4 or .webm).';
        else if (file.size > MAX_VIDEO_BYTES) errors.video = 'This video is larger than 200 MB. Choose a shorter or smaller video.';
      }
      if (!ok || Object.keys(errors).length) throw new ValidationError(errors);
      if (categoryId === '__pending__') categoryId = (await repo.createCategory(input.newCategoryName)).id;
      else if (!(await db.get('trainingCategories', categoryId))) throw new ValidationError({ categoryId: 'Choose a category.' });

      const existing = input.id ? await db.get('trainingCommands', input.id) : null;
      const ts = nowIso();
      const command = {
        id: uuid(),
        sortOrder: 999,
        createdAt: ts,
        isSample: false,
        ...(existing || {}),
        ...value,
        categoryId,
        isSample: input.verified === undefined ? (existing ? existing.isSample : false) : !input.verified,
        updatedAt: ts,
      };
      /** @type {any} */
      let asset = null;
      if (file) {
        asset = { id: uuid(), blob: file, fileName: file.name || 'video', mimeType: file.type, sizeBytes: file.size, createdAt: ts };
        command.video = { type: 'file', assetId: asset.id, fileName: asset.fileName, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes };
      } else if (value.video.type === 'file') {
        const v = existing && existing.video && existing.video.type === 'file' ? existing.video : null;
        if (!v) throw new ValidationError({ video: 'Choose a video file.' });
        command.video = v;
      }
      const oldAssetId = existing && existing.video && existing.video.type === 'file' ? existing.video.assetId : null;
      const newAssetId = command.video.type === 'file' ? command.video.assetId : null;
      await db.tx(['trainingCommands', 'videoAssets'], 'readwrite', async (t) => {
        if (asset) await t.put('videoAssets', asset);
        await t.put('trainingCommands', command);
        if (oldAssetId && oldAssetId !== newAssetId) await t.delete('videoAssets', oldAssetId);
      });
      return command;
    },
    /** @param {string} id */
    async commandDeletionCounts(id) {
      const [sessions, progress] = await Promise.all([
        db.getAllBy('trainingSessions', 'commandId', id),
        db.getAllBy('commandProgress', 'commandId', id),
      ]);
      return { sessions: sessions.length, notes: progress.filter((p) => p.notes).length };
    },
    /** @param {string} id */
    async deleteCommand(id) {
      let wasSample = false;
      await db.tx(['trainingCommands', 'videoAssets', 'commandProgress', 'trainingSessions'], 'readwrite', async (t) => {
        const cmd = await t.get('trainingCommands', id);
        if (!cmd) return;
        wasSample = !!cmd.isSample;
        if (cmd.video && cmd.video.type === 'file') await t.delete('videoAssets', cmd.video.assetId);
        for (const p of await t.getAllBy('commandProgress', 'commandId', id)) await t.delete('commandProgress', p.id);
        for (const s of await t.getAllBy('trainingSessions', 'commandId', id)) await t.delete('trainingSessions', s.id);
        await t.delete('trainingCommands', id);
      });
      if (wasSample) await rememberDeletedSample(id);
    },

    /** @param {string} dogId @param {string} commandId */
    async getProgress(dogId, commandId) {
      const p = await db.get('commandProgress', occurrenceKey(dogId, commandId));
      return p || { id: occurrenceKey(dogId, commandId), dogId, commandId, state: 'not_started', isFavorite: false, notes: '', updatedAt: null };
    },
    /** @param {string} dogId @returns {Promise<Map<string, any>>} */
    async progressMap(dogId) {
      const list = await db.getAllBy('commandProgress', 'dogId', dogId);
      return new Map(list.map((p) => [p.commandId, p]));
    },
    /**
     * @param {string} dogId @param {string} commandId
     * @param {{state?:string, isFavorite?:boolean, notes?:string, homework?:any, signOff?:any}} patch
     */
    async updateProgress(dogId, commandId, patch) {
      if (patch.state !== undefined && !PROGRESS_STATES.some((p) => p.id === patch.state)) {
        throw new ValidationError({ state: 'Choose a progress level.' });
      }
      if (patch.notes !== undefined && String(patch.notes).length > 4000) {
        throw new ValidationError({ notes: 'Keep notes to 4000 characters or fewer.' });
      }
      const current = await repo.getProgress(dogId, commandId);
      const next = { ...current, ...patch, updatedAt: nowIso() };
      if (patch.notes !== undefined) next.notes = String(patch.notes).trim();
      await db.put('commandProgress', next);
      return next;
    },
    /** @param {string} dogId @param {string} commandId @param {any} input */
    async logSession(dogId, commandId, input) {
      const cmd = await db.get('trainingCommands', commandId);
      if (!cmd) throw new Error('This command no longer exists.');
      const { ok, errors, value } = validateSession(input);
      if (!ok) throw new ValidationError(errors);
      const person = value.handlerId ? await db.get('people', value.handlerId) : null;
      const session = {
        id: uuid(), dogId, commandId, ...value, handlerId: person ? person.id : null,
        handlerNameSnapshot: person ? person.name : '', loggedAt: nowIso(), commandNameSnapshot: cmd.name,
      };
      await db.put('trainingSessions', session);
      return session;
    },
    /**
     * Assigns daily homework for one command, or clears it with null.
     * @param {string} dogId @param {string} commandId @param {{repsPerDay?:any, minutesPerDay?:any}|null} input
     */
    async setHomework(dogId, commandId, input) {
      if (!(await db.get('trainingCommands', commandId))) throw new Error('This command no longer exists.');
      if (input === null) return repo.updateProgress(dogId, commandId, { homework: null });
      const { ok, errors, value } = validateHomework(input);
      if (!ok) throw new ValidationError(errors);
      return repo.updateProgress(dogId, commandId, { homework: value });
    },
    /**
     * Records that a trainer reviewed and signed off a command. Never changes the progress level.
     * @param {string} dogId @param {string} commandId @param {string|null} trainerId null removes the sign-off
     */
    async signOff(dogId, commandId, trainerId) {
      if (trainerId === null) return repo.updateProgress(dogId, commandId, { signOff: null });
      const trainer = await db.get('people', trainerId);
      if (!trainer || trainer.role !== 'trainer' || trainer.archivedAt) throw new ValidationError({ trainerId: 'Choose a trainer.' });
      return repo.updateProgress(dogId, commandId, { signOff: { trainerId, trainerName: trainer.name, signedOn: today() } });
    },

    // ---------------- People (handlers and trainers) ----------------
    async listPeople({ includeArchived = false } = {}) {
      const all = await db.getAll('people');
      return all.filter((p) => includeArchived || !p.archivedAt).sort((a, b) => a.name.localeCompare(b.name));
    },
    /** @param {string} id */
    getPerson(id) { return db.get('people', id); },
    /** @param {any} input */
    async savePerson(input) {
      const { ok, errors, value } = validatePerson(input);
      if (!ok) throw new ValidationError(errors);
      const existing = input.id ? await db.get('people', input.id) : null;
      const ts = nowIso();
      const person = { id: uuid(), createdAt: ts, archivedAt: null, ...(existing || {}), ...value, updatedAt: ts };
      await db.put('people', person);
      return person;
    },
    /** Archived people stay on past records. @param {string} id @param {boolean} [archived] */
    async archivePerson(id, archived = true) {
      const p = await db.get('people', id);
      if (!p) throw new Error('That person no longer exists.');
      const ts = nowIso();
      await db.tx(['people', 'settings'], 'readwrite', async (t) => {
        await t.put('people', { ...p, archivedAt: archived ? ts : null, updatedAt: ts });
        const s = await t.get('settings', 'app');
        if (archived && s && s.activePersonId === id) await t.put('settings', { ...s, activePersonId: null });
      });
    },
    /** Who new practice and checklist entries are recorded for: the chosen person, else the dog's handler. @param {any} dog */
    async currentPersonId(dog) {
      const s = await repo.getSettings();
      const pick = s.activePersonId || dog?.handlerId || null;
      if (!pick) return null;
      const p = await db.get('people', pick);
      return p && !p.archivedAt ? p.id : null;
    },

    // ---------------- Behavior checklist ----------------
    async listBehaviors({ includeArchived = false } = {}) {
      const all = await db.getAll('behaviors');
      return all
        .filter((b) => includeArchived || !b.archivedAt)
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
    },
    /** @param {any} input */
    async saveBehavior(input) {
      const { ok, errors, value } = validateBehavior(input);
      if (!ok) throw new ValidationError(errors);
      const existing = input.id ? await db.get('behaviors', input.id) : null;
      const all = await db.getAll('behaviors');
      const dup = all.find((b) => !b.archivedAt && b.id !== input.id && b.name.toLowerCase() === value.name.toLowerCase());
      if (dup) throw new ValidationError({ name: 'That behavior is already on the list.' });
      const behavior = {
        id: uuid(), sortOrder: all.length + 1, isSample: false, archivedAt: null,
        ...(existing || {}), ...value, ...(existing ? { isSample: false } : {}), updatedAt: nowIso(),
      };
      await db.put('behaviors', behavior);
      return behavior;
    },
    /** Hidden from the checklist; past ticks stay. @param {string} id */
    async archiveBehavior(id) {
      const b = await db.get('behaviors', id);
      if (!b) return;
      await db.put('behaviors', { ...b, archivedAt: nowIso(), updatedAt: nowIso() });
    },
    /** Checklist ticks for a dog between two dates (inclusive). @param {string} dogId @param {string} from @param {string} to */
    async listBehaviorChecks(dogId, from, to) {
      const all = await db.getAllBy('behaviorChecks', 'dogId', dogId);
      return all.filter((c) => compare(c.date, from) >= 0 && compare(c.date, to) <= 0);
    },
    /**
     * Ticks or unticks one behavior on one day.
     * @param {string} dogId @param {string} behaviorId @param {string} date @param {boolean} checked @param {string|null} [personId]
     */
    async setBehaviorCheck(dogId, behaviorId, date, checked, personId = null) {
      if (!isValidDate(date)) throw new ValidationError({ date: 'Choose a valid date.' });
      if (compare(date, today()) > 0) throw new ValidationError({ date: 'You cannot tick a day that has not happened yet.' });
      const id = `${dogId}|${behaviorId}|${date}`;
      if (!checked) { await db.delete('behaviorChecks', id); return null; }
      if (!(await db.get('behaviors', behaviorId))) throw new Error('This behavior is no longer on the list.');
      const ts = nowIso();
      const rec = { id, dogId, behaviorId, date, personId: personId || null, checkedAt: ts, updatedAt: ts };
      await db.put('behaviorChecks', rec);
      return rec;
    },
    /** @param {string} id */
    deleteSession(id) { return db.delete('trainingSessions', id); },
    /** @param {string} dogId @param {{commandId?: string}} [filter] */
    async listSessions(dogId, { commandId } = {}) {
      const list = commandId
        ? (await db.getAllBy('trainingSessions', 'commandId', commandId)).filter((s) => s.dogId === dogId)
        : await db.getAllBy('trainingSessions', 'dogId', dogId);
      return list.sort((a, b) => compare(b.practicedOn, a.practicedOn) || compare(b.loggedAt, a.loggedAt));
    },
    /** commandId -> most recent practicedOn. @param {string} dogId */
    async lastPracticedMap(dogId) {
      /** @type {Map<string,string>} */
      const map = new Map();
      for (const s of await db.getAllBy('trainingSessions', 'dogId', dogId)) {
        const prev = map.get(s.commandId);
        if (!prev || compare(s.practicedOn, prev) > 0) map.set(s.commandId, s.practicedOn);
      }
      return map;
    },

    // ---------------- History ----------------
    /**
     * Care completions/skips and training sessions between two dates, newest first.
     * @param {string} dogId @param {string|null} from @param {string} to
     */
    async getHistory(dogId, from, to) {
      const [completions, sessions] = await Promise.all([
        db.getAllBy('taskCompletions', 'dogId', dogId),
        db.getAllBy('trainingSessions', 'dogId', dogId),
      ]);
      /** @param {string} d */
      const inRange = (d) => (!from || compare(d, from) >= 0) && compare(d, to) <= 0;
      const items = [
        ...completions
          .filter((c) => inRange(c.scheduledDateSnapshot || c.occurrenceDate))
          .map((c) => ({
            kind: 'care', id: c.id, date: c.scheduledDateSnapshot || c.occurrenceDate, sortTime: c.completedAt,
            status: c.status, title: c.titleSnapshot, category: c.categorySnapshot, completedAt: c.completedAt,
            note: c.note, taskId: c.taskId, originalDate: c.occurrenceDate,
          })),
        ...sessions
          .filter((s) => inRange(s.practicedOn))
          .map((s) => ({
            kind: 'training', id: s.id, date: s.practicedOn, sortTime: s.loggedAt, result: s.result,
            durationMinutes: s.durationMinutes, reps: s.reps || null, handlerName: s.handlerNameSnapshot || '',
            note: s.note, title: s.commandNameSnapshot, commandId: s.commandId,
          })),
      ];
      return items.sort((a, b) => compare(b.date, a.date) || compare(b.sortTime, a.sortTime));
    },
    /**
     * Completion rate per category for scheduled days up to today.
     * @param {string} dogId @param {string} from @param {string} to
     */
    async careStats(dogId, from, to) {
      const end = compare(to, today()) < 0 ? to : today();
      /** @type {Record<string,{total:number, completed:number, skipped:number}>} */
      const stats = {};
      if (compare(from, end) > 0) return stats;
      const s = await repo.loadSchedule(dogId);
      const occ = buildOccurrences({ ...s, from, to: end, includeArchived: true });
      for (const o of occ) {
        if (o.status === 'pending' && compare(o.date, isoToLocalDate(o.task.createdAt)) < 0) continue;
        if (o.status === 'pending' && o.date === today()) continue; // the day is not over yet
        const st = (stats[o.category] ||= { total: 0, completed: 0, skipped: 0 });
        st.total += 1;
        if (o.status === 'completed') st.completed += 1;
        if (o.status === 'skipped') st.skipped += 1;
      }
      return stats;
    },
    /** Earliest date with any record for this dog. @param {string} dogId */
    async earliestDate(dogId) {
      const tasks = await repo.listTasks(dogId, { includeArchived: true });
      const sessions = await db.getAllBy('trainingSessions', 'dogId', dogId);
      const dates = [...tasks.map((t) => t.startDate), ...sessions.map((x) => x.practicedOn)].sort();
      return dates[0] || today();
    },

    // ---------------- Storage ----------------
    async deleteAllData() {
      await db.tx(STORE_NAMES, 'readwrite', async (t) => {
        for (const s of STORE_NAMES) await t.clear(s);
      });
    },
    /** Total bytes of stored videos and photos. */
    async storedMediaBytes() {
      const [assets, dogs] = await Promise.all([db.getAll('videoAssets'), db.getAll('dogs')]);
      return assets.reduce((n, a) => n + (a.sizeBytes || 0), 0) + dogs.reduce((n, d) => n + (d.photo ? d.photo.size : 0), 0);
    },
  };

  /** Store an override, or delete it when it no longer changes anything. @param {any} ov */
  async function saveOrDropOverride(ov) {
    const meaningful = ov.cancelled || ov.newDate !== undefined || ov.newTime !== undefined || (ov.changes && Object.keys(ov.changes).length);
    if (meaningful) await db.put('taskOverrides', ov);
    else await db.delete('taskOverrides', ov.id);
  }

  return repo;
}

/** @typedef {ReturnType<typeof createRepo>} Repo */

export { CATEGORY_IDS };
