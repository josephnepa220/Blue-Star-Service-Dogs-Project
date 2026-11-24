// @ts-check
// Progress & History: completion rates, training summary, and a dated log.
import { h, clear } from '../../lib/dom.js';
import { today, addDays, formatDate, formatIsoTime, relativeDay } from '../../lib/dates.js';
import { CATEGORIES, PROGRESS_STATES, categoryLabel, resultLabel } from '../../lib/validate.js';
import { pageHeader, progressBar, emptyState } from '../common.js';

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

/** @param {any} ctx */
export async function progressView(ctx) {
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
  /** @type {Record<string,number>} */
  const stateCounts = { not_started: 0, learning: 0, practicing: 0, mastered: 0 };
  for (const c of commands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample)) {
    stateCounts[progress.get(c.id)?.state || 'not_started'] += 1;
  }

  /** @param {string} key @param {string} value */
  const link = (key, value) => {
    const q = new URLSearchParams({ range, type, [key]: value });
    return `#/progress?${q}`;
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
    h('div', { class: 'stat-row' },
      PROGRESS_STATES.slice().reverse().map((s) =>
        h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, String(stateCounts[s.id])), h('span', { class: 'stat-label' }, s.label)))),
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
              h('a', { href: `#/task/${encodeURIComponent(it.taskId)}?d=${it.originalDate}&back=${encodeURIComponent('/progress')}` }, it.title),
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
    pageHeader({ title: 'Progress & History', eyebrow: `${dog.name} · ${formatDate(from, { month: 'short', day: 'numeric', year: 'numeric' })} to today` }),
    h('nav', { class: 'filter-chips', 'aria-label': 'Time period' },
      RANGES.map((r) => h('a', { class: 'filter-chip', href: link('range', r.id), 'aria-current': r.id === range ? 'page' : null }, r.label))),
    h('div', { class: 'grid-2', style: { marginBottom: '16px' } }, careCard, trainingCard),
    h('h2', null, 'History'),
    h('nav', { class: 'filter-chips', 'aria-label': 'Show in history' },
      TYPES.map((x) => h('a', { class: 'filter-chip', href: link('type', x.id), 'aria-current': x.id === type ? 'page' : null }, x.label))),
    listWrap,
  );
}
