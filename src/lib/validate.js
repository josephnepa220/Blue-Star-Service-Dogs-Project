// @ts-check
// Input validation. Each validator returns { ok, errors, value } where errors
// maps a field name to a plain-English message and value is the cleaned record.
import { isValidDate, isValidTime, compare, today } from './dates.js';
import { parseVideoInput } from './video.js';

export const CATEGORIES = [
  { id: 'feeding', label: 'Feeding' },
  { id: 'walk', label: 'Walk' },
  { id: 'grooming', label: 'Grooming' },
  { id: 'medication', label: 'Medication' },
  { id: 'training', label: 'Training' },
  { id: 'appointment', label: 'Appointment' },
  { id: 'other', label: 'Other' },
];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

/** @param {string} id */
export function categoryLabel(id) {
  return CATEGORIES.find((c) => c.id === id)?.label ?? 'Other';
}

/**
 * Care items Blue Star tracks on their own. The handler manual says:
 * "Heartworm and Flea Prevention must be given monthly. The medications will
 * be supplied to the Prison from Blue Star." The ids match the health boxes
 * on the Weekly Homework sheet.
 */
export const MANUAL_PREVENTION_RULE = 'Heartworm and Flea Prevention must be given monthly. The medications will be supplied to the Prison from Blue Star.';
export const CARE_ITEMS = [
  { id: 'heartworm-prevention', label: 'Heartworm prevention' },
  { id: 'flea-tick-prevention', label: 'Flea/tick prevention' },
];
/** One task for an all-in-one product, which counts as a dose of both items. */
export const CARE_ITEM_BOTH = { id: 'heartworm-flea-tick-prevention', label: 'Heartworm and flea/tick prevention (all-in-one)' };
/** Every value a task's careItem may hold. */
export const CARE_ITEM_IDS = [...CARE_ITEMS.map((c) => c.id), CARE_ITEM_BOTH.id];
/** @param {string} id */
export function careItemLabel(id) {
  if (id === CARE_ITEM_BOTH.id) return CARE_ITEM_BOTH.label;
  return CARE_ITEMS.find((c) => c.id === id)?.label ?? '';
}
/**
 * Whether a task marked `careItem` counts as a dose of the Home item `itemId`.
 * @param {string|null|undefined} careItem @param {string} itemId
 */
export function careItemCovers(careItem, itemId) {
  if (!CARE_ITEMS.some((c) => c.id === itemId)) return false;
  return careItem === itemId || careItem === CARE_ITEM_BOTH.id;
}

/**
 * A command's progress level for a dog. The first four are the path a skill
 * moves along. "Needs improvement" marks a skill that has slipped or needs
 * more work, whatever level it had reached. Records saved before it existed
 * keep their level, so nothing needs converting. `tone` picks the badge color.
 */
export const PROGRESS_STATES = [
  { id: 'not_started', label: 'Not started', tone: '' },
  { id: 'learning', label: 'Learning', tone: 'warn' },
  { id: 'practicing', label: 'Practicing', tone: 'info' },
  { id: 'needs_improvement', label: 'Needs improvement', tone: 'danger' },
  { id: 'mastered', label: 'Mastered', tone: 'success' },
];
/** Order for summaries and counts: strongest first, then what needs attention. */
export const PROGRESS_SUMMARY_ORDER = ['mastered', 'practicing', 'learning', 'needs_improvement', 'not_started'];
/** @param {string} id */
export function progressLabel(id) {
  return PROGRESS_STATES.find((p) => p.id === id)?.label ?? 'Not started';
}
/** Badge classes for a progress level. @param {string} id */
export function progressBadgeClass(id) {
  const tone = PROGRESS_STATES.find((p) => p.id === id)?.tone;
  return tone ? `badge badge-${tone}` : 'badge';
}
/**
 * Counts commands at each level. Unknown or missing levels count as Not started.
 * @param {any[]} commands @param {Map<string, any>} progress by command id
 * @returns {Record<string, number>}
 */
export function countProgress(commands, progress) {
  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(PROGRESS_STATES.map((p) => [p.id, 0]));
  for (const c of commands) {
    const s = progress.get(c.id)?.state;
    counts[s && s in counts ? s : 'not_started'] += 1;
  }
  return counts;
}

export const RESULTS = [
  { id: 'struggled', label: 'Struggled' },
  { id: 'okay', label: 'Okay' },
  { id: 'good', label: 'Good' },
];
/** @param {string} id */
export function resultLabel(id) {
  return RESULTS.find((r) => r.id === id)?.label ?? id;
}

/** @param {unknown} v */
const str = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Parses an optional whole number. Returns undefined for blank, NaN for invalid.
 * @param {unknown} v
 */
function optionalInt(v) {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isInteger(n) ? n : NaN;
}

/** @param {Record<string,string>} errors */
const result = (errors, value) => ({ ok: Object.keys(errors).length === 0, errors, value });

/**
 * @param {any} input
 * @param {{requireRecurrenceFields?: boolean}} [opts]
 */
export function validateTask(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const title = str(input.title);
  if (!title) errors.title = 'Enter a name for this task.';
  else if (title.length > 80) errors.title = 'Keep the name to 80 characters or fewer.';

  const category = CATEGORY_IDS.includes(input.category) ? input.category : '';
  if (!category) errors.category = 'Choose a category.';

  const startDate = input.startDate;
  if (!isValidDate(startDate)) errors.startDate = 'Choose a valid date.';

  const time = input.time ? String(input.time) : null;
  if (time && !isValidTime(time)) errors.time = 'Enter a valid time, or tick "Any time".';

  const duration = optionalInt(input.durationMinutes);
  if (Number.isNaN(duration) || (duration !== undefined && (duration < 1 || duration > 1440))) {
    errors.durationMinutes = 'Enter minutes between 1 and 1440, or leave it blank.';
  }

  const location = str(input.location);
  if (location.length > 120) errors.location = 'Keep the location to 120 characters or fewer.';
  const notes = str(input.notes);
  if (notes.length > 2000) errors.notes = 'Keep notes to 2000 characters or fewer.';

  let recurrence = null;
  if (input.recurrence && input.recurrence.frequency) {
    const r = input.recurrence;
    const frequency = ['daily', 'weekly', 'monthly'].includes(r.frequency) ? r.frequency : '';
    if (!frequency) errors.recurrence = 'Choose how often it repeats.';
    const interval = optionalInt(r.interval) ?? 1;
    if (Number.isNaN(interval) || interval < 1 || interval > 99) errors.interval = 'Enter a number from 1 to 99.';
    /** @type {any} */
    const rec = { frequency, interval: Number.isNaN(interval) ? 1 : interval, endDate: null };
    if (frequency === 'weekly') {
      const days = Array.isArray(r.weekdays) ? [...new Set(r.weekdays.map(Number))].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b) : [];
      if (!days.length) errors.weekdays = 'Choose at least one day of the week.';
      rec.weekdays = days;
    }
    if (frequency === 'monthly') {
      const dom = optionalInt(r.dayOfMonth);
      if (dom === undefined || Number.isNaN(dom) || dom < 1 || dom > 31) errors.dayOfMonth = 'Enter a day from 1 to 31.';
      rec.dayOfMonth = dom;
    }
    if (r.endDate) {
      if (!isValidDate(r.endDate)) errors.endDate = 'Choose a valid end date.';
      else if (isValidDate(startDate) && compare(r.endDate, startDate) < 0) errors.endDate = 'The end date must be on or after the start date.';
      else rec.endDate = r.endDate;
    }
    recurrence = rec;
  }

  const assigneeId = typeof input.assigneeId === 'string' && input.assigneeId.trim() ? input.assigneeId.trim() : null;
  // Marks a task as one of Blue Star's monthly prevention items, so Home can
  // show when it was last given. Anything else is dropped.
  const careItem = CARE_ITEM_IDS.includes(input.careItem) ? input.careItem : null;

  // A Training task names the command to practice and, like the weekly
  // homework sheet, a daily goal: how many times, and/or how many minutes.
  const training = category === 'training';
  const commandId = training && typeof input.commandId === 'string' && input.commandId.trim() ? input.commandId.trim() : null;
  const targetReps = training ? optionalInt(input.targetReps) : undefined;
  if (Number.isNaN(targetReps) || (targetReps !== undefined && (targetReps < 1 || targetReps > 999))) errors.targetReps = 'Enter a number of times from 1 to 999, or leave it blank.';
  const targetMinutes = training ? optionalInt(input.targetMinutes) : undefined;
  if (Number.isNaN(targetMinutes) || (targetMinutes !== undefined && (targetMinutes < 1 || targetMinutes > 600))) errors.targetMinutes = 'Enter minutes from 1 to 600, or leave it blank.';
  const okInt = (/** @type {number|undefined} */ n) => (n === undefined || Number.isNaN(n) ? null : n);

  return result(errors, {
    title,
    category,
    startDate,
    time,
    durationMinutes: duration === undefined || Number.isNaN(duration) ? null : duration,
    location,
    notes,
    recurrence,
    assigneeId,
    careItem,
    commandId,
    targetReps: okInt(targetReps),
    targetMinutes: okInt(targetMinutes),
  });
}

/**
 * What a student did on one day of a Training task: times, minutes, and how
 * it went. All optional; blank means not counted.
 * @param {any} input
 */
export function validateTaskCount(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const reps = optionalInt(input?.reps);
  if (Number.isNaN(reps) || (reps !== undefined && (reps < 0 || reps > 999))) errors.reps = 'Enter a number of times from 0 to 999, or leave it blank.';
  const minutes = optionalInt(input?.minutes);
  if (Number.isNaN(minutes) || (minutes !== undefined && (minutes < 0 || minutes > 600))) errors.minutes = 'Enter minutes from 0 to 600, or leave it blank.';
  const resultId = RESULTS.some((r) => r.id === input?.result) ? input.result : null;
  const ok = (/** @type {number|undefined} */ n) => (n === undefined || Number.isNaN(n) ? null : n);
  return result(errors, { reps: ok(reps), minutes: ok(minutes), result: resultId });
}

/** @param {any} input */
export function validateDog(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const name = str(input.name);
  if (!name) errors.name = "Enter your dog's name.";
  else if (name.length > 60) errors.name = 'Keep the name to 60 characters or fewer.';
  const birthDate = input.birthDate || null;
  if (birthDate && !isValidDate(birthDate)) errors.birthDate = 'Choose a valid date.';
  else if (birthDate && compare(birthDate, today()) > 0) errors.birthDate = 'The birth date cannot be in the future.';
  const breed = str(input.breed);
  if (breed.length > 60) errors.breed = 'Keep the breed to 60 characters or fewer.';
  const notes = str(input.notes);
  if (notes.length > 2000) errors.notes = 'Keep notes to 2000 characters or fewer.';
  const photo = input.photo ?? null;
  if (photo && typeof Blob !== 'undefined' && photo instanceof Blob) {
    if (!photo.type.startsWith('image/')) errors.photo = 'Choose an image file.';
    else if (photo.size > 5 * 1024 * 1024) errors.photo = 'Choose a photo smaller than 5 MB.';
  }
  return result(errors, { name, birthDate, breed, notes, photo });
}

/** Splits a textarea into trimmed non-empty lines. @param {unknown} v */
export function lines(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v ?? '').split(/\r?\n/).map((x) => x.replace(/^\s*(\d+[.)]|[-*•])\s+/, '').trim()).filter(Boolean);
}

/** @param {any} input */
export function validateCommand(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const name = str(input.name);
  if (!name) errors.name = 'Enter the command name.';
  else if (name.length > 60) errors.name = 'Keep the name to 60 characters or fewer.';
  const categoryId = str(input.categoryId);
  if (!categoryId) errors.categoryId = 'Choose a category.';
  const summary = str(input.summary);
  if (!summary) errors.summary = 'Add a short description.';
  else if (summary.length > 300) errors.summary = 'Keep the description to 300 characters or fewer.';
  const steps = lines(input.steps);
  if (!steps.length) errors.steps = 'Add at least one step.';
  else if (steps.some((s) => s.length > 500)) errors.steps = 'Keep each step to 500 characters or fewer.';
  const successCriteria = lines(input.successCriteria);
  if (!successCriteria.length) errors.successCriteria = 'Describe what success looks like.';
  const troubleshooting = (Array.isArray(input.troubleshooting) ? input.troubleshooting : [])
    .map((t) => ({ problem: str(t?.problem), fix: str(t?.fix) }))
    .filter((t) => t.problem || t.fix);
  if (troubleshooting.some((t) => !t.problem || !t.fix)) errors.troubleshooting = 'Fill in both the problem and what to try, or remove the row.';
  const safetyNote = str(input.safetyNote);

  let video = { type: 'none' };
  const v = input.video || { type: 'none' };
  if (v.type === 'file') {
    if (!v.assetId && !v.pendingFile) errors.video = 'Choose a video file.';
    video = v;
  } else if (v.type === 'url' || v.type === 'embed' || v.type === 'link') {
    const raw = v.type === 'link' ? v.raw : v.type === 'url' ? v.url : null;
    if (raw !== null && raw !== undefined) {
      const parsed = parseVideoInput(raw);
      if (!parsed.ok) errors.video = parsed.error;
      else video = parsed.value;
    } else if (v.type === 'embed' && (v.provider === 'youtube' || v.provider === 'vimeo') && v.videoId) {
      video = { type: 'embed', provider: v.provider, videoId: v.videoId };
    } else {
      errors.video = 'Paste a video link.';
    }
  }

  return result(errors, { name, categoryId, summary, steps, successCriteria, troubleshooting, safetyNote, video });
}

/** @param {any} input */
export function validateSession(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const practicedOn = input.practicedOn;
  if (!isValidDate(practicedOn)) errors.practicedOn = 'Choose a valid date.';
  else if (compare(practicedOn, today()) > 0) errors.practicedOn = 'The practice date cannot be in the future.';
  const duration = optionalInt(input.durationMinutes);
  if (Number.isNaN(duration) || (duration !== undefined && (duration < 1 || duration > 240))) {
    errors.durationMinutes = 'Enter minutes between 1 and 240, or leave it blank.';
  }
  const reps = optionalInt(input.reps);
  if (Number.isNaN(reps) || (reps !== undefined && (reps < 1 || reps > 500))) {
    errors.reps = 'Enter repetitions between 1 and 500, or leave it blank.';
  }
  const resultId = RESULTS.some((r) => r.id === input.result) ? input.result : '';
  if (!resultId) errors.result = 'Choose how the session went.';
  const note = str(input.note);
  if (note.length > 2000) errors.note = 'Keep the note to 2000 characters or fewer.';
  return result(errors, {
    practicedOn,
    durationMinutes: duration === undefined || Number.isNaN(duration) ? null : duration,
    reps: reps === undefined || Number.isNaN(reps) ? null : reps,
    result: resultId,
    note,
  });
}

// ---------------- Accounts ----------------

export const ROLES = [
  { id: 'student', label: 'Student' },
  { id: 'teacher', label: 'Teacher' },
];
/** @param {string} id */
export function roleLabel(id) {
  return ROLES.find((r) => r.id === id)?.label ?? 'Unknown';
}
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
/** Fewest digits in a PIN a teacher hands out. */
export const MIN_PIN = { student: 4, teacher: 6 };
export const MAX_PIN = 8;
/** Fewest characters in a password a person sets for themselves. */
export const MIN_PASSWORD = 6;

/**
 * Lower-cases and trims a sign-in name. Spaces are dropped, so "Joe Blue"
 * and "joeblue" are the same sign-in name.
 * @param {unknown} v
 */
export const normalizeUsername = (v) => str(v).toLowerCase().replace(/\s+/g, '');

const EASY = ['1234', '12345', '123456', '1234567', '12345678', '0000', '000000', 'password', 'qwerty', 'abc123', 'letmein', 'bluestar'];
/** @param {string} p */
const tooEasy = (p) => /^(.)\1+$/.test(p) || EASY.includes(p.toLowerCase());

/**
 * A PIN a teacher sets for someone: numbers only. It works once, to sign in
 * and make a password. Returns an error message or ''.
 * @param {unknown} pin @param {string} role
 */
export function pinProblem(pin, role) {
  const p = typeof pin === 'string' ? pin.trim() : '';
  const min = role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student;
  if (!p) return 'Enter a PIN.';
  if (!/^\d+$/.test(p)) return 'A PIN uses numbers only.';
  if (p.length < min) return `Use at least ${min} digits${role === 'teacher' ? ' for a teacher account' : ''}.`;
  if (p.length > MAX_PIN) return `Keep the PIN to ${MAX_PIN} digits or fewer.`;
  if (tooEasy(p)) return 'That PIN is too easy to guess. Choose another.';
  return '';
}

/**
 * A password a person sets for themselves. Returns an error message or ''.
 * @param {unknown} password
 */
export function passwordProblem(password) {
  const p = typeof password === 'string' ? password : '';
  if (!p) return 'Enter a password.';
  if (p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (p.length > 64) return 'Keep it to 64 characters or fewer.';
  if (tooEasy(p)) return 'That password is too easy to guess. Choose another.';
  return '';
}

/**
 * The rule accounts made before one-time PINs followed: a PIN or password of
 * any characters that keeps working. Only used inside the data layer.
 * @param {unknown} pin @param {string} role
 */
export function legacySecretProblem(pin, role) {
  const p = typeof pin === 'string' ? pin : '';
  const min = role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student;
  if (!p) return 'Enter a PIN or password.';
  if (p.length < min) return `Use at least ${min} characters${role === 'teacher' ? ' for a teacher account' : ''}.`;
  if (p.length > 64) return 'Keep it to 64 characters or fewer.';
  if (tooEasy(p)) return 'That PIN is too easy to guess. Choose another.';
  return '';
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** An optional email address. Returns { problem, value }. @param {unknown} v */
export function checkEmail(v) {
  const value = str(v).toLowerCase();
  if (!value) return { problem: '', value: '' };
  if (value.length > 120 || !EMAIL_RE.test(value)) return { problem: 'Enter an email address like name@example.com, or leave it blank.', value };
  return { problem: '', value };
}

/**
 * @param {any} input
 * @param {{requirePin?: boolean, secret?: 'pin'|'password'|'legacy'}} [opts]
 *   secret: which secret the account starts with. 'pin' is a one-time PIN a
 *   teacher hands out; 'password' is one the person chose; 'legacy' is the
 *   older reusable PIN or password.
 */
export function validateUser(input, { requirePin = true, secret = 'legacy' } = {}) {
  /** @type {Record<string,string>} */
  const errors = {};
  const role = ROLES.some((r) => r.id === input.role) ? input.role : '';
  if (!role) errors.role = 'Choose Student or Teacher.';
  const name = str(input.name);
  if (!name) errors.name = 'Enter the person’s name.';
  else if (name.length > 60) errors.name = 'Keep the name to 60 characters or fewer.';
  const username = normalizeUsername(input.username);
  if (!username) errors.username = 'Enter a sign-in name.';
  else if (!USERNAME_RE.test(username)) errors.username = 'Use 3 to 30 lowercase letters, numbers, dots, dashes, or underscores, starting with a letter or number.';
  if (requirePin) {
    if (secret === 'password') {
      const problem = passwordProblem(input.password);
      if (problem) errors.password = problem;
      else if (input.passwordConfirm !== undefined && input.passwordConfirm !== input.password) errors.passwordConfirm = 'The two passwords do not match.';
      else if (normalizeUsername(input.password) === username) errors.password = 'Your password cannot be your sign-in name.';
    } else {
      const pin = secret === 'pin' && typeof input.pin === 'string' ? input.pin.trim() : input.pin;
      const problem = secret === 'pin' ? pinProblem(pin, role || 'student') : legacySecretProblem(pin, role || 'student');
      const confirm = secret === 'pin' && typeof input.pinConfirm === 'string' ? input.pinConfirm.trim() : input.pinConfirm;
      if (problem) errors.pin = problem;
      else if (confirm !== undefined && confirm !== pin) errors.pinConfirm = 'The two PINs do not match.';
    }
  }
  const email = checkEmail(input.email);
  if (email.problem) errors.email = email.problem;
  return result(errors, { role, name, username, email: email.value });
}

// ---------------- Feedback ----------------

/** @param {any} input */
export function validateFeedback(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const body = str(input.body);
  if (!body) errors.body = 'Write your feedback first.';
  else if (body.length > 1000) errors.body = 'Keep feedback to 1000 characters or fewer.';
  return result(errors, { body });
}

// ---------------- Library subsections ----------------

/** @param {any} input */
export function validateStandardTask(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const name = str(input.name);
  if (!name) errors.name = 'Enter the task name.';
  else if (name.length > 60) errors.name = 'Keep the name to 60 characters or fewer.';
  const description = str(input.description);
  if (!description) errors.description = 'Describe what the dog does.';
  else if (description.length > 500) errors.description = 'Keep the description to 500 characters or fewer.';
  const commandId = typeof input.commandId === 'string' && input.commandId ? input.commandId : null;
  return result(errors, { name, description, commandId });
}

/** @param {any} input */
export function validateManualSection(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const title = str(input.title);
  if (!title) errors.title = 'Enter a section title.';
  else if (title.length > 120) errors.title = 'Keep the title to 120 characters or fewer.';
  const body = typeof input.body === 'string' ? input.body.replace(/\r\n/g, '\n').trim() : '';
  if (!body) errors.body = 'Add the section text.';
  else if (body.length > 60000) errors.body = 'This section is too long. Split it into smaller sections.';
  return result(errors, { title, body });
}

/**
 * Behaviors and health checks from Blue Star's Weekly Homework sheet. The words
 * match the sheet; capitalization and spacing were made consistent (for
 * example the sheet's "Nuisance Barking" reads "Nuisance barking").
 * `group` only controls layout; the paper sheet has three unheaded columns.
 */
export const HOMEWORK_CHECKS = [
  { id: 'pottied', label: 'Pottied', group: 'behavior' },
  { id: 'basic-command-compliant', label: 'Basic Command Compliant', group: 'behavior' },
  { id: 'happy', label: 'Happy', group: 'behavior' },
  { id: 'excited', label: 'Excited', group: 'behavior' },
  { id: 'curious', label: 'Curious', group: 'behavior' },
  { id: 'engaging-emotional-status', label: 'Engaging emotional status', group: 'behavior' },
  { id: 'energetic', label: 'Energetic', group: 'behavior' },
  { id: 'sleeps-a-lot', label: 'Sleeps a lot', group: 'behavior' },
  { id: 'nervous', label: 'Nervous', group: 'behavior' },
  { id: 'confident', label: 'Confident', group: 'behavior' },
  { id: 'nuisance-barking', label: 'Nuisance barking', group: 'behavior' },
  { id: 'ocd-behaviors', label: 'OCD behaviors (pacing/licking)', group: 'behavior' },
  { id: 'possessive', label: 'Possessive of food/toy/person', group: 'behavior' },
  { id: 'friendly', label: 'Friendly', group: 'behavior' },
  { id: 'showed-fear', label: 'Showed fear', group: 'behavior' },
  { id: 'ate-drank', label: 'Ate/Drank', group: 'behavior' },
  { id: 'heartworm-prevention', label: 'Heartworm prevention', group: 'health' },
  { id: 'flea-tick-prevention', label: 'Flea/tick prevention', group: 'health' },
];
export const HOMEWORK_CHECK_IDS = HOMEWORK_CHECKS.map((c) => c.id);
export const HOMEWORK_MAX_ROWS = 30;

/** Parses a whole number in [0, max]; blank is 0. Returns NaN when invalid. @param {unknown} v @param {number} max */
function count(v, max) {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= 0 && n <= max ? n : NaN;
}

/**
 * One week's homework. rows[].days is keyed by 'YYYY-MM-DD' within the week.
 * @param {any} input @param {string[]} weekDates the 7 dates of the week
 */
export function validateHomework(input, weekDates) {
  /** @type {Record<string,string>} */
  const errors = {};
  const team = str(input.team);
  if (team.length > 120) errors.team = 'Keep the team name to 120 characters or fewer.';
  const comments = str(input.comments);
  if (comments.length > 4000) errors.comments = 'Keep comments to 4000 characters or fewer.';
  const checks = Array.isArray(input.checks) ? [...new Set(input.checks.filter((c) => HOMEWORK_CHECK_IDS.includes(c)))] : [];
  const rowsIn = Array.isArray(input.rows) ? input.rows : [];
  if (rowsIn.length > HOMEWORK_MAX_ROWS) errors.rows = `Keep it to ${HOMEWORK_MAX_ROWS} tasks per week.`;
  const rows = [];
  for (const [i, r] of rowsIn.slice(0, HOMEWORK_MAX_ROWS).entries()) {
    const label = str(r?.label);
    if (!label) { errors[`row-${i}`] = 'Name the task, or remove the row.'; continue; }
    if (label.length > 60) { errors[`row-${i}`] = 'Keep the task name to 60 characters or fewer.'; continue; }
    /** @type {Record<string,{times:number, minutes:number}>} */
    const days = {};
    for (const d of weekDates) {
      const cell = r?.days?.[d] || {};
      // The manual asks for some things, like name recall, at least 100 times a day.
      const times = count(cell.times, 999);
      const minutes = count(cell.minutes, 600);
      if (Number.isNaN(times)) errors[`cell-${i}-${d}-times`] = 'Times must be a whole number from 0 to 999.';
      if (Number.isNaN(minutes)) errors[`cell-${i}-${d}-minutes`] = 'Minutes must be a whole number from 0 to 600.';
      if (!Number.isNaN(times) && !Number.isNaN(minutes) && (times || minutes)) days[d] = { times, minutes };
    }
    rows.push({
      id: typeof r?.id === 'string' && r.id ? r.id : `row-${i}`,
      label,
      standardTaskId: typeof r?.standardTaskId === 'string' && r.standardTaskId ? r.standardTaskId : null,
      days,
    });
  }
  return result(errors, { team, comments, checks, rows });
}

/** Total minutes across a homework week. @param {{rows:{days:Record<string,{minutes:number}>}[]}} hw */
export function homeworkTotalMinutes(hw) {
  let n = 0;
  for (const r of hw.rows || []) for (const c of Object.values(r.days || {})) n += Number(c.minutes) || 0;
  return n;
}
