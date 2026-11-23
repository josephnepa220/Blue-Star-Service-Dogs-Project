// @ts-check
// Repeat engine. Pure functions: given tasks, overrides and completions it
// returns the occurrences for a date range. Nothing here touches storage.
import {
  compare, diffDays, weekday, startOfWeek, parts, fmt, daysInMonth,
  toDayNum, fromDayNum, isoToLocalDate, formatDate, weekdayName,
} from './dates.js';
import { occurrenceKey } from './ids.js';

/**
 * @typedef {{frequency:'daily'|'weekly'|'monthly', interval:number, weekdays?:number[], dayOfMonth?:number, endDate?:string|null}} Recurrence
 * @typedef {{id:string, dogId:string, title:string, category:string, startDate:string, time:string|null,
 *   durationMinutes:number|null, location:string, notes:string, recurrence:Recurrence|null,
 *   archivedAt:string|null, createdAt:string, updatedAt:string}} CareTask
 * @typedef {{id:string, taskId:string, originalDate:string, newDate?:string, newTime?:string|null,
 *   cancelled?:boolean, changes?:{title?:string, notes?:string, location?:string, durationMinutes?:number|null}}} TaskOverride
 * @typedef {{id:string, taskId:string, dogId:string, occurrenceDate:string, status:'completed'|'skipped',
 *   completedAt:string, note:string, titleSnapshot:string, categorySnapshot:string, scheduledDateSnapshot:string}} TaskCompletion
 */

/**
 * Does the task's rule produce an occurrence on this date? Ignores overrides.
 * @param {CareTask} task @param {string} date
 */
export function isOccurrence(task, date) {
  if (compare(date, task.startDate) < 0) return false;
  const r = task.recurrence;
  if (!r) return date === task.startDate;
  if (r.endDate && compare(date, r.endDate) > 0) return false;
  const interval = Math.max(1, Math.floor(r.interval || 1));
  switch (r.frequency) {
    case 'daily':
      return diffDays(task.startDate, date) % interval === 0;
    case 'weekly': {
      if (!r.weekdays || !r.weekdays.includes(weekday(date))) return false;
      const weeks = diffDays(startOfWeek(task.startDate, 0), startOfWeek(date, 0)) / 7;
      return weeks % interval === 0;
    }
    case 'monthly': {
      const s = parts(task.startDate);
      const p = parts(date);
      const months = (p.y - s.y) * 12 + (p.m - s.m);
      if (months % interval !== 0) return false;
      return p.d === Math.min(r.dayOfMonth || s.d, daysInMonth(p.y, p.m));
    }
    default:
      return false;
  }
}

/**
 * Original occurrence dates produced by the rule within [from, to].
 * @param {CareTask} task @param {string} from @param {string} to
 */
export function occurrenceDates(task, from, to) {
  if (!task.recurrence) {
    return compare(task.startDate, from) >= 0 && compare(task.startDate, to) <= 0 ? [task.startDate] : [];
  }
  const start = compare(from, task.startDate) < 0 ? task.startDate : from;
  let end = to;
  if (task.recurrence.endDate && compare(task.recurrence.endDate, end) < 0) end = task.recurrence.endDate;
  /** @type {string[]} */
  const out = [];
  if (compare(start, end) > 0) return out;

  if (task.recurrence.frequency === 'monthly') {
    let { y, m } = parts(start);
    const e = parts(end);
    const dom = task.recurrence.dayOfMonth || parts(task.startDate).d;
    while (y < e.y || (y === e.y && m <= e.m)) {
      const d = fmt(y, m, Math.min(dom, daysInMonth(y, m)));
      if (compare(d, start) >= 0 && compare(d, end) <= 0 && isOccurrence(task, d)) out.push(d);
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
    return out;
  }

  for (let n = toDayNum(start), e = toDayNum(end); n <= e; n++) {
    const d = fromDayNum(n);
    if (isOccurrence(task, d)) out.push(d);
  }
  return out;
}

/**
 * Builds one occurrence object, applying an override and completion.
 * Returns null when the override cancels the occurrence.
 * @param {CareTask} task @param {string} originalDate
 * @param {TaskOverride|null|undefined} ov @param {TaskCompletion|null|undefined} completion
 */
export function makeOccurrence(task, originalDate, ov, completion) {
  if (ov && ov.cancelled) return null;
  const changes = (ov && ov.changes) || {};
  const date = (ov && ov.newDate) || originalDate;
  const time = ov && ov.newTime !== undefined ? ov.newTime : task.time;
  return {
    key: occurrenceKey(task.id, originalDate),
    taskId: task.id,
    task,
    originalDate,
    date,
    time: time || null,
    title: changes.title ?? task.title,
    notes: changes.notes ?? task.notes ?? '',
    location: changes.location ?? task.location ?? '',
    durationMinutes: changes.durationMinutes !== undefined ? changes.durationMinutes : task.durationMinutes ?? null,
    category: task.category,
    assigneeId: task.assigneeId || null,
    recurring: !!task.recurrence,
    moved: !!ov && ((!!ov.newDate && ov.newDate !== originalDate) || ov.newTime !== undefined),
    editedForDay: !!ov && !!ov.changes && Object.keys(ov.changes).length > 0,
    status: completion ? completion.status : 'pending',
    completion: completion || null,
  };
}

/** @typedef {NonNullable<ReturnType<typeof makeOccurrence>>} Occurrence */

/** @param {Occurrence} a @param {Occurrence} b */
export function compareOccurrences(a, b) {
  return (
    compare(a.date, b.date) ||
    compare(a.time || '', b.time || '') ||
    a.title.localeCompare(b.title) ||
    compare(a.key, b.key)
  );
}

/**
 * All occurrences whose effective date falls within [from, to], sorted.
 * Archived tasks are skipped unless includeArchived is set, in which case they
 * contribute occurrences dated before the day they were archived.
 * @param {{tasks:CareTask[], overrides:TaskOverride[], completions:TaskCompletion[], from:string, to:string, includeArchived?:boolean}} input
 */
export function buildOccurrences({ tasks, overrides, completions, from, to, includeArchived = false }) {
  const ovByKey = new Map(overrides.map((o) => [o.id, o]));
  const compByKey = new Map(completions.map((c) => [c.id, c]));
  /** @type {Occurrence[]} */
  const out = [];
  const seen = new Set();

  /** @param {CareTask} task */
  const visibleUntil = (task) => (task.archivedAt ? isoToLocalDate(task.archivedAt) : null);

  /** @param {CareTask} task @param {string} originalDate */
  const add = (task, originalDate) => {
    const key = occurrenceKey(task.id, originalDate);
    if (seen.has(key)) return;
    const occ = makeOccurrence(task, originalDate, ovByKey.get(key), compByKey.get(key));
    if (!occ) return;
    if (compare(occ.date, from) < 0 || compare(occ.date, to) > 0) return;
    const until = visibleUntil(task);
    if (until && compare(occ.date, until) >= 0) return;
    seen.add(key);
    out.push(occ);
  };

  const usable = tasks.filter((t) => !t.archivedAt || includeArchived);
  for (const task of usable) {
    for (const d of occurrenceDates(task, from, to)) add(task, d);
  }

  // Occurrences moved INTO the range from a date outside it.
  const byId = new Map(usable.map((t) => [t.id, t]));
  for (const ov of overrides) {
    if (!ov.newDate || ov.cancelled) continue;
    if (compare(ov.newDate, from) < 0 || compare(ov.newDate, to) > 0) continue;
    const task = byId.get(ov.taskId);
    if (!task || !isOccurrence(task, ov.originalDate)) continue;
    add(task, ov.originalDate);
  }

  out.sort(compareOccurrences);
  return out;
}

/**
 * Plain-language description, e.g. "Every week on Mon, Wed until Dec 31, 2026".
 * @param {Recurrence|null|undefined} r
 */
export function describeRecurrence(r) {
  if (!r) return 'Does not repeat';
  const n = Math.max(1, r.interval || 1);
  let text;
  if (r.frequency === 'daily') {
    text = n === 1 ? 'Every day' : `Every ${n} days`;
  } else if (r.frequency === 'weekly') {
    const days = (r.weekdays || []).slice().sort((a, b) => a - b);
    const names = days.length === 7 ? 'every day of the week' : days.map((d) => weekdayName(d)).join(', ');
    text = `${n === 1 ? 'Every week' : `Every ${n} weeks`} on ${names}`;
  } else if (r.frequency === 'monthly') {
    const dom = r.dayOfMonth || 1;
    const suffix = dom > 28 ? ' (or the last day of shorter months)' : '';
    text = `${n === 1 ? 'Every month' : `Every ${n} months`} on day ${dom}${suffix}`;
  } else {
    text = 'Repeats';
  }
  if (r.endDate) text += ` until ${formatDate(r.endDate, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  return text;
}
