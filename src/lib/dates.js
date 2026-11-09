// @ts-check
// Calendar-date helpers. Scheduled dates are plain 'YYYY-MM-DD' strings and are
// manipulated with whole-day arithmetic in UTC, so daylight-saving changes can
// never shift a date. See docs/PRD.md section 9.
import { now } from './clock.js';

const DAY_MS = 86400000;
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** @param {number} n @param {number} [w] */
export const pad = (n, w = 2) => String(n).padStart(w, '0');

/** @param {number} y @param {number} m 1-12 @param {number} d */
export function fmt(y, m, d) {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** @param {number} y @param {number} m 1-12 */
export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** @param {string} s */
export function parts(s) {
  const m = DATE_RE.exec(s);
  if (!m) throw new Error(`Invalid date: ${s}`);
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

/** @param {unknown} s */
export function isValidDate(s) {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

/** @param {unknown} s */
export function isValidTime(s) {
  return typeof s === 'string' && TIME_RE.test(s);
}

/** Days since 1970-01-01. @param {string} s */
export function toDayNum(s) {
  const { y, m, d } = parts(s);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** @param {number} n */
export function fromDayNum(n) {
  const dt = new Date(n * DAY_MS);
  return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** @param {string} s @param {number} n */
export function addDays(s, n) {
  return fromDayNum(toDayNum(s) + n);
}

/** Number of days from a to b (b - a). @param {string} a @param {string} b */
export function diffDays(a, b) {
  return toDayNum(b) - toDayNum(a);
}

/** 0 = Sunday ... 6 = Saturday. 1970-01-01 was a Thursday. @param {string} s */
export function weekday(s) {
  return (((toDayNum(s) + 4) % 7) + 7) % 7;
}

/** Adds months, clamping the day to the target month's length. @param {string} s @param {number} n */
export function addMonths(s, n) {
  const { y, m, d } = parts(s);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return fmt(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** @param {string} s @param {number} [firstDay] 0 = Sunday, 1 = Monday */
export function startOfWeek(s, firstDay = 0) {
  const back = (weekday(s) - firstDay + 7) % 7;
  return addDays(s, -back);
}

/** @param {string} s */
export function startOfMonth(s) {
  const { y, m } = parts(s);
  return fmt(y, m, 1);
}

/** @param {string} s */
export function endOfMonth(s) {
  const { y, m } = parts(s);
  return fmt(y, m, daysInMonth(y, m));
}

/** String comparison is correct for zero-padded dates and times. @param {string} a @param {string} b */
export function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Inclusive list of dates. @param {string} from @param {string} to */
export function dateRange(from, to) {
  const out = [];
  for (let n = toDayNum(from), e = toDayNum(to); n <= e; n++) out.push(fromDayNum(n));
  return out;
}

/** All dates shown in a month grid (full weeks). @param {string} s @param {number} firstDay */
export function monthGrid(s, firstDay) {
  const start = startOfWeek(startOfMonth(s), firstDay);
  const end = addDays(startOfWeek(endOfMonth(s), firstDay), 6);
  return dateRange(start, end);
}

/** Local calendar date of a JS Date. @param {Date} date */
export function localDateOf(date) {
  return fmt(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function today() {
  return localDateOf(now());
}

export function nowTime() {
  const d = now();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** ISO-8601 timestamp with the local offset, e.g. 2026-11-02T07:04:12-05:00. @param {Date} [date] */
export function toLocalIso(date = now()) {
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${localDateOf(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function nowIso() {
  return toLocalIso(now());
}

/** @param {string} iso */
export function isoToLocalDate(iso) {
  return localDateOf(new Date(iso));
}

// ---------- Formatting ----------

/** @param {string} s */
function noonUtc(s) {
  const { y, m, d } = parts(s);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

/** @param {string} s @param {Intl.DateTimeFormatOptions} [opts] */
export function formatDate(s, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' }).format(noonUtc(s));
}

/** @param {string} s */
export function formatDateLong(s) {
  return formatDate(s, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

/** @param {string} s */
export function formatMonthYear(s) {
  return formatDate(s, { month: 'long', year: 'numeric' });
}

/** @param {number} n 0 = Sunday @param {'short'|'long'|'narrow'} [style] */
export function weekdayName(n, style = 'short') {
  // 2023-01-01 was a Sunday.
  return formatDate(addDays('2023-01-01', n), { weekday: style });
}

/** @param {string|null|undefined} t 'HH:mm' @param {boolean} [hour12] */
export function formatTime(t, hour12 = true) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  if (!hour12) return t;
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${h % 12 || 12}:${pad(m)} ${suffix}`;
}

/** @param {string} iso @param {boolean} [hour12] */
export function formatIsoTime(iso, hour12 = true) {
  const d = new Date(iso);
  return formatTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`, hour12);
}

/** "Today", "Tomorrow", "Yesterday", a weekday name, or a short date. @param {string} s @param {string} [ref] */
export function relativeDay(s, ref = today()) {
  const n = diffDays(ref, s);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return formatDate(s, { weekday: 'long' });
  const sameYear = parts(s).y === parts(ref).y;
  return sameYear
    ? formatDate(s, { weekday: 'short', month: 'short', day: 'numeric' })
    : formatDate(s, { month: 'short', day: 'numeric', year: 'numeric' });
}
