// @ts-check
// One command: video, lesson, progress, notes, and practice log.
import { h } from '../../lib/dom.js';
import { today, relativeDay, formatDate } from '../../lib/dates.js';
import { PROGRESS_STATES, RESULTS, progressLabel, resultLabel } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { videoPlayer } from '../videoPlayer.js';
import { openDialog, confirmDialog } from '../dialog.js';
import { field, chipGroup, textArea, selectInput, showErrors } from '../forms.js';
import { describeHomework } from './homework.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing, sampleBanner } from '../common.js';

/** @param {any} ctx */
export async function commandDetailView(ctx) {
  const { app, params, navigate } = ctx;
  const { repo, dog, settings } = app;
  const cmd = await repo.getCommand(params.id);
  if (!cmd) return missing('Command not found', 'This command no longer exists. It may have been deleted.', '#/training', 'Go to Training Library');
  const [categories, progress, sessions, people, personId] = await Promise.all([
    repo.listCategories(), repo.getProgress(dog.id, cmd.id), repo.listSessions(dog.id, { commandId: cmd.id }),
    repo.listPeople(), repo.currentPersonId(dog),
  ]);
  const trainers = people.filter((/** @type {any} */ p) => p.role === 'trainer');
  const category = categories.find((/** @type {any} */ c) => c.id === cmd.categoryId);
  const t = today();
  const editHref = `#/training/${encodeURIComponent(cmd.id)}/edit`;

  // --- Lesson
  const lesson = h('article', { class: 'card lesson' },
    videoPlayer(cmd, { app, onReplace: () => navigate(`/training/${encodeURIComponent(cmd.id)}/edit?focus=video`), onCleanup: ctx.onCleanup }),
    h('h2', null, 'What it is'),
    h('p', null, cmd.summary),
    h('h2', null, 'Steps'),
    h('ol', null, cmd.steps.map((/** @type {string} */ s) => h('li', null, s))),
    h('h2', null, 'What success looks like'),
    h('ul', null, cmd.successCriteria.map((/** @type {string} */ s) => h('li', null, s))),
    h('h2', null, 'Troubleshooting'),
    cmd.troubleshooting && cmd.troubleshooting.length
      ? h('ul', { class: 'trouble-list' }, cmd.troubleshooting.map((/** @type {any} */ x) =>
          h('li', null, h('strong', null, x.problem), h('span', null, `Try this: ${x.fix}`))))
      : h('p', { class: 'muted' }, 'No troubleshooting tips yet. Add some with Edit.'),
    cmd.safetyNote
      ? h('div', { class: 'banner', role: 'note', style: { marginTop: '16px' } }, icon('alert'), h('p', null, h('strong', null, 'Safety: '), cmd.safetyNote))
      : null,
  );

  // --- Progress
  const stateGroup = chipGroup({
    name: 'state',
    legend: 'Progress level',
    className: 'state-picker-field',
    value: progress.state,
    options: PROGRESS_STATES.map((p) => ({ value: p.id, label: p.label })),
    onChange: async (v) => {
      try {
        await repo.updateProgress(dog.id, cmd.id, { state: v });
        toast(`Progress set to ${progressLabel(v)}`);
      } catch (err) { toastError(err); }
    },
  });
  stateGroup.querySelector('.chips')?.classList.add('state-picker');
  const lastSession = sessions[0];

  async function logPractice() {
    const dateInput = h('input', { type: 'date', class: 'input', value: t, max: t, required: true });
    const minutes = h('input', { type: 'number', class: 'input', min: 1, max: 240, step: 1, inputmode: 'numeric' });
    const reps = h('input', { type: 'number', class: 'input', min: 1, max: 500, step: 1, inputmode: 'numeric' });
    let result = '';
    const resultGroup = chipGroup({ name: 'result', legend: 'How did it go?', options: RESULTS.map((r) => ({ value: r.id, label: r.label })), onChange: (v) => { result = v; } });
    const note = textArea({ rows: 3, maxlength: 2000 });
    const body = h('div', null,
      field({ name: 'practicedOn', label: 'Date', control: dateInput }),
      resultGroup,
      field({ name: 'reps', label: 'Repetitions', control: reps, optional: true }),
      field({ name: 'durationMinutes', label: 'Minutes practiced', control: minutes, optional: true }),
      field({ name: 'note', label: 'Note', control: note, optional: true, hint: 'What went well? What will you try next time?' }),
    );
    let saved = false;
    await openDialog({
      title: `Log practice: ${cmd.name}`,
      body,
      actions: [{ label: 'Cancel', value: null }, { label: 'Save practice', value: 'save', variant: 'primary', submit: true }],
      onAction: async (value) => {
        if (value !== 'save') return true;
        try {
          await repo.logSession(dog.id, cmd.id, { practicedOn: dateInput.value, reps: reps.value, durationMinutes: minutes.value, result, note: note.value, handlerId: personId });
          saved = true;
          return true;
        } catch (err) {
          if (err && err.errors) { showErrors(body, err.errors); return false; }
          toastError(err);
          return false;
        }
      },
    });
    if (saved) {
      toast('Practice logged');
      ctx.refresh();
    }
  }

  async function signOff() {
    const sel = selectInput(trainers.map((/** @type {any} */ p) => ({ value: p.id, label: p.name })));
    if (trainers.some((/** @type {any} */ p) => p.id === dog.trainerId)) sel.value = dog.trainerId;
    const body = h('div', null,
      h('p', null, `The trainer confirms ${dog.name} meets the success criteria for ${cmd.name}. This does not change the progress level.`),
      field({ name: 'trainerId', label: 'Trainer', control: sel }),
    );
    let saved = false;
    await openDialog({
      title: `Trainer sign-off: ${cmd.name}`,
      body,
      actions: [{ label: 'Cancel', value: null }, { label: 'Sign off', value: 'save', variant: 'primary', submit: true }],
      onAction: async (value) => {
        if (value !== 'save') return true;
        try {
          await repo.signOff(dog.id, cmd.id, sel.value);
          saved = true;
          return true;
        } catch (err) {
          if (err && err.errors) { showErrors(body, err.errors); return false; }
          toastError(err);
          return false;
        }
      },
    });
    if (saved) { toast('Signed off'); ctx.refresh(); }
  }

  function signOffBlock() {
    if (progress.signOff) {
      return h('div', { class: 'banner banner-info', role: 'note', style: { marginTop: '12px' } },
        h('p', null, h('strong', null, 'Trainer sign-off: '), `${progress.signOff.trainerName}, ${formatDate(progress.signOff.signedOn, { month: 'short', day: 'numeric', year: 'numeric' })}`),
        h('button', {
          type: 'button', class: 'btn btn-ghost btn-small',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'Remove the sign-off?', message: 'The progress level stays the same.', confirmLabel: 'Remove' });
            if (!ok) return;
            try { await repo.signOff(dog.id, cmd.id, null); toast('Sign-off removed'); ctx.refresh(); } catch (err) { toastError(err); }
          },
        }, 'Remove sign-off'));
    }
    return trainers.length
      ? h('button', { type: 'button', class: 'btn btn-secondary btn-block', style: { marginTop: '12px' }, onClick: signOff }, icon('check'), 'Trainer sign-off')
      : null;
  }

  const progressCard = h('section', { class: 'card', 'aria-labelledby': 'prog-h' },
    h('h2', { id: 'prog-h' }, 'Your progress'),
    h('p', { class: 'muted small' }, 'Only you decide when a skill moves forward. Logging practice never changes this.'),
    stateGroup,
    h('p', null, h('strong', null, 'Last practiced: '), lastSession ? relativeDay(lastSession.practicedOn, t) : 'Not practiced yet'),
    h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: logPractice }, icon('plus'), 'Log practice'),
    h('p', { style: { marginTop: '12px' } }, h('strong', null, 'Homework: '),
      progress.homework ? describeHomework(progress.homework) : 'None assigned', ' ',
      h('a', { href: '#/homework' }, progress.homework ? 'Open weekly homework' : 'Assign homework')),
    signOffBlock(),
  );

  // --- Notes
  const notesInput = textArea({ rows: 4, maxlength: 4000, value: progress.notes || '' });
  const notesForm = h('form', {
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      try {
        await repo.updateProgress(dog.id, cmd.id, { notes: notesInput.value });
        toast('Notes saved');
      } catch (err) {
        if (err && err.errors) showErrors(notesForm, err.errors);
        else toastError(err);
      }
    },
  },
    field({ name: 'notes', label: 'Training notes', control: notesInput, hint: `Notes are kept for ${dog.name} only.` }),
    h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Save notes'),
  );
  const notesCard = h('section', { class: 'card' }, notesForm);

  // --- Practice log
  const logCard = h('section', { class: 'card', 'aria-labelledby': 'log-h' },
    h('h2', { id: 'log-h' }, `Practice log (${sessions.length})`),
    sessions.length
      ? h('ul', { class: 'simple-list practice-log' }, sessions.map((/** @type {any} */ s) =>
          h('li', null,
            h('div', null,
              h('strong', null, formatDate(s.practicedOn, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })),
              ' · ', h('span', { class: s.result === 'good' ? 'badge badge-success' : s.result === 'struggled' ? 'badge badge-warn' : 'badge' }, resultLabel(s.result)),
              s.reps ? ` · ${s.reps} reps` : '',
              s.durationMinutes ? ` · ${s.durationMinutes} min` : '',
              s.handlerNameSnapshot ? ` · ${s.handlerNameSnapshot}` : '',
              s.note ? h('p', { class: 'muted', style: { margin: '4px 0 0' } }, s.note) : null,
            ),
            h('button', {
              type: 'button',
              class: 'btn btn-ghost btn-small',
              'aria-label': `Delete practice from ${formatDate(s.practicedOn, { month: 'long', day: 'numeric' })}`,
              onClick: async () => {
                const ok = await confirmDialog({ title: 'Delete this practice entry?', message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true });
                if (!ok) return;
                try { await repo.deleteSession(s.id); toast('Practice entry deleted'); ctx.refresh(); } catch (err) { toastError(err); }
              },
            }, icon('trash'), 'Delete'),
          )))
      : h('p', { class: 'muted' }, 'No practice logged yet.'),
  );

  return h('section', { class: 'page', dataset: { title: cmd.name } },
    backLink('#/training', 'Training Library'),
    h('div', { class: 'page-header' },
      h('div', null,
        h('p', { class: 'eyebrow' }, category ? category.name : 'Training'),
        h('h1', null, cmd.name),
      ),
      h('div', { class: 'button-row' },
        h('button', {
          type: 'button',
          class: 'btn btn-secondary',
          'aria-pressed': progress.isFavorite ? 'true' : 'false',
          onClick: async () => {
            try {
              const next = await repo.updateProgress(dog.id, cmd.id, { isFavorite: !progress.isFavorite });
              toast(next.isFavorite ? 'Added to favorites' : 'Removed from favorites', { type: 'info' });
              ctx.refresh({ focusSelector: '[aria-pressed][data-role="fav"]' });
            } catch (err) { toastError(err); }
          },
          'data-role': 'fav',
        }, icon(progress.isFavorite ? 'starFilled' : 'star'), progress.isFavorite ? 'Favorite' : 'Add to favorites'),
        h('a', { class: 'btn btn-secondary', href: editHref }, icon('edit'), 'Edit'),
      ),
    ),
    cmd.isSample && settings ? sampleBanner() : null,
    h('div', { class: 'command-layout' },
      lesson,
      h('div', { class: 'stack' }, progressCard, notesCard, logCard),
    ),
  );
}
