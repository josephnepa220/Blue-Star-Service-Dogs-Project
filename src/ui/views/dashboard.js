// @ts-check
// Home: today at a glance, with Add a task and the latest comments for
// everyone. Teachers also see their students' progress and homework waiting
// for review. Students see this week's homework.
import { h } from '../../lib/dom.js';
import {
  today, addDays, nowTime, formatDateLong, relativeDay, formatTime, diffDays, isoToLocalDate, compare, startOfWeek, formatDate,
} from '../../lib/dates.js';
import { categoryLabel, countProgress, resultLabel, CARE_ITEMS, careItemCovers } from '../../lib/validate.js';
import { preventionStatus, doseDate, PREVENTION_LOOKAHEAD_DAYS, PREVENTION_MAX_LOOKBACK_DAYS } from '../../lib/prevention.js';
import { icon } from '../icons.js';
import { taskList } from '../taskRow.js';
import { progressBar, objectUrl, emptyState, progressStats, dogOwners, ownerText, joinNames as joinList } from '../common.js';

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
  const [todayOcc, overdue, upcoming, sessions, commands, progress, feedback, homework, students, careTasks] = await Promise.all([
    repo.getOccurrences(dog.id, t, t),
    repo.getOverdue(dog.id, t),
    repo.getOccurrences(dog.id, t, addDays(t, 7)),
    repo.listSessions(dog.id),
    repo.listCommands(),
    repo.progressMap(dog.id),
    repo.recentFeedback(dog.id, { limit: 5 }),
    repo.listHomework(dog.id),
    teacher ? repo.listStudents() : Promise.resolve([]),
    // Prevention tasks this person can see, including deleted ones, whose
    // doses still count.
    repo.listTasks(dog.id, { includeArchived: true }).then((list) => list.filter((/** @type {any} */ x) => x.careItem)),
  ]);
  /** @type {Map<string, string[]>} item -> dose days, from every completion on record */
  const dosesByItem = new Map();
  for (const [task, list] of await Promise.all(careTasks.map(async (/** @type {any} */ x) => [x, await repo.listCompletionsForTask(x.id)]))) {
    // An all-in-one task's doses count for both items.
    for (const item of CARE_ITEMS.filter((c) => careItemCovers(task.careItem, c.id))) {
      const days = dosesByItem.get(item.id) || [];
      for (const c of list) if (c.status === 'completed') days.push(doseDate(c));
      dosesByItem.set(item.id, days);
    }
  }
  // Look back to the oldest of the items' last doses (or first days), so an
  // "Overdue since" date is the real first missed day.
  const floor = addDays(t, -PREVENTION_MAX_LOOKBACK_DAYS);
  let from = addDays(t, -31);
  for (const x of careTasks) {
    for (const item of CARE_ITEMS.filter((c) => careItemCovers(x.careItem, c.id))) {
      const doses = (dosesByItem.get(item.id) || []).filter((d) => compare(d, t) <= 0).sort(compare);
      const since = doses.length ? doses[doses.length - 1] : x.startDate;
      if (compare(since, from) < 0) from = since;
    }
  }
  if (compare(from, floor) < 0) from = floor;
  const around = careTasks.length ? await repo.getOccurrences(dog.id, from, addDays(t, PREVENTION_LOOKAHEAD_DAYS)) : [];
  const refresh = (/** @type {any} */ o) => ctx.refresh(o);
  const rowOpts = { app, onChanged: refresh, showAssignee: teacher, back: '/' };

  const done = todayOcc.filter((/** @type {any} */ o) => o.status !== 'pending').length;
  const pending = todayOcc.filter((/** @type {any} */ o) => o.status === 'pending');
  const now = nowTime();
  const comingUp = upcoming
    .filter((/** @type {any} */ o) => o.status === 'pending' && (o.date > t || (o.time && o.time >= now)))
    .slice(0, 5);

  const visibleCommands = commands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample);
  const counts = countProgress(visibleCommands, progress);
  const needsWork = visibleCommands.filter((/** @type {any} */ c) => progress.get(c.id)?.state === 'needs_improvement');
  /** @type {Map<string, string>} command id -> last day practiced */
  const lastPracticed = new Map();
  for (const s of sessions) {
    const prev = lastPracticed.get(s.commandId);
    if (!prev || s.practicedOn > prev) lastPracticed.set(s.commandId, s.practicedOn);
  }

  const owners = dogOwners(app, dog.id);
  const onlyMine = owners.length === 1 && owners[0].id === user.id;
  const ownerLine = owners.length && !onlyMine
    ? h('p', { class: 'muted', 'data-home-owner': '', style: { margin: '2px 0 0' } }, ownerText(app, dog.id))
    : !owners.length && teacher
      ? h('p', { class: 'muted small', 'data-home-owner': '', style: { margin: '2px 0 0' } }, `No owner chosen for ${dog.name} yet. `,
          h('a', { href: '#/people' }, 'Choose on Students'))
      : !teacher && !(Array.isArray(user.dogIds) && user.dogIds.some((/** @type {string} */ id) => app.dogs.some((/** @type {any} */ d) => d.id === id)))
        ? h('p', { class: 'muted small', 'data-home-owner': '', style: { margin: '2px 0 0' } }, 'No dog is on your profile yet. Ask your teacher to add yours.')
        : null;

  const photo = dog.photo instanceof Blob
    ? h('img', { class: 'dog-photo', src: objectUrl(dog.photo, ctx.onCleanup), alt: `Photo of ${dog.name}` })
    : h('span', { class: 'dog-avatar' }, icon('starFilled'));

  // --- Today card
  let todayBody;
  if (!todayOcc.length) {
    todayBody = emptyState('Nothing is scheduled for today.',
      h('a', { class: 'btn btn-primary', 'data-action': 'add-task', href: `#/task/new?date=${t}&back=${encodeURIComponent('/')}` }, icon('plus'), 'Add a task'));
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
      h('div', { class: 'button-row' },
        todayOcc.length ? h('a', { class: 'btn btn-secondary btn-small', 'data-action': 'add-task', href: `#/task/new?date=${t}&back=${encodeURIComponent('/')}` }, icon('plus'), 'Add a task') : null,
        h('a', { class: 'btn btn-secondary btn-small', href: '#/calendar?view=day' }, 'Open today'),
      ),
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

  // --- Monthly prevention card (heartworm, flea/tick)
  const taskLink = (/** @type {any} */ o) => `#/task/${encodeURIComponent(o.taskId)}?d=${o.originalDate}&back=${encodeURIComponent('/')}`;
  const shortDate = (/** @type {string} */ d) => formatDate(d, { month: 'short', day: 'numeric' });
  const preventionCard = h('section', { class: 'card', 'aria-labelledby': 'prevention-h' },
    h('h2', { id: 'prevention-h' }, 'Monthly prevention'),
    h('p', { class: 'muted small' }, "Blue Star's handler manual: heartworm and flea prevention must be given monthly."),
    h('ul', { class: 'simple-list', 'data-prevention': '' }, CARE_ITEMS.map((item) => {
      const s = preventionStatus(around.filter((/** @type {any} */ o) => careItemCovers(o.task?.careItem, item.id)), t, dosesByItem.get(item.id) || []);
      const ago = s.lastGiven ? diffDays(s.lastGiven, t) : null;
      const given = s.lastGiven
        ? `Last given ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : shortDate(s.lastGiven)}`
        : 'Not given yet';
      const addLink = () => h('a', { class: 'btn btn-secondary btn-small', href: `#/task/new?care=${item.id}&back=${encodeURIComponent('/')}` }, icon('plus'), 'Add to calendar');
      if (s.state === 'none') {
        return h('li', { 'data-care-item': item.id, 'data-state': s.state },
          h('span', { class: 'prevention-name' }, item.label),
          teacher ? addLink() : h('span', { class: 'muted' }, 'Not on your calendar. Your teacher can add it.'),
        );
      }
      const badges = [
        s.state === 'overdue'
          ? h('span', { class: 'badge badge-danger' }, `Overdue since ${shortDate(/** @type {string} */ (s.date))}`)
          : s.state === 'due-today'
            ? h('span', { class: 'badge badge-warn' }, 'Due today')
            : s.state === 'upcoming'
              ? h('span', { class: 'badge badge-info' }, `Next due ${shortDate(/** @type {string} */ (s.date))}`)
              : h('span', { class: 'badge badge-warn' }, 'Nothing scheduled'),
        // A skipped month is never overdue, but it stays visible until a dose.
        s.skipped ? h('span', { class: 'badge badge-warn' }, `Skipped ${shortDate(s.skipped)}`) : null,
      ];
      return h('li', { 'data-care-item': item.id, 'data-state': s.state },
        s.occ ? h('a', { href: taskLink(s.occ) }, item.label) : h('span', { class: 'prevention-name' }, item.label),
        h('span', { class: 'prevention-status' }, badges, h('span', { class: 'muted' }, given)),
        s.state === 'not-scheduled' && teacher ? addLink() : null,
      );
    })),
  );

  const recent = sessions.slice(0, 3);
  const trainingCard = h('section', { class: 'card', 'aria-labelledby': 'training-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'training-h' }, 'Training'),
      h('a', { class: 'btn btn-ghost btn-small', href: '#/training' }, 'Library'),
    ),
    progressStats(counts),
    needsWork.length
      ? h('div', { class: 'needs-work', 'data-needs-work': '' },
          h('h3', { class: 'section-title' }, icon('alert'), h('span', null, 'Needs improvement')),
          h('p', { class: 'muted small' }, teacher
            ? `Skills marked as needing more work for ${dog.name}. Students see this list too.`
            : `Your trainer or you marked these for more work. Practice them first.`),
          h('ul', { class: 'simple-list' }, needsWork.slice(0, 6).map((/** @type {any} */ c) => {
              const last = lastPracticed.get(c.id);
              return h('li', null,
                h('a', { href: `#/training/${encodeURIComponent(c.id)}` }, c.name),
                h('span', { class: 'muted' }, last ? `Last practiced ${relativeDay(last, t).toLowerCase()}` : 'Not practiced yet'),
              );
            })),
          needsWork.length > 6
            ? h('a', { class: 'btn btn-ghost btn-small', href: '#/training?show=needs_improvement' }, `See all ${needsWork.length}`)
            : null)
      : null,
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

  // The demo teacher's password is public (Blue Star's notes and this app's
  // guides list it), so whoever uses it is reminded to make their own
  // account. The demo accounts go off once that account signs in.
  const demoBanner = teacher && user.demo === true
    ? h('div', { class: 'banner', role: 'note', 'data-demo-warning': '' },
        icon('alert'),
        h('div', null,
          h('p', null, h('strong', null, "You're using the demo teacher account.")),
          h('p', null, "Its password is public. Before you add real students, add your own teacher account (Students, then Add a person), sign out, and sign in with it. The demo accounts then turn off by themselves. ",
            h('a', { href: '#/people' }, 'Go to Students')),
        ),
      )
    : null;

  // --- Comments card: the latest comments on this dog's tasks, from teachers
  // and students alike, each with a link to reply on its task.
  const feedbackCard = h('section', { class: 'card', 'aria-labelledby': 'fb-home-h' },
    h('h2', { id: 'fb-home-h' }, 'Comments'),
    feedback.length
      ? h('ul', { class: 'simple-list', 'data-home-comments': '' }, feedback.map((/** @type {any} */ f) => {
          const href = `#/task/${encodeURIComponent(f.taskId)}?d=${f.occurrenceDate}&back=${encodeURIComponent('/')}`;
          return h('li', null,
            h('a', { href }, f.taskTitleSnapshot),
            h('span', { class: 'muted' }, `${f.authorId === user.id ? 'You' : f.authorName} · ${relativeDay(isoToLocalDate(f.createdAt), t)}`),
            h('span', { class: 'feedback-snippet' }, f.body.length > 140 ? `${f.body.slice(0, 140)}…` : f.body),
            h('a', { class: 'btn btn-ghost btn-small', 'data-action': 'reply', href }, icon('message'), 'Reply'),
          );
        }))
      : h('p', { class: 'muted' }, teacher
          ? 'No comments yet. Open any task to leave one for a student; what students write shows up here too.'
          : 'No comments yet. Open any task to write one to your teacher; their comments show up here too.'),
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
              // The dogs on their profile, so the teacher sees whose dog is whose.
              const theirDogs = app.dogs.filter((/** @type {any} */ d) => Array.isArray(s.dogIds) && s.dogIds.includes(d.id)).map((/** @type {any} */ d) => d.name);
              return h('li', null,
                h('span', { class: 'student-today' },
                  h('a', { href: `#/calendar?view=day&date=${t}&student=${encodeURIComponent(s.id)}` }, s.name),
                  theirDogs.length ? h('span', { class: 'muted', 'data-student-dogs': '' }, `with ${joinList(theirDogs)}`) : null),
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
        h('p', { class: 'eyebrow' }, `${greeting()} · ${formatDateLong(t)}`),
        // The person's own name, then the dog they are working with under it,
        // then whose dog it is when that is not just the person signed in
        // (a teacher looking at a student's dog, or a shared dog).
        h('h1', null, user.name),
        h('p', { 'data-home-dog': '', style: { display: 'flex', alignItems: 'center', gap: '6px', margin: '4px 0 0', fontWeight: '600' } },
          icon('paw'), h('span', null, dog.name)),
        ownerLine,
      ),
    ),
    demoBanner,
    backupBanner,
    overdueCard,
    h('div', { class: 'grid-2' },
      h('div', { class: 'stack' }, todayCard, preventionCard, teacher ? studentsCard : homeworkCard),
      h('div', { class: 'stack' }, feedbackCard, teacher ? homeworkCard : null, upcomingCard, trainingCard),
    ),
  );
}
