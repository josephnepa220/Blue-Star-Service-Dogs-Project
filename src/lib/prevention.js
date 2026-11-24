// @ts-check
// Status of a monthly prevention item (heartworm, flea/tick): when it was
// last given and when it is due next. Pure functions, so they are easy to test.
import { compare, isoToLocalDate } from './dates.js';

/** How far ahead Home looks for the next dose. */
export const PREVENTION_LOOKAHEAD_DAYS = 62;
/** The oldest missed day Home looks for. */
export const PREVENTION_MAX_LOOKBACK_DAYS = 400;

/**
 * @typedef {{date: string, status: string, taskId: string, originalDate: string}} PreventionOccurrence
 * @typedef {'none'|'overdue'|'due-today'|'upcoming'|'not-scheduled'} PreventionState
 */

/**
 * The day a dose was given, from its completion record: the scheduled day,
 * or the day it was marked if that was earlier (a dose given ahead of time).
 * @param {{occurrenceDate: string, scheduledDateSnapshot?: string, completedAt?: string}} c
 */
export function doseDate(c) {
  const scheduled = c.scheduledDateSnapshot || c.occurrenceDate;
  const marked = c.completedAt ? isoToLocalDate(c.completedAt) : null;
  return marked && compare(marked, scheduled) < 0 ? marked : scheduled;
}

/**
 * Works out one item's status.
 * - "overdue": a day before today that is still open and comes after the last
 *   dose (an older open day is covered by a later dose).
 * - "due-today" / "upcoming": the next open day, today or later.
 * - "not-scheduled": doses were given, but nothing is on the calendar ahead.
 * - "none": the item has never been on the calendar for this person.
 * Skipped days are never "overdue"; the latest one after the last dose is
 * returned as `skipped` so it can still be shown.
 * @param {PreventionOccurrence[]} occs this item's calendar days, in any order
 * @param {string} ref today, YYYY-MM-DD
 * @param {string[]} [doses] dose days from the completion history, which
 *   also covers days no longer on the schedule after an edit
 * @returns {{state: PreventionState, lastGiven: string|null, date: string|null, occ: PreventionOccurrence|null, skipped: string|null}}
 */
export function preventionStatus(occs, ref, doses = []) {
  const sorted = [...occs].sort((a, b) => compare(a.date, b.date) || compare(a.originalDate, b.originalDate));
  const given = [
    ...doses,
    ...sorted.filter((o) => o.status === 'completed').map((o) => o.date),
  ].filter((d) => compare(d, ref) <= 0).sort(compare);
  const lastGiven = given.length ? given[given.length - 1] : null;
  const after = (/** @type {string} */ d) => !lastGiven || compare(d, lastGiven) > 0;
  const skippedDays = sorted.filter((o) => o.status === 'skipped' && compare(o.date, ref) <= 0 && after(o.date));
  const skipped = skippedDays.length ? skippedDays[skippedDays.length - 1].date : null;
  const missed = sorted.find((o) => o.status === 'pending' && compare(o.date, ref) < 0 && after(o.date));
  if (missed) return { state: 'overdue', lastGiven, date: missed.date, occ: missed, skipped };
  const next = sorted.find((o) => o.status === 'pending' && compare(o.date, ref) >= 0);
  if (next) return { state: next.date === ref ? 'due-today' : 'upcoming', lastGiven, date: next.date, occ: next, skipped };
  const anyGiven = lastGiven || doses.length || sorted.some((o) => o.status === 'completed');
  if (anyGiven) return { state: 'not-scheduled', lastGiven, date: null, occ: null, skipped };
  return { state: 'none', lastGiven: null, date: null, occ: null, skipped };
}
