// @ts-check
// Care Tracker: overdue, today grouped by category, and the next 7 days.
import { h } from '../../lib/dom.js';
import { today, addDays, formatDateLong } from '../../lib/dates.js';
import { CATEGORIES } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { taskList } from '../taskRow.js';
import { pageHeader, progressBar, emptyState } from '../common.js';

/** @param {any} ctx */
export async function trackerView(ctx) {
  const { app } = ctx;
  const { repo, dog } = app;
  const t = today();
  const [todayOcc, overdue, next, allTasks] = await Promise.all([
    repo.getOccurrences(dog.id, t, t),
    repo.getOverdue(dog.id, t),
    repo.getOccurrences(dog.id, addDays(t, 1), addDays(t, 7)),
    repo.listTasks(dog.id),
  ]);
  const rowOpts = { app, onChanged: (/** @type {any} */ o) => ctx.refresh(o) };
  const addHref = `#/task/new?date=${t}&back=${encodeURIComponent('/tracker')}`;
  const done = todayOcc.filter((/** @type {any} */ o) => o.status !== 'pending').length;

  /** @type {any} */
  let todaySection;
  if (!todayOcc.length) {
    todaySection = emptyState(
      allTasks.length
        ? 'Nothing is scheduled for today.'
        : 'No care tasks yet. Add feeding times, walks, grooming, medication, or appointments to build your daily checklist.',
      h('a', { class: 'btn btn-primary', href: addHref }, icon('plus'), 'Add a task'),
    );
  } else {
    todaySection = h('div', null,
      CATEGORIES.map((c) => {
        const items = todayOcc.filter((/** @type {any} */ o) => o.category === c.id);
        if (!items.length) return null;
        const cDone = items.filter((/** @type {any} */ o) => o.status !== 'pending').length;
        return h('div', { class: 'category-group' },
          h('h3', { class: 'group-label' }, h('span', { class: `cat cat-${c.id}` }, c.label), h('span', { class: 'muted small' }, `${cDone} of ${items.length}`)),
          taskList(items, rowOpts),
        );
      }),
    );
  }

  const left = h('div', null,
    overdue.length
      ? h('section', { class: 'card', 'aria-labelledby': 'tr-overdue' },
          h('h2', { id: 'tr-overdue' }, `Overdue (${overdue.length})`),
          h('p', { class: 'muted small' }, 'Missed in the last 7 days. Tick them off if they were done, or open one to skip it.'),
          taskList(overdue, { ...rowOpts, showDate: true }),
        )
      : null,
    h('section', { class: 'card', 'aria-labelledby': 'tr-today' },
      h('div', { class: 'card-header' },
        h('h2', { id: 'tr-today' }, 'Today'),
        todayOcc.length ? h('span', { class: 'muted' }, `${done} of ${todayOcc.length} done`) : null,
      ),
      todayOcc.length ? h('div', { style: { marginBottom: '8px' } }, progressBar(done, todayOcc.length, "Today's care tasks completed")) : null,
      todaySection,
    ),
  );

  const right = h('section', { class: 'card', 'aria-labelledby': 'tr-next' },
    h('h2', { id: 'tr-next' }, 'Next 7 days'),
    next.length
      ? taskList(next, { ...rowOpts, showDate: true })
      : h('p', { class: 'muted' }, 'Nothing scheduled in the next 7 days.'),
  );

  return h('section', { class: 'page', dataset: { title: 'Care Tracker' } },
    pageHeader({
      title: 'Care Tracker',
      eyebrow: formatDateLong(t),
      actions: h('a', { class: 'btn btn-primary', href: addHref }, icon('plus'), 'Add task'),
    }),
    h('div', { class: 'tracker-layout' }, left, right),
  );
}
