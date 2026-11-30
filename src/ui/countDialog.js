// @ts-check
// Marking a Training task done: how many times, how many minutes, and how it
// went (the weekly homework sheet's counts, kept per day on the calendar).
// Choosing how it went also adds the day to the command's practice log.
import { h } from '../lib/dom.js';
import { RESULTS } from '../lib/validate.js';
import { RESULT_HELP } from '../lib/levels.js';
import { openDialog } from './dialog.js';
import { field, chipGroup, showErrors } from './forms.js';
import { toastError } from './toast.js';

/** True when marking this task done should ask for counts. @param {any} task */
export const asksForCount = (task) => !!task && task.category === 'training' && !!(task.commandId || task.targetReps || task.targetMinutes);

/** "15 of 20 times · 10 min · Good" @param {any} completion @param {any} task */
export function countSummary(completion, task) {
  if (!completion) return '';
  const parts = [];
  if (completion.reps !== null && completion.reps !== undefined) parts.push(task?.targetReps ? `${completion.reps} of ${task.targetReps} times` : `${completion.reps} times`);
  if (completion.minutes !== null && completion.minutes !== undefined) parts.push(task?.targetMinutes ? `${completion.minutes} of ${task.targetMinutes} min` : `${completion.minutes} min`);
  if (completion.result) parts.push(RESULTS.find((r) => r.id === completion.result)?.label || '');
  return parts.filter(Boolean).join(' · ');
}

/** Whether a day's counts reach the task's daily goal. @param {any} completion @param {any} task */
export function meetsGoal(completion, task) {
  if (!completion || completion.status !== 'completed' || !task) return false;
  if (!task.targetReps && !task.targetMinutes) return true;
  if (task.targetReps && !((completion.reps ?? 0) >= task.targetReps)) return false;
  if (task.targetMinutes && !((completion.minutes ?? 0) >= task.targetMinutes)) return false;
  return true;
}

/**
 * Asks for the day's counts and marks the day done. Returns the saved
 * completion, or null when cancelled.
 * @param {any} app @param {any} occ an occurrence (with .task) @param {string} [commandName]
 */
export async function markDoneWithCount(app, occ, commandName = '') {
  const task = occ.task;
  const prev = occ.completion && occ.completion.status === 'completed' ? occ.completion : null;
  const reps = h('input', { type: 'number', class: 'input', min: 0, max: 999, step: 1, inputmode: 'numeric', value: prev?.reps ?? (task.targetReps || '') });
  const minutes = h('input', { type: 'number', class: 'input', min: 0, max: 600, step: 1, inputmode: 'numeric', value: prev?.minutes ?? (task.targetMinutes || '') });
  let result = prev?.result || '';
  const goal = [task.targetReps ? `${task.targetReps} times` : null, task.targetMinutes ? `${task.targetMinutes} minutes` : null].filter(Boolean).join(' and ');
  const resultGroup = chipGroup({
    name: 'result', legend: 'How did it go?', value: result,
    options: RESULTS.map((r) => ({ value: r.id, label: r.label })),
    onChange: (v) => { result = v; },
  });
  resultGroup.insertBefore(h('p', { class: 'field-hint' }, RESULTS.map((r) => `${r.label}: ${/** @type {Record<string,string>} */ (RESULT_HELP)[r.id]}`).join(' ')), resultGroup.querySelector('.chips'));
  const body = h('div', { class: 'form' },
    goal ? h('p', null, h('strong', null, 'Daily goal: '), goal) : null,
    h('div', { class: 'inline-fields' },
      field({ name: 'reps', label: 'How many times', control: reps, optional: true }),
      field({ name: 'minutes', label: 'Minutes', control: minutes, optional: true }),
    ),
    resultGroup,
    h('p', { class: 'muted small' }, task.commandId
      ? `Choosing how it went also adds today to ${commandName || 'the command'}'s practice log, which feeds Progress.`
      : 'Choosing how it went helps your teacher see how practice is going.'),
  );
  /** @type {any} */
  let saved = null;
  await openDialog({
    title: `Done: ${occ.title}`,
    body,
    actions: [{ label: 'Cancel', value: null }, { label: 'Mark done', value: 'save', variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (value !== 'save') return true;
      try {
        saved = await app.repo.setStatus(occ.taskId, occ.originalDate, 'completed', occ.completion?.note || '', { reps: reps.value, minutes: minutes.value, result: result || null });
        return true;
      } catch (err) {
        if (err && err.errors) { showErrors(body, err.errors); return false; }
        toastError(err);
        return false;
      }
    },
  });
  return saved;
}
