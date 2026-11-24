// @ts-check
// Calendar with day, week, month, and year views. This is where tasks are added:
// tap a date to open its menu, then "Add task" opens the form with that date
// filled in. Today's overdue tasks also show here (the old Care Tracker).
import { h } from '../../lib/dom.js';
import {
  today, isValidDate, addDays, addMonths, startOfWeek, monthGrid, formatMonthYear, formatDateLong,
  formatDate, weekdayName, parts, relativeDay, formatTime,
} from '../../lib/dates.js';
import { categoryLabel } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { taskList } from '../taskRow.js';
import { emptyState, progressBar } from '../common.js';
import { openDialog } from '../dialog.js';

const VIEWS = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

/** @param {any} ctx */
export async function calendarView(ctx) {
  const { app, query, navigate } = ctx;
  const { repo, dog, settings, user } = app;
  const teacher = user.role === 'teacher';
  const view = VIEWS.some((v) => v.id === query.view) ? query.view : 'month';
  const t = today();
  const date = isValidDate(query.date) ? query.date : t;
  const fd = settings.firstDayOfWeek === 1 ? 1 : 0;
  const students = teacher ? await repo.listStudents() : [];
  const studentId = teacher && students.some((/** @type {any} */ s) => s.id === query.student) ? query.student : null;

  /** @param {string} v @param {string} d */
  const href = (v, d) => `#/calendar?view=${v}&date=${d}${studentId ? `&student=${encodeURIComponent(studentId)}` : ''}`;
  /** @param {string} d */
  const backFor = (d) => encodeURIComponent(`/calendar?view=${view}&date=${view === 'day' ? d : date}${studentId ? `&student=${studentId}` : ''}`);
  /** @param {string} d */
  const addHref = (d) => `#/task/new?date=${d}${studentId ? `&assignee=${encodeURIComponent(studentId)}` : ''}&back=${backFor(d)}`;

  let from;
  let to;
  let title;
  let prev;
  let next;
  /** @type {string[]} */
  let grid = [];
  if (view === 'year') {
    const y = String(parts(date).y).padStart(4, '0');
    from = `${y}-01-01`;
    to = `${y}-12-31`;
    title = String(parts(date).y);
    prev = addMonths(date, -12);
    next = addMonths(date, 12);
  } else if (view === 'month') {
    grid = monthGrid(date, fd);
    from = grid[0];
    to = grid[grid.length - 1];
    title = formatMonthYear(date);
    prev = addMonths(date, -1);
    next = addMonths(date, 1);
  } else if (view === 'week') {
    from = startOfWeek(date, fd);
    to = addDays(from, 6);
    const sameMonth = parts(from).m === parts(to).m;
    // "Nov 22 – 28, 2026". Formatting only day and year together gives odd
    // results in some browsers, so the same-month case is built by hand.
    title = sameMonth
      ? `${formatDate(from, { month: 'short', day: 'numeric' })} – ${parts(to).d}, ${parts(to).y}`
      : `${formatDate(from, { month: 'short', day: 'numeric' })} – ${formatDate(to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    prev = addDays(date, -7);
    next = addDays(date, 7);
  } else {
    from = date;
    to = date;
    title = formatDateLong(date);
    prev = addDays(date, -1);
    next = addDays(date, 1);
  }

  const [occ, overdue] = await Promise.all([
    repo.getOccurrences(dog.id, from, to, { studentId }),
    view === 'day' && date === t ? repo.getOverdue(dog.id, t, { studentId }) : Promise.resolve([]),
  ]);
  /** @type {Map<string, any[]>} */
  const byDate = new Map();
  for (const o of occ) {
    if (!byDate.has(o.date)) byDate.set(o.date, []);
    /** @type {any[]} */ (byDate.get(o.date)).push(o);
  }
  // Task details opened from a row come back to this exact view.
  const rowOpts = { app, onChanged: (/** @type {any} */ o) => ctx.refresh(o), showAssignee: teacher, back: decodeURIComponent(backFor(date)) };
  const unit = view === 'year' ? 'year' : view === 'month' ? 'month' : view === 'week' ? 'week' : 'day';

  /**
   * The date menu: what is on that day, plus Add task and Open day.
   * @param {string} d @param {HTMLElement} opener
   */
  async function openDateMenu(d, opener) {
    const items = byDate.get(d) || [];
    /** @type {string|null} */
    let go = null;
    const close = (/** @type {HTMLElement} */ el) => /** @type {HTMLButtonElement|null} */ (el.closest('dialog')?.querySelector('.dialog-actions button'))?.click();
    const pick = (/** @type {string} */ to) => (/** @type {Event} */ e) => { e.preventDefault(); go = to; close(/** @type {HTMLElement} */ (e.currentTarget)); };
    const body = h('div', { class: 'date-menu' },
      h('div', { class: 'date-menu-actions' },
        h('a', { class: 'btn btn-primary', href: addHref(d), 'data-action': 'add-task', autofocus: true, onClick: pick(addHref(d).slice(1)) }, icon('plus'), h('span', null, 'Add task')),
        h('a', { class: 'btn btn-secondary', href: href('day', d), 'data-action': 'open-day', onClick: pick(href('day', d).slice(1)) }, icon('calendar'), h('span', null, 'Open this day')),
      ),
      h('h3', { class: 'section-title' }, items.length ? `${items.length} task${items.length === 1 ? '' : 's'} on this day` : 'Nothing scheduled yet'),
      items.length
        ? h('ul', { class: 'simple-list date-menu-tasks' }, items.map((o) => {
            const to = `/task/${encodeURIComponent(o.taskId)}?d=${o.originalDate}&back=${backFor(d)}`;
            const who = teacher ? assigneeName(app, o.assigneeId) : null;
            return h('li', null,
              h('a', { href: `#${to}`, onClick: pick(to) }, o.title),
              h('span', { class: 'muted' }, [
                o.status === 'completed' ? 'Done' : o.status === 'skipped' ? 'Skipped' : null,
                o.time ? formatTime(o.time, settings.hour12) : 'Any time',
                categoryLabel(o.category),
                who,
              ].filter(Boolean).join(' · ')),
            );
          }))
        : h('p', { class: 'muted' }, 'Add a task to put it on this date.'),
    );
    await openDialog({ title: formatDateLong(d), body, className: 'date-menu-dialog', actions: [{ label: 'Close', value: null }] });
    if (go) navigate(go);
    else opener.focus();
  }

  const toolbar = h('div', { class: 'cal-toolbar' },
    h('div', { class: 'cal-nav' },
      h('a', { class: 'btn btn-secondary btn-small', href: href(view, prev), 'aria-label': `Previous ${unit}` }, icon('back'), h('span', null, 'Previous')),
      h('a', { class: 'btn btn-secondary btn-small', href: href(view, t) }, 'Today'),
      h('a', { class: 'btn btn-secondary btn-small', href: href(view, next), 'aria-label': `Next ${unit}` }, h('span', null, 'Next'), icon('next')),
    ),
    h('nav', { class: 'segmented', 'aria-label': 'Calendar view' },
      VIEWS.map((v) => h('a', { href: href(v.id, date), 'aria-current': v.id === view ? 'page' : null }, v.label)),
    ),
  );

  const studentFilter = teacher && students.length
    ? h('label', { class: 'cal-filter' },
        h('span', null, 'Show tasks for'),
        h('select', {
          class: 'input input-compact',
          name: 'student',
          value: studentId || '',
          onChange: (/** @type {Event} */ e) => {
            const v = /** @type {HTMLSelectElement} */ (e.target).value;
            // Redraw in place and keep focus on the filter, so arrowing
            // through the list does not jump to the page heading.
            ctx.setQuery({ view, date, student: v || null });
            ctx.refresh({ focusSelector: 'select[name=student]' });
          },
        },
          h('option', { value: '' }, 'All students'),
          students.map((/** @type {any} */ s) => h('option', { value: s.id }, s.name)),
        ),
      )
    : null;

  /** @type {any} */
  let body;
  if (view === 'year') {
    // Twelve small months, like a wall planner. A dot marks a day with tasks;
    // tapping a day opens its date menu, tapping a month name opens that month.
    const y = String(parts(date).y).padStart(4, '0');
    const dows = Array.from({ length: 7 }, (_, i) => (fd + i) % 7);
    body = h('div', { class: 'year-grid' },
      Array.from({ length: 12 }, (_, i) => {
        const first = `${y}-${String(i + 1).padStart(2, '0')}-01`;
        const isThisMonth = parts(t).y === parts(first).y && parts(t).m === i + 1;
        const monthName = formatDate(first, { month: 'long' });
        return h('section', { class: ['mini-month', isThisMonth && 'is-this-month'], 'aria-label': formatMonthYear(first) },
          h('h2', null, h('a', { href: href('month', first), 'data-action': 'open-month' }, monthName)),
          h('div', { class: 'mini-grid' },
            dows.map((d) => h('span', { class: 'mini-dow', 'aria-hidden': 'true' }, weekdayName(d, 'short').slice(0, 1))),
            monthGrid(first, fd).map((d) => {
              if (parts(d).m !== i + 1) return h('span', { class: 'mini-day is-blank', 'aria-hidden': 'true' });
              const items = byDate.get(d) || [];
              const label = `${formatDateLong(d)}: ${items.length ? `${items.length} task${items.length === 1 ? '' : 's'}` : 'nothing scheduled'}. Open the date menu.`;
              const cell = h('a', {
                class: ['mini-day', items.length && 'has-tasks', d === t && 'is-today'],
                href: href('day', d),
                'aria-label': label,
                'aria-haspopup': 'dialog',
                'aria-current': d === t ? 'date' : null,
                'data-date': d,
                onClick: (/** @type {MouseEvent} */ e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  openDateMenu(d, cell);
                },
                onKeydown: (/** @type {KeyboardEvent} */ e) => {
                  if (e.key !== ' ' || e.repeat) return;
                  e.preventDefault();
                  openDateMenu(d, cell);
                },
              }, String(parts(d).d));
              return cell;
            }),
          ),
        );
      }),
    );
  } else if (view === 'month') {
    const month = parts(date).m;
    const dows = Array.from({ length: 7 }, (_, i) => (fd + i) % 7);
    body = h('div', { class: 'month-grid' },
      dows.map((d) => h('div', { class: 'month-dow', 'aria-hidden': 'true' }, weekdayName(d, 'short'))),
      grid.map((d) => {
        const items = byDate.get(d) || [];
        const doneCount = items.filter((o) => o.status !== 'pending').length;
        const label = `${formatDateLong(d)}: ${items.length ? `${items.length} task${items.length === 1 ? '' : 's'}, ${doneCount} done` : 'nothing scheduled'}. Open the date menu.`;
        const cell = h('a', {
          class: ['day-cell', parts(d).m !== month && 'is-other-month', d === t && 'is-today'],
          href: href('day', d),
          'aria-label': label,
          'aria-haspopup': 'dialog',
          'aria-current': d === t ? 'date' : null,
          'data-date': d,
          onClick: (/** @type {MouseEvent} */ e) => {
            // Ctrl/Cmd-click still opens the day in a new tab.
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            openDateMenu(d, cell);
          },
          // Space opens the menu too, as it would on a button.
          onKeydown: (/** @type {KeyboardEvent} */ e) => {
            if (e.key !== ' ' || e.repeat) return;
            e.preventDefault();
            openDateMenu(d, cell);
          },
        },
          h('span', { class: 'day-num', 'aria-hidden': 'true' }, String(parts(d).d)),
          items.length
            ? h('span', { class: 'day-dots', 'aria-hidden': 'true' },
                items.slice(0, 4).map((o) => h('span', { class: `day-dot cat-${o.category}` })),
                items.length > 4 ? h('span', { class: 'day-count' }, `+${items.length - 4}`) : null)
            : null,
          items.length
            ? h('ul', { class: 'day-items', 'aria-hidden': 'true' },
                items.slice(0, 3).map((o) => h('li', { class: o.status !== 'pending' ? 'day-done' : null }, h('span', { class: `cat cat-${o.category}` }, o.title))),
                items.length > 3 ? h('li', { class: 'day-count' }, `+${items.length - 3} more`) : null)
            : null,
        );
        return cell;
      }),
    );
  } else if (view === 'week') {
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    body = h('div', { class: 'week-grid' },
      days.map((d) => {
        const items = byDate.get(d) || [];
        const dayName = formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
        return h('section', { class: ['week-day', d === t && 'is-today'], 'data-date': d, 'aria-label': formatDateLong(d) },
          h('h2', null,
            h('a', { href: href('day', d) }, dayName),
            d === t ? h('span', { class: 'badge badge-accent' }, 'Today') : null,
            h('a', { class: 'btn btn-ghost btn-small week-add', href: addHref(d), 'aria-label': `Add task on ${formatDateLong(d)}`, 'data-action': 'add-task' }, icon('plus'), h('span', { class: 'week-add-label' }, 'Add')),
          ),
          items.length ? taskList(items, rowOpts) : h('p', { class: 'muted small' }, 'Nothing scheduled'),
        );
      }),
    );
  } else {
    const items = byDate.get(date) || [];
    const anyTime = items.filter((o) => !o.time);
    const timed = items.filter((o) => o.time);
    const done = items.filter((o) => o.status !== 'pending').length;
    body = h('div', { 'data-date': date },
      overdue.length
        ? h('section', { class: 'card', 'aria-labelledby': 'cal-overdue' },
            h('h2', { id: 'cal-overdue' }, `Overdue (${overdue.length})`),
            h('p', { class: 'muted small' }, 'Missed in the last 7 days. Tick them off if they were done, or open one to skip it.'),
            taskList(overdue, { ...rowOpts, showDate: true }),
          )
        : null,
      items.length
        ? h('div', { class: 'day-progress' },
            h('span', { class: 'muted' }, `${done} of ${items.length} done`),
            progressBar(done, items.length, 'Tasks completed on this day'))
        : null,
      items.length === 0
        ? emptyState(`Nothing is scheduled for ${relativeDay(date, t).toLowerCase() === 'today' ? 'today' : formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}.`,
            h('a', { class: 'btn btn-primary', href: addHref(date), 'data-action': 'add-task' }, icon('plus'), 'Add a task'))
        : null,
      anyTime.length ? h('section', { class: 'card' }, h('h2', null, 'Any time'), taskList(anyTime, rowOpts)) : null,
      timed.length ? h('section', { class: 'card' }, h('h2', null, 'Scheduled'), taskList(timed, rowOpts)) : null,
    );
  }

  // New tasks default to today when it is on screen, otherwise to the day being viewed.
  const addDate = view === 'day' ? date : from <= t && t <= to ? t : date;
  const summary = view === 'month' || view === 'year' ? null : h('p', { class: 'sr-only', 'aria-live': 'polite' }, `${occ.length} tasks shown.`);

  return h('section', { class: 'page', dataset: { title: 'Calendar' } },
    h('div', { class: 'page-header' },
      h('div', null, h('p', { class: 'eyebrow' }, studentId ? `Calendar · ${assigneeName(app, studentId)}` : 'Calendar'), h('h1', { class: 'cal-title' }, title)),
      h('div', { class: 'button-row' },
        h('a', { class: 'btn btn-primary', href: addHref(addDate), 'data-action': 'add-task-header' }, icon('plus'), 'Add task'),
      ),
    ),
    toolbar,
    studentFilter,
    summary,
    body,
    view === 'month' || view === 'year' ? h('p', { class: 'muted small', style: { marginTop: '12px' } }, view === 'year' ? 'A dot marks a day with tasks. Tap a date to add a task or see what is planned, or a month name to open that month.' : 'Tap a date to add a task or see what is planned.') : null,
  );
}

/** @param {any} app @param {string|null} id */
export function assigneeName(app, id) {
  if (!id) return 'Everyone';
  const p = app.people.get(id);
  return p ? p.name : 'Former student';
}
