// @ts-check
// Details for one occurrence of a task, with every action the signed-in
// person is allowed to take, and the feedback thread for that task.
// Marking a task done and giving feedback are separate: either can happen
// without the other.
import { h } from '../../lib/dom.js';
import {
  formatDateLong, formatTime, formatIsoTime, formatDate, today, isValidDate, nowTime, compare, startOfWeek, addDays,
} from '../../lib/dates.js';
import { describeRecurrence } from '../../lib/recurrence.js';
import { categoryLabel, roleLabel, careItemLabel } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { openDialog, chooseDialog, confirmDialog } from '../dialog.js';
import { field, textArea, showErrors, selectInput } from '../forms.js';
import { asksForCount, markDoneWithCount, countSummary, meetsGoal } from '../countDialog.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing } from '../common.js';

export const SCOPE_OPTIONS = [
  { value: 'one', label: 'This day only', description: 'Other days stay the same.' },
  { value: 'future', label: 'This and future days', description: 'Earlier days and their history stay the same.' },
  { value: 'all', label: 'Every day in the series', description: 'Past records keep the details they had when completed.' },
];

/** @param {any} ctx */
export async function taskDetailView(ctx) {
  const { app, params, query, navigate } = ctx;
  const { repo, settings, user } = app;
  const teacher = user.role === 'teacher';
  const back = query.back && query.back.startsWith('/') && !query.back.startsWith('//') ? query.back : '/calendar';
  const task = await repo.getTask(params.id);
  if (!task) return missing('Task not found', 'This task no longer exists, or it is not assigned to you.', '#/calendar', 'Go to Calendar');
  const date = isValidDate(query.d) ? query.d : task.startDate;
  const occ = await repo.getOccurrence(task.id, date);
  if (!occ) {
    return missing('Not on the schedule', `"${task.title}" is not scheduled on ${formatDateLong(date)}. It may have been moved or removed.`, '#/calendar', 'Go to Calendar');
  }
  const archived = !!task.archivedAt;
  const [history, abilities, feedback, students] = await Promise.all([
    repo.listCompletionsForTask(task.id),
    repo.taskAbilities(task),
    repo.listFeedback(task.id),
    teacher ? repo.listStudents() : Promise.resolve([]),
  ]);
  const command = task.commandId ? await repo.getCommand(task.commandId) : null;
  const counting = asksForCount(task);
  const t = today();
  const pending = occ.status === 'pending';
  const nameOf = (/** @type {string|null|undefined} */ id) => (id ? app.people.get(id)?.name || 'Former account' : null);
  const completedBy = occ.completion?.completedBy || null;
  const canChangeStatus = pending || teacher || completedBy === user.id;


  async function setStatus(/** @type {'completed'|'skipped'} */ status) {
    if (status === 'completed' && counting) {
      try {
        if (await markDoneWithCount(app, occ, command?.name)) {
          toast(`"${occ.title}" marked done`);
          ctx.refresh();
        }
      } catch (err) { toastError(err); }
      return;
    }
    try {
      await repo.setStatus(task.id, occ.originalDate, status);
      toast(status === 'completed' ? `"${occ.title}" marked done` : `"${occ.title}" skipped for this day`, {
        actionLabel: 'Undo',
        onAction: async () => {
          try { await repo.clearStatus(task.id, occ.originalDate); ctx.refresh(); } catch (err) { toastError(err); }
        },
      });
      ctx.refresh();
    } catch (err) { toastError(err); }
  }

  async function clearStatus() {
    try {
      await repo.clearStatus(task.id, occ.originalDate);
      toast(`"${occ.title}" marked not done`, { type: 'info' });
      ctx.refresh();
    } catch (err) { toastError(err); }
  }

  async function reschedule() {
    const dateInput = h('input', { type: 'date', class: 'input', value: occ.date, required: true });
    const timeInput = h('input', { type: 'time', class: 'input', value: occ.time || '', disabled: !occ.time });
    const anyTime = h('input', {
      type: 'checkbox', checked: !occ.time,
      onChange: () => { timeInput.disabled = anyTime.checked; if (!anyTime.checked && !timeInput.value) timeInput.value = '09:00'; },
    });
    const body = h('div', null,
      task.recurrence ? h('p', null, 'Only this day moves. The rest of the series stays the same.') : null,
      field({ name: 'date', label: 'New date', control: dateInput }),
      field({ name: 'time', label: 'New time', control: timeInput }),
      h('label', { class: 'checkbox' }, anyTime, h('span', null, 'Any time of day')),
    );
    /** @type {any} */
    let moved = null;
    await openDialog({
      title: `Reschedule "${occ.title}"`,
      body,
      actions: [{ label: 'Cancel', value: null }, { label: 'Save new date', value: 'save', variant: 'primary', submit: true }],
      onAction: async (value) => {
        if (value !== 'save') return true;
        try {
          moved = await repo.reschedule(task.id, occ.originalDate, dateInput.value, anyTime.checked ? null : timeInput.value);
          return true;
        } catch (err) {
          if (err && err.errors) { showErrors(body, err.errors); return false; }
          toastError(err);
          return false;
        }
      },
    });
    if (moved) {
      toast(`Moved to ${formatDate(dateInput.value, { weekday: 'long', month: 'long', day: 'numeric' })}`);
      navigate(`/task/${encodeURIComponent(moved.taskId)}?d=${moved.originalDate}&back=${encodeURIComponent(back)}`, { replace: true });
    }
  }

  async function edit() {
    let scope = 'all';
    if (task.recurrence) {
      const choice = await chooseDialog({ title: 'Which days do you want to change?', options: SCOPE_OPTIONS });
      if (!choice) return;
      scope = choice;
    }
    navigate(`/task/${encodeURIComponent(task.id)}/edit?d=${occ.originalDate}&scope=${scope}&back=${encodeURIComponent(back)}`);
  }

  async function remove() {
    let scope = 'all';
    if (task.recurrence) {
      const choice = await chooseDialog({
        title: `Delete "${occ.title}"?`,
        message: 'Completed days stay in your history.',
        options: [
          { value: 'one', label: 'Delete this day only', description: formatDateLong(occ.date) },
          { value: 'future', label: 'Delete this and future days', description: 'Earlier days stay on the calendar.' },
          { value: 'all', label: 'Delete the whole series', description: 'Removes it from the calendar. History is kept.' },
        ],
      });
      if (!choice) return;
      scope = choice;
    } else {
      const ok = await confirmDialog({
        title: `Delete "${occ.title}"?`,
        message: 'It will be removed from the calendar. If it was completed, that record stays in your history.',
        confirmLabel: 'Delete task',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await repo.deleteOccurrence(task.id, occ.originalDate, /** @type {any} */ (scope));
      toast('Task deleted');
      navigate(back, { replace: true });
    } catch (err) { toastError(err); }
  }

  // Completion note
  let noteSection = null;
  if (!pending && canChangeStatus) {
    const noteInput = textArea({ rows: 2, maxlength: 1000, value: occ.completion?.note || '' });
    const noteForm = h('form', {
      class: 'form',
      novalidate: true,
      onSubmit: async (/** @type {Event} */ e) => {
        e.preventDefault();
        try {
          await repo.setCompletionNote(task.id, occ.originalDate, noteInput.value);
          toast('Note saved');
        } catch (err) {
          if (err && err.errors) showErrors(noteForm, err.errors);
          else toastError(err);
        }
      },
    },
      field({
        name: 'note', label: occ.status === 'completed' ? 'Note about this completion' : 'Note about why it was skipped', control: noteInput, optional: true,
        hint: task.assigneeId ? 'Teachers and the assigned student can read this note.' : 'Part of the dog\'s care record: teachers and every student can read it.',
      }),
      h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Save note'),
    );
    noteSection = h('section', { class: 'card' }, noteForm);
  }

  const statusBadge = occ.status === 'completed'
    ? h('span', { class: 'badge badge-success' }, `Done${occ.completion ? ` at ${formatIsoTime(occ.completion.completedAt, settings.hour12)}` : ''}`)
    : occ.status === 'skipped'
      ? h('span', { class: 'badge' }, 'Skipped')
      : compare(occ.date, t) < 0
        ? h('span', { class: 'badge badge-danger' }, 'Overdue')
        : occ.date === t && occ.time && occ.time < nowTime()
          ? h('span', { class: 'badge badge-warn' }, 'Late')
          : h('span', { class: 'badge' }, 'Not done yet');

  const details = h('dl', { class: 'details' },
    h('div', null, h('dt', null, 'When'), h('dd', null, `${formatDateLong(occ.date)} · ${occ.time ? formatTime(occ.time, settings.hour12) : 'Any time'}`)),
    occ.moved ? h('div', null, h('dt', null, 'Originally'), h('dd', null, `${formatDateLong(occ.originalDate)}${task.time ? ` · ${formatTime(task.time, settings.hour12)}` : ''}`)) : null,
    h('div', null, h('dt', null, 'Repeats'), h('dd', null, describeRecurrence(task.recurrence))),
    occ.durationMinutes ? h('div', null, h('dt', null, 'Duration'), h('dd', null, `${occ.durationMinutes} minutes`)) : null,
    occ.location ? h('div', null, h('dt', null, 'Location'), h('dd', null, occ.location)) : null,
    task.category === 'training' && task.commandId
      ? h('div', null, h('dt', null, 'Command'), h('dd', null, command
          ? h('a', { href: `#/training/${encodeURIComponent(command.id)}?dog=${encodeURIComponent(task.dogId)}` }, command.name)
          : 'Removed from the Library'))
      : null,
    task.targetReps || task.targetMinutes
      ? h('div', null, h('dt', null, 'Daily goal'), h('dd', null, [task.targetReps ? `${task.targetReps} times` : null, task.targetMinutes ? `${task.targetMinutes} minutes` : null].filter(Boolean).join(' and ')))
      : null,
    occ.status === 'completed' && countSummary(occ.completion, task)
      ? h('div', null, h('dt', null, 'Done'), h('dd', { 'data-count': '' }, countSummary(occ.completion, task), meetsGoal(occ.completion, task) && (task.targetReps || task.targetMinutes) ? h('span', { class: 'badge badge-success', style: { marginLeft: '8px' } }, 'Goal met') : null))
      : null,
    occ.notes ? h('div', null, h('dt', null, 'Description'), h('dd', { class: 'pre' }, occ.notes)) : null,
    h('div', null, h('dt', null, 'Assigned to'), h('dd', null, task.assigneeId ? (task.assigneeId === user.id ? `You (${user.name})` : nameOf(task.assigneeId)) : 'Everyone')),
    task.createdBy ? h('div', null, h('dt', null, 'Added by'), h('dd', null, task.createdBy === user.id ? 'You' : nameOf(task.createdBy))) : null,
    completedBy && !pending ? h('div', null, h('dt', null, occ.status === 'completed' ? 'Marked done by' : 'Skipped by'), h('dd', null, completedBy === user.id ? 'You' : nameOf(completedBy))) : null,
    occ.completion?.note && !canChangeStatus ? h('div', null, h('dt', null, 'Note'), h('dd', { class: 'pre' }, occ.completion.note)) : null,
  );

  const actions = archived
    ? h('p', { class: 'banner' }, 'This task was deleted. Its history is kept below.')
    : h('div', { class: 'stack' },
        h('div', { class: 'button-row' },
          pending
            ? [
                h('button', { type: 'button', class: 'btn btn-primary', onClick: () => setStatus('completed') }, icon('check'), 'Mark done'),
                h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => setStatus('skipped') }, icon('skip'), 'Skip this day'),
              ]
            : canChangeStatus
              ? [
                  occ.status === 'completed' && counting
                    ? h('button', { type: 'button', class: 'btn btn-secondary', 'data-action': 'change-count', onClick: () => setStatus('completed') }, icon('edit'), 'Change count')
                    : null,
                  h('button', { type: 'button', class: 'btn btn-secondary', onClick: clearStatus }, 'Mark not done'),
                ]
              : h('p', { class: 'muted' }, `${nameOf(completedBy) || 'Someone'} marked this day. Ask a teacher if it needs changing.`),
        ),
        abilities.manage
          ? h('div', { class: 'button-row' },
              h('button', { type: 'button', class: 'btn btn-secondary', onClick: reschedule }, icon('clock'), 'Reschedule'),
              h('button', { type: 'button', class: 'btn btn-secondary', onClick: edit }, icon('edit'), 'Edit'),
              h('button', { type: 'button', class: 'btn btn-secondary', onClick: remove }, icon('trash'), 'Delete'),
            )
          : h('p', { class: 'muted small' }, 'A teacher set up this task, so only a teacher can change, move, or delete it.'),
      );

  // --- Feedback, tied to this task and a student. Independent of done/not done.
  const feedbackInput = textArea({ rows: 3, maxlength: 1000 });
  const aboutSelect = teacher && !task.assigneeId && students.length
    ? selectInput([{ value: '', label: 'Everyone on this task' }, ...students.map((/** @type {any} */ s) => ({ value: s.id, label: s.name }))])
    : null;
  const sendButton = h('button', { type: 'submit', class: 'btn btn-primary' }, icon('message'), 'Send comment');
  let sending = false;
  const feedbackForm = h('form', {
    class: 'form feedback-form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      if (sending) return;
      sending = true;
      sendButton.disabled = true;
      sendButton.setAttribute('aria-busy', 'true');
      try {
        await repo.addFeedback({ taskId: task.id, occurrenceDate: occ.originalDate, studentId: aboutSelect ? aboutSelect.value || null : null, body: feedbackInput.value });
        feedbackInput.value = '';
        toast('Comment sent');
        ctx.refresh({ focusSelector: '#fb-h' });
      } catch (err) {
        // Unlock only after a failure; on success the card is redrawn.
        sending = false;
        sendButton.disabled = false;
        sendButton.removeAttribute('aria-busy');
        if (err && err.errors) showErrors(feedbackForm, err.errors);
        else toastError(err);
      }
    },
  },
    aboutSelect ? field({ name: 'studentId', label: 'Comment for', control: aboutSelect, hint: 'Pick one student to keep it private between you and them.' }) : null,
    field({
      name: 'body',
      label: teacher ? `Comment for ${formatDate(occ.originalDate, { weekday: 'long', month: 'short', day: 'numeric' })}` : 'Your comment or question for your teacher',
      control: feedbackInput,
      hint: teacher ? 'Students see comments meant for them on this task.' : 'Only teachers and you can see what you write here.',
    }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    h('div', { class: 'button-row' }, sendButton),
  );
  const feedbackSection = h('section', { class: 'card', 'aria-labelledby': 'fb-h' },
    h('h2', { id: 'fb-h', tabindex: '-1' }, `Comments${feedback.length ? ` (${feedback.length})` : ''}`),
    feedback.length
      ? h('ul', { class: 'feedback-list' }, feedback.map((/** @type {any} */ f) =>
          h('li', { class: ['feedback-item', `from-${f.authorRole}`], 'data-feedback': f.id },
            h('p', { class: 'feedback-meta' },
              h('strong', null, f.authorId === user.id ? 'You' : f.authorName),
              h('span', { class: ['role-pill', `role-${f.authorRole}`] }, roleLabel(f.authorRole)),
              h('span', { class: 'muted small' }, [
                formatDate(f.occurrenceDate, { month: 'short', day: 'numeric' }),
                f.studentName && f.authorRole === 'teacher' ? `for ${f.studentId === user.id ? 'you' : f.studentName}` : null,
              ].filter(Boolean).join(' · ')),
            ),
            h('p', { class: 'pre feedback-body' }, f.body),
          )))
      : h('p', { class: 'muted' }, teacher ? 'No comments yet. Leave a note for the student about how this went.' : 'No comments yet. Write one below; your teacher sees it.'),
    archived ? null : feedbackForm,
  );

  // This week at a glance, like the paper homework sheet: each day's count and
  // whether it met the daily goal. One row per day, so the week fits a phone
  // and a narrow card at every text size without scrolling sideways.
  let weekCard = null;
  if (task.category === 'training' && (task.recurrence || task.targetReps || task.targetMinutes)) {
    const ws = startOfWeek(occ.originalDate, settings.firstDayOfWeek);
    const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    const byDay = new Map(history.map((/** @type {any} */ c) => [c.occurrenceDate, c]));
    const cells = await Promise.all(days.map((d) => repo.getOccurrence(task.id, d)));
    weekCard = h('section', { class: 'card', 'aria-labelledby': 'week-h' },
      h('h2', { id: 'week-h' }, 'This week'),
      h('table', { class: 'week-count' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, 'Done'))),
        h('tbody', null, days.map((d, i) => {
          const c = byDay.get(d);
          const scheduled = !!cells[i];
          const met = !!(c && c.status !== 'skipped' && meetsGoal(c, task));
          const marks = [d === occ.originalDate && 'is-current', met && 'is-met'];
          const counts = c ? [
            c.reps !== null && c.reps !== undefined ? `${c.reps}×` : '',
            c.minutes !== null && c.minutes !== undefined ? `${c.minutes} min` : '',
          ].filter(Boolean) : [];
          return h('tr', { class: marks },
            // "Nov 22" stays together when the day wraps at large text.
            h('th', { scope: 'row' }, formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' }).replace(/ (\d+)$/, '\u00a0$1')),
            h('td', { 'data-day': d, class: marks },
              !scheduled ? h('span', { class: 'muted' }, h('span', { 'aria-hidden': 'true' }, '—'), h('span', { class: 'sr-only' }, 'Not scheduled'))
                : !c ? h('span', { class: 'muted' }, compare(d, t) <= 0 ? 'Not done' : '')
                  : c.status === 'skipped' ? 'Skipped'
                    : h('span', null, counts.length ? counts.join(' · ') : 'Done'),
              met ? h('span', { class: 'goal-met' }, icon('check'), 'Goal met') : null));
        })),
      ),
      h('p', { class: 'muted small' }, task.targetReps || task.targetMinutes ? 'Days that reached the daily goal say "Goal met".' : 'Counts from each day marked done.'),
    );
  }

  const historyList = history.length
    ? h('ul', { class: 'simple-list' }, history.slice(0, 30).map((/** @type {any} */ c) =>
        h('li', null,
          h('span', null, h('strong', null, formatDate(c.scheduledDateSnapshot || c.occurrenceDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })), ' · ', c.titleSnapshot),
          h('span', { class: 'muted' },
            c.status === 'completed' ? `Done at ${formatIsoTime(c.completedAt, settings.hour12)}` : 'Skipped',
            countSummary(c, task) ? ` · ${countSummary(c, task)}` : '',
            c.note ? ` · "${c.note}"` : ''),
        )))
    : h('p', { class: 'muted' }, 'No completed or skipped days yet.');

  return h('section', { class: 'page', dataset: { title: occ.title } },
    backLink(`#${back}`, back.startsWith('/calendar') ? 'Back to Calendar' : back === '/' ? 'Back to Home' : back.startsWith('/progress') ? 'Back to Progress' : 'Back'),
    h('div', { class: 'page-header' },
      h('div', null,
        h('p', { class: 'eyebrow' }, h('span', { class: `cat cat-${task.category}` }, categoryLabel(task.category)),
          careItemLabel(task.careItem) ? h('span', { class: 'badge badge-info', style: { marginLeft: '8px' } }, `Counts as ${careItemLabel(task.careItem)}`) : null),
        h('h1', null, occ.title),
      ),
      statusBadge,
    ),
    h('div', { class: 'grid-2' },
      h('div', { class: 'stack' },
        h('section', { class: 'card' }, details),
        h('section', { class: 'card', 'aria-label': 'Actions' }, actions),
        noteSection,
      ),
      h('div', { class: 'stack' },
        weekCard,
        feedbackSection,
        h('section', { class: 'card', 'aria-labelledby': 'hist-h' },
          h('h2', { id: 'hist-h' }, 'History for this task'),
          historyList,
        ),
      ),
    ),
  );
}
