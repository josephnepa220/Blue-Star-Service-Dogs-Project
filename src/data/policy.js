// @ts-check
// Who may do what. Pure functions with no storage access, so the rules are easy
// to read and to test. The guarded repository (guard.js) applies them to every
// data operation the screens use; hiding a button is never the only check.

/** Actions a role may take. Anything not listed is refused. */
export const PERMISSIONS = {
  teacher: new Set([
    'dogs.manage',
    'people.manage',
    'tasks.create', 'tasks.assign', 'tasks.manageAny', 'tasks.viewAll',
    'tasks.complete', 'tasks.note',
    'feedback.view', 'feedback.write',
    'library.view', 'library.manage',
    'training.log', 'training.progress', 'training.deleteAnySession', 'training.signOff',
    'homework.viewAll', 'homework.editAny', 'homework.review',
    'progress.view',
    'settings.display', 'settings.app',
    'data.export', 'data.import', 'data.deleteAll',
  ]),
  student: new Set([
    'tasks.create', 'tasks.complete', 'tasks.note',
    'feedback.view', 'feedback.write',
    'library.view',
    'training.log', 'training.progress',
    'homework.editOwn',
    'progress.view',
    'settings.display',
  ]),
};

/** Settings any signed-in person may change on a shared device. */
export const DISPLAY_SETTING_KEYS = ['textSize', 'textScale', 'theme', 'hour12', 'firstDayOfWeek', 'activeDogId'];

/** @param {any} user @param {string} action */
export function can(user, action) {
  if (!user || user.active === false) return false;
  const set = /** @type {Record<string, Set<string>>} */ (PERMISSIONS)[user.role];
  return !!set && set.has(action);
}

/** @param {any} user */
export const isTeacher = (user) => !!user && user.role === 'teacher' && user.active !== false;

/**
 * Students see tasks assigned to them and tasks for everyone (no assignee).
 * Teachers see all tasks.
 * @param {any} user @param {any} task
 */
export function canSeeTask(user, task) {
  if (!user || !task) return false;
  if (can(user, 'tasks.viewAll')) return true;
  return !task.assigneeId || task.assigneeId === user.id;
}

/**
 * Editing, rescheduling, and deleting a task. Teachers may manage any task.
 * Students may manage only tasks they created for themselves.
 * @param {any} user @param {any} task
 */
export function canManageTask(user, task) {
  if (!user || !task) return false;
  if (can(user, 'tasks.manageAny')) return true;
  return task.createdBy === user.id && task.assigneeId === user.id;
}

/**
 * Undoing a completion. Teachers may undo any; students only their own.
 * @param {any} user @param {any} completion
 */
export function canUndoCompletion(user, completion) {
  if (!user || !completion) return false;
  if (can(user, 'tasks.manageAny')) return true;
  return completion.completedBy === user.id;
}

/**
 * Feedback is private between teachers and the student it is about. Feedback
 * with no student (on a task for everyone) is visible to every student who can
 * see the task.
 * @param {any} user @param {any} feedback @param {any} task
 */
export function canSeeFeedback(user, feedback, task) {
  if (!can(user, 'feedback.view') || !feedback) return false;
  if (isTeacher(user)) return true;
  if (!canSeeTask(user, task)) return false;
  return !feedback.studentId || feedback.studentId === user.id;
}

/** @param {any} user @param {any} homework */
export function canEditHomework(user, homework) {
  if (can(user, 'homework.editAny')) return true;
  return can(user, 'homework.editOwn') && !!homework && homework.studentId === user.id;
}

/** @param {any} user @param {any} homework */
export function canSeeHomework(user, homework) {
  if (can(user, 'homework.viewAll')) return true;
  return !!user && !!homework && homework.studentId === user.id;
}

/** @param {any} user @param {any} session */
export function canDeleteSession(user, session) {
  if (can(user, 'training.deleteAnySession')) return true;
  return !!user && !!session && session.loggedBy === user.id;
}
