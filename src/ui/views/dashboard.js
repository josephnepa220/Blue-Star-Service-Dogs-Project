// @ts-check
// Home: today at a glance. Teachers also see their students' progress,
// feedback from students, and homework waiting for review. Students see
// feedback from their teacher and this week's homework.
import { h } from '../../lib/dom.js';
import {
  today, addDays, nowTime, formatDateLong, relativeDay, formatTime, diffDays, isoToLocalDate, compare, startOfWeek, formatDate,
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
  const { repo, dog, settings, user } = app;
  const teacher = user.role === 'teacher';
  const t = today();
  const weekStart = startOfWeek(t, 1);
  const [todayOcc, overdue, upcoming, sessions, commands, progress, feedback, homework, students] = await Promise.all([
    repo.getOccurrences(dog.id, t, t),
    repo.getOverdue(dog.id, t),
    repo.getOccurrences(dog.id, t, addDays(t, 7)),
    repo.listSessions(dog.id),
    repo.listCommands(),
    repo.progressMap(dog.id),
    repo.recentFeedback(dog.id, { limit: 5, fromRole: teacher ? 'student' : 'teacher' }),
    repo.listHomework(dog.id),
    teacher ? repo.listStudents() : Promise.resolve([]),
  ]);
  const refresh = (/** @type {any} */ o) => ctx.refresh(o);
  const rowOpts = { app, onChanged: refresh, showAssignee: teacher, back: '/' };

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
      h('a', { class: 'btn btn-secondary btn-small', href: '#/calendar?view=day' }, 'Open today'),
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
            h('a', { href: `#/task/${encodeURIComponent(o.taskId)}?d=${o.originalDate}&back=${encodeURIComponent('/')}` }, o.title),
            h('span', { class: 'muted' }, [relativeDay(o.date, t), o.time ? formatTime(o.time, settings.hour12) : null, categoryLabel(o.category)].filter(Boolean).join(' · ')),
          )))
      : h('p', { class: 'muted' }, 'Nothing else is scheduled in the next 7 days.'),
  );

  const recent = sessions.slice(0, 3);
  const trainingCard = h('section', { class: 'card', 'aria-labelledby': 'training-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'training-h' }, 'Training'),
      h('a', { class: 'btn btn-ghost btn-small', href: '#/training' }, 'Library'),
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
  const backupBanner = teacher && needsBackup && establishedForAWeek
    ? h('div', { class: 'banner banner-info', role: 'note' },
        icon('download'),
        h('div', null,
          h('p', null, h('strong', null, lastExport ? 'It has been over a month since your last backup.' : "You haven't backed up yet.")),
          h('p', null, 'Browser storage can be cleared. Save a backup file now and then. ',
            h('a', { href: '#/settings' }, 'Back up in Settings')),
        ),
      )
    : null;

  // --- Feedback card (from students for teachers, from teachers for students)
  const feedbackCard = h('section', { class: 'card', 'aria-labelledby': 'fb-home-h' },
    h('h2', { id: 'fb-home-h' }, teacher ? 'Latest from students' : 'Feedback from your teacher'),
    feedback.length
      ? h('ul', { class: 'simple-list' }, feedback.map((/** @type {any} */ f) =>
          h('li', null,
            h('a', { href: `#/task/${encodeURIComponent(f.taskId)}?d=${f.occurrenceDate}&back=${encodeURIComponent('/')}` }, f.taskTitleSnapshot),
            h('span', { class: 'muted' }, `${teacher ? f.authorName : f.authorName} · ${relativeDay(isoToLocalDate(f.createdAt), t)}`),
            h('span', { class: 'feedback-snippet' }, f.body.length > 140 ? `${f.body.slice(0, 140)}…` : f.body),
          )))
      : h('p', { class: 'muted' }, teacher ? 'Feedback students leave on tasks shows up here.' : 'When your teacher leaves feedback on one of your tasks, it shows up here.'),
  );

  // --- Homework card
  // Only students who are still active: a turned-off student's sheet cannot be
  // opened from here, so it would never leave the list.
  const activeIds = new Set(students.map((/** @type {any} */ s) => s.id));
  const toReview = homework.filter((/** @type {any} */ hw) => activeIds.has(hw.studentId) && (!hw.reviewedAt || compare(hw.updatedAt, hw.reviewedAt) > 0));
  const mine = homework.find((/** @type {any} */ hw) => hw.studentId === user.id && hw.weekStart === weekStart);
  const homeworkCard = h('section', { class: 'card', 'aria-labelledby': 'hw-home-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'hw-home-h' }, teacher ? 'Homework to review' : "This week's homework"),
      h('a', { class: 'btn btn-ghost btn-small', href: '#/library/homework' }, teacher ? 'All homework' : 'Open'),
    ),
    teacher
      ? (toReview.length
          ? h('ul', { class: 'simple-list' }, toReview.slice(0, 5).map((/** @type {any} */ hw) =>
              h('li', null,
                h('a', { href: `#/library/homework?student=${encodeURIComponent(hw.studentId)}&week=${hw.weekStart}` }, app.people.get(hw.studentId)?.name || 'Former student'),
                h('span', { class: 'muted' }, `Week of ${formatDate(hw.weekStart, { month: 'short', day: 'numeric' })}${hw.reviewedAt ? ' · updated since your review' : ''}`),
              )))
          : h('p', { class: 'muted' }, students.length ? 'Nothing waiting. Homework students save shows up here.' : 'Add students on the Students page, then they can fill in weekly homework.'))
      : h('div', null,
          h('p', null, mine
            ? (mine.reviewedAt ? 'Your teacher reviewed this week. Open it to read their note.' : 'Saved. You can keep adding to it all week.')
            : 'Not started. Record what you practiced each day and how long.'),
          h('a', { class: 'btn btn-secondary', href: '#/library/homework' }, icon('clipboard'), mine ? 'Continue homework' : 'Start homework'),
        ),
  );

  const studentsCard = teacher
    ? h('section', { class: 'card', 'aria-labelledby': 'students-home-h' },
        h('div', { class: 'card-header' },
          h('h2', { id: 'students-home-h' }, 'Students today'),
          h('a', { class: 'btn btn-ghost btn-small', href: '#/people' }, 'Students'),
        ),
        students.length
          ? h('ul', { class: 'simple-list' }, students.map((/** @type {any} */ s) => {
              // Same rule as their calendar: tasks for them plus tasks for everyone.
              const theirs = todayOcc.filter((/** @type {any} */ o) => !o.assigneeId || o.assigneeId === s.id);
              const theirDone = theirs.filter((/** @type {any} */ o) => o.status !== 'pending').length;
              return h('li', null,
                h('a', { href: `#/calendar?view=day&date=${t}&student=${encodeURIComponent(s.id)}` }, s.name),
                h('span', { class: 'muted' }, theirs.length ? `${theirDone} of ${theirs.length} tasks done` : 'No tasks for them today'),
              );
            }))
          : h('p', { class: 'muted' }, 'No students yet. ', h('a', { href: '#/people' }, 'Add a student'), ' to assign tasks and homework.'),
      )
    : null;

  return h('section', { class: 'page', dataset: { title: 'Home' } },
    h('div', { class: 'hello' },
      photo,
      h('div', null,
        h('p', { class: 'eyebrow' }, `${greeting()}, ${user.name} · ${formatDateLong(t)}`),
        h('h1', null, `${dog.name}'s day`),
      ),
    ),
    backupBanner,
    overdueCard,
    h('div', { class: 'grid-2' },
      h('div', { class: 'stack' }, todayCard, teacher ? studentsCard : homeworkCard),
      h('div', { class: 'stack' }, feedbackCard, teacher ? homeworkCard : null, upcomingCard, trainingCard),
    ),
  );
}
