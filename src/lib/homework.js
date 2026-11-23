// @ts-check
// Weekly homework math: totals of practice per command per day.

/**
 * @typedef {{reps:number, minutes:number, sessions:number}} DayTotal
 * @typedef {{commandId:string, days:Record<string, DayTotal>, reps:number, minutes:number, sessions:number}} CommandWeek
 */

/**
 * Adds up logged practice for each command on each of the given dates.
 * Sessions outside the dates are ignored.
 * @param {any[]} sessions trainingSessions records
 * @param {string[]} dates the 7 dates of the week, 'YYYY-MM-DD'
 * @returns {Map<string, CommandWeek>}
 */
export function summarizeWeek(sessions, dates) {
  const inWeek = new Set(dates);
  /** @type {Map<string, CommandWeek>} */
  const out = new Map();
  for (const s of sessions) {
    if (!inWeek.has(s.practicedOn)) continue;
    let row = out.get(s.commandId);
    if (!row) {
      row = { commandId: s.commandId, days: {}, reps: 0, minutes: 0, sessions: 0 };
      out.set(s.commandId, row);
    }
    const day = (row.days[s.practicedOn] ||= { reps: 0, minutes: 0, sessions: 0 });
    const reps = s.reps || 0;
    const minutes = s.durationMinutes || 0;
    day.reps += reps;
    day.minutes += minutes;
    day.sessions += 1;
    row.reps += reps;
    row.minutes += minutes;
    row.sessions += 1;
  }
  return out;
}

/**
 * Weekly targets from a daily homework assignment.
 * @param {{repsPerDay?:number|null, minutesPerDay?:number|null}|null|undefined} homework
 * @param {number} [days]
 */
export function weekTargets(homework, days = 7) {
  return {
    reps: homework && homework.repsPerDay ? homework.repsPerDay * days : null,
    minutes: homework && homework.minutesPerDay ? homework.minutesPerDay * days : null,
  };
}

/**
 * True when a day's practice meets the daily homework.
 * @param {DayTotal|undefined} day
 * @param {{repsPerDay?:number|null, minutesPerDay?:number|null}|null|undefined} homework
 */
export function dayMeetsHomework(day, homework) {
  if (!day || !homework) return false;
  if (homework.repsPerDay && day.reps < homework.repsPerDay) return false;
  if (homework.minutesPerDay && day.minutes < homework.minutesPerDay) return false;
  return !!(homework.repsPerDay || homework.minutesPerDay);
}
