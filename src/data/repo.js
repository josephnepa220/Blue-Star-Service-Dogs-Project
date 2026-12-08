// @ts-check
// Domain operations. Views call these; nothing outside src/data touches IndexedDB.
import { uuid, occurrenceKey } from '../lib/ids.js';
import {
  nowIso, today, addDays, compare, isValidDate, isValidTime, isoToLocalDate,
} from '../lib/dates.js';
import {
  buildOccurrences, makeOccurrence, isOccurrence, occurrenceDates,
} from '../lib/recurrence.js';
import {
  validateTask, validateTaskCount, validateDog, validateCommand, validateSession, validateFeedback, validateStandardTask,
  validateManualSection, validateHomework, PROGRESS_STATES, CATEGORY_IDS, CARE_ITEMS, CARE_ITEM_BOTH,
} from '../lib/validate.js';
import { MAX_VIDEO_BYTES, videoLengthProblem } from '../lib/video.js';
import { STORE_NAMES } from './db.js';

export const DEFAULT_SETTINGS = Object.freeze({
  id: 'app',
  activeDogId: null,
  textSize: 'normal',
  /** Text-size slider, 0 to 100 (50 is Normal). Null uses textSize. */
  textScale: null,
  theme: 'system',
  firstDayOfWeek: 0,
  hour12: true,
  showSampleContent: true,
  lastExportAt: null,
  seedVersionApplied: null,
  blueStarContentApplied: null,
  /** The handler manual's disclaimer and copyright line, from the manual file. */
  manualNotice: null,
  /**
   * EmailJS (emailjs.com) details for "Forgot your password?" emails. All
   * three are needed; until a teacher fills them in, people ask a teacher for
   * a new PIN instead. They are public IDs, not passwords.
   */
  emailServiceId: '',
  emailTemplateId: '',
  emailPublicKey: '',
  /** sample command and category IDs the user deleted, so a new sample pack does not bring them back */
  deletedSampleIds: /** @type {string[]} */ ([]),
});

/** @typedef {(task: any) => boolean} TaskFilter */
/** @type {TaskFilter} */
const ALL_TASKS = () => true;

export const OVERDUE_LOOKBACK_DAYS = 7;

/** The note on a practice entry added by marking a Training task done. */
export const CALENDAR_NOTE = 'From the calendar';

/**
 * The monthly medication tasks the training-program release's presets made
 * (its Add task buttons and its welcome checkbox), by their exact title. They
 * are the same prevention Home tracks, so they are linked to it.
 */
export const TRAINING_PROGRAM_PRESETS = {
  'heartworm prevention': CARE_ITEMS[0].id,
  'flea and tick prevention': CARE_ITEMS[1].id,
  'flea, tick, and heartworm prevention': CARE_ITEM_BOTH.id,
};

/**
 * Links the training-program release's medication preset tasks to
 * "Monthly prevention" on Home, so their doses count and Home does not offer
 * to add the same medication again. Only a task that was never marked either
 * way (no careItem field at all) is changed: a Medication task that repeats
 * every month and whose title is one of the presets' (ignoring capitals and
 * spaces at either end). Runs at start-up and after every restore; running it
 * again changes nothing. A teacher can unlink a task with "Counts as: Nothing".
 * @param {any} db
 * @returns {Promise<number>} how many tasks were linked
 */
export async function linkTrainingProgramPresets(db) {
  let linked = 0;
  await db.tx(['careTasks'], 'readwrite', async (/** @type {any} */ t) => {
    for (const task of await t.getAll('careTasks')) {
      const r = task.recurrence;
      if ('careItem' in task || task.category !== 'medication' || r?.frequency !== 'monthly' || (r.interval ?? 1) !== 1) continue;
      const item = /** @type {Record<string,string>} */ (TRAINING_PROGRAM_PRESETS)[String(task.title || '').trim().toLowerCase()];
      if (!item) continue;
      await t.put('careTasks', { ...task, careItem: item });
      linked++;
    }
  });
  return linked;
}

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
  /** A Training task's command must exist. @param {any} value */
  async function checkTaskCommand(value) {
    if (value.commandId && !(await db.get('trainingCommands', value.commandId))) {
      throw new ValidationError({ commandId: 'That command is no longer in the Library. Choose another.' });
    }
  }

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
      await db.tx(['dogs', 'careTasks', 'taskOverrides', 'taskCompletions', 'commandProgress', 'trainingSessions', 'settings', 'taskFeedback', 'homework', 'behaviorChecks'], 'readwrite', async (t) => {
        for (const b of await t.getAllBy('behaviorChecks', 'dogId', id)) await t.delete('behaviorChecks', b.id);
        const tasks = await t.getAllBy('careTasks', 'dogId', id);
        for (const task of tasks) {
          for (const ov of await t.getAllBy('taskOverrides', 'taskId', task.id)) await t.delete('taskOverrides', ov.id);
          await t.delete('careTasks', task.id);
        }
        for (const c of await t.getAllBy('taskCompletions', 'dogId', id)) await t.delete('taskCompletions', c.id);
        for (const p of await t.getAllBy('commandProgress', 'dogId', id)) await t.delete('commandProgress', p.id);
        for (const s of await t.getAllBy('trainingSessions', 'dogId', id)) await t.delete('trainingSessions', s.id);
        for (const f of await t.getAllBy('taskFeedback', 'dogId', id)) await t.delete('taskFeedback', f.id);
        for (const hw of await t.getAllBy('homework', 'dogId', id)) await t.delete('homework', hw.id);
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
    /** @param {string} dogId @param {any} input @param {{createdBy?: string|null}} [opts] */
    async createTask(dogId, input, { createdBy = null } = {}) {
      if (!dogId) throw new Error('Add a dog before adding tasks.');
      if (!(await db.get('dogs', dogId))) throw new Error('That dog profile no longer exists.');
      const { ok, errors, value } = validateTask(input);
      if (!ok) throw new ValidationError(errors);
      await checkTaskCommand(value);
      const ts = nowIso();
      const task = { id: uuid(), dogId, ...value, createdBy, archivedAt: null, createdAt: ts, updatedAt: ts };
      await db.put('careTasks', task);
      return task;
    },
    /** Replace a task's fields (whole series). @param {string} id @param {any} input */
    async updateTask(id, input) {
      const existing = await db.get('careTasks', id);
      if (!existing) throw new Error('This task no longer exists.');
      const { ok, errors, value } = validateTask({ ...existing, ...input });
      if (!ok) throw new ValidationError(errors);
      if (value.commandId !== (existing.commandId ?? null)) await checkTaskCommand(value);
      const task = { ...existing, ...value, updatedAt: nowIso() };
      if (!existing.recurrence && !isOccurrence(task, existing.startDate)) {
        // A one-off task whose day is no longer on the schedule (moved, or
        // turned into a repeating task that starts elsewhere). A day already
        // marked done must be unmarked first, as with Reschedule. Its feedback
        // moves to the new first day, so links to it still open the task.
        const target = task.recurrence
          ? (occurrenceDates(task, task.startDate, addDays(task.startDate, 400))[0] || null)
          : task.startDate;
        await db.tx(['careTasks', 'taskFeedback', 'taskCompletions'], 'readwrite', async (t) => {
          if (await t.get('taskCompletions', occurrenceKey(id, existing.startDate))) {
            throw new ValidationError({ startDate: 'Mark this task as not done before changing its date.' });
          }
          await t.put('careTasks', task);
          if (!target) return;
          for (const f of await t.getAllBy('taskFeedback', 'taskId', id)) {
            if (f.occurrenceDate === existing.startDate) await t.put('taskFeedback', { ...f, occurrenceDate: target });
          }
        });
        return task;
      }
      await db.put('careTasks', task);
      return task;
    },

    /**
     * Tasks, overrides, and completions for one dog. `filter` keeps only some
     * tasks (used to show each person only what they may see).
     * @param {string} dogId @param {{filter?: TaskFilter}} [opts]
     */
    async loadSchedule(dogId, { filter = ALL_TASKS } = {}) {
      const [allTasks, overrides, completions] = await Promise.all([
        db.getAllBy('careTasks', 'dogId', dogId),
        db.getAll('taskOverrides'),
        db.getAllBy('taskCompletions', 'dogId', dogId),
      ]);
      const tasks = allTasks.filter(filter);
      const ids = new Set(tasks.map((t) => t.id));
      return {
        tasks,
        overrides: overrides.filter((o) => ids.has(o.taskId)),
        completions: filter === ALL_TASKS ? completions : completions.filter((c) => ids.has(c.taskId)),
      };
    },
    /** @param {string} dogId @param {string} from @param {string} to @param {{filter?: TaskFilter}} [opts] */
    async getOccurrences(dogId, from, to, opts = {}) {
      const s = await repo.loadSchedule(dogId, opts);
      return buildOccurrences({ ...s, from, to });
    },
    /**
     * Pending occurrences from the last few days, ignoring days before the task existed.
     * @param {string} dogId @param {string} [ref] @param {{filter?: TaskFilter}} [opts]
     */
    async getOverdue(dogId, ref = today(), opts = {}) {
      const s = await repo.loadSchedule(dogId, opts);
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
     * For a Training task, `counts` holds what was done that day (times,
     * minutes) and how it went. With a result, the day is also added to the
     * command's practice log, so it counts towards Progress; undoing the day
     * removes that practice entry again.
     * @param {string} taskId @param {string} originalDate @param {'completed'|'skipped'} status @param {string} [note]
     * @param {{completedBy?: string|null, counts?: {reps?: any, minutes?: any, result?: any}|null}} [opts]
     */
    async setStatus(taskId, originalDate, status, note = '', { completedBy = null, counts = null } = {}) {
      const task = await db.get('careTasks', taskId);
      if (!task) throw new Error('This task no longer exists.');
      if (!isOccurrence(task, originalDate)) throw new Error('This task is not scheduled on that day.');
      const key = occurrenceKey(taskId, originalDate);
      const ov = await db.get('taskOverrides', key);
      const occ = makeOccurrence(task, originalDate, ov, null);
      if (!occ) throw new Error('This day was removed from the schedule.');
      /** @type {any} */
      let c = { reps: null, minutes: null, result: null };
      if (counts && status === 'completed') {
        const v = validateTaskCount(counts);
        if (!v.ok) throw new ValidationError(v.errors);
        c = v.value;
      }
      const previous = await db.get('taskCompletions', key);
      /** @type {any} */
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
        completedBy,
        reps: c.reps,
        minutes: c.minutes,
        result: c.result,
        sessionId: null,
      };
      /** @type {any} */
      let session = null;
      const cmd = task.commandId && status === 'completed' && c.result ? await db.get('trainingCommands', task.commandId) : null;
      if (cmd) {
        // Practice entries are seen by everyone who works with the dog, so a task
        // meant for one student keeps its title out of the note.
        const practicedOn = compare(occ.date, today()) > 0 ? today() : occ.date;
        session = {
          id: uuid(), dogId: task.dogId, commandId: cmd.id, practicedOn, result: c.result,
          reps: c.reps || null, durationMinutes: c.minutes || null,
          note: task.assigneeId ? CALENDAR_NOTE : `${CALENDAR_NOTE}: ${occ.title}`, loggedAt: nowIso(), commandNameSnapshot: cmd.name, loggedBy: completedBy, taskCompletionId: key,
        };
        record.sessionId = session.id;
      }
      await db.tx(['taskCompletions', 'trainingSessions'], 'readwrite', async (t) => {
        if (previous && previous.sessionId) await t.delete('trainingSessions', previous.sessionId);
        if (session) await t.put('trainingSessions', session);
        await t.put('taskCompletions', record);
      });
      return record;
    },
    /** Undo complete/skip, and the practice entry it added. @param {string} taskId @param {string} originalDate */
    async clearStatus(taskId, originalDate) {
      const key = occurrenceKey(taskId, originalDate);
      await db.tx(['taskCompletions', 'trainingSessions'], 'readwrite', async (t) => {
        const c = await t.get('taskCompletions', key);
        if (c && c.sessionId) await t.delete('trainingSessions', c.sessionId);
        await t.delete('taskCompletions', key);
      });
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
      if (value.commandId !== (task.commandId ?? null)) await checkTaskCommand(value);
      if (compare(value.startDate, originalDate) < 0) {
        throw new ValidationError({ startDate: 'For "this and future days", the start date cannot be earlier than the day you are editing.' });
      }
      const ts = nowIso();
      const newTask = { ...value, id: uuid(), dogId: task.dogId, createdBy: task.createdBy ?? null, archivedAt: null, createdAt: ts, updatedAt: ts };
      const oldTask = { ...task, recurrence: { ...task.recurrence, endDate: addDays(originalDate, -1) }, updatedAt: ts };
      await db.tx(['careTasks', 'taskOverrides', 'taskCompletions', 'taskFeedback'], 'readwrite', async (t) => {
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
        // Feedback about later days follows those days into the new series.
        for (const f of await t.getAllBy('taskFeedback', 'taskId', taskId)) {
          if (compare(f.occurrenceDate, originalDate) < 0) continue;
          if (isOccurrence(newTask, f.occurrenceDate)) await t.put('taskFeedback', { ...f, taskId: newTask.id });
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
        else if (file.size > MAX_VIDEO_BYTES) errors.video = 'This video is larger than 500 MB. Choose a shorter or smaller video.';
        else {
          // The screen reads the length before saving. Videos can be up to 1:30.
          const tooLong = videoLengthProblem(input.video.durationSeconds);
          if (tooLong) errors.video = tooLong;
        }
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
        const secs = Number(input.video.durationSeconds);
        if (Number.isFinite(secs) && secs > 0) command.video.durationSeconds = Math.round(secs * 10) / 10;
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
        // Built-in commands (samples and Blue Star's Handler Manual commands) stay deleted.
        wasSample = !!cmd.isSample || cmd.source === 'blue-star';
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
     * @param {{state?:string, isFavorite?:boolean, notes?:string, signOff?:any}} patch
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
      if (patch.notes !== undefined) {
        next.notes = String(patch.notes).trim();
        // When the note text itself last changed, kept apart from updatedAt,
        // which also moves on a star, a level change or a sign-off.
        if (next.notes !== (current.notes || '')) next.notesUpdatedAt = next.updatedAt;
      }
      await db.put('commandProgress', next);
      return next;
    },
    /** @param {string} dogId @param {string} commandId @param {any} input @param {{loggedBy?: string|null}} [opts] */
    async logSession(dogId, commandId, input, { loggedBy = null } = {}) {
      const cmd = await db.get('trainingCommands', commandId);
      if (!cmd) throw new Error('This command no longer exists.');
      const { ok, errors, value } = validateSession(input);
      if (!ok) throw new ValidationError(errors);
      const session = { id: uuid(), dogId, commandId, ...value, loggedAt: nowIso(), commandNameSnapshot: cmd.name, loggedBy };
      await db.put('trainingSessions', session);
      return session;
    },
    /**
     * Records that a teacher (Blue Star's trainer) reviewed and signed off a
     * command for a dog. Never changes the progress level. The name is kept
     * with the record, so it still reads right if the account is renamed or
     * turned off. Sign-offs saved before accounts existed name a trainer from
     * the old handlers-and-trainers list the same way.
     * @param {string} dogId @param {string} commandId @param {{id: string, name: string}|null} by null removes the sign-off
     */
    async signOff(dogId, commandId, by) {
      if (!(await db.get('trainingCommands', commandId))) throw new Error('This command no longer exists.');
      if (by === null) return repo.updateProgress(dogId, commandId, { signOff: null });
      if (!by || typeof by.id !== 'string' || typeof by.name !== 'string') throw new ValidationError({ trainerId: 'Sign in as a teacher to sign off.' });
      return repo.updateProgress(dogId, commandId, { signOff: { trainerId: by.id, trainerName: by.name, signedOn: today() } });
    },

    /** See linkTrainingProgramPresets above. */
    linkTrainingProgramPresets() { return linkTrainingProgramPresets(db); },

    /** @param {string} id */
    getSession(id) { return db.get('trainingSessions', id); },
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
     * @param {string} dogId @param {string|null} from @param {string} to @param {{filter?: TaskFilter}} [opts]
     */
    async getHistory(dogId, from, to, { filter = ALL_TASKS } = {}) {
      const [allCompletions, sessions, tasks] = await Promise.all([
        db.getAllBy('taskCompletions', 'dogId', dogId),
        db.getAllBy('trainingSessions', 'dogId', dogId),
        db.getAllBy('careTasks', 'dogId', dogId),
      ]);
      const allowed = new Set(tasks.filter(filter).map((t) => t.id));
      const completions = filter === ALL_TASKS ? allCompletions : allCompletions.filter((c) => allowed.has(c.taskId));
      /** @param {string} d */
      const inRange = (d) => (!from || compare(d, from) >= 0) && compare(d, to) <= 0;
      const items = [
        ...completions
          .filter((c) => inRange(c.scheduledDateSnapshot || c.occurrenceDate))
          .map((c) => ({
            kind: 'care', id: c.id, date: c.scheduledDateSnapshot || c.occurrenceDate, sortTime: c.completedAt,
            status: c.status, title: c.titleSnapshot, category: c.categorySnapshot, completedAt: c.completedAt,
            note: c.note, taskId: c.taskId, originalDate: c.occurrenceDate,
            // Who marked the day. Marks saved before accounts existed have none.
            completedBy: c.completedBy || null,
            reps: c.reps ?? null, minutes: c.minutes ?? null,
          })),
        ...sessions
          .filter((s) => inRange(s.practicedOn))
          .map((s) => ({
            kind: 'training', id: s.id, date: s.practicedOn, sortTime: s.loggedAt, result: s.result,
            durationMinutes: s.durationMinutes, reps: s.reps || null, loggedBy: s.loggedBy || null,
            // Practice saved by the training-program release named its handler.
            handlerName: s.handlerNameSnapshot || '',
            note: s.note, title: s.commandNameSnapshot, commandId: s.commandId,
            taskCompletionId: s.taskCompletionId || null,
          })),
      ];
      return items.sort((a, b) => compare(b.date, a.date) || compare(b.sortTime, a.sortTime));
    },
    /**
     * Completion rate per category for scheduled days up to today.
     * @param {string} dogId @param {string} from @param {string} to @param {{filter?: TaskFilter}} [opts]
     */
    async careStats(dogId, from, to, opts = {}) {
      const end = compare(to, today()) < 0 ? to : today();
      /** @type {Record<string,{total:number, completed:number, skipped:number}>} */
      const stats = {};
      if (compare(from, end) > 0) return stats;
      const s = await repo.loadSchedule(dogId, opts);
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
    /** Earliest date with any record for this dog. @param {string} dogId @param {{filter?: TaskFilter}} [opts] */
    async earliestDate(dogId, { filter = ALL_TASKS } = {}) {
      const tasks = (await repo.listTasks(dogId, { includeArchived: true })).filter(filter);
      const sessions = await db.getAllBy('trainingSessions', 'dogId', dogId);
      const dates = [...tasks.map((t) => t.startDate), ...sessions.map((x) => x.practicedOn)].sort();
      return dates[0] || today();
    },

    // ---------------- Feedback ----------------
    /**
     * Adds feedback about one day of a task. Feedback never changes whether
     * the task is done.
     * @param {{taskId:string, occurrenceDate:string, studentId:string|null, authorId:string, authorRole:string, body:string}} input
     */
    async addFeedback(input) {
      const task = await db.get('careTasks', input.taskId);
      if (!task) throw new Error('This task no longer exists.');
      if (!isValidDate(input.occurrenceDate) || !isOccurrence(task, input.occurrenceDate)) throw new Error('This task is not scheduled on that day.');
      const { ok, errors, value } = validateFeedback(input);
      if (!ok) throw new ValidationError(errors);
      const record = {
        id: uuid(),
        taskId: task.id,
        dogId: task.dogId,
        occurrenceDate: input.occurrenceDate,
        studentId: input.studentId || null,
        authorId: input.authorId,
        authorRole: input.authorRole,
        body: value.body,
        taskTitleSnapshot: task.title,
        createdAt: nowIso(),
      };
      await db.put('taskFeedback', record);
      return record;
    },
    /** Oldest first. @param {string} taskId */
    async listFeedbackForTask(taskId) {
      const list = await db.getAllBy('taskFeedback', 'taskId', taskId);
      return list.sort((a, b) => compare(a.createdAt, b.createdAt));
    },
    /** Newest first. @param {string} dogId */
    async listFeedbackForDog(dogId) {
      const list = await db.getAllBy('taskFeedback', 'dogId', dogId);
      return list.sort((a, b) => compare(b.createdAt, a.createdAt));
    },

    // ---------------- Library: standard tasks ----------------
    async listStandardTasks() {
      const all = await db.getAll('standardTasks');
      return all.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
    },
    /** @param {string} id */
    getStandardTask(id) { return db.get('standardTasks', id); },
    /** @param {any} input */
    async saveStandardTask(input) {
      const { ok, errors, value } = validateStandardTask(input);
      if (!ok) throw new ValidationError(errors);
      if (value.commandId && !(await db.get('trainingCommands', value.commandId))) throw new ValidationError({ commandId: 'That command no longer exists.' });
      const existing = input.id ? await db.get('standardTasks', input.id) : null;
      const all = existing ? [] : await db.getAll('standardTasks');
      const ts = nowIso();
      const rec = {
        id: uuid(), sortOrder: all.length + 1, source: 'custom', createdAt: ts,
        ...(existing || {}), ...value, updatedAt: ts,
      };
      await db.put('standardTasks', rec);
      return rec;
    },
    /** @param {string} id */
    deleteStandardTask(id) { return db.delete('standardTasks', id); },
    /** Moves one entry up (-1) or down (+1) and renumbers the list. @param {string} storeName @param {string} id @param {-1|1} dir */
    async moveLibraryItem(storeName, id, dir) {
      if (!['standardTasks', 'manualSections'].includes(storeName)) throw new Error('Unknown list.');
      await db.tx([storeName], 'readwrite', async (t) => {
        const list = (await t.getAll(storeName)).sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
        const i = list.findIndex((x) => x.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        for (const [n, item] of list.entries()) if (item.sortOrder !== n + 1) await t.put(storeName, { ...item, sortOrder: n + 1 });
      });
    },

    // ---------------- Library: handler manual ----------------
    async listManualSections() {
      const all = await db.getAll('manualSections');
      return all.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.title.localeCompare(b.title));
    },
    /** @param {string} id */
    getManualSection(id) { return db.get('manualSections', id); },
    /** @param {any} input */
    async saveManualSection(input) {
      const { ok, errors, value } = validateManualSection(input);
      if (!ok) throw new ValidationError(errors);
      const existing = input.id ? await db.get('manualSections', input.id) : null;
      const all = existing ? [] : await db.getAll('manualSections');
      const ts = nowIso();
      // After the last one: the count can repeat a number once a section is deleted.
      const last = all.reduce((m, s) => Math.max(m, Number(s.sortOrder) || 0), 0);
      const rec = { id: uuid(), sortOrder: last + 1, source: 'custom', createdAt: ts, ...(existing || {}), ...value, updatedAt: ts };
      await db.put('manualSections', rec);
      return rec;
    },
    /** @param {string} id */
    deleteManualSection(id) { return db.delete('manualSections', id); },

    // ---------------- Library: weekly homework ----------------
    /** @param {string} dogId @param {string} studentId @param {string} weekStart */
    homeworkId(dogId, studentId, weekStart) { return `${dogId}|${studentId}|${weekStart}`; },
    /** @param {string} dogId @param {string} studentId @param {string} weekStart */
    getHomework(dogId, studentId, weekStart) { return db.get('homework', repo.homeworkId(dogId, studentId, weekStart)); },
    /** Newest week first. @param {string} dogId */
    async listHomeworkForDog(dogId) {
      const list = await db.getAllBy('homework', 'dogId', dogId);
      return list.sort((a, b) => compare(b.weekStart, a.weekStart));
    },
    /**
     * Saves one week of homework for a student and dog.
     * @param {{dogId:string, studentId:string, weekStart:string, team?:string, comments?:string, checks?:string[], rows?:any[]}} input
     * @param {{updatedBy?: string|null, keepReview?: boolean}} [opts]
     */
    async saveHomework(input, { updatedBy = null } = {}) {
      if (!isValidDate(input.weekStart)) throw new ValidationError({ week: 'Choose a valid week.' });
      if (!(await db.get('dogs', input.dogId))) throw new Error('That dog profile no longer exists.');
      const weekDates = Array.from({ length: 7 }, (_, i) => addDays(input.weekStart, i));
      const { ok, errors, value } = validateHomework(input, weekDates);
      if (!ok) throw new ValidationError(errors);
      const id = repo.homeworkId(input.dogId, input.studentId, input.weekStart);
      const existing = await db.get('homework', id);
      const ts = nowIso();
      const rec = {
        id, dogId: input.dogId, studentId: input.studentId, weekStart: input.weekStart,
        review: '', reviewedBy: null, reviewedAt: null, createdAt: ts,
        ...(existing || {}), ...value, updatedAt: ts, updatedBy,
      };
      await db.put('homework', rec);
      return rec;
    },
    /** Teacher's review note on a week of homework. @param {string} id @param {string} review @param {string} reviewerId */
    async reviewHomework(id, review, reviewerId) {
      const hw = await db.get('homework', id);
      if (!hw) throw new Error('Save the homework before reviewing it.');
      const text = String(review || '').trim();
      if (text.length > 2000) throw new ValidationError({ review: 'Keep the review to 2000 characters or fewer.' });
      const rec = { ...hw, review: text, reviewedBy: reviewerId, reviewedAt: nowIso() };
      await db.put('homework', rec);
      return rec;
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
