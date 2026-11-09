// @ts-check
// Home: today at a glance.
import { h } from '../../lib/dom.js';
import {
  today, addDays, nowTime, formatDateLong, relativeDay, formatTime, diffDays, isoToLocalDate, compare,
} from '../../lib/dates.js';
import { categoryLabel, PROGRESS_STATES, resultLabel } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { taskList } from '../taskRow.js';
import { progressBar, objectUrl, emptyState } from '../common.js';

function greeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

/** @param {any} ctx */
export async function dashboardView(ctx) {
  const { app } = ctx;
  const { repo, dog, settings } = app;
  const t = today();
  const [todayOcc, overdue, upcoming, sessions, commands, progress] = await Promise.all([
    repo.getOccurrences(dog.id, t, t),
    repo.getOverdue(dog.id, t),
    repo.getOccurrences(dog.id, t, addDays(t, 7)),
    repo.listSessions(dog.id),
    repo.listCommands(),
    repo.progressMap(dog.id),
  ]);
  const refresh = (/** @type {any} */ o) => ctx.refresh(o);
  const rowOpts = { app, onChanged: refresh };

  const done = todayOcc.filter((/** @type {any} */ o) => o.status !== 'pending').length;
  const pending = todayOcc.filter((/** @type {any} */ o) => o.status === 'pending');
  const now = nowTime();
  const comingUp = upcoming
    .filter((/** @type {any} */ o) => o.status === 'pending' && (o.date > t || (o.time && o.time >= now)))
    .slice(0, 5);

  const visibleCommands = commands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample);
  /** @type {Record<string, number>} */
  const counts = { not_started: 0, learning: 0, practicing: 0, mastered: 0 };
  for (const c of visibleCommands) counts[progress.get(c.id)?.state || 'not_started'] += 1;

  const photo = dog.photo instanceof Blob
    ? h('img', { class: 'dog-photo', src: objectUrl(dog.photo, ctx.onCleanup), alt: `Photo of ${dog.name}` })
    : h('span', { class: 'dog-avatar' }, icon('paw'));

  // --- Today card
  let todayBody;
  if (!todayOcc.length) {
    todayBody = emptyState('Nothing is scheduled for today.',
      h('a', { class: 'btn btn-primary', href: `#/task/new?date=${t}&back=${encodeURIComponent('/')}` }, icon('plus'), 'Add a task'));
  } else {
    todayBody = h('div', null,
      h('div', { class: 'progress-summary' },
        h('span', { class: 'big-number' }, `${done} of ${todayOcc.length} done`),
        pending.length === 0 ? h('span', { class: 'badge badge-success' }, 'All done for today') : null,
      ),
      progressBar(done, todayOcc.length, "Today's care tasks completed"),
      pending.length
        ? h('div', null, h('h3', { class: 'section-title', style: { marginTop: '16px' } }, 'Still to do'), taskList(pending.slice(0, 6), rowOpts))
        : h('p', { style: { marginTop: '12px' } }, 'Great work. Everything for today is checked off.'),
    );
  }
  const todayCard = h('section', { class: 'card', 'aria-labelledby': 'today-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'today-h' }, 'Today'),
      h('a', { class: 'btn btn-secondary btn-small', href: '#/tracker' }, 'Open Care Tracker'),
    ),
    todayBody,
  );

  const overdueCard = overdue.length
    ? h('section', { class: 'card', 'aria-labelledby': 'overdue-h' },
        h('h2', { id: 'overdue-h' }, `Overdue (${overdue.length})`),
        taskList(overdue, { ...rowOpts, showDate: true }),
      )
    : null;

  const upcomingCard = h('section', { class: 'card', 'aria-labelledby': 'upcoming-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'upcoming-h' }, 'Coming up'),
      h('a', { class: 'btn btn-ghost btn-small', href: '#/calendar?view=week' }, 'Calendar'),
    ),
    comingUp.length
      ? h('ul', { class: 'simple-list' }, comingUp.map((/** @type {any} */ o) =>
          h('li', null,
            h('a', { href: `#/task/${encodeURIComponent(o.taskId)}?d=${o.originalDate}` }, o.title),
            h('span', { class: 'muted' }, [relativeDay(o.date, t), o.time ? formatTime(o.time, settings.hour12) : null, categoryLabel(o.category)].filter(Boolean).join(' · ')),
          )))
      : h('p', { class: 'muted' }, 'Nothing else is scheduled in the next 7 days.'),
  );

  const recent = sessions.slice(0, 3);
  const trainingCard = h('section', { class: 'card', 'aria-labelledby': 'training-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'training-h' }, 'Training'),
      h('a', { class: 'btn btn-ghost btn-small', href: '#/training' }, 'Training Library'),
    ),
    h('div', { class: 'stat-row', style: { marginBottom: '12px' } },
      PROGRESS_STATES.slice().reverse().map((s) =>
        h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, String(counts[s.id])), h('span', { class: 'stat-label' }, s.label)))),
    h('h3', { class: 'section-title' }, 'Recent practice'),
    recent.length
      ? h('ul', { class: 'simple-list' }, recent.map((/** @type {any} */ s) =>
          h('li', null,
            h('a', { href: `#/training/${encodeURIComponent(s.commandId)}` }, s.commandNameSnapshot),
            h('span', { class: 'muted' }, `${resultLabel(s.result)} · ${relativeDay(s.practicedOn, t)}`),
          )))
      : h('p', { class: 'muted' }, 'No practice logged yet. Open a command and press "Log practice".'),
  );

  const lastExport = settings.lastExportAt ? isoToLocalDate(settings.lastExportAt) : null;
  const needsBackup = !lastExport || diffDays(lastExport, t) > 30;
  // Don't nag on day one: remind once the dog has been set up for a week.
  const establishedForAWeek = compare(isoToLocalDate(dog.createdAt), addDays(t, -7)) <= 0;
  const backupBanner = needsBackup && establishedForAWeek
    ? h('div', { class: 'banner banner-info', role: 'note' },
        icon('download'),
        h('div', null,
          h('p', null, h('strong', null, lastExport ? 'It has been over a month since your last backup.' : "You haven't backed up yet.")),
          h('p', null, 'Browser storage can be cleared. Save a backup file now and then. ',
            h('a', { href: '#/settings' }, 'Back up in Settings')),
        ),
      )
    : null;

  return h('section', { class: 'page', dataset: { title: 'Home' } },
    h('div', { class: 'hello' },
      photo,
      h('div', null,
        h('p', { class: 'eyebrow' }, `${greeting()} · ${formatDateLong(t)}`),
        h('h1', null, `${dog.name}'s day`),
      ),
    ),
    backupBanner,
    overdueCard,
    h('div', { class: 'grid-2' },
      todayCard,
      h('div', { class: 'stack' }, upcomingCard, trainingCard),
    ),
  );
}
