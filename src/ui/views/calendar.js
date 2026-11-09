// @ts-check
// Calendar with day, week, and month views.
import { h } from '../../lib/dom.js';
import {
  today, isValidDate, addDays, addMonths, startOfWeek, monthGrid, formatMonthYear, formatDateLong,
  formatDate, weekdayName, parts, relativeDay,
} from '../../lib/dates.js';
import { icon } from '../icons.js';
import { taskList } from '../taskRow.js';
import { emptyState } from '../common.js';

const VIEWS = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

/** @param {string} view @param {string} date */
const href = (view, date) => `#/calendar?view=${view}&date=${date}`;

/** @param {any} ctx */
export async function calendarView(ctx) {
  const { app, query } = ctx;
  const { repo, dog, settings } = app;
  const view = VIEWS.some((v) => v.id === query.view) ? query.view : 'month';
  const t = today();
  const date = isValidDate(query.date) ? query.date : t;
  const fd = settings.firstDayOfWeek === 1 ? 1 : 0;

  let from;
  let to;
  let title;
  let prev;
  let next;
  /** @type {string[]} */
  let grid = [];
  if (view === 'month') {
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
    title = `${formatDate(from, { month: 'short', day: 'numeric' })} – ${formatDate(to, sameMonth ? { day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })}`;
    prev = addDays(date, -7);
    next = addDays(date, 7);
  } else {
    from = date;
    to = date;
    title = formatDateLong(date);
    prev = addDays(date, -1);
    next = addDays(date, 1);
  }

  const occ = await repo.getOccurrences(dog.id, from, to);
  /** @type {Map<string, any[]>} */
  const byDate = new Map();
  for (const o of occ) {
    if (!byDate.has(o.date)) byDate.set(o.date, []);
    /** @type {any[]} */ (byDate.get(o.date)).push(o);
  }
  const rowOpts = { app, onChanged: (/** @type {any} */ o) => ctx.refresh(o) };
  const unit = view === 'month' ? 'month' : view === 'week' ? 'week' : 'day';
  const backParam = encodeURIComponent(`/calendar?view=${view}&date=${date}`);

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

  /** @type {any} */
  let body;
  if (view === 'month') {
    const month = parts(date).m;
    const dows = Array.from({ length: 7 }, (_, i) => (fd + i) % 7);
    body = h('div', { class: 'month-grid' },
      dows.map((d) => h('div', { class: 'month-dow', 'aria-hidden': 'true' }, weekdayName(d, 'short'))),
      grid.map((d) => {
        const items = byDate.get(d) || [];
        const doneCount = items.filter((o) => o.status !== 'pending').length;
        const label = `${formatDateLong(d)}: ${items.length ? `${items.length} task${items.length === 1 ? '' : 's'}, ${doneCount} done` : 'nothing scheduled'}`;
        return h('a', {
          class: ['day-cell', parts(d).m !== month && 'is-other-month', d === t && 'is-today'],
          href: href('day', d),
          'aria-label': label,
          'aria-current': d === t ? 'date' : null,
          'data-date': d,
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
      }),
    );
  } else if (view === 'week') {
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    body = h('div', { class: 'week-grid' },
      days.map((d) => {
        const items = byDate.get(d) || [];
        return h('section', { class: ['week-day', d === t && 'is-today'], 'data-date': d, 'aria-label': formatDateLong(d) },
          h('h2', null,
            h('a', { href: href('day', d) }, formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })),
            d === t ? h('span', { class: 'badge badge-accent' }, 'Today') : null,
          ),
          items.length ? taskList(items, rowOpts) : h('p', { class: 'muted small' }, 'Nothing scheduled'),
        );
      }),
    );
  } else {
    const items = byDate.get(date) || [];
    const anyTime = items.filter((o) => !o.time);
    const timed = items.filter((o) => o.time);
    body = h('div', { 'data-date': date },
      items.length === 0
        ? emptyState(`Nothing is scheduled for ${relativeDay(date, t).toLowerCase() === 'today' ? 'today' : formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}.`,
            h('a', { class: 'btn btn-primary', href: `#/task/new?date=${date}&back=${backParam}` }, icon('plus'), 'Add a task'))
        : null,
      anyTime.length ? h('section', { class: 'card' }, h('h2', null, 'Any time'), taskList(anyTime, rowOpts)) : null,
      timed.length ? h('section', { class: 'card' }, h('h2', null, 'Scheduled'), taskList(timed, rowOpts)) : null,
    );
  }

  // New tasks default to today when it is on screen, otherwise to the day being viewed.
  const addDate = view === 'day' ? date : from <= t && t <= to ? t : date;
  const summary = view === 'month' ? null : h('p', { class: 'sr-only', 'aria-live': 'polite' }, `${occ.length} tasks shown.`);

  return h('section', { class: 'page', dataset: { title: 'Calendar' } },
    h('div', { class: 'page-header' },
      h('div', null, h('p', { class: 'eyebrow' }, 'Calendar'), h('h1', { class: 'cal-title' }, title)),
      h('div', { class: 'button-row' },
        h('a', { class: 'btn btn-primary', href: `#/task/new?date=${addDate}&back=${backParam}` }, icon('plus'), 'Add task'),
      ),
    ),
    toolbar,
    summary,
    body,
    view === 'month' ? h('p', { class: 'muted small', style: { marginTop: '12px' } }, 'Tap a day to see and tick off its tasks.') : null,
  );
}
