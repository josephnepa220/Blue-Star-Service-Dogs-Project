// Unit tests: pure logic with no storage.
import { describe, test, assert } from './runner.js';
import {
  addDays, diffDays, weekday, addMonths, startOfWeek, monthGrid, dateRange, isValidDate, isValidTime,
  toLocalIso, isoToLocalDate, localDateOf, formatTime, daysInMonth, compare, relativeDay,
} from '../src/lib/dates.js';
import { isOccurrence, occurrenceDates, buildOccurrences, describeRecurrence } from '../src/lib/recurrence.js';
import {
  validateTask, validateSession, validateCommand, validateDog, lines, validateHomework, validatePerson, validateBehavior,
} from '../src/lib/validate.js';
import { summarizeWeek, weekTargets, dayMeetsHomework } from '../src/lib/homework.js';
import { MED_PRESETS, medPresetTask } from '../src/data/seed.js';
import { parseVideoInput, mediaErrorMessage, formatBytes, embedUrl } from '../src/lib/video.js';
import { setNow } from '../src/lib/clock.js';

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

describe('training program', () => {
  const week = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'];

  test('weekly homework adds up repetitions and minutes per command per day', () => {
    const sessions = [
      { commandId: 'sit', practicedOn: '2026-11-02', reps: 5, durationMinutes: 3 },
      { commandId: 'sit', practicedOn: '2026-11-02', reps: 6, durationMinutes: null },
      { commandId: 'sit', practicedOn: '2026-11-04', reps: null, durationMinutes: 10 },
      { commandId: 'down', practicedOn: '2026-11-07', reps: 2, durationMinutes: 1 },
      { commandId: 'sit', practicedOn: '2026-11-08', reps: 99, durationMinutes: 99 },
    ];
    const w = summarizeWeek(sessions, week);
    assert.deepEqual(w.get('sit').days['2026-11-02'], { reps: 11, minutes: 3, sessions: 2 });
    assert.deepEqual(w.get('sit').days['2026-11-04'], { reps: 0, minutes: 10, sessions: 1 });
    assert.equal(w.get('sit').reps, 11, 'the day after the week is not counted');
    assert.equal(w.get('sit').minutes, 13);
    assert.equal(w.get('down').sessions, 1);
    assert.equal(w.size, 2);
  });

  test('a day meets homework only when every assigned target is reached', () => {
    const hw = { repsPerDay: 10, minutesPerDay: 5 };
    assert.ok(dayMeetsHomework({ reps: 10, minutes: 5, sessions: 1 }, hw));
    assert.ok(!dayMeetsHomework({ reps: 10, minutes: 4, sessions: 1 }, hw));
    assert.ok(!dayMeetsHomework({ reps: 9, minutes: 30, sessions: 2 }, hw));
    assert.ok(dayMeetsHomework({ reps: 0, minutes: 5, sessions: 1 }, { repsPerDay: null, minutesPerDay: 5 }));
    assert.ok(!dayMeetsHomework(undefined, hw));
    assert.ok(!dayMeetsHomework({ reps: 5, minutes: 5, sessions: 1 }, null));
    assert.deepEqual(weekTargets(hw), { reps: 70, minutes: 35 });
    assert.deepEqual(weekTargets({ repsPerDay: null, minutesPerDay: 4 }), { reps: null, minutes: 28 });
  });

  test('homework, people, behaviors, and repetitions are validated', () => {
    assert.ok(validateHomework({ repsPerDay: '10', minutesPerDay: '' }).ok);
    assert.deepEqual(validateHomework({ repsPerDay: '10', minutesPerDay: '' }).value, { repsPerDay: 10, minutesPerDay: null });
    assert.ok(validateHomework({ repsPerDay: '', minutesPerDay: '' }).errors.repsPerDay, 'needs at least one target');
    assert.ok(validateHomework({ repsPerDay: '0' }).errors.repsPerDay);
    assert.ok(validateHomework({ minutesPerDay: '241' }).errors.minutesPerDay);
    assert.ok(validateHomework({ repsPerDay: '2.5' }).errors.repsPerDay);
    assert.ok(validatePerson({ name: 'Sam', role: 'trainer' }).ok);
    assert.ok(validatePerson({ name: ' ', role: 'trainer' }).errors.name);
    assert.ok(validatePerson({ name: 'Sam', role: 'warden' }).errors.role);
    assert.ok(validateBehavior({ name: 'x'.repeat(81) }).errors.name);
    const s = validateSession({ practicedOn: '2026-11-01', result: 'good', reps: '12', handlerId: ' p1 ' });
    assert.ok(s.ok);
    assert.equal(s.value.reps, 12);
    assert.equal(s.value.handlerId, 'p1');
    assert.ok(validateSession({ practicedOn: '2026-11-01', result: 'good', reps: '501' }).errors.reps);
    assert.equal(validateSession({ practicedOn: '2026-11-01', result: 'good' }).value.reps, null);
  });

  test('preventive medication presets repeat monthly on the start day', () => {
    for (const p of MED_PRESETS) {
      const t = medPresetTask(p.id, '2026-11-30');
      const v = validateTask(t);
      assert.ok(v.ok, `${p.id}: ${JSON.stringify(v.errors)}`);
      assert.equal(t.category, 'medication');
      assert.deepEqual(occurrenceDates({ ...t, recurrence: v.value.recurrence }, '2026-11-01', '2027-03-31'),
        ['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30'], 'short months fall on the last day');
    }
    assert.throws(() => medPresetTask('nope', '2026-11-01'), /Unknown/);
  });
});
