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

export const PROGRESS_STATES = [
  { id: 'not_started', label: 'Not started' },
  { id: 'learning', label: 'Learning' },
  { id: 'practicing', label: 'Practicing' },
  { id: 'mastered', label: 'Mastered' },
];
/** @param {string} id */
export function progressLabel(id) {
  return PROGRESS_STATES.find((p) => p.id === id)?.label ?? 'Not started';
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

export const PERSON_ROLES = [
  { id: 'handler', label: 'Handler' },
  { id: 'trainer', label: 'Trainer' },
];
/** @param {string} id */
export function roleLabel(id) {
  return PERSON_ROLES.find((r) => r.id === id)?.label ?? 'Handler';
}

/** @param {unknown} v */
const str = (v) => (typeof v === 'string' ? v.trim() : '');
/** Optional record ID: a non-empty string, or null. @param {unknown} v */
const optionalId = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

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

  return result(errors, {
    title,
    category,
    startDate,
    time,
    durationMinutes: duration === undefined || Number.isNaN(duration) ? null : duration,
    location,
    notes,
    recurrence,
  });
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
  return result(errors, { name, birthDate, breed, notes, photo, handlerId: optionalId(input.handlerId), trainerId: optionalId(input.trainerId) });
}

/** A handler or trainer in the training program. @param {any} input */
export function validatePerson(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const name = str(input.name);
  if (!name) errors.name = 'Enter a name.';
  else if (name.length > 60) errors.name = 'Keep the name to 60 characters or fewer.';
  const role = PERSON_ROLES.some((r) => r.id === input.role) ? input.role : '';
  if (!role) errors.role = 'Choose handler or trainer.';
  const notes = str(input.notes);
  if (notes.length > 2000) errors.notes = 'Keep notes to 2000 characters or fewer.';
  return result(errors, { name, role, notes });
}

/** Daily homework a trainer assigns for one command. @param {any} input */
export function validateHomework(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const reps = optionalInt(input.repsPerDay);
  if (Number.isNaN(reps) || (reps !== undefined && (reps < 1 || reps > 200))) errors.repsPerDay = 'Enter repetitions between 1 and 200, or leave it blank.';
  const minutes = optionalInt(input.minutesPerDay);
  if (Number.isNaN(minutes) || (minutes !== undefined && (minutes < 1 || minutes > 240))) errors.minutesPerDay = 'Enter minutes between 1 and 240, or leave it blank.';
  if (!errors.repsPerDay && !errors.minutesPerDay && reps === undefined && minutes === undefined) {
    errors.repsPerDay = 'Enter repetitions, minutes, or both.';
  }
  const ok = (/** @type {number|undefined} */ n) => (n === undefined || Number.isNaN(n) ? null : n);
  return result(errors, { repsPerDay: ok(reps), minutesPerDay: ok(minutes) });
}

/** One line of the behavior checklist. @param {any} input */
export function validateBehavior(input) {
  /** @type {Record<string,string>} */
  const errors = {};
  const name = str(input.name);
  if (!name) errors.name = 'Enter the behavior.';
  else if (name.length > 80) errors.name = 'Keep it to 80 characters or fewer.';
  return result(errors, { name });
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
    handlerId: optionalId(input.handlerId),
  });
}
