// @ts-check
// Progress. Teachers start from the list of students: pick a student, see
// their commands grouped by level, and open a command for its progress.
// Students go straight to their own page. A student's page also has the
// notes about them: training notes on the dog's commands, and their weekly
// homework comments and reviews. "Whole-dog overview" keeps the completion
// rates, training totals, and dated history for one dog.
import { h, clear } from '../../lib/dom.js';
import { today, addDays, compare, formatDate, formatIsoTime, relativeDay, startOfWeek, isoToLocalDate } from '../../lib/dates.js';
import { CATEGORIES, categoryLabel, resultLabel, progressLabel, countProgress } from '../../lib/validate.js';
import { suggestLevel, levelBadgeClass, LEVEL_HELP } from '../../lib/levels.js';
import { pageHeader, progressBar, emptyState, avatar, backLink, progressStats, dogLabel } from '../common.js';
import { levelsHelp } from '../levels.js';
import { icon } from '../icons.js';
import { dogNames } from './people.js';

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
const PAGE = 100;

/** Whole-dog overview: completion rates, training totals, and dated history. @param {any} ctx */
export async function dogOverviewView(ctx) {
  const { app, query } = ctx;
  const { repo, dog, settings } = app;
  const range = RANGES.some((r) => r.id === query.range) ? query.range : '30';
  const type = TYPES.some((x) => x.id === query.type) ? query.type : 'all';
  const t = today();
  /**
   * Who logged a practice, when this person may see the name (app.people
   * follows DECISIONS D12). Practice from the training-program release
   * named its handler.
   * @param {any} it
   */
  const loggedByName = (it) => (it.loggedBy && app.people.get(it.loggedBy)?.name) || it.handlerName || '';
  const from = range === 'all' ? await repo.earliestDate(dog.id) : addDays(t, -(Number(range) - 1));

  const [history, stats, commands, progress] = await Promise.all([
    repo.getHistory(dog.id, from, t),
    repo.careStats(dog.id, from, t),
    repo.listCommands(),
    repo.progressMap(dog.id),
  ]);
  const items = history.filter((/** @type {any} */ x) => type === 'all' || x.kind === type);
  const sessions = history.filter((/** @type {any} */ x) => x.kind === 'training');
  const minutes = sessions.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + (s.durationMinutes || 0), 0);
  const reps = sessions.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + (s.reps || 0), 0);
  const stateCounts = countProgress(commands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample), progress);

  /** @param {string} key @param {string} value */
  const link = (key, value) => {
    const q = new URLSearchParams({ range, type, [key]: value });
    return `#/progress/overview?${q}`;
  };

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
      listWrap.appendChild(emptyState('Nothing recorded in this period yet. Completed care tasks and logged practice will appear here.'));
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
              h('a', { href: `#/task/${encodeURIComponent(it.taskId)}?d=${it.originalDate}&back=${encodeURIComponent('/progress/overview')}` }, it.title),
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

  return h('section', { class: 'page', dataset: { title: 'Progress & History' } },
    backLink('#/progress', app.user.role === 'teacher' ? 'All students' : 'My progress'),
    pageHeader({ title: 'Progress & History', eyebrow: `${dogLabel(app, dog)} · ${formatDate(from, { month: 'short', day: 'numeric', year: 'numeric' })} to today` }),
    h('nav', { class: 'filter-chips', 'aria-label': 'Time period' },
      RANGES.map((r) => h('a', { class: 'filter-chip', href: link('range', r.id), 'aria-current': r.id === range ? 'page' : null }, r.label))),
    h('div', { class: 'grid-2', style: { marginBottom: '16px' } }, careCard, trainingCard),
    h('h2', null, 'History'),
    h('nav', { class: 'filter-chips', 'aria-label': 'Show in history' },
      TYPES.map((x) => h('a', { class: 'filter-chip', href: link('type', x.id), 'aria-current': x.id === type ? 'page' : null }, x.label))),
    listWrap,
  );
}

/** The dogs to show for a student: their own, or the dog on screen when none is chosen. @param {any} app @param {any} student */
function studentDogs(app, student) {
  const ids = new Set(student.dogIds || []);
  const own = app.dogs.filter((/** @type {any} */ d) => ids.has(d.id));
  return { dogs: own.length ? own : (app.dog ? [app.dog] : []), chosen: own.length > 0 };
}

/** #/progress: teachers get the student list; students their own page. @param {any} ctx */
export async function progressView(ctx) {
  const { app } = ctx;
  if (app.user.role !== 'teacher') return studentProgressView({ ...ctx, params: { id: app.user.id } });
  const students = await app.repo.listStudents();
  const t = today();
  const weekStart = startOfWeek(t, app.settings.firstDayOfWeek);
  /** @type {Map<string, {progress: Map<string, any>, sessions: any[]}>} */
  const byDog = new Map();
  const dogData = async (/** @type {string} */ dogId) => {
    if (!byDog.has(dogId)) byDog.set(dogId, { progress: await app.repo.progressMap(dogId), sessions: await app.repo.listSessions(dogId) });
    return /** @type {any} */ (byDog.get(dogId));
  };
  const cards = [];
  for (const s of students) {
    const { dogs } = studentDogs(app, s);
    let week = 0;
    let needs = 0;
    for (const d of dogs) {
      const data = await dogData(d.id);
      week += data.sessions.filter((/** @type {any} */ x) => x.loggedBy === s.id && x.practicedOn >= weekStart).length;
      needs += [...data.progress.values()].filter((/** @type {any} */ p) => p.state === 'needs_improvement').length;
    }
    const names = dogNames(s, app.dogs);
    cards.push(h('li', { class: 'card student-card', 'data-student': s.username },
      h('a', { class: 'student-link', href: `#/progress/student/${encodeURIComponent(s.id)}` },
        avatar(s, { size: 48 }),
        h('span', null,
          h('strong', null, s.name),
          h('span', { class: 'small person-dogs' }, names.length ? `Dogs: ${names.join(', ')}` : 'No dogs chosen yet'),
          h('span', { class: 'muted small person-sub' }, `Practice this week: ${week} ${week === 1 ? 'session' : 'sessions'}`),
          needs ? h('span', { class: 'badge badge-danger' }, `${needs} need${needs === 1 ? 's' : ''} improvement`) : null,
        ),
        icon('next'),
      )));
  }
  return h('section', { class: 'page', dataset: { title: 'Progress' } },
    pageHeader({
      title: 'Progress',
      eyebrow: 'Students',
      actions: h('a', { class: 'btn btn-secondary', href: '#/progress/overview' }, icon('progress'), `Whole-dog overview${app.dog ? `: ${app.dog.name}` : ''}`),
    }),
    h('p', { class: 'muted' }, 'Pick a student to see their commands and how each one is going.'),
    students.length
      ? h('ul', { class: 'student-cards' }, cards)
      : emptyState('No active students yet. Add students on the Students page.', h('a', { class: 'btn btn-primary', href: '#/people' }, 'Go to Students')),
    levelsHelp(),
  );
}

/** One student: name, then dogs, then their commands grouped by level. @param {any} ctx */
export async function studentProgressView(ctx) {
  const { app, params, query } = ctx;
  const teacher = app.user.role === 'teacher';
  const student = await app.repo.getPerson(params.id);
  const { dogs, chosen } = studentDogs(app, student);
  const dog = dogs.find((/** @type {any} */ d) => d.id === query.dog) || dogs[0];
  const here = `/progress/student/${encodeURIComponent(student.id)}${dog ? `?dog=${encodeURIComponent(dog.id)}` : ''}`;
  const names = dogNames(student, app.dogs);

  const header = h('div', { class: 'profile-head' },
    avatar(student, { size: 72 }),
    h('div', null,
      h('p', { class: 'eyebrow' }, teacher && student.id !== app.user.id ? 'Progress' : 'My progress'),
      h('h1', null, student.name),
      h('p', { class: 'muted', 'data-profile-dogs': '' }, names.length ? `Dogs: ${names.join(', ')}` : `No dogs chosen yet${dog ? `. Showing ${dog.name}.` : '.'}`),
    ),
  );
  if (!dog) {
    return h('section', { class: 'page', dataset: { title: `Progress: ${student.name}` } },
      teacher ? backLink('#/progress', 'All students') : null, header,
      emptyState('There is no dog to show yet.'));
  }

  const [commands, categories, progress, sessions, history, homework] = await Promise.all([
    app.repo.listCommands(), app.repo.listCategories(), app.repo.progressMap(dog.id), app.repo.listSessions(dog.id),
    app.repo.getHistory(dog.id, addDays(today(), -29), today()),
    app.repo.listHomework(dog.id, { studentId: student.id }),
  ]);
  const shown = commands.filter((/** @type {any} */ c) => app.settings.showSampleContent || !c.isSample);
  const catName = new Map(categories.map((/** @type {any} */ c) => [c.id, c.name]));
  /** @type {Map<string, any[]>} */
  const sessionsBy = new Map();
  for (const s of sessions) {
    if (!sessionsBy.has(s.commandId)) sessionsBy.set(s.commandId, []);
    /** @type {any[]} */ (sessionsBy.get(s.commandId)).push(s);
  }
  const t = today();

  const dogPicker = dogs.length > 1
    ? h('nav', { class: 'filter-chips', 'aria-label': 'Dog' },
        dogs.map((/** @type {any} */ d) => h('a', { class: 'filter-chip', href: `#/progress/student/${encodeURIComponent(student.id)}?dog=${encodeURIComponent(d.id)}`, 'aria-current': d.id === dog.id ? 'page' : null }, d.name)))
    : null;

  // Commands, grouped by level. Needs improvement first: that is where help is needed.
  const order = ['needs_improvement', 'learning', 'practicing', 'mastered', 'not_started'];
  const groups = order.map((state) => {
    const items = shown.filter((/** @type {any} */ c) => (progress.get(c.id)?.state || 'not_started') === state);
    if (!items.length) return null;
    const rows = items.map((/** @type {any} */ c) => {
      const list = sessionsBy.get(c.id) || [];
      const mine = list.filter((/** @type {any} */ s) => s.loggedBy === student.id).length;
      const sug = suggestLevel(list, state);
      return h('li', { 'data-command': c.id },
        h('span', null,
          h('a', { href: `#/training/${encodeURIComponent(c.id)}?dog=${encodeURIComponent(dog.id)}&back=${encodeURIComponent(here)}` }, c.name),
          h('span', { class: 'muted small person-sub' }, [
            catName.get(c.categoryId) || '',
            list.length ? `Last practiced ${relativeDay(list[0].practicedOn, t).toLowerCase()}` : 'Not practiced yet',
            mine ? `${mine} by ${student.id === app.user.id ? 'you' : student.name}` : null,
          ].filter(Boolean).join(' · ')),
        ),
        h('span', { class: 'badges' },
          h('span', { class: levelBadgeClass(state) }, progressLabel(state)),
          sug && sug.state !== state ? h('span', { class: 'badge badge-accent', 'data-suggested': sug.state }, `Suggested: ${progressLabel(sug.state)}`) : null),
      );
    });
    return h('section', { class: 'card level-group', 'data-level': state, 'aria-labelledby': `lvl-${state}` },
      h('h3', { id: `lvl-${state}` }, h('span', { class: levelBadgeClass(state) }, progressLabel(state)), `${items.length} ${items.length === 1 ? 'command' : 'commands'}`),
      h('p', { class: 'muted small' }, /** @type {Record<string,string>} */ (LEVEL_HELP)[state]),
      state === 'not_started'
        ? h('details', null, h('summary', null, 'Show them'), h('ul', { class: 'command-rows' }, rows))
        : h('ul', { class: 'command-rows' }, rows),
    );
  }).filter(Boolean);

  // Their last 30 days: tasks they marked and practice they logged.
  const theirs = history.filter((/** @type {any} */ it) => (it.kind === 'care' ? it.completedBy === student.id : it.loggedBy === student.id));
  const recent = h('section', { class: 'card', 'aria-labelledby': 'recent-h' },
    h('h2', { id: 'recent-h' }, 'Last 30 days'),
    theirs.length
      ? h('ul', { class: 'simple-list' }, theirs.slice(0, 40).map((/** @type {any} */ it) => h('li', { 'data-history': it.kind },
          h('span', null, h('strong', null, formatDate(it.date, { weekday: 'short', month: 'short', day: 'numeric' })), ' · ', it.title),
          h('span', { class: 'muted' }, it.kind === 'care'
            ? [it.status === 'completed' ? 'Done' : 'Skipped', it.reps ? `${it.reps} reps` : null, it.minutes ? `${it.minutes} min` : null].filter(Boolean).join(' · ')
            : [resultLabel(it.result), it.reps ? `${it.reps} reps` : null, it.durationMinutes ? `${it.durationMinutes} min` : null].filter(Boolean).join(' · ')),
          // What they wrote when they logged it.
          it.note ? h('p', { class: 'note-body' }, it.note) : null)))
      : h('p', { class: 'muted' }, 'Nothing marked done or logged in the last 30 days.'),
  );

  const notes = notesCard({ app, dog, student, teacher, commands: shown, progress, homework, here });

  return h('section', { class: 'page', dataset: { title: `Progress: ${student.name}` } },
    teacher ? backLink('#/progress', 'All students') : null,
    header,
    !chosen && teacher ? h('p', { class: 'banner banner-info' }, `No dogs are chosen for ${student.name}. Choose them on their profile.`, ' ', h('a', { href: `#/profile/${encodeURIComponent(student.id)}` }, 'Open profile')) : null,
    dogPicker,
    h('div', { class: 'button-row', style: { margin: '8px 0 16px' } },
      h('a', { class: 'btn btn-secondary', href: '#/progress/overview' }, icon('progress'), 'Whole-dog overview')),
    h('h2', null, `Commands: ${dog.name}`),
    h('p', { class: 'muted' }, 'Open a command to see its progress, practice log, and to change its level.'),
    groups.length ? h('div', { class: 'stack' }, groups) : emptyState('No commands in the Library yet.'),
    notes,
    levelsHelp(),
    recent,
  );
}

/**
 * The notes about one student: training notes on the dog's commands (with
 * when each note last changed), and their weekly homework comments and the
 * teacher's reviews, newest week first.
 * @param {{app: any, dog: any, student: any, teacher: boolean, commands: any[], progress: Map<string, any>, homework: any[], here: string}} o
 */
function notesCard({ app, dog, student, teacher, commands, progress, homework, here }) {
  const t = today();
  /** @param {string} d */
  const shortDate = (d) => formatDate(d, { month: 'short', day: 'numeric', year: 'numeric' });
  const noted = commands
    .map((/** @type {any} */ c) => ({ command: c, p: progress.get(c.id) }))
    .filter((x) => x.p && x.p.notes);
  const weeks = homework
    .filter((/** @type {any} */ hw) => (hw.comments || hw.review) && compare(hw.weekStart, t) <= 0)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => compare(b.weekStart, a.weekStart))
    .slice(0, 8);
  const own = student.id === app.user.id;
  const weekHref = (/** @type {string} */ w) => `#/library/homework?week=${w}${teacher && !own ? `&student=${encodeURIComponent(student.id)}` : ''}`;
  return h('section', { class: 'card', 'aria-labelledby': 'notes-h', 'data-notes': '' },
    h('h2', { id: 'notes-h' }, 'Notes'),
    noted.length || weeks.length
      ? [
          noted.length
            ? [
                h('h3', { class: 'section-title' }, `Training notes for ${dog.name}`),
                h('ul', { class: 'simple-list' }, noted.map(({ command, p }) => h('li', { class: 'note-row', 'data-note-command': command.id },
                  h('a', { href: `#/training/${encodeURIComponent(command.id)}?dog=${encodeURIComponent(dog.id)}&back=${encodeURIComponent(here)}` }, command.name),
                  p.notesUpdatedAt ? h('span', { class: 'muted small' }, `Updated ${shortDate(isoToLocalDate(p.notesUpdatedAt))}`) : null,
                  h('p', { class: 'note-body' }, p.notes),
                ))),
              ]
            : null,
          weeks.length
            ? [
                h('h3', { class: 'section-title' }, 'Weekly homework'),
                h('ul', { class: 'simple-list' }, weeks.map((/** @type {any} */ hw) => h('li', { class: 'note-row', 'data-note-week': hw.weekStart },
                  h('a', { href: weekHref(hw.weekStart) }, `Week of ${shortDate(hw.weekStart)}`),
                  h('span', { class: 'muted small' }, hw.reviewedAt ? `Reviewed ${shortDate(isoToLocalDate(hw.reviewedAt))}` : 'Not reviewed yet'),
                  hw.comments ? h('p', { class: 'note-body' }, h('strong', null, own ? 'You: ' : `${student.name}: `), hw.comments) : null,
                  hw.review ? h('p', { class: 'note-body' }, h('strong', null, 'Teacher review: '), hw.review) : null,
                ))),
              ]
            : null,
        ]
      : h('p', { class: 'muted' }, `No notes yet. Training notes on ${dog.name}'s commands, and ${own ? 'your' : `${student.name}'s`} homework comments and reviews, show up here.`),
  );
}
