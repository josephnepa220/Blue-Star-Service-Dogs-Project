// @ts-check
// One care-task occurrence with a large tap-to-complete button.
import { h } from '../lib/dom.js';
import { icon } from './icons.js';
import { toast, toastError } from './toast.js';
import { categoryLabel } from '../lib/validate.js';
import { formatTime, relativeDay, today, nowTime, compare } from '../lib/dates.js';
import { asksForCount, markDoneWithCount, countSummary } from './countDialog.js';

/**
 * @param {any} occ occurrence from repo.getOccurrences
 * @param {{app:any, onChanged:(opts?:any)=>void, showDate?:boolean, showAssignee?:boolean, ref?:string, back?:string}} opts
 *   back: the screen the task's details page should return to.
 */
export function taskRow(occ, { app, onChanged, showDate = false, showAssignee = false, ref = today(), back = '' }) {
  const done = occ.status === 'completed';
  const skipped = occ.status === 'skipped';
  const pending = occ.status === 'pending';
  const overdue = pending && compare(occ.date, ref) < 0;
  const late = pending && occ.date === ref && occ.time && occ.time < nowTime();
  const hour12 = app.settings.hour12;
  const href = `#/task/${encodeURIComponent(occ.taskId)}?d=${occ.originalDate}${back ? `&back=${encodeURIComponent(back)}` : ''}`;
  const user = app.user;
  const nameOf = (/** @type {string|null} */ id) => (id ? app.people.get(id)?.name || 'Former account' : null);
  // Students can only undo a day they marked themselves. The data layer checks this too.
  const by = occ.completion ? occ.completion.completedBy || null : null;
  const locked = !pending && user && user.role !== 'teacher' && by !== user.id;
  const byLabel = !pending && by && by !== user?.id ? `${done ? 'Done' : 'Skipped'} by ${nameOf(by)}` : null;

  const meta = [
    showDate ? relativeDay(occ.date, ref) : null,
    occ.time ? formatTime(occ.time, hour12) : 'Any time',
    occ.location || null,
    showAssignee ? (occ.assigneeId ? `For ${nameOf(occ.assigneeId)}` : 'For everyone') : null,
    occ.task && occ.task.category === 'training' && (occ.task.targetReps || occ.task.targetMinutes) && pending
      ? `Goal: ${[occ.task.targetReps ? `${occ.task.targetReps} times` : null, occ.task.targetMinutes ? `${occ.task.targetMinutes} min` : null].filter(Boolean).join(', ')}`
      : null,
    done ? countSummary(occ.completion, occ.task) || null : null,
    byLabel,
  ].filter(Boolean).join(' · ');

  const badges = [
    overdue ? h('span', { class: 'badge badge-danger' }, 'Overdue') : null,
    late ? h('span', { class: 'badge badge-warn' }, 'Late') : null,
    done ? h('span', { class: 'badge badge-success' }, 'Done') : null,
    skipped ? h('span', { class: 'badge' }, 'Skipped') : null,
    occ.moved ? h('span', { class: 'badge badge-info' }, 'Moved') : null,
  ];

  const focusSel = `[data-key="${occ.key}"] .check`;
  const label = locked
    ? `"${occ.title}" was marked by ${nameOf(by) || 'someone else'}. Ask a teacher to change it.`
    : pending ? `Mark "${occ.title}" as done` : `Mark "${occ.title}" as not done`;

  async function toggle() {
    try {
      if (pending && asksForCount(occ.task)) {
        // Training: ask how many times and how it went.
        if (!(await markDoneWithCount(app, occ))) return;
        toast(`"${occ.title}" marked done`);
      } else if (pending) {
        await app.repo.setStatus(occ.taskId, occ.originalDate, 'completed');
        toast(`"${occ.title}" marked done`, {
          actionLabel: 'Undo',
          onAction: async () => {
            try {
              await app.repo.clearStatus(occ.taskId, occ.originalDate);
              onChanged({ focusSelector: focusSel });
            } catch (err) { toastError(err); }
          },
        });
      } else {
        await app.repo.clearStatus(occ.taskId, occ.originalDate);
        toast(`"${occ.title}" marked not done`, { type: 'info' });
      }
      onChanged({ focusSelector: focusSel });
    } catch (err) {
      toastError(err);
    }
  }

  return h('li', { class: ['task-row', `status-${occ.status}`, overdue && 'is-overdue'], 'data-key': occ.key },
    h('button', {
      type: 'button',
      class: 'check',
      'aria-pressed': done ? 'true' : 'false',
      'aria-label': label,
      title: label,
      disabled: locked,
      onClick: toggle,
    }, icon(skipped ? 'skip' : 'check')),
    h('a', { class: 'task-link', href },
      h('span', { class: 'task-title' }, occ.title),
      h('span', { class: 'task-meta' },
        h('span', { class: `cat cat-${occ.category}` }, categoryLabel(occ.category)),
        h('span', null, meta),
      ),
      h('span', { class: 'badges' }, badges),
    ),
  );
}

/** @param {any[]} occs @param {any} opts */
export function taskList(occs, opts) {
  return h('ul', { class: 'task-list' }, occs.map((o) => taskRow(o, opts)));
}
