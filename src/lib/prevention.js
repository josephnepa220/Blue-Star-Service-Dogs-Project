// @ts-check
// Status of a monthly prevention item (heartworm, flea/tick) from the
// calendar: when it was last given and when it is due next. Pure functions,
// so they are easy to test.
import { compare } from './dates.js';

/** How far back Home looks for a missed dose, and how far ahead for the next one. */
export const PREVENTION_LOOKBACK_DAYS = 62;
export const PREVENTION_LOOKAHEAD_DAYS = 62;

/**
 * @typedef {{date: string, status: string, taskId: string, originalDate: string}} PreventionOccurrence
 * @typedef {'none'|'overdue'|'due-today'|'upcoming'|'given'} PreventionState
 */

/**
 * Works out one item's status from its calendar days.
 * - "overdue": a day before today that is still open and comes after the last
 *   dose given (an older open day is covered by a later dose).
 * - "due-today" / "upcoming": the next open day, today or later.
 * - "given": doses were given and nothing is scheduled ahead.
 * - "none": the item is not on the calendar in this window.
 * Skipped days are a deliberate choice, so they are never "overdue".
 * A day marked done ahead of time counts once its date arrives.
 * @param {PreventionOccurrence[]} occs this item's days, in any order
 * @param {string} ref today, YYYY-MM-DD
 * @returns {{state: PreventionState, lastGiven: string|null, date: string|null, occ: PreventionOccurrence|null}}
 */
export function preventionStatus(occs, ref) {
  const sorted = [...occs].sort((a, b) => compare(a.date, b.date) || compare(a.originalDate, b.originalDate));
  const given = sorted.filter((o) => o.status === 'completed' && compare(o.date, ref) <= 0);
  const last = given.length ? given[given.length - 1] : null;
  const lastGiven = last ? last.date : null;
  const missed = sorted.find((o) => o.status === 'pending' && compare(o.date, ref) < 0 && (!lastGiven || compare(o.date, lastGiven) > 0));
  if (missed) return { state: 'overdue', lastGiven, date: missed.date, occ: missed };
  const next = sorted.find((o) => o.status === 'pending' && compare(o.date, ref) >= 0);
  if (next) return { state: next.date === ref ? 'due-today' : 'upcoming', lastGiven, date: next.date, occ: next };
  if (last) return { state: 'given', lastGiven, date: null, occ: last };
  return { state: 'none', lastGiven: null, date: null, occ: null };
}
