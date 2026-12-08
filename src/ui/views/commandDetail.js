// @ts-check
// One command: video, lesson, progress, notes, and practice log.
import { h } from '../../lib/dom.js';
import { today, relativeDay, formatDate } from '../../lib/dates.js';
import { PROGRESS_STATES, RESULTS, progressLabel, resultLabel } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { videoPlayer } from '../videoPlayer.js';
import { openDialog, confirmDialog } from '../dialog.js';
import { field, chipGroup, textArea, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing, sampleBanner } from '../common.js';
import { suggestLevel, LEVEL_HELP, levelBadgeClass } from '../../lib/levels.js';
import { levelsHelp } from '../levels.js';
import { describeVideo } from '../../lib/video.js';
import { quickVideoDialog } from './commandForm.js';

/** @param {any} ctx */
export async function commandDetailView(ctx) {
  const { app, params, navigate, query } = ctx;
  const { repo, settings } = app;
  // Progress opens a command for one student's dog (?dog=); otherwise the dog on screen.
  const dog = app.dogs.find((/** @type {any} */ d) => d.id === query.dog) || app.dog;
  const back = typeof query.back === 'string' && query.back.startsWith('/') && !query.back.startsWith('//') ? query.back : null;
  const cmd = await repo.getCommand(params.id);
  if (!cmd) return missing('Command not found', 'This command no longer exists. It may have been deleted.', '#/training', 'Go to Training Library');
  const [categories, progress, sessions] = await Promise.all([
    repo.listCategories(), repo.getProgress(dog.id, cmd.id), repo.listSessions(dog.id, { commandId: cmd.id }),
  ]);
  /** Who logged each practice, when this person may see the name (app.people follows DECISIONS D12). @param {string} id */
  const nameOf = (id) => (id && app.people.get(id)?.name) || '';
  const category = categories.find((/** @type {any} */ c) => c.id === cmd.categoryId);
  const t = today();
  const editHref = `#/training/${encodeURIComponent(cmd.id)}/edit`;
  const teacher = app.user.role === 'teacher';

  // --- Lesson
  const quickVideo = async () => { if (await quickVideoDialog(app, cmd)) ctx.refresh(); };
  const hasTips = !!(cmd.troubleshooting && cmd.troubleshooting.length);
  const lesson = h('article', { class: 'card lesson' },
    videoPlayer(cmd, { app, onReplace: teacher ? quickVideo : null, onCleanup: ctx.onCleanup }),
    h('p', { class: 'video-source small', 'data-video-source': cmd.video?.type || 'none' }, h('strong', null, 'Video source: '), describeVideo(cmd.video),
      teacher ? h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-action': 'quick-video', onClick: quickVideo }, icon(cmd.video && cmd.video.type !== 'none' ? 'edit' : 'plus'), cmd.video && cmd.video.type !== 'none' ? 'Change video' : 'Add video') : null),
    h('h2', null, 'What it is'),
    h('p', null, cmd.summary),
    cmd.manualPages
      ? h('p', { class: 'muted small', 'data-manual-pages': cmd.manualPages },
        `From Blue Star's Handler Manual, ${/-/.test(cmd.manualPages) ? 'pages' : 'page'} ${cmd.manualPages.replace('-', ' to ')}.`)
      : null,
    h('h2', null, 'Steps'),
    h('ol', null, cmd.steps.map((/** @type {string} */ s) => h('li', null, s))),
    h('h2', null, 'What success looks like'),
    h('ul', null, cmd.successCriteria.map((/** @type {string} */ s) => h('li', null, s))),
    // Students see Troubleshooting only when there are tips; teachers can add some.
    hasTips || teacher ? h('h2', null, 'Troubleshooting') : null,
    hasTips
      ? h('ul', { class: 'trouble-list' }, cmd.troubleshooting.map((/** @type {any} */ x) =>
          h('li', null, h('strong', null, x.problem), h('span', null, `Try this: ${x.fix}`))))
      : teacher ? h('p', { class: 'muted' }, 'No troubleshooting tips yet. Add some with Edit.') : null,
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
        toast(v === 'needs_improvement'
          ? 'Progress set to Needs improvement. Add a training note saying what to work on.'
          : `Progress set to ${progressLabel(v)}`);
        ctx.refresh({ focusSelector: `input[name="state"][value="${v}"]` });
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
    resultGroup.insertBefore(h('p', { class: 'field-hint' }, 'Struggled: less than half the time. Okay: about half or more, with some help. Good: almost every time, on the first cue.'), resultGroup.querySelector('.chips'));
    const note = textArea({ rows: 3, maxlength: 2000 });
    const body = h('div', null,
      field({ name: 'practicedOn', label: 'Date', control: dateInput }),
      resultGroup,
      field({ name: 'reps', label: 'Repetitions', control: reps, optional: true }),
      field({ name: 'durationMinutes', label: 'Minutes practiced', control: minutes, optional: true }),
      field({ name: 'note', label: 'Note', control: note, optional: true, hint: 'What went well? What will you try next time? The practice log is part of the dog\'s record, so teachers and other students can read it.' }),
    );
    let saved = false;
    await openDialog({
      title: `Log practice: ${cmd.name}`,
      body,
      actions: [{ label: 'Cancel', value: null }, { label: 'Save practice', value: 'save', variant: 'primary', submit: true }],
      onAction: async (value) => {
        if (value !== 'save') return true;
        try {
          await repo.logSession(dog.id, cmd.id, { practicedOn: dateInput.value, reps: reps.value, durationMinutes: minutes.value, result, note: note.value });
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

  // A teacher (Blue Star's trainer) confirms the dog meets this command's
  // success criteria. It never changes the progress level.
  async function signOff() {
    const ok = await confirmDialog({
      title: `Sign off ${cmd.name}?`,
      message: `You confirm ${dog.name} meets the success criteria for ${cmd.name}. Your name and today's date are recorded. The progress level stays the same.`,
      confirmLabel: 'Sign off',
    });
    if (!ok) return;
    try { await repo.signOff(dog.id, cmd.id, true); toast('Signed off'); ctx.refresh(); } catch (err) { toastError(err); }
  }

  function signOffBlock() {
    if (progress.signOff) {
      return h('div', { class: 'banner banner-info signoff', role: 'note', style: { marginTop: '12px' }, 'data-signoff': '' },
        h('p', null, h('strong', null, 'Trainer sign-off: '), `${progress.signOff.trainerName}, ${formatDate(progress.signOff.signedOn, { month: 'short', day: 'numeric', year: 'numeric' })}`),
        teacher
          ? h('button', {
              type: 'button', class: 'btn btn-ghost btn-small',
              onClick: async () => {
                const ok = await confirmDialog({ title: 'Remove the sign-off?', message: 'The progress level stays the same.', confirmLabel: 'Remove' });
                if (!ok) return;
                try { await repo.signOff(dog.id, cmd.id, false); toast('Sign-off removed'); ctx.refresh(); } catch (err) { toastError(err); }
              },
            }, 'Remove sign-off')
          : null);
    }
    return teacher
      ? h('button', { type: 'button', class: 'btn btn-secondary btn-block', style: { marginTop: '12px' }, onClick: signOff }, icon('check'), 'Trainer sign-off')
      : null;
  }

  const sug = suggestLevel(sessions, progress.state);
  const suggestion = sug && sug.state !== progress.state
    ? h('div', { class: 'suggestion banner banner-info', 'data-suggestion': sug.state },
        h('p', { style: { margin: 0 } },
          h('strong', null, 'Suggested: '), h('span', { class: levelBadgeClass(sug.state) }, progressLabel(sug.state)),
          ` from the last ${sug.basis.length} ${sug.basis.length === 1 ? 'practice' : 'practices'} (${sug.basis.map(resultLabel).join(', ')}).`,
          teacher ? '' : ' Your teacher confirms level changes.'),
        teacher
          ? h('button', {
              type: 'button', class: 'btn btn-primary btn-small', 'data-action': 'use-suggestion',
              onClick: async () => {
                try { await repo.updateProgress(dog.id, cmd.id, { state: sug.state }); toast(`Progress set to ${progressLabel(sug.state)}`); ctx.refresh(); } catch (err) { toastError(err); }
              },
            }, `Set to ${progressLabel(sug.state)}`)
          : null)
    : null;
  const progressCard = h('section', { class: 'card', 'aria-labelledby': 'prog-h' },
    h('h2', { id: 'prog-h' }, `Progress: ${dog.name}`),
    h('p', { class: 'muted small' }, 'Logging practice never changes the level by itself. The suggestion below comes from recent practice; a teacher confirms it. Choose Needs improvement when a skill slips or needs more work.'),
    stateGroup,
    h('p', { class: 'small', 'data-level-help': '' }, h('strong', null, `${progressLabel(progress.state)}: `), /** @type {Record<string,string>} */ (LEVEL_HELP)[progress.state] || ''),
    suggestion,
    h('p', null, h('strong', null, 'Last practiced: '), lastSession ? relativeDay(lastSession.practicedOn, t) : 'Not practiced yet'),
    h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: logPractice }, icon('plus'), 'Log practice'),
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
              // Who logged it; practice from the training-program release named its handler.
              nameOf(s.loggedBy) || s.handlerNameSnapshot ? ` · ${nameOf(s.loggedBy) || s.handlerNameSnapshot}` : '',
              s.note ? h('p', { class: 'muted', style: { margin: '4px 0 0' } }, s.note) : null,
            ),
            (teacher || s.loggedBy === app.user.id) && h('button', {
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
    back && back.startsWith('/progress') ? backLink(`#${back}`, 'Back to Progress') : backLink('#/training', 'Library'),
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
        teacher ? h('a', { class: 'btn btn-secondary', href: editHref }, icon('edit'), 'Edit') : null,
      ),
    ),
    cmd.isSample && settings ? sampleBanner() : null,
    h('div', { class: 'command-layout' },
      lesson,
      h('div', { class: 'stack' }, progressCard, levelsHelp(), notesCard, logCard),
    ),
  );
}
