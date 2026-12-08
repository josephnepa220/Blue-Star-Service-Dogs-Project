// Unit tests: pure logic with no storage.
import { describe, test, assert } from './runner.js';
import {
  addDays, diffDays, weekday, addMonths, startOfWeek, monthGrid, dateRange, isValidDate, isValidTime,
  toLocalIso, isoToLocalDate, localDateOf, formatTime, formatIsoTime, daysInMonth, compare, relativeDay,
} from '../src/lib/dates.js';
import { isOccurrence, occurrenceDates, buildOccurrences, describeRecurrence } from '../src/lib/recurrence.js';
import {
  validateTask, validateSession, validateCommand, validateDog, lines, CARE_ITEM_IDS, MANUAL_PREVENTION_RULE,
  PROGRESS_STATES, PROGRESS_SUMMARY_ORDER, progressLabel, progressBadgeClass, countProgress,
} from '../src/lib/validate.js';
import { progressStats, dogOwners, ownerText, dogLabel, joinNames } from '../src/ui/common.js';
import { openDialog } from '../src/ui/dialog.js';
import { preventionTask, starterRoutine } from '../src/data/seed.js';
import { parseVideoInput, mediaErrorMessage, formatBytes, embedUrl } from '../src/lib/video.js';
import { setNow } from '../src/lib/clock.js';
import { friendlyStorageError } from '../src/data/db.js';
import { safeNext } from '../src/ui/router.js';
import { preventionStatus, doseDate } from '../src/lib/prevention.js';
import { textScalePercent, nearestTextSize, activeTextScale } from '../src/ui/display.js';

const task = (over = {}) => ({
  id: 't1', dogId: 'd1', title: 'Feed', category: 'feeding', startDate: '2026-11-02', time: '07:00',
  durationMinutes: null, location: '', notes: '', recurrence: null, archivedAt: null,
  createdAt: '2026-11-01T08:00:00-05:00', updatedAt: '2026-11-01T08:00:00-05:00', ...over,
});

describe('dates', () => {
  test('addDays crosses month and year ends', () => {
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29', 'leap year');
  });
  test('daylight-saving days never shift dates', () => {
    // US DST starts 2026-03-08 and ends 2026-11-01; whole-day math must ignore it.
    assert.equal(addDays('2026-03-07', 1), '2026-03-08');
    assert.equal(addDays('2026-03-08', 1), '2026-03-09');
    assert.equal(addDays('2026-10-31', 1), '2026-11-01');
    assert.equal(addDays('2026-11-01', 1), '2026-11-02');
    assert.equal(dateRange('2026-03-01', '2026-03-31').length, 31);
    assert.equal(dateRange('2026-10-25', '2026-11-07').length, 14);
    assert.equal(diffDays('2026-03-01', '2026-04-01'), 31);
  });
  test('weekday of known dates', () => {
    assert.equal(weekday('2026-11-01'), 0, '2026-11-01 is a Sunday');
    assert.equal(weekday('2026-11-02'), 1, '2026-11-02 is a Monday');
    assert.equal(weekday('2024-02-29'), 4, '2024-02-29 is a Thursday');
    assert.equal(weekday('1969-12-31'), 3, 'dates before 1970 work');
  });
  test('addMonths clamps to month length', () => {
    assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
    assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
    assert.equal(addMonths('2026-01-15', -1), '2025-12-15');
  });
  test('startOfWeek honors the first day setting', () => {
    assert.equal(startOfWeek('2026-11-04', 0), '2026-11-01');
    assert.equal(startOfWeek('2026-11-04', 1), '2026-11-02');
    assert.equal(startOfWeek('2026-11-01', 1), '2026-10-26');
  });
  test('monthGrid covers whole weeks', () => {
    const g = monthGrid('2026-11-15', 0);
    assert.equal(g.length % 7, 0);
    assert.equal(g[0], '2026-11-01');
    assert.ok(g.includes('2026-11-30'));
    assert.equal(weekday(g[0]), 0);
    const g2 = monthGrid('2026-02-10', 1);
    assert.equal(weekday(g2[0]), 1);
    assert.ok(g2.includes('2026-02-01') && g2.includes('2026-02-28'));
  });
  test('validation of dates and times', () => {
    assert.ok(isValidDate('2028-02-29'));
    assert.ok(!isValidDate('2026-02-29'));
    assert.ok(!isValidDate('2026-13-01'));
    assert.ok(!isValidDate('nope'));
    assert.ok(!isValidDate(20261102));
    assert.ok(isValidTime('00:00') && isValidTime('23:59'));
    assert.ok(!isValidTime('24:00') && !isValidTime('7:00'));
    assert.equal(daysInMonth(2026, 4), 30);
  });
  test('local ISO timestamps keep the offset and round trip', () => {
    const d = new Date(2026, 10, 2, 7, 4, 12);
    const iso = toLocalIso(d);
    assert.match(iso, /^2026-11-02T07:04:12[+-]\d\d:\d\d$/);
    assert.equal(isoToLocalDate(iso), localDateOf(d));
    assert.equal(new Date(iso).getTime(), d.getTime());
  });
  test('time formatting', () => {
    assert.equal(formatTime('13:05', true), '1:05 PM');
    assert.equal(formatTime('00:00', true), '12:00 AM');
    assert.equal(formatTime('12:30', true), '12:30 PM');
    assert.equal(formatTime('13:05', false), '13:05');
    assert.equal(formatTime(null), '');
  });
  test('military time (24-hour) formatting keeps two-digit hours and no AM or PM', () => {
    assert.equal(formatTime('14:30', false), '14:30');
    assert.equal(formatTime('00:00', false), '00:00', 'midnight');
    assert.equal(formatTime('00:05', false), '00:05');
    assert.equal(formatTime('09:05', false), '09:05', 'morning hours keep their leading zero');
    assert.equal(formatTime('12:00', false), '12:00', 'noon');
    assert.equal(formatTime('23:59', false), '23:59');
    assert.equal(formatTime('', false), '');
    assert.equal(formatTime(undefined, false), '');
    assert.equal(formatTime('14:30'), '2:30 PM', '12-hour is the default');
    const iso = toLocalIso(new Date(2026, 10, 2, 7, 4, 12));
    assert.equal(formatIsoTime(iso, false), '07:04');
    assert.equal(formatIsoTime(toLocalIso(new Date(2026, 10, 2, 19, 45, 0)), false), '19:45');
    assert.equal(formatIsoTime(toLocalIso(new Date(2026, 10, 2, 19, 45, 0)), true), '7:45 PM');
  });
  test('relative day labels', () => {
    assert.equal(relativeDay('2026-11-02', '2026-11-02'), 'Today');
    assert.equal(relativeDay('2026-11-03', '2026-11-02'), 'Tomorrow');
    assert.equal(relativeDay('2026-11-01', '2026-11-02'), 'Yesterday');
    assert.equal(compare('2026-01-02', '2026-01-10'), -1);
  });
});

describe('recurrence', () => {
  test('one-off task occurs only on its date', () => {
    const t = task();
    assert.ok(isOccurrence(t, '2026-11-02'));
    assert.ok(!isOccurrence(t, '2026-11-03'));
    assert.deepEqual(occurrenceDates(t, '2026-11-01', '2026-11-30'), ['2026-11-02']);
    assert.deepEqual(occurrenceDates(t, '2026-11-03', '2026-11-30'), []);
  });
  test('daily, every N days, and end dates', () => {
    const daily = task({ recurrence: { frequency: 'daily', interval: 1, endDate: '2026-11-05' } });
    assert.deepEqual(occurrenceDates(daily, '2026-10-01', '2026-12-01'), ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
    const every3 = task({ recurrence: { frequency: 'daily', interval: 3, endDate: null } });
    assert.deepEqual(occurrenceDates(every3, '2026-11-01', '2026-11-12'), ['2026-11-02', '2026-11-05', '2026-11-08', '2026-11-11']);
    assert.ok(!isOccurrence(every3, '2026-11-01'), 'nothing before the start date');
  });
  test('daily tasks across the DST change happen once per day', () => {
    const t = task({ startDate: '2026-03-06', recurrence: { frequency: 'daily', interval: 1, endDate: null } });
    assert.deepEqual(occurrenceDates(t, '2026-03-07', '2026-03-09'), ['2026-03-07', '2026-03-08', '2026-03-09']);
  });
  test('weekly on chosen weekdays and every 2 weeks', () => {
    const mwf = task({ recurrence: { frequency: 'weekly', interval: 1, weekdays: [1, 3, 5], endDate: null } });
    assert.deepEqual(occurrenceDates(mwf, '2026-11-01', '2026-11-08'), ['2026-11-02', '2026-11-04', '2026-11-06']);
    const biweekly = task({ recurrence: { frequency: 'weekly', interval: 2, weekdays: [1], endDate: null } });
    assert.deepEqual(occurrenceDates(biweekly, '2026-11-01', '2026-11-30'), ['2026-11-02', '2026-11-16', '2026-11-30']);
  });
  test('monthly on day 31 falls on the last day of short months', () => {
    const t = task({ startDate: '2026-01-31', recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: 31, endDate: null } });
    assert.deepEqual(occurrenceDates(t, '2026-01-01', '2026-05-31'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    const leap = task({ startDate: '2028-01-31', recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: 31, endDate: null } });
    assert.ok(isOccurrence(leap, '2028-02-29'));
    const every2 = task({ startDate: '2026-01-15', recurrence: { frequency: 'monthly', interval: 2, dayOfMonth: 15, endDate: null } });
    assert.deepEqual(occurrenceDates(every2, '2026-01-01', '2026-07-31'), ['2026-01-15', '2026-03-15', '2026-05-15', '2026-07-15']);
  });
  test('overrides move, cancel, and edit single days', () => {
    const t = task({ time: null, recurrence: { frequency: 'daily', interval: 1, endDate: null } });
    const overrides = [
      { id: 't1|2026-11-03', taskId: 't1', originalDate: '2026-11-03', newDate: '2026-11-20', newTime: '09:00' },
      { id: 't1|2026-11-04', taskId: 't1', originalDate: '2026-11-04', cancelled: true },
      { id: 't1|2026-11-05', taskId: 't1', originalDate: '2026-11-05', changes: { title: 'Feed (half portion)' } },
    ];
    const occ = buildOccurrences({ tasks: [t], overrides, completions: [], from: '2026-11-02', to: '2026-11-06' });
    assert.deepEqual(occ.map((o) => o.date), ['2026-11-02', '2026-11-05', '2026-11-06']);
    assert.equal(occ[1].title, 'Feed (half portion)');
    assert.ok(occ[1].editedForDay);
    // The moved day appears on its new date even though the original is outside the range.
    const later = buildOccurrences({ tasks: [t], overrides, completions: [], from: '2026-11-20', to: '2026-11-20' });
    const moved = later.filter((o) => o.originalDate === '2026-11-03');
    assert.equal(moved.length, 1);
    assert.equal(moved[0].time, '09:00');
    assert.ok(moved[0].moved);
    assert.equal(later.length, 2, 'the regular Nov 20 occurrence is still there too');
  });
  test('completions mark only their own day', () => {
    const t = task({ recurrence: { frequency: 'daily', interval: 1, endDate: null } });
    const completions = [{ id: 't1|2026-11-02', taskId: 't1', dogId: 'd1', occurrenceDate: '2026-11-02', status: 'completed', completedAt: '2026-11-02T07:01:00-05:00' }];
    const occ = buildOccurrences({ tasks: [t], overrides: [], completions, from: '2026-11-02', to: '2026-11-03' });
    assert.equal(occ[0].status, 'completed');
    assert.equal(occ[1].status, 'pending');
  });
  test('sorted with any-time tasks first, then by time', () => {
    const a = task({ id: 'a', title: 'Walk', time: '18:00' });
    const b = task({ id: 'b', title: 'Brush', time: null });
    const c = task({ id: 'c', title: 'Breakfast', time: '07:00' });
    const occ = buildOccurrences({ tasks: [a, b, c], overrides: [], completions: [], from: '2026-11-02', to: '2026-11-02' });
    assert.deepEqual(occ.map((o) => o.title), ['Brush', 'Breakfast', 'Walk']);
  });
  test('archived tasks are hidden unless history is requested', () => {
    const t = task({ recurrence: { frequency: 'daily', interval: 1, endDate: null }, archivedAt: toLocalIso(new Date(2026, 10, 4, 12, 0, 0)) });
    assert.equal(buildOccurrences({ tasks: [t], overrides: [], completions: [], from: '2026-11-02', to: '2026-11-06' }).length, 0);
    const hist = buildOccurrences({ tasks: [t], overrides: [], completions: [], from: '2026-11-02', to: '2026-11-06', includeArchived: true });
    assert.deepEqual(hist.map((o) => o.date), ['2026-11-02', '2026-11-03']);
  });
  test('plain-language repeat descriptions', () => {
    assert.equal(describeRecurrence(null), 'Does not repeat');
    assert.equal(describeRecurrence({ frequency: 'daily', interval: 1 }), 'Every day');
    assert.equal(describeRecurrence({ frequency: 'daily', interval: 2 }), 'Every 2 days');
    assert.match(describeRecurrence({ frequency: 'weekly', interval: 1, weekdays: [1, 3] }), /^Every week on \S+, \S+$/);
    assert.match(describeRecurrence({ frequency: 'monthly', interval: 1, dayOfMonth: 31 }), /day 31 \(or the last day/);
    assert.match(describeRecurrence({ frequency: 'daily', interval: 1, endDate: '2026-12-31' }), /until/);
  });
});

describe('validation', () => {
  test('task requires a title, category, and valid date', () => {
    const r = validateTask({ title: '  ', category: 'nope', startDate: '2026-02-30' });
    assert.ok(!r.ok);
    assert.ok(r.errors.title && r.errors.category && r.errors.startDate);
  });
  test('task cleans values and validates times and durations', () => {
    const ok = validateTask({ title: ' Walk ', category: 'walk', startDate: '2026-11-02', time: '07:30', durationMinutes: '30' });
    assert.ok(ok.ok);
    assert.equal(ok.value.title, 'Walk');
    assert.equal(ok.value.durationMinutes, 30);
    const bad = validateTask({ title: 'Walk', category: 'walk', startDate: '2026-11-02', time: '25:00', durationMinutes: '0' });
    assert.ok(bad.errors.time && bad.errors.durationMinutes);
  });
  test('repeat rules are validated', () => {
    const base = { title: 'X', category: 'other', startDate: '2026-11-02' };
    assert.ok(validateTask({ ...base, recurrence: { frequency: 'weekly', interval: 1, weekdays: [] } }).errors.weekdays);
    assert.ok(validateTask({ ...base, recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: 32 } }).errors.dayOfMonth);
    assert.ok(validateTask({ ...base, recurrence: { frequency: 'daily', interval: 0 } }).errors.interval);
    assert.ok(validateTask({ ...base, recurrence: { frequency: 'daily', interval: 1, endDate: '2026-11-01' } }).errors.endDate);
    const good = validateTask({ ...base, recurrence: { frequency: 'weekly', interval: '2', weekdays: ['3', 1, 1] } });
    assert.ok(good.ok);
    assert.deepEqual(good.value.recurrence.weekdays, [1, 3]);
    assert.equal(good.value.recurrence.interval, 2);
  });
  test('practice sessions cannot be in the future and need a result', () => {
    setNow('2026-11-02T10:00:00');
    try {
      const r = validateSession({ practicedOn: '2026-11-03', result: '' });
      assert.ok(r.errors.practicedOn && r.errors.result);
      assert.ok(validateSession({ practicedOn: '2026-11-02', result: 'good', durationMinutes: '' }).ok);
    } finally { setNow(null); }
  });
  test('dog name required, birth date not in the future', () => {
    setNow('2026-11-02T10:00:00');
    try {
      assert.ok(validateDog({ name: '' }).errors.name);
      assert.ok(validateDog({ name: 'Rex', birthDate: '2030-01-01' }).errors.birthDate);
      assert.ok(validateDog({ name: 'Rex', birthDate: '2020-05-01' }).ok);
    } finally { setNow(null); }
  });
  test('command text areas split into clean lines', () => {
    assert.deepEqual(lines('1. First\n\n2) Second\n- Third\n  • Fourth  '), ['First', 'Second', 'Third', 'Fourth']);
    const r = validateCommand({ name: 'Sit', categoryId: 'c', summary: 'S', steps: 'a\nb', successCriteria: 'x', troubleshooting: [{ problem: 'p', fix: '' }] });
    assert.ok(r.errors.troubleshooting);
    const v = validateCommand({ name: 'Sit', categoryId: 'c', summary: 'S', steps: '', successCriteria: '', video: { type: 'link', raw: 'ftp://x' } });
    assert.ok(v.errors.steps && v.errors.successCriteria && v.errors.video);
  });
});

describe('progress levels', () => {
  const cmds = ['sit', 'down', 'stay', 'heel', 'come', 'brace', 'cover'].map((id) => ({ id }));
  test('Needs improvement is a level of its own, between Practicing and Mastered', () => {
    assert.deepEqual(PROGRESS_STATES.map((p) => p.id), ['not_started', 'learning', 'practicing', 'needs_improvement', 'mastered'],
      'the order on the command page; stored ids are unchanged');
    assert.equal(progressLabel('needs_improvement'), 'Needs improvement');
    assert.equal(progressLabel('mastered'), 'Mastered');
    assert.equal(progressLabel('expert'), 'Not started', 'an unknown level reads as Not started');
    assert.equal(progressLabel(undefined), 'Not started');
  });
  test('summaries list every level once: strongest first, then what needs attention', () => {
    assert.deepEqual([...PROGRESS_SUMMARY_ORDER].sort(), PROGRESS_STATES.map((p) => p.id).sort());
    assert.equal(new Set(PROGRESS_SUMMARY_ORDER).size, PROGRESS_SUMMARY_ORDER.length);
    assert.deepEqual(PROGRESS_SUMMARY_ORDER, ['mastered', 'practicing', 'learning', 'needs_improvement', 'not_started']);
  });
  test('badge colors: Needs improvement uses the danger color', () => {
    assert.equal(progressBadgeClass('needs_improvement'), 'badge badge-danger');
    assert.equal(progressBadgeClass('mastered'), 'badge badge-success');
    assert.equal(progressBadgeClass('practicing'), 'badge badge-info');
    assert.equal(progressBadgeClass('learning'), 'badge badge-warn');
    assert.equal(progressBadgeClass('not_started'), 'badge', 'Not started stays plain');
    assert.equal(progressBadgeClass('expert'), 'badge', 'an unknown level stays plain');
    assert.equal(progressBadgeClass(undefined), 'badge');
  });
  test('countProgress counts Needs improvement, and unknown or missing levels as Not started', () => {
    const progress = new Map([
      ['sit', { state: 'needs_improvement' }],
      ['down', { state: 'needs_improvement' }],
      ['stay', { state: 'mastered' }],
      ['heel', { state: 'expert' }], // a level this version does not know
      ['come', {}], // a record with no level, e.g. only a favorite
      ['other-dog-only', { state: 'learning' }], // not in the command list
    ]);
    const counts = countProgress(cmds, progress);
    assert.deepEqual(counts, { not_started: 4, learning: 0, practicing: 0, needs_improvement: 2, mastered: 1 });
    assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), cmds.length, 'every command is counted once');
    assert.ok(!('expert' in counts), 'no count for an unknown level');
    assert.deepEqual(countProgress([], progress), { not_started: 0, learning: 0, practicing: 0, needs_improvement: 0, mastered: 0 });
    assert.equal(countProgress(cmds, new Map()).not_started, cmds.length, 'no records: all Not started');
  });
  test('the progress counts link to the Library, and Needs improvement stands out only when used', () => {
    const el = progressStats({ mastered: 2, practicing: 0, learning: 1, needs_improvement: 1, not_started: 3 });
    const links = [...el.querySelectorAll('a[data-progress-count]')];
    assert.deepEqual(links.map((a) => a.dataset.progressCount), PROGRESS_SUMMARY_ORDER);
    assert.deepEqual(links.map((a) => a.querySelector('.stat-value').textContent), ['2', '0', '1', '1', '3']);
    assert.deepEqual(links.map((a) => a.querySelector('.stat-label').textContent), ['Mastered', 'Practicing', 'Learning', 'Needs improvement', 'Not started']);
    const ni = el.querySelector('[data-progress-count="needs_improvement"]');
    assert.equal(ni.getAttribute('href'), '#/training?show=needs_improvement');
    assert.ok(ni.classList.contains('stat-attention'));
    assert.equal(ni.getAttribute('aria-label'), '1 command needs improvement. Show them in the Library.');
    assert.equal(el.querySelector('[data-progress-count="mastered"]').getAttribute('aria-label'), '2 commands mastered. Show them in the Library.');
    assert.equal(el.querySelectorAll('.stat-attention').length, 1, 'only Needs improvement is highlighted');
    const none = progressStats({ mastered: 1 });
    assert.ok(!none.querySelector('.stat-attention'), 'no highlight at zero');
    assert.equal(none.querySelector('[data-progress-count="needs_improvement"] .stat-value').textContent, '0', 'a missing count shows 0');
  });
});

describe('monthly prevention', () => {
  const day = (date, status = 'pending', originalDate = date) => ({ taskId: 'hw', date, originalDate, status });
  const REF = '2026-11-15';

  test('a task keeps a known prevention item and drops anything else', () => {
    const base = { title: 'Heartworm prevention', category: 'medication', startDate: REF };
    assert.equal(validateTask({ ...base, careItem: 'heartworm-prevention' }).value.careItem, 'heartworm-prevention');
    assert.equal(validateTask({ ...base, careItem: 'flea-tick-prevention' }).value.careItem, 'flea-tick-prevention');
    assert.equal(validateTask({ ...base, careItem: 'vitamins' }).value.careItem, null);
    assert.equal(validateTask(base).value.careItem, null);
  });

  test('status: not on the calendar, next due, due today, and given', () => {
    assert.equal(preventionStatus([], REF).state, 'none');
    const upcoming = preventionStatus([day('2026-10-20', 'completed'), day('2026-11-20')], REF);
    assert.equal(upcoming.state, 'upcoming');
    assert.equal(upcoming.date, '2026-11-20');
    assert.equal(upcoming.lastGiven, '2026-10-20');
    const dueToday = preventionStatus([day(REF)], REF);
    assert.equal(dueToday.state, 'due-today');
    assert.equal(dueToday.lastGiven, null);
    const doneToday = preventionStatus([day(REF, 'completed'), day('2026-12-15')], REF);
    assert.equal(doneToday.state, 'upcoming', 'once given today, the next month is next');
    assert.equal(doneToday.lastGiven, REF);
    const ended = preventionStatus([day('2026-11-01', 'completed')], REF);
    assert.equal(ended.state, 'not-scheduled', 'given, but nothing ahead: Home says nothing is scheduled');
    assert.equal(ended.lastGiven, '2026-11-01');
  });

  test('status: a missed dose is overdue until a later dose is given; skipped days are not', () => {
    const missed = preventionStatus([day('2026-10-01', 'completed'), day('2026-11-01'), day('2026-12-01')], REF);
    assert.equal(missed.state, 'overdue');
    assert.equal(missed.date, '2026-11-01');
    assert.equal(missed.occ?.date, '2026-11-01', 'links to the missed day so it can be marked');
    const covered = preventionStatus([day('2026-10-01'), day('2026-11-01', 'completed'), day('2026-12-01')], REF);
    assert.equal(covered.state, 'upcoming', 'an older open day is covered by a later dose');
    const skipped = preventionStatus([day('2026-10-01', 'completed'), day('2026-11-01', 'skipped'), day('2026-12-01')], REF);
    assert.equal(skipped.state, 'upcoming');
    assert.equal(skipped.lastGiven, '2026-10-01', 'a skipped day is not a dose');
    assert.equal(skipped.skipped, '2026-11-01', 'but the skipped month is still reported');
    const thenGiven = preventionStatus([day('2026-11-01', 'skipped'), day('2026-11-10', 'completed'), day('2026-12-01')], REF);
    assert.equal(thenGiven.skipped, null, 'a later dose clears it');
    // Two students' tasks for the same item: the open day of either one counts.
    const two = preventionStatus([day('2026-11-03', 'completed'), { taskId: 'b', date: '2026-11-10', originalDate: '2026-11-10', status: 'pending' }], REF);
    assert.equal(two.state, 'overdue');
  });

  test('status: a dose marked ahead of time counts on the day it was marked', () => {
    assert.equal(doseDate({ occurrenceDate: '2026-11-20', scheduledDateSnapshot: '2026-11-20', completedAt: '2026-11-14T09:00:00' }), '2026-11-14');
    assert.equal(doseDate({ occurrenceDate: '2026-11-01', scheduledDateSnapshot: '2026-11-01', completedAt: '2026-11-03T09:00:00' }), '2026-11-01', 'marked late: the scheduled day');
    assert.equal(doseDate({ occurrenceDate: '2026-11-01', scheduledDateSnapshot: '2026-11-04', completedAt: '2026-11-05T09:00:00' }), '2026-11-04', 'a moved day counts on its new date');
    const early = preventionStatus([day('2026-11-20', 'completed')], REF, ['2026-11-14']);
    assert.equal(early.lastGiven, '2026-11-14');
    assert.equal(early.state, 'not-scheduled', 'it is on the calendar, so Home never offers to add it again');
    const moved = preventionStatus([day('2026-11-14', 'completed', '2026-11-20'), day('2026-12-20')], REF);
    assert.equal(moved.lastGiven, '2026-11-14', 'a day moved earlier counts on the day it moved to');
    assert.equal(moved.state, 'upcoming');
  });

  test('status: doses on record count even when the schedule no longer has their day', () => {
    // Given on the 2nd, then the whole series moved to the 28th.
    const s = preventionStatus([day('2026-11-28')], '2026-11-03', ['2026-11-02']);
    assert.equal(s.state, 'upcoming');
    assert.equal(s.lastGiven, '2026-11-02');
    // Long gaps: the last dose is found however old it is.
    const gap = preventionStatus([day('2026-09-23'), day('2026-10-23'), day('2026-11-23'), day('2026-12-23')], '2026-12-01', ['2026-08-23']);
    assert.equal(gap.state, 'overdue');
    assert.equal(gap.date, '2026-09-23', 'overdue since the first missed day');
    assert.equal(gap.lastGiven, '2026-08-23');
  });
});

describe('video links', () => {
  test('recognizes YouTube links in every common form', () => {
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'youtube.com/watch?v=dQw4w9WgXcQ&t=10',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://m.youtube.com/embed/dQw4w9WgXcQ',
    ]) {
      const r = parseVideoInput(link);
      assert.ok(r.ok, link);
      assert.equal(r.value.provider, 'youtube');
      assert.equal(r.value.videoId, 'dQw4w9WgXcQ');
    }
    assert.ok(!parseVideoInput('https://www.youtube.com/watch?v=short').ok);
  });
  test('recognizes Vimeo and direct links', () => {
    const v = parseVideoInput('https://vimeo.com/76979871');
    assert.ok(v.ok && v.value.provider === 'vimeo' && v.value.videoId === '76979871');
    assert.equal(embedUrl(v.value), 'https://player.vimeo.com/video/76979871?dnt=1');
    const d = parseVideoInput('https://example.org/videos/sit.mp4');
    assert.ok(d.ok && d.value.type === 'url');
    assert.ok(parseVideoInput('http://localhost:5173/x.mp4').ok, 'local development links allowed');
  });
  test('rejects unsafe or invalid links', () => {
    assert.ok(!parseVideoInput('').ok);
    assert.ok(!parseVideoInput('http://example.org/sit.mp4').ok, 'plain http');
    assert.ok(!parseVideoInput('javascript:alert(1)').ok);
    assert.ok(!parseVideoInput('ftp://example.org/a.mp4').ok);
    assert.ok(!parseVideoInput('not a link at all').ok);
  });
  test('friendly messages and sizes', () => {
    assert.match(mediaErrorMessage(4), /could not be found|not supported/);
    assert.match(mediaErrorMessage(2), /network/);
    assert.equal(formatBytes(1536), '1.5 KB');
    assert.equal(formatBytes(200 * 1024 * 1024), '200 MB');
  });
});

// From the training-program release: repetitions on practice logs, and
// monthly medication tasks (now the handler manual's monthly prevention).
describe('training program', () => {
  test('practice repetitions are validated', () => {
    const s = validateSession({ practicedOn: '2026-11-01', result: 'good', reps: '12' });
    assert.ok(s.ok);
    assert.equal(s.value.reps, 12);
    assert.ok(validateSession({ practicedOn: '2026-11-01', result: 'good', reps: '501' }).errors.reps);
    assert.ok(validateSession({ practicedOn: '2026-11-01', result: 'good', reps: '2.5' }).errors.reps);
    assert.equal(validateSession({ practicedOn: '2026-11-01', result: 'good' }).value.reps, null);
  });

  test('monthly prevention tasks repeat monthly on the start day', () => {
    for (const item of CARE_ITEM_IDS) {
      const t = preventionTask(item, '2026-11-30');
      const v = validateTask(t);
      assert.ok(v.ok, `${item}: ${JSON.stringify(v.errors)}`);
      assert.equal(t.category, 'medication');
      assert.equal(v.value.careItem, item, 'counts on Home under Monthly prevention');
      assert.ok(t.notes.includes(MANUAL_PREVENTION_RULE), "the handler manual's rule is in the description");
      assert.deepEqual(occurrenceDates({ ...t, recurrence: v.value.recurrence }, '2026-11-01', '2027-03-31'),
        ['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30'], 'short months fall on the last day');
    }
    assert.throws(() => preventionTask('nope', '2026-11-01'), /Unknown/);
  });

  test("the starter routine follows the handler manual's feeding and brushing guidance", () => {
    const routine = starterRoutine('2026-11-02');
    for (const t of routine) assert.ok(validateTask(t).ok, `${t.title}: ${JSON.stringify(validateTask(t).errors)}`);
    const byTitle = Object.fromEntries(routine.map((t) => [t.title, t]));
    for (const meal of ['Breakfast', 'Dinner']) {
      const notes = byTitle[meal].notes;
      assert.match(notes, /^1 cup of food\./, `${meal}: the manual's amount`);
      assert.match(notes, /Feed by hand, twice a day, for the first couple of months/, `${meal}: hand feeding`);
      assert.match(notes, /only handlers give food and treats, unless your trainer says otherwise/, `${meal}: the trainer decides changes`);
      assert.ok(!/your feeding plan/.test(notes), `${meal}: the amount is no longer left to the handler`);
    }
    assert.match(byTitle.Breakfast.notes, /1 cup of treats or food during the day/);
    const brush = byTitle['Brush coat'];
    assert.equal(brush.recurrence.frequency, 'daily', "daily brushing is the manual's goal");
    assert.match(brush.notes, /Daily brushing and handling is the goal, so work up to it/);
    assert.equal(occurrenceDates(brush, '2026-11-02', '2026-11-08').length, 7, 'brushing shows up every day of the week');
  });
});

describe('opening a page after signing in', () => {
  const student = { id: 's1', role: 'student', active: true };
  const teacher = { id: 't1', role: 'teacher', active: true };
  test("keeps pages inside the app, and never a teachers' page for a student", () => {
    assert.equal(safeNext('/library/homework?week=2026-11-23', student), '/library/homework?week=2026-11-23');
    assert.equal(safeNext('/people', teacher), '/people');
    assert.equal(safeNext('/people', student), '/');
    assert.equal(safeNext('/dog/abc', student), '/');
    assert.equal(safeNext('/training/sit/edit', student), '/');
    assert.equal(safeNext('/training/sit', student), '/training/sit');
  });
  test('refuses outside addresses, sign-in screens, and odd input', () => {
    for (const bad of ['//example.com', 'https://example.com', '/\\example.com', '/login', '/setup?x=1', '/recover', '/student', '', undefined, null, 5, `/${'a'.repeat(600)}`]) {
      assert.equal(safeNext(bad, student), '/', String(bad));
    }
    assert.equal(safeNext('/calendar', null), '/', 'nobody signed in');
    assert.equal(safeNext('/login/', student), '/', 'a trailing slash is the same sign-in screen');
    assert.equal(safeNext('/people/', student), '/', 'and the same teachers page');
  });
});

describe('storage errors people can act on', () => {
  const domError = (name, message) => Object.assign(new Error(message), { name });
  test('a video or photo refused in Private Browsing says what to do', () => {
    const e = friendlyStorageError(domError('UnknownError', 'Error preparing Blob/File data to be stored in object store'));
    assert.ok(/Private Browsing/.test(e.message) && /video link/.test(e.message), e.message);
  });
  test('other storage errors keep their messages, and app errors pass through unchanged', () => {
    assert.ok(/out of storage space/.test(friendlyStorageError(domError('QuotaExceededError', 'quota')).message));
    assert.ok(/could not open the app storage/.test(friendlyStorageError(domError('UnknownError', 'Internal error')).message));
    const auth = domError('AuthError', 'Only a teacher can change this task.');
    assert.equal(friendlyStorageError(auth), auth);
  });
});

describe('dialogs', () => {
  test('a dialog that is still saving stays open on Escape, a tap outside or a close, then closes with the saved result', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    let saves = 0;
    const result = openDialog({
      title: 'Save something',
      actions: [{ label: 'Cancel', value: null }, { label: 'Save', value: 'saved', variant: 'primary' }],
      onAction: async (v) => { if (v === 'saved') { saves++; await gate; } },
    });
    const dlg = [...document.querySelectorAll('dialog.dialog')].pop();
    const save = [...dlg.querySelectorAll('button')].find((b) => b.textContent === 'Save');
    save.click();
    assert.equal(save.getAttribute('aria-busy'), 'true', 'saving');
    dlg.dispatchEvent(new Event('cancel', { cancelable: true }));
    dlg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Chrome fires "close" anywhere from 1 to about 90 ms after close(), so
    // wait for the event itself. The dialog's own listener came first, so it
    // has already answered by the time this one runs.
    const closed = new Promise((r) => dlg.addEventListener('close', r, { once: true }));
    dlg.close();
    save.click();
    await closed;
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(dlg.open && dlg.isConnected, 'still open while saving');
    assert.equal(saves, 1, 'a second tap does not save twice');
    release();
    assert.equal(await result, 'saved');
    assert.ok(!dlg.isConnected, 'closed after saving');
  });

  test('when nothing is saving, Escape still cancels', async () => {
    const result = openDialog({ title: 'Question', actions: [{ label: 'OK', value: 'ok', variant: 'primary' }] });
    const dlg = [...document.querySelectorAll('dialog.dialog')].pop();
    dlg.dispatchEvent(new Event('cancel', { cancelable: true }));
    assert.equal(await result, null);
    assert.ok(!dlg.isConnected);
  });
});

describe('text size slider', () => {
  test('slider positions give the root size: 0 is 12px, 50 is Normal (18px), 100 is 26px', () => {
    assert.equal(textScalePercent(0), 75);
    assert.equal(textScalePercent(50), 112.5);
    assert.equal(textScalePercent(100), 162.5);
    assert.equal(textScalePercent(-3), 75, 'kept to 0 to 100');
    assert.equal(textScalePercent(500), 162.5);
  });

  test('each slider position has a nearest named size', () => {
    assert.equal(nearestTextSize(0), 'xsmall');
    assert.equal(nearestTextSize(33), 'small');
    assert.equal(nearestTextSize(50), 'normal');
    assert.equal(nearestTextSize(60), 'large');
    assert.equal(nearestTextSize(100), 'xlarge');
  });

  test('a slider value counts only while it agrees with the named size saved with it', () => {
    assert.equal(activeTextScale({ textSize: 'xlarge', textScale: 100 }), 100);
    assert.equal(activeTextScale({ textSize: 'normal', textScale: 45 }), 45);
    assert.equal(activeTextScale({ textScale: 50 }), 50, 'no named size means Normal');
    assert.equal(activeTextScale({ textSize: 'large', textScale: 5 }), null, 'left over from a backup or an older version');
    assert.equal(activeTextScale({ textSize: 'normal', textScale: null }), null);
    assert.equal(activeTextScale({ textSize: 'normal', textScale: '50' }), null, 'not a number');
    assert.equal(activeTextScale({ textSize: 'xsmall', textScale: Number.NaN }), null);
    assert.equal(activeTextScale(null), null);
  });
});

describe('dog owners', () => {
  // Made-up people. A dog's owners are the active people with it on their profile.
  const people = [
    { id: 't1', name: 'Tess Teacher', role: 'teacher', active: true, dogIds: ['rex'] },
    { id: 's2', name: 'Bo Student', role: 'student', active: true, dogIds: ['rex', 'max'] },
    { id: 's1', name: 'Ann Student', role: 'student', active: true, dogIds: ['rex'] },
    { id: 's3', name: 'Cy Former', role: 'student', active: false, dogIds: ['rex', 'max'] },
    { id: 's4', name: 'Di Older', role: 'student', active: true },
  ];
  const app = (userId = 't1') => ({ user: { id: userId }, people: new Map(people.map((p) => [p.id, p])) });

  test('owners are active people with the dog on their profile, students first, then by name', () => {
    assert.deepEqual(dogOwners(app(), 'rex').map((p) => p.name), ['Ann Student', 'Bo Student', 'Tess Teacher']);
    assert.deepEqual(dogOwners(app(), 'max').map((p) => p.name), ['Bo Student'], 'a turned-off account is left out');
    assert.deepEqual(dogOwners(app(), 'bella'), [], 'nobody chose this dog');
    assert.deepEqual(dogOwners({ people: undefined }, 'rex'), [], 'nobody known yet, such as on the sign-in screen');
  });

  test('names join in plain words', () => {
    assert.equal(joinNames([]), '');
    assert.equal(joinNames(['Ann']), 'Ann');
    assert.equal(joinNames(['Ann', 'Bo']), 'Ann and Bo');
    assert.equal(joinNames(['Ann', 'Bo', 'Cy']), 'Ann, Bo and Cy');
    assert.equal(joinNames(['Ann', 'Bo', 'Cy', 'Di']), 'Ann, Bo and 2 more');
  });

  test('the owner line says "you" for the person signed in, first', () => {
    assert.equal(ownerText(app('t9'), 'max'), 'Owner: Bo Student');
    assert.equal(ownerText(app('s2'), 'max'), 'Owner: you');
    assert.equal(ownerText(app('s2'), 'rex'), 'Owners: you, Ann Student and Tess Teacher');
    assert.equal(ownerText(app('t9'), 'bella'), '', 'no owner known');
  });

  test('a dog picker names the dog with up to two owners', () => {
    assert.equal(dogLabel(app('t9'), { id: 'bella', name: 'Bella' }), 'Bella');
    assert.equal(dogLabel(app('t9'), { id: 'max', name: 'Max' }), 'Max (Bo Student)');
    assert.equal(dogLabel(app('s2'), { id: 'max', name: 'Max' }), 'Max (you)');
    assert.equal(dogLabel(app('t9'), { id: 'rex', name: 'Rex' }), 'Rex (Ann Student, Bo Student +1)');
  });
});
