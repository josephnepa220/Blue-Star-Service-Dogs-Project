// @ts-check
// Details for one occurrence of a care task, with every action.
import { h } from '../../lib/dom.js';
import {
  formatDateLong, formatTime, formatIsoTime, formatDate, today, isValidDate, nowTime, compare,
} from '../../lib/dates.js';
import { describeRecurrence } from '../../lib/recurrence.js';
import { categoryLabel } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { openDialog, chooseDialog, confirmDialog } from '../dialog.js';
import { field, textInput, textArea, showErrors } from '../forms.js';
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
  const { repo, settings } = app;
  const task = await repo.getTask(params.id);
  if (!task) return missing('Task not found', 'This task no longer exists. It may have been deleted.', '#/tracker', 'Go to Care Tracker');
  const date = isValidDate(query.d) ? query.d : task.startDate;
  const occ = await repo.getOccurrence(task.id, date);
  if (!occ) {
    return missing('Not on the schedule', `"${task.title}" is not scheduled on ${formatDateLong(date)}. It may have been moved or removed.`, '#/tracker', 'Go to Care Tracker');
  }
  const archived = !!task.archivedAt;
  const history = await repo.listCompletionsForTask(task.id);
  const t = today();
  const pending = occ.status === 'pending';

  async function setStatus(/** @type {'completed'|'skipped'} */ status) {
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
      navigate(`/task/${encodeURIComponent(moved.taskId)}?d=${moved.originalDate}`, { replace: true });
    }
  }

  async function edit() {
    let scope = 'all';
    if (task.recurrence) {
      const choice = await chooseDialog({ title: 'Which days do you want to change?', options: SCOPE_OPTIONS });
      if (!choice) return;
      scope = choice;
    }
    navigate(`/task/${encodeURIComponent(task.id)}/edit?d=${occ.originalDate}&scope=${scope}`);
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
      navigate('/tracker', { replace: true });
    } catch (err) { toastError(err); }
  }

  // Completion note
  let noteSection = null;
  if (!pending) {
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
      field({ name: 'note', label: occ.status === 'completed' ? 'Note about this completion' : 'Note about why it was skipped', control: noteInput, optional: true }),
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
    occ.notes ? h('div', null, h('dt', null, 'Notes'), h('dd', { class: 'pre' }, occ.notes)) : null,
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
            : h('button', { type: 'button', class: 'btn btn-secondary', onClick: clearStatus }, 'Mark not done'),
        ),
        h('div', { class: 'button-row' },
          h('button', { type: 'button', class: 'btn btn-secondary', onClick: reschedule }, icon('clock'), 'Reschedule'),
          h('button', { type: 'button', class: 'btn btn-secondary', onClick: edit }, icon('edit'), 'Edit'),
          h('button', { type: 'button', class: 'btn btn-secondary', onClick: remove }, icon('trash'), 'Delete'),
        ),
      );

  const historyList = history.length
    ? h('ul', { class: 'simple-list' }, history.slice(0, 30).map((/** @type {any} */ c) =>
        h('li', null,
          h('span', null, h('strong', null, formatDate(c.scheduledDateSnapshot || c.occurrenceDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })), ' · ', c.titleSnapshot),
          h('span', { class: 'muted' },
            c.status === 'completed' ? `Done at ${formatIsoTime(c.completedAt, settings.hour12)}` : 'Skipped',
            c.note ? ` · "${c.note}"` : ''),
        )))
    : h('p', { class: 'muted' }, 'No completed or skipped days yet.');

  return h('section', { class: 'page', dataset: { title: occ.title } },
    backLink('#/tracker', 'Care Tracker'),
    h('div', { class: 'page-header' },
      h('div', null,
        h('p', { class: 'eyebrow' }, h('span', { class: `cat cat-${task.category}` }, categoryLabel(task.category))),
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
      h('section', { class: 'card', 'aria-labelledby': 'hist-h' },
        h('h2', { id: 'hist-h' }, 'History for this task'),
        historyList,
      ),
    ),
  );
}
