// @ts-check
// The guarded repository: the only data API the screens get.
//
// Every operation first confirms who is signed in (reading storage each time,
// so an expired or ended session stops working immediately), then applies the
// rules in policy.js, then calls the plain repository. Operations that are not
// listed here do not exist for the screens. This is where the Student/Teacher
// boundary is enforced; the screens only hide what a person cannot use.
import { AuthError } from './accounts.js';
import { ValidationError, CALENDAR_NOTE } from './repo.js';
import {
  can, isTeacher, canSeeTask, canManageTask, canUndoCompletion, canSeeFeedback, canEditHomework,
  canSeeHomework, canDeleteSession, DISPLAY_SETTING_KEYS,
} from './policy.js';
import { buildExport, importBackup, previewImport } from './backup.js';
import { checkEmail } from '../lib/validate.js';
import { applyContentPack, validateManualPack } from './seed.js';

export const FORBIDDEN_MESSAGE = 'Your account is not allowed to do that.';

/**
 * @param {import('./repo.js').Repo} raw
 * @param {import('./accounts.js').Accounts} accounts
 * @param {{onSessionEnded?: (reason: string) => void}} [opts]
 */
export function createGuardedRepo(raw, accounts, { onSessionEnded } = {}) {
  const db = raw.db;
  /** @param {string} [message] */
  const forbidden = (message = FORBIDDEN_MESSAGE) => new AuthError(message, 'forbidden');

  /**
   * The signed-in person. Someone who signed in with a one-time PIN has no
   * password yet and may do nothing else until they choose one.
   */
  async function me() {
    const u = await meEvenWithoutPassword();
    if (u.needsPassword) throw new AuthError('Choose your password first.', 'needs_password');
    return u;
  }
  async function meEvenWithoutPassword() {
    const r = await accounts.currentSession();
    if (!r.user) {
      const reason = /** @type {any} */ (r).reason;
      try { onSessionEnded?.(reason); } catch { /* the screen will redirect */ }
      throw new AuthError(
        reason === 'expired' ? 'You were signed out after 30 minutes without use, or after 12 hours signed in. Sign in again to continue.' : 'Please sign in to continue.',
        reason,
      );
    }
    return r.user;
  }
  /** @param {string} action */
  async function need(action) {
    const u = await me();
    if (!can(u, action)) throw forbidden();
    return u;
  }
  /** @param {any} u @param {string|null} [studentId] */
  const visibleFilter = (u, studentId = null) => (/** @type {any} */ task) =>
    canSeeTask(u, task) && (!studentId || !task.assigneeId || task.assigneeId === studentId);
  /**
   * Marking a Training task done adds a practice entry, and builds before
   * this one wrote the task's title into its note ("From the calendar: ...").
   * Everyone who works with the dog reads the practice log, so a person who
   * can't see that task gets the note without the title. Stored notes are
   * left as they are, so a device can still go back to an older build.
   * @template T @param {any} u @param {T[]} items @returns {Promise<T[]>}
   */
  async function hideTaskTitles(u, items) {
    if (can(u, 'tasks.viewAll')) return items;
    /** @type {Map<string, any>} */
    const tasks = new Map();
    const out = [];
    for (const it of /** @type {any[]} */ (items)) {
      const key = typeof it.taskCompletionId === 'string' ? it.taskCompletionId : '';
      if (key && typeof it.note === 'string' && it.note.startsWith(CALENDAR_NOTE + ':')) {
        const taskId = key.slice(0, key.lastIndexOf('|'));
        if (!tasks.has(taskId)) tasks.set(taskId, (await raw.getTask(taskId)) || null);
        if (!canSeeTask(u, tasks.get(taskId))) { out.push({ ...it, note: CALENDAR_NOTE }); continue; }
      }
      out.push(it);
    }
    return /** @type {any} */ (out);
  }
  /** @param {any} u @param {string} id */
  async function visibleTask(u, id) {
    const t = await raw.getTask(id);
    return t && canSeeTask(u, t) ? t : null;
  }
  /** @param {any} u @param {string} id */
  async function manageableTask(u, id) {
    const t = await visibleTask(u, id);
    if (!t) throw new Error('This task no longer exists.');
    if (!canManageTask(u, t)) throw forbidden('Only a teacher can change this task.');
    return t;
  }
  /** Teachers may assign to an active student or to everyone (null). @param {any} assigneeId */
  async function checkAssignee(assigneeId) {
    if (!assigneeId) return;
    const a = await accounts.getUser(assigneeId);
    if (!a || a.role !== 'student' || a.active === false) throw new ValidationError({ assigneeId: 'Choose a current student, or Everyone.' });
  }
  /** Applies who-may-assign rules to task input. @param {any} u @param {any} input @param {any} [existing] */
  async function taskInputFor(u, input, existing = null) {
    if (can(u, 'tasks.assign')) {
      const assigneeId = input.assigneeId !== undefined ? input.assigneeId : existing?.assigneeId ?? null;
      // Keeping the current assignee is always allowed, even if that account
      // has since been turned off; a new assignee must be a current student.
      if ((assigneeId || null) !== (existing?.assigneeId ?? null)) await checkAssignee(assigneeId);
      return { ...input, assigneeId: assigneeId || null };
    }
    if (input.assigneeId && input.assigneeId !== u.id) throw forbidden('Students can only add tasks for themselves.');
    // What a task counts as on Home's "Monthly prevention" is a teacher's
    // choice: a student's input never sets or clears it.
    return { ...input, assigneeId: u.id, careItem: existing?.careItem ?? null };
  }
  /** id -> {name, role, active, dogIds} for everyone, so names can be shown next to feedback and dogs. */
  async function nameMap() {
    const all = await accounts.listUsers({ includeInactive: true });
    return new Map(all.map((p) => [p.id, { name: p.name, role: p.role, active: p.active !== false, dogIds: Array.isArray(p.dogIds) ? [...p.dogIds] : [] }]));
  }

  const guarded = {
    // ---------------- Session ----------------
    whoAmI: () => meEvenWithoutPassword(),
    /** @param {string} action */
    async can(action) { return can(await me(), action); },

    // ---------------- Settings ----------------
    async getSettings() { await me(); return raw.getSettings(); },
    /** @param {any} patch */
    async updateSettings(patch) {
      const u = await me();
      const keys = Object.keys(patch || {});
      if (keys.some((k) => !DISPLAY_SETTING_KEYS.includes(k)) && !can(u, 'settings.app')) throw forbidden();
      if (patch.activeDogId && !(await raw.getDog(patch.activeDogId))) throw new Error('That dog profile no longer exists.');
      return raw.updateSettings(patch);
    },

    // ---------------- Dogs ----------------
    /** @param {any} [opts] */
    async listDogs(opts) { await me(); return raw.listDogs(opts); },
    /** @param {string} id */
    async getDog(id) { await me(); return raw.getDog(id); },
    async getActiveDog() { await me(); return raw.getActiveDog(); },
    /** @param {any} input */
    async saveDog(input) { await need('dogs.manage'); return raw.saveDog(input); },
    /** @param {string} id @param {boolean} [archived] */
    async archiveDog(id, archived) { await need('dogs.manage'); return raw.archiveDog(id, archived); },
    /** @param {string} id */
    async deleteDogPermanently(id) { await need('dogs.manage'); return raw.deleteDogPermanently(id); },

    // ---------------- Tasks ----------------
    /** @param {string} dogId @param {any} [opts] */
    async listTasks(dogId, opts) {
      const u = await me();
      return (await raw.listTasks(dogId, opts)).filter((t) => canSeeTask(u, t));
    },
    /** @param {string} id */
    async getTask(id) { return visibleTask(await me(), id); },
    /** @param {string} dogId @param {any} input */
    async createTask(dogId, input) {
      const u = await need('tasks.create');
      return raw.createTask(dogId, await taskInputFor(u, input), { createdBy: u.id });
    },
    /** @param {string} id @param {any} input */
    async updateTask(id, input) {
      const u = await me();
      const t = await manageableTask(u, id);
      return raw.updateTask(id, await taskInputFor(u, input, t));
    },
    /** @param {string} dogId @param {string} from @param {string} to @param {{studentId?: string|null}} [opts] */
    async getOccurrences(dogId, from, to, { studentId = null } = {}) {
      const u = await me();
      return raw.getOccurrences(dogId, from, to, { filter: visibleFilter(u, isTeacher(u) ? studentId : null) });
    },
    /** @param {string} dogId @param {string} [ref] @param {{studentId?: string|null}} [opts] */
    async getOverdue(dogId, ref, { studentId = null } = {}) {
      const u = await me();
      return raw.getOverdue(dogId, ref, { filter: visibleFilter(u, isTeacher(u) ? studentId : null) });
    },
    /** @param {string} taskId @param {string} date */
    async getOccurrence(taskId, date) {
      const u = await me();
      return (await visibleTask(u, taskId)) ? raw.getOccurrence(taskId, date) : null;
    },
    /** @param {string} taskId */
    async listCompletionsForTask(taskId) {
      const u = await me();
      return (await visibleTask(u, taskId)) ? raw.listCompletionsForTask(taskId) : [];
    },
    /**
     * @param {string} taskId @param {string} date @param {'completed'|'skipped'} status @param {string} [note]
     * @param {{reps?: any, minutes?: any, result?: any}|null} [counts] what was done on a Training task's day
     */
    async setStatus(taskId, date, status, note, counts = null) {
      const u = await need('tasks.complete');
      if (!(await visibleTask(u, taskId))) throw new Error('This task no longer exists.');
      const occ = await raw.getOccurrence(taskId, date);
      if (occ && occ.completion && !canUndoCompletion(u, occ.completion)) throw forbidden('Someone else already marked this day. Ask a teacher to change it.');
      if (counts && !can(u, 'training.log')) throw forbidden();
      return raw.setStatus(taskId, date, status, note, { completedBy: u.id, counts });
    },
    /** @param {string} taskId @param {string} date */
    async clearStatus(taskId, date) {
      const u = await need('tasks.complete');
      if (!(await visibleTask(u, taskId))) throw new Error('This task no longer exists.');
      const occ = await raw.getOccurrence(taskId, date);
      if (occ && occ.completion && !canUndoCompletion(u, occ.completion)) throw forbidden('Only the person who marked this day, or a teacher, can undo it.');
      return raw.clearStatus(taskId, date);
    },
    /** @param {string} taskId @param {string} date @param {string} note */
    async setCompletionNote(taskId, date, note) {
      const u = await need('tasks.note');
      if (!(await visibleTask(u, taskId))) throw new Error('This task no longer exists.');
      const occ = await raw.getOccurrence(taskId, date);
      if (occ && occ.completion && !canUndoCompletion(u, occ.completion)) throw forbidden('Only the person who marked this day, or a teacher, can change its note.');
      return raw.setCompletionNote(taskId, date, note);
    },
    /** @param {string} taskId @param {string} date @param {string} newDate @param {string|null} newTime */
    async reschedule(taskId, date, newDate, newTime) {
      await manageableTask(await me(), taskId);
      return raw.reschedule(taskId, date, newDate, newTime);
    },
    /** @param {string} taskId @param {string} date @param {'one'|'future'|'all'} scope @param {any} input */
    async editOccurrence(taskId, date, scope, input) {
      const u = await me();
      const t = await manageableTask(u, taskId);
      const next = await taskInputFor(u, input, t);
      // Category and who the task is for belong to the whole series. Refuse a
      // one-day change to them instead of quietly ignoring it.
      if (scope === 'one') {
        /** @type {Record<string,string>} */
        const errors = {};
        if (next.assigneeId !== undefined && (next.assigneeId || null) !== (t.assigneeId || null)) {
          errors.assigneeId = 'Who the task is for applies to every day. Edit "This and future days" or "Every day in the series" to change it.';
        }
        if (next.category !== undefined && next.category !== t.category) {
          errors.category = 'The category applies to every day. Edit "This and future days" or "Every day in the series" to change it.';
        }
        if (Object.keys(errors).length) throw new ValidationError(errors);
      }
      return raw.editOccurrence(taskId, date, scope, next);
    },
    /** @param {string} taskId @param {string} date @param {'one'|'future'|'all'} scope */
    async deleteOccurrence(taskId, date, scope) {
      await manageableTask(await me(), taskId);
      return raw.deleteOccurrence(taskId, date, scope);
    },
    /** What the signed-in person may do with a task (for showing the right buttons). @param {any} task */
    async taskAbilities(task) {
      const u = await me();
      return { manage: canManageTask(u, task), assign: can(u, 'tasks.assign'), feedback: can(u, 'feedback.write') };
    },

    // ---------------- Feedback ----------------
    /** Feedback on a task the person may see, oldest first, with author names. @param {string} taskId */
    async listFeedback(taskId) {
      const u = await me();
      const t = await visibleTask(u, taskId);
      if (!t) return [];
      const names = await nameMap();
      return (await raw.listFeedbackForTask(taskId))
        .filter((f) => canSeeFeedback(u, f, t))
        .map((f) => ({ ...f, authorName: names.get(f.authorId)?.name || 'Former account', studentName: f.studentId ? names.get(f.studentId)?.name || 'Former student' : null }));
    },
    /** @param {{taskId:string, occurrenceDate:string, studentId?:string|null, body:string}} input */
    async addFeedback(input) {
      const u = await need('feedback.write');
      const t = await visibleTask(u, input.taskId);
      if (!t) throw new Error('This task no longer exists.');
      let studentId = null;
      if (isTeacher(u)) {
        studentId = t.assigneeId || input.studentId || null;
        if (studentId) {
          const s = await accounts.getUser(studentId);
          if (!s || s.role !== 'student') throw new ValidationError({ studentId: 'Choose a current student.' });
        }
      } else {
        studentId = u.id;
      }
      return raw.addFeedback({ taskId: t.id, occurrenceDate: input.occurrenceDate, studentId, authorId: u.id, authorRole: u.role, body: input.body });
    },
    /** Latest feedback the person may see for a dog, newest first. @param {string} dogId @param {{limit?: number, fromRole?: string}} [opts] */
    async recentFeedback(dogId, { limit = 5, fromRole } = {}) {
      const u = await me();
      const [list, tasks, names] = await Promise.all([raw.listFeedbackForDog(dogId), raw.listTasks(dogId, { includeArchived: true }), nameMap()]);
      const byId = new Map(tasks.map((t) => [t.id, t]));
      return list
        .filter((f) => (!fromRole || f.authorRole === fromRole) && canSeeFeedback(u, f, byId.get(f.taskId)))
        .slice(0, limit)
        .map((f) => ({ ...f, authorName: names.get(f.authorId)?.name || 'Former account', studentName: f.studentId ? names.get(f.studentId)?.name || 'Former student' : null }));
    },

    // ---------------- People ----------------
    /**
     * Names, roles and the dogs on each profile (no secrets), for showing
     * who wrote, marked, or was assigned what, and whose dog a dog is.
     * Teachers get everyone. A student gets themselves, the teachers, and
     * anyone who added or marked a task the student can see, so the roster
     * of other students stays private.
     */
    async peopleNames() {
      const u = await me();
      const map = await nameMap();
      const all = [...map.entries()].map(([id, p]) => ({ id, ...p }));
      if (can(u, 'people.manage')) return all;
      const [tasks, completions, homework] = await Promise.all([
        db.getAll('careTasks'), db.getAll('taskCompletions'), db.getAllBy('homework', 'studentId', u.id),
      ]);
      const visible = tasks.filter((t) => canSeeTask(u, t));
      const seen = new Set(visible.map((t) => t.id));
      const ids = new Set([u.id]);
      for (const t of visible) if (t.createdBy) ids.add(t.createdBy);
      for (const c of completions) if (c.completedBy && seen.has(c.taskId)) ids.add(c.completedBy);
      for (const hw of homework) if (hw.updatedBy) ids.add(hw.updatedBy);
      return all.filter((p) => p.role === 'teacher' || ids.has(p.id));
    },
    /** Teachers get every account; students only see themselves. */
    async listPeople() {
      const u = await me();
      if (!can(u, 'people.manage')) return [u];
      return accounts.listUsers({ includeInactive: true });
    },
    /** Active students (teachers), or yourself (students). */
    async listStudents() {
      const u = await me();
      if (!can(u, 'tasks.assign')) return u.role === 'student' ? [u] : [];
      return (await accounts.listUsers()).filter((p) => p.role === 'student');
    },
    /**
     * One account's profile: name, photo, dogs, and (for teachers and the
     * person themselves) the email address. Students may only open their own.
     * @param {string} id
     */
    async getPerson(id) {
      const u = await me();
      if (id !== u.id && !can(u, 'people.manage')) throw forbidden('You can only open your own profile.');
      const p = await accounts.getUser(id);
      if (!p) throw new Error('That account no longer exists.');
      return p;
    },
    /**
     * A teacher adds an account with a one-time PIN. The person signs in with
     * it once and then chooses their own password.
     * @param {any} input
     */
    async createPerson(input) {
      const u = await need('people.manage');
      return (await accounts.createUser(input, { createdBy: u.id, secret: 'pin' })).user;
    },
    /** @param {string} id @param {{name?: string, active?: boolean, email?: string, photo?: string|null, dogIds?: string[]}} patch */
    async updatePerson(id, patch) {
      const u = await need('people.manage');
      const target = await accounts.getUser(id);
      if (!target) throw new Error('That account no longer exists.');
      if (patch.active === false) {
        if (id === u.id) throw forbidden('You cannot turn off your own account while signed in.');
        if (target.role === 'teacher') {
          const teachers = (await accounts.listUsers()).filter((p) => p.role === 'teacher');
          if (teachers.length <= 1) throw forbidden('Keep at least one active teacher account.');
        }
      }
      return accounts.updateUser(id, patch);
    },
    /** Anyone may change their own photo and email address. @param {{photo?: string|null, email?: string}} patch */
    async updateOwnProfile(patch) {
      const u = await me();
      /** @type {any} */
      const allowed = {};
      for (const k of ['photo', 'email']) if (patch && patch[k] !== undefined) allowed[k] = patch[k];
      return accounts.updateUser(u.id, allowed);
    },
    /** A teacher gives someone a new one-time PIN. @param {string} id @param {string} pin @param {string} [pinConfirm] */
    async resetPin(id, pin, pinConfirm) {
      await need('people.manage');
      return accounts.setPin(id, pin, pinConfirm);
    },
    /**
     * Right after signing in with a one-time PIN: the person chooses their
     * password, and may add an email address for "Forgot your password?".
     * @param {string} password @param {string} [confirm] @param {string} [email]
     */
    async setFirstPassword(password, confirm, email) {
      const u = await meEvenWithoutPassword();
      if (!u.needsPassword) throw forbidden('You already have a password. Change it in Settings.');
      if (email !== undefined) {
        const { problem } = checkEmail(email);
        if (problem) throw new ValidationError({ email: problem });
      }
      await accounts.setPassword(u.id, password, confirm);
      if (email !== undefined) await accounts.updateUser(u.id, { email });
      // A teacher's own account now has a working password: the demo
      // accounts, whose sign-in details are public, go off.
      const demoTurnedOff = u.role === 'teacher' && u.demo !== true ? await accounts.turnOffDemoAccounts() : 0;
      return { ...(await accounts.getUser(u.id)), demoTurnedOff };
    },
    /** @param {string} current @param {string} password @param {string} [confirm] */
    async changeOwnPassword(current, password, confirm) {
      const u = await me();
      if (!(await accounts.verifyOwnPin(u.id, current))) throw new ValidationError({ currentPassword: 'That is not your current password.' });
      return accounts.setPassword(u.id, password, confirm);
    },
    async newRecoveryCode() {
      const u = await need('people.manage');
      return accounts.newRecoveryCode(u.id);
    },

    // ---------------- Training library ----------------
    async listCategories() { await need('library.view'); return raw.listCategories(); },
    /** @param {string} name */
    async createCategory(name) { await need('library.manage'); return raw.createCategory(name); },
    /** @param {string} id */
    async deleteCategory(id) { await need('library.manage'); return raw.deleteCategory(id); },
    async listCommands() { await need('library.view'); return raw.listCommands(); },
    /** @param {string} id */
    async getCommand(id) { await need('library.view'); return raw.getCommand(id); },
    /** @param {string} id */
    async getVideoAsset(id) { await need('library.view'); return raw.getVideoAsset(id); },
    /** @param {any} input */
    async saveCommand(input) { await need('library.manage'); return raw.saveCommand(input); },
    /** @param {string} id */
    async commandDeletionCounts(id) { await need('library.manage'); return raw.commandDeletionCounts(id); },
    /** @param {string} id */
    async deleteCommand(id) { await need('library.manage'); return raw.deleteCommand(id); },
    /** @param {any} pack @param {{markSample?: boolean}} [opts] */
    async importContentPack(pack, opts) { await need('library.manage'); return applyContentPack(raw, pack, opts); },
    /** @param {string} dogId @param {string} commandId */
    async getProgress(dogId, commandId) { await need('library.view'); return raw.getProgress(dogId, commandId); },
    /** @param {string} dogId */
    async progressMap(dogId) { await need('library.view'); return raw.progressMap(dogId); },
    /**
     * Progress level, favorite, and notes. Only these: a sign-off goes through
     * signOff, which only teachers may use.
     * @param {string} dogId @param {string} commandId @param {any} patch
     */
    async updateProgress(dogId, commandId, patch) {
      await need('training.progress');
      /** @type {any} */
      const allowed = {};
      for (const k of ['state', 'isFavorite', 'notes']) if (patch && patch[k] !== undefined) allowed[k] = patch[k];
      return raw.updateProgress(dogId, commandId, allowed);
    },
    /**
     * A teacher confirms the dog meets the command's success criteria, or
     * removes that (null). The teacher's own account is recorded.
     * @param {string} dogId @param {string} commandId @param {boolean} signed
     */
    async signOff(dogId, commandId, signed) {
      const u = await need('training.signOff');
      return raw.signOff(dogId, commandId, signed ? { id: u.id, name: u.name } : null);
    },
    /** @param {string} dogId @param {string} commandId @param {any} input */
    async logSession(dogId, commandId, input) {
      const u = await need('training.log');
      return raw.logSession(dogId, commandId, input, { loggedBy: u.id });
    },
    /** @param {string} id */
    async deleteSession(id) {
      const u = await me();
      const s = await raw.getSession(id);
      if (!s) return;
      if (!canDeleteSession(u, s)) throw forbidden('Only the person who logged this practice, or a teacher, can delete it.');
      return raw.deleteSession(id);
    },
    /** @param {string} dogId @param {any} [filter] */
    async listSessions(dogId, filter) { const u = await need('library.view'); return hideTaskTitles(u, await raw.listSessions(dogId, filter)); },
    /** @param {string} dogId */
    async lastPracticedMap(dogId) { await need('library.view'); return raw.lastPracticedMap(dogId); },
    /** @param {any} session */
    async canDeleteSessionRecord(session) { return canDeleteSession(await me(), session); },

    // ---------------- Library subsections ----------------
    async listStandardTasks() { await need('library.view'); return raw.listStandardTasks(); },
    /** @param {string} id */
    async getStandardTask(id) { await need('library.view'); return raw.getStandardTask(id); },
    /** @param {any} input */
    async saveStandardTask(input) { await need('library.manage'); return raw.saveStandardTask(input); },
    /** @param {string} id */
    async deleteStandardTask(id) { await need('library.manage'); return raw.deleteStandardTask(id); },
    /** @param {string} id @param {-1|1} dir */
    async moveStandardTask(id, dir) { await need('library.manage'); return raw.moveLibraryItem('standardTasks', id, dir); },
    async listManualSections() { await need('library.view'); return raw.listManualSections(); },
    /** @param {string} id */
    async getManualSection(id) { await need('library.view'); return raw.getManualSection(id); },
    /** @param {any} input */
    async saveManualSection(input) { await need('library.manage'); return raw.saveManualSection(input); },
    /** @param {string} id */
    async deleteManualSection(id) { await need('library.manage'); return raw.deleteManualSection(id); },
    /** @param {string} id @param {-1|1} dir */
    async moveManualSection(id, dir) { await need('library.manage'); return raw.moveLibraryItem('manualSections', id, dir); },
    /**
     * Adds sections from a handler-manual file. Sections already here (same id)
     * are kept as they are. A missing section (deleted, or new in this file)
     * goes back to its place in the manual: right after the nearest earlier
     * section of the file that is still here, or first if there is none. The
     * list is then numbered 1..n again; sections a teacher added keep their
     * place among the others.
     * @param {any} pack
     */
    async importManualPack(pack) {
      await need('library.manage');
      const problem = validateManualPack(pack);
      if (problem) throw new Error(problem);
      let added = 0;
      const ts = new Date().toISOString();
      await db.tx(['manualSections'], 'readwrite', async (t) => {
        // Same order as listManualSections shows.
        const list = (await t.getAll('manualSections'))
          .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || String(a.title).localeCompare(String(b.title)));
        const here = new Set(list.map((s) => s.id));
        const packIds = pack.sections.map((s) => `manual-${s.id}`);
        for (const [i, s] of pack.sections.entries()) {
          const id = packIds[i];
          if (here.has(id)) continue;
          const title = String(s.title).trim().slice(0, 120);
          const body = String(s.body).replace(/\r\n/g, '\n').trim();
          if (!title || !body) continue;
          let at = 0;
          for (let j = i - 1; j >= 0; j--) {
            if (!here.has(packIds[j])) continue;
            at = list.findIndex((x) => x.id === packIds[j]) + 1;
            break;
          }
          list.splice(at, 0, { id, title, body, sortOrder: null, source: 'manual-pack', createdAt: ts, updatedAt: ts });
          here.add(id);
          added++;
        }
        for (const [n, item] of list.entries()) if (item.sortOrder !== n + 1) await t.put('manualSections', { ...item, sortOrder: n + 1 });
      });
      // The manual's disclaimer and copyright line is printed on every page of
      // the paper manual. Keep it so it can be shown with the sections.
      if (typeof pack.notice === 'string' && pack.notice.trim()) {
        await raw.updateSettings({ manualNotice: pack.notice.replace(/\s+/g, ' ').trim().slice(0, 1000) });
      }
      return { added, skipped: pack.sections.length - added };
    },

    // ---------------- Weekly homework ----------------
    /** @param {string} dogId @param {string} studentId @param {string} weekStart */
    async getHomework(dogId, studentId, weekStart) {
      const u = await me();
      const hw = await raw.getHomework(dogId, studentId, weekStart);
      if (!canSeeHomework(u, hw || { studentId })) throw forbidden('You can only open your own homework.');
      return hw || null;
    },
    /** @param {string} dogId @param {{studentId?: string|null}} [opts] */
    async listHomework(dogId, { studentId = null } = {}) {
      const u = await me();
      return (await raw.listHomeworkForDog(dogId))
        .filter((hw) => canSeeHomework(u, hw) && (!studentId || hw.studentId === studentId));
    },
    /** @param {any} input */
    async saveHomework(input) {
      const u = await me();
      if (!canEditHomework(u, { studentId: input.studentId })) throw forbidden('You can only fill in your own homework.');
      const s = await accounts.getUser(input.studentId);
      if (!s || s.role !== 'student') throw new ValidationError({ studentId: 'Choose a current student.' });
      return raw.saveHomework(input, { updatedBy: u.id });
    },
    /** @param {string} id @param {string} review */
    async reviewHomework(id, review) {
      const u = await need('homework.review');
      return raw.reviewHomework(id, review, u.id);
    },

    // ---------------- History ----------------
    /** @param {string} dogId @param {string|null} from @param {string} to */
    async getHistory(dogId, from, to) {
      const u = await me();
      return hideTaskTitles(u, await raw.getHistory(dogId, from, to, { filter: visibleFilter(u) }));
    },
    /** @param {string} dogId @param {string} from @param {string} to */
    async careStats(dogId, from, to) {
      const u = await me();
      return raw.careStats(dogId, from, to, { filter: visibleFilter(u) });
    },
    /** @param {string} dogId */
    async earliestDate(dogId) {
      const u = await me();
      return raw.earliestDate(dogId, { filter: visibleFilter(u) });
    },

    // ---------------- Backup and storage ----------------
    async exportData() { await need('data.export'); return buildExport(db); },
    /** Teachers, or anyone on a device that has no accounts yet (first-run restore). */
    async canRestore() {
      if ((await accounts.countUsers()) === 0) return true;
      const r = await accounts.currentSession();
      return !!r.user && can(r.user, 'data.import');
    },
    /** @param {any} data @param {'replace'|'merge'} mode */
    async previewImport(data, mode) {
      if (!(await guarded.canRestore())) throw forbidden();
      return previewImport(db, data, mode);
    },
    /** @param {any} data @param {'replace'|'merge'} mode */
    async importData(data, mode) {
      if (!(await guarded.canRestore())) throw forbidden();
      return importBackup(db, data, mode);
    },
    async deleteAllData() { await need('data.deleteAll'); return raw.deleteAllData(); },
    async storedMediaBytes() { await need('settings.app'); return raw.storedMediaBytes(); },
  };
  return guarded;
}

/** @typedef {ReturnType<typeof createGuardedRepo>} GuardedRepo */
