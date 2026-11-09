// @ts-check
// One care-task occurrence with a large tap-to-complete button.
import { h } from '../lib/dom.js';
import { icon } from './icons.js';
import { toast, toastError } from './toast.js';
import { categoryLabel } from '../lib/validate.js';
import { formatTime, relativeDay, today, nowTime, compare } from '../lib/dates.js';

/**
 * @param {any} occ occurrence from repo.getOccurrences
 * @param {{app:any, onChanged:(opts?:any)=>void, showDate?:boolean, ref?:string}} opts
 */
export function taskRow(occ, { app, onChanged, showDate = false, ref = today() }) {
  const done = occ.status === 'completed';
  const skipped = occ.status === 'skipped';
  const pending = occ.status === 'pending';
  const overdue = pending && compare(occ.date, ref) < 0;
  const late = pending && occ.date === ref && occ.time && occ.time < nowTime();
  const hour12 = app.settings.hour12;
  const href = `#/task/${encodeURIComponent(occ.taskId)}?d=${occ.originalDate}`;

  const meta = [
    showDate ? relativeDay(occ.date, ref) : null,
    occ.time ? formatTime(occ.time, hour12) : 'Any time',
    occ.location || null,
  ].filter(Boolean).join(' · ');

  const badges = [
    overdue ? h('span', { class: 'badge badge-danger' }, 'Overdue') : null,
    late ? h('span', { class: 'badge badge-warn' }, 'Late') : null,
    done ? h('span', { class: 'badge badge-success' }, 'Done') : null,
    skipped ? h('span', { class: 'badge' }, 'Skipped') : null,
    occ.moved ? h('span', { class: 'badge badge-info' }, 'Moved') : null,
  ];

  const focusSel = `[data-key="${occ.key}"] .check`;
  const label = pending ? `Mark "${occ.title}" as done` : `Mark "${occ.title}" as not done`;

  async function toggle() {
    try {
      if (pending) {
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
