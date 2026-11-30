// @ts-check
// Progress & History: completion rates, training summary, and a dated log.
// A teacher can pick one student to see that student's training: the
// commands they are working on, the notes about them, and what they logged.
// A signed-in student sees the same about themselves.
import { h, clear } from '../../lib/dom.js';
import { today, addDays, compare, startOfWeek, formatDate, formatIsoTime, relativeDay, isoToLocalDate } from '../../lib/dates.js';
import {
  CATEGORIES, categoryLabel, resultLabel, countProgress, commandsInFocus, progressBadgeClass, progressLabel,
} from '../../lib/validate.js';
import { pageHeader, progressBar, emptyState, progressStats } from '../common.js';
import { field } from '../forms.js';

const RANGES = [
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
];
const TYPES = [
  { id: 'all', label: 'Everything' },
  { id: 'care', label: 'Care' },
  { id: 'training', label: 'Training' },
];
/** Whose history a student sees: what they logged, or everything they may see. */
const WHO = [
  { id: 'me', label: 'Just you' },
  { id: 'all', label: 'Everyone' },
];
const PAGE = 100;

/** @param {number} n @param {string} word */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** @param {any} ctx */
export async function progressView(ctx) {
  const { app, query } = ctx;
  const { repo, dog, settings, user } = app;
  const teacher = user.role === 'teacher';
  const range = RANGES.some((r) => r.id === query.range) ? query.range : '30';
  const type = TYPES.some((x) => x.id === query.type) ? query.type : 'all';
  const t = today();
  const students = teacher ? await repo.listStudents() : [];
  /** Whose training this page shows: the student a teacher picked, or the student signed in. */
  const student = teacher ? students.find((/** @type {any} */ s) => s.id === query.student) || null : user;
  const studentId = student ? student.id : null;
  const who = !teacher && query.who === 'all' ? 'all' : 'me';
  /** The history counts only this person's practice and marks (null: everyone's). */
  const onlyId = teacher ? studentId : who === 'me' ? user.id : null;
  /** The Training totals always count a student's own practice; "Everyone" changes only the history. */
  const totalsId = teacher ? studentId : user.id;
  /**
   * Who logged a practice, when this person may see the name (app.people
   * follows DECISIONS D12). Practice from the training-program release
   * named its handler.
   * @param {any} it
   */
  const loggedByName = (it) => (it.loggedBy && app.people.get(it.loggedBy)?.name) || it.handlerName || '';
  const from = range === 'all' ? await repo.earliestDate(dog.id) : addDays(t, -(Number(range) - 1));

  const [history, stats, commands, progress, allSessions, homework] = await Promise.all([
    repo.getHistory(dog.id, from, t),
    repo.careStats(dog.id, from, t),
    repo.listCommands(),
    repo.progressMap(dog.id),
    repo.listSessions(dog.id),
    studentId ? repo.listHomework(dog.id, { studentId }) : Promise.resolve([]),
  ]);
  /** Practice this person logged, and care days they marked. @param {any} x */
  const counts = (x) => !onlyId || (x.kind === 'training' ? x.loggedBy === onlyId : x.completedBy === onlyId);
  const counted = history.filter(counts);
  const items = counted.filter((/** @type {any} */ x) => type === 'all' || x.kind === type);
  const sessions = history.filter((/** @type {any} */ x) => x.kind === 'training' && (!totalsId || x.loggedBy === totalsId));
  const minutes = sessions.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + (s.durationMinutes || 0), 0);
  const reps = sessions.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + (s.reps || 0), 0);
  const visibleCommands = commands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample);
  const stateCounts = countProgress(visibleCommands, progress);

  /** The current filters with one changed. @param {string} key @param {string} value */
  const link = (key, value) => {
    /** @type {Record<string, string>} */
    const params = { range, type };
    if (teacher && studentId) params.student = studentId;
    if (!teacher && who !== 'me') params.who = who;
    params[key] = value;
    return `#/progress?${new URLSearchParams(params)}`;
  };
  // Task links come back to this page with the same filters.
  const here = link('range', range).slice(1);
  /** "today", "yesterday", or "on Mon, Nov 23". @param {string} d */
  const onDay = (d) => {
    const r = relativeDay(d, t);
    return r === 'Today' || r === 'Yesterday' ? r.toLowerCase() : `on ${r}`;
  };
  /** @param {string} d */
  const shortDate = (d) => formatDate(d, { month: 'short', day: 'numeric', year: 'numeric' });

  // --- Student drop-down (teachers)
  const studentField = teacher && students.length
    ? field({
        name: 'student',
        label: 'Student',
        className: 'student-filter',
        control: h('select', {
          class: 'input',
          name: 'student',
          value: studentId || '',
          onChange: (/** @type {Event} */ e) => {
            const v = /** @type {HTMLSelectElement} */ (e.target).value;
            // Redraw in place and keep focus on the drop-down.
            ctx.setQuery({ range, type, student: v || null });
            ctx.refresh({ focusSelector: 'select[name=student]' });
          },
        },
          h('option', { value: '' }, 'All students'),
          students.map((/** @type {any} */ s) => h('option', { value: s.id }, s.name)),
        ),
      })
    : null;

  /**
   * One command in a "working on" list: its level, and the practice counted.
   * @param {ReturnType<typeof commandsInFocus>[number]} row @param {{showWho?: boolean}} [opts]
   */
  const focusRow = (row, { showWho = false } = {}) => {
    const names = [...row.loggedBy.map((id) => app.people.get(id)?.name).filter(Boolean), ...row.handlerNames];
    return h('li', { class: 'focus-row', 'data-focus-command': row.command.id },
      h('span', { class: 'focus-name' },
        h('a', { href: `#/training/${encodeURIComponent(row.command.id)}` }, row.command.name),
        h('span', { class: progressBadgeClass(row.state) }, progressLabel(row.state)),
      ),
      h('span', { class: 'focus-facts muted small' },
        row.lastPracticed
          ? [
              h('span', null, row.sessions
                ? `${plural(row.sessions, 'session')}${row.minutes ? `, ${row.minutes} min` : ''}`
                : 'No practice in this period'),
              h('span', null, `Last practiced ${onDay(row.lastPracticed)}`),
              row.lastResult ? h('span', null, `Last result: ${resultLabel(row.lastResult)}`) : null,
            ]
          : h('span', null, 'Not practiced yet'),
        showWho && names.length ? h('span', null, `Practiced by ${names.join(', ')}`) : null,
      ),
    );
  };

  // --- One student's commands and notes
  let focusCard = null;
  let notesCard = null;
  if (student) {
    const they = teacher ? student.name : 'you';
    const rows = commandsInFocus(visibleCommands, progress, allSessions, { from, to: t, studentId, includePracticed: true });
    focusCard = h('section', { class: 'card', 'aria-labelledby': 'focus-h', 'data-focus': '' },
      h('h2', { id: 'focus-h' }, teacher ? `Commands ${student.name} is working on` : "Commands you're working on"),
      h('p', { class: 'muted small' }, `Commands ${dog.name} is still learning, and anything ${they} practiced in this period. Sessions and minutes are ${teacher ? 'theirs' : 'yours'}, for this period.`),
      rows.length
        ? h('ul', { class: 'simple-list' }, rows.map((r) => focusRow(r)))
        : h('p', { class: 'muted' }, `Nothing yet. When ${dog.name} is learning a command, or ${they} ${teacher ? 'logs' : 'log'} practice, it shows here.`),
    );

    const noted = rows.filter((r) => r.notes);
    // Weeks that overlap the period, newest first. Weeks start on Monday.
    const firstWeek = range === 'all' ? null : startOfWeek(from, 1);
    const weeks = homework.filter((/** @type {any} */ hw) => (hw.comments || hw.review)
      && (!firstWeek || compare(hw.weekStart, firstWeek) >= 0) && compare(hw.weekStart, t) <= 0);
    const weekHref = (/** @type {string} */ w) => `#/library/homework?week=${w}${teacher ? `&student=${encodeURIComponent(student.id)}` : ''}`;
    notesCard = h('section', { class: 'card', 'aria-labelledby': 'notes-h', 'data-notes': '' },
      h('h2', { id: 'notes-h' }, 'Notes'),
      noted.length || weeks.length
        ? [
            noted.length
              ? [
                  h('h3', { class: 'section-title' }, `Training notes for ${dog.name}`),
                  h('ul', { class: 'simple-list' }, noted.map((r) => h('li', { class: 'note-row', 'data-note-command': r.command.id },
                    h('a', { href: `#/training/${encodeURIComponent(r.command.id)}` }, r.command.name),
                    r.notesUpdatedAt ? h('span', { class: 'muted small' }, `Updated ${shortDate(isoToLocalDate(r.notesUpdatedAt))}`) : null,
                    h('p', { class: 'note-body' }, r.notes),
                  ))),
                ]
              : null,
            weeks.length
              ? [
                  h('h3', { class: 'section-title' }, 'Weekly homework'),
                  h('ul', { class: 'simple-list' }, weeks.map((/** @type {any} */ hw) => h('li', { class: 'note-row', 'data-note-week': hw.weekStart },
                    h('a', { href: weekHref(hw.weekStart) }, `Week of ${shortDate(hw.weekStart)}`),
                    h('span', { class: 'muted small' }, hw.reviewedAt ? `Reviewed ${shortDate(isoToLocalDate(hw.reviewedAt))}` : 'Not reviewed yet'),
                    hw.comments ? h('p', { class: 'note-body' }, h('strong', null, teacher ? `${student.name}: ` : 'You: '), hw.comments) : null,
                    hw.review ? h('p', { class: 'note-body' }, h('strong', null, 'Teacher review: '), hw.review) : null,
                  ))),
                ]
              : null,
          ]
        : h('p', { class: 'muted' }, `No notes yet. Training notes on these commands, and ${teacher ? `${student.name}'s` : 'your'} homework comments and reviews, show up here.`),
    );
  }

  // --- Everyone's commands in progress (teachers, All students)
  const inProgressRows = teacher && !student ? commandsInFocus(visibleCommands, progress, allSessions, { from, to: t }) : [];
  const inProgressCard = teacher && !student
    ? h('section', { class: 'card', 'aria-labelledby': 'in-progress-h', 'data-in-progress': '' },
        h('h2', { id: 'in-progress-h' }, 'Commands in progress'),
        inProgressRows.length
          ? [
              h('p', { class: 'muted small' }, 'Sessions and minutes are everyone\'s, for this period.'),
              h('ul', { class: 'simple-list' }, inProgressRows.map((r) => focusRow(r, { showWho: true }))),
            ]
          : h('p', { class: 'muted' }, `No commands are being learned right now. Set a progress level on a command in the Library.`),
      )
    : null;

  const careRows = CATEGORIES.filter((c) => stats[c.id] && stats[c.id].total > 0).map((c) => {
    const s = stats[c.id];
    const pct = Math.round((s.completed / s.total) * 100);
    return h('div', { class: 'rate-row' },
      h('span', { class: `cat cat-${c.id}` }, c.label),
      progressBar(s.completed, s.total, `${c.label} completed`),
      h('span', { class: 'small' }, `${s.completed} of ${s.total} (${pct}%)`),
    );
  });

  const careCard = h('section', { class: 'card', 'aria-labelledby': 'care-rate-h' },
    h('h2', { id: 'care-rate-h' }, 'Care tasks completed'),
    careRows.length
      ? h('div', null, careRows, h('p', { class: 'muted small' }, 'Counts days that have finished. Skipped days count as not completed.'))
      : h('p', { class: 'muted' }, 'No care tasks were scheduled in this period.'),
  );

  const trainingCard = h('section', { class: 'card', 'aria-labelledby': 'train-sum-h' },
    h('h2', { id: 'train-sum-h' }, 'Training'),
    totalsId ? h('p', { class: 'muted small' }, teacher ? `Practice ${student.name} logged.` : 'Practice you logged.') : null,
    h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, String(sessions.length)), h('span', { class: 'stat-label' }, 'Sessions logged')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, String(minutes)), h('span', { class: 'stat-label' }, 'Minutes practiced')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, String(reps)), h('span', { class: 'stat-label' }, 'Repetitions')),
    ),
    h('h3', { class: 'section-title' }, 'Commands by progress (all time)'),
    progressStats(stateCounts),
  );

  // History list with "show more"
  const listWrap = h('div', null);
  let shown = PAGE;
  function renderList() {
    clear(listWrap);
    if (!items.length) {
      listWrap.appendChild(emptyState(onlyId
        ? `${teacher ? `${student.name} has` : 'You have'} not logged anything in this period. Practice ${teacher ? 'they log' : 'you log'} and care tasks ${teacher ? 'they mark' : 'you mark'} appear here.`
        : 'Nothing recorded in this period yet. Completed care tasks and logged practice will appear here.'));
      return;
    }
    /** @type {Map<string, any[]>} */
    const byDate = new Map();
    for (const it of items.slice(0, shown)) {
      if (!byDate.has(it.date)) byDate.set(it.date, []);
      /** @type {any[]} */ (byDate.get(it.date)).push(it);
    }
    for (const [date, list] of byDate) {
      listWrap.appendChild(h('section', { class: 'history-day' },
        h('h2', null, `${relativeDay(date, t)} · ${formatDate(date, { month: 'long', day: 'numeric', year: 'numeric' })}`),
        list.map((it) => it.kind === 'care'
          ? h('div', { class: 'history-item' },
              h('span', { class: it.status === 'completed' ? 'badge badge-success' : 'badge' }, it.status === 'completed' ? 'Completed' : 'Skipped'),
              h('a', { href: `#/task/${encodeURIComponent(it.taskId)}?d=${it.originalDate}&back=${encodeURIComponent(here)}` }, it.title),
              h('span', { class: `cat cat-${it.category}` }, categoryLabel(it.category)),
              it.status === 'completed' ? h('span', { class: 'muted small' }, `at ${formatIsoTime(it.completedAt, settings.hour12)}`) : null,
              it.note ? h('span', { class: 'note' }, it.note) : null,
            )
          : h('div', { class: 'history-item' },
              h('span', { class: 'badge badge-info' }, 'Training'),
              h('a', { href: `#/training/${encodeURIComponent(it.commandId)}` }, it.title),
              h('span', null, resultLabel(it.result)),
              it.reps ? h('span', { class: 'muted small' }, `${it.reps} reps`) : null,
              it.durationMinutes ? h('span', { class: 'muted small' }, `${it.durationMinutes} min`) : null,
              loggedByName(it) ? h('span', { class: 'muted small' }, loggedByName(it)) : null,
              it.note ? h('span', { class: 'note' }, it.note) : null,
            )),
      ));
    }
    if (items.length > shown) {
      listWrap.appendChild(h('button', {
        type: 'button', class: 'btn btn-secondary',
        onClick: () => { shown += PAGE; renderList(); },
      }, `Show more (${items.length - shown} left)`));
    }
  }
  renderList();

  const eyebrow = [
    teacher ? student?.name : 'Your training',
    dog.name,
    `${formatDate(from, { month: 'short', day: 'numeric', year: 'numeric' })} to today`,
  ].filter(Boolean).join(' · ');

  return h('section', { class: 'page', dataset: { title: 'Progress & History' } },
    pageHeader({ title: 'Progress & History', eyebrow }),
    studentField,
    h('nav', { class: 'filter-chips', 'aria-label': 'Time period' },
      RANGES.map((r) => h('a', { class: 'filter-chip', href: link('range', r.id), 'aria-current': r.id === range ? 'page' : null }, r.label))),
    focusCard,
    notesCard,
    h('div', { class: 'grid-2', style: { marginBottom: '16px' } }, careCard, trainingCard),
    inProgressCard,
    h('h2', null, 'History'),
    onlyId
      ? h('p', { class: 'muted small' }, teacher
          ? `What ${student.name} logged: practice, and care tasks they marked.`
          : 'What you logged: practice, and care tasks you marked.')
      : null,
    teacher
      ? null
      : h('nav', { class: 'filter-chips', 'aria-label': 'Whose history' },
          WHO.map((x) => h('a', { class: 'filter-chip', href: link('who', x.id), 'aria-current': x.id === who ? 'page' : null }, x.label))),
    h('nav', { class: 'filter-chips', 'aria-label': 'Show in history' },
      TYPES.map((x) => h('a', { class: 'filter-chip', href: link('type', x.id), 'aria-current': x.id === type ? 'page' : null }, x.label))),
    listWrap,
  );
}
