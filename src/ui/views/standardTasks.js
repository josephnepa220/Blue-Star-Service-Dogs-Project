// @ts-check
// Library, Standard Tasks section: Blue Star's Standard Task List. Everyone
// can read it and turn a task into a calendar task to practice; teachers can
// edit, reorder, add, and link a task to a training command.
import { h, debounce } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, textArea, selectInput, showErrors } from '../forms.js';
import { confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, emptyState, backLink, missing } from '../common.js';
import { librarySubnav } from '../library.js';
import { fetchBlueStarPack } from '../../data/seed.js';

/** Fixed text from the Standard Task List, shown above and below the list. */
async function packText() {
  try {
    const p = await fetchBlueStarPack();
    return { intro: p.standardTasksIntro || '', customization: p.taskCustomization || '', disclaimer: p.disclaimer || '', source: p.source || '' };
  } catch {
    return { intro: '', customization: '', disclaimer: '', source: '' };
  }
}

/** @param {any} ctx */
export async function standardTasksView(ctx) {
  const { app, query, setQuery } = ctx;
  const teacher = app.user.role === 'teacher';
  const [list, commands, text] = await Promise.all([app.repo.listStandardTasks(), app.repo.listCommands(), packText()]);
  const cmdName = new Map(commands.map((/** @type {any} */ c) => [c.id, c.name]));
  const back = encodeURIComponent('/library/standard-tasks');

  const results = h('div');
  const search = h('input', {
    type: 'search', class: 'input', placeholder: 'Search standard tasks', 'aria-label': 'Search standard tasks', value: query.q || '',
  });

  function draw() {
    const q = search.value.trim().toLowerCase();
    const shown = q ? list.filter((/** @type {any} */ s) => `${s.name} ${s.description}`.toLowerCase().includes(q)) : list;
    results.replaceChildren(
      h('p', { class: 'sr-only', 'aria-live': 'polite' }, `${shown.length} standard task${shown.length === 1 ? '' : 's'} shown.`),
      shown.length
        ? h('ol', { class: 'standard-list' }, shown.map((/** @type {any} */ s, /** @type {number} */ i) => {
            const practice = `#/task/new?title=${encodeURIComponent(`Practice ${s.name}`)}&notes=${encodeURIComponent(s.description)}&category=training&back=${back}`;
            return h('li', { class: 'card standard-item', 'data-standard': s.id },
              h('div', { class: 'standard-head' },
                h('h2', null, s.name),
                s.source === 'custom' ? h('span', { class: 'badge badge-info' }, 'Added here') : null,
              ),
              h('p', null, s.description),
              s.commandId && cmdName.has(s.commandId)
                ? h('p', { class: 'small' }, h('a', { href: `#/training/${encodeURIComponent(s.commandId)}` }, icon('training'), ` Training steps: ${cmdName.get(s.commandId)}`))
                : null,
              h('div', { class: 'button-row' },
                h('a', { class: 'btn btn-secondary btn-small', href: practice, 'data-action': 'practice' }, icon('calendar'), 'Add to calendar'),
                teacher && !q ? [
                  h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-move': 'up', disabled: i === 0, 'aria-label': `Move ${s.name} up`, onClick: () => move(s.id, -1) }, icon('up'), h('span', { class: 'sr-only' }, 'Up')),
                  h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-move': 'down', disabled: i === shown.length - 1, 'aria-label': `Move ${s.name} down`, onClick: () => move(s.id, 1) }, icon('down'), h('span', { class: 'sr-only' }, 'Down')),
                ] : null,
                teacher ? h('a', { class: 'btn btn-ghost btn-small', href: `#/library/standard-tasks/${encodeURIComponent(s.id)}/edit`, 'aria-label': `Edit ${s.name}` }, icon('edit'), 'Edit') : null,
              ),
            );
          }))
        : emptyState(q ? 'No standard task matches that search.' : 'No standard tasks yet.'),
    );
  }
  /** @param {string} id @param {-1|1} dir */
  async function move(id, dir) {
    try {
      await app.repo.moveStandardTask(id, dir);
      // Stay on the moved task's button; at the top or bottom of the list
      // that button is disabled, so use the other direction instead.
      const sel = (/** @type {string} */ d) => `[data-standard="${id}"] [data-move="${d}"]`;
      ctx.refresh({ focusSelector: `${sel(dir < 0 ? 'up' : 'down')} || ${sel(dir < 0 ? 'down' : 'up')}` });
    } catch (err) { toastError(err); }
  }
  search.addEventListener('input', debounce(() => { setQuery({ q: search.value.trim() || null }); draw(); }, 150));
  draw();

  return h('section', { class: 'page', dataset: { title: 'Standard Tasks' } },
    pageHeader({
      title: 'Standard Tasks',
      eyebrow: 'Library',
      actions: teacher ? h('a', { class: 'btn btn-primary', href: '#/library/standard-tasks/new' }, icon('plus'), 'Add a task') : null,
    }),
    librarySubnav('standard'),
    h('div', { class: 'card library-intro' },
      h('h2', null, 'Blue Star Standard Task List'),
      text.intro ? h('p', null, text.intro) : null,
      h('p', { class: 'muted small' }, 'Use "Add to calendar" to plan practice for a task. Teachers can link a task to a command with training steps.'),
    ),
    h('div', { class: 'search-box' }, icon('search'), search),
    results,
    text.customization ? h('section', { class: 'card' }, h('h2', null, 'Task customization'), h('p', null, text.customization)) : null,
    text.disclaimer ? h('p', { class: 'muted small' }, text.disclaimer) : null,
  );
}

/** Add or edit a standard task (teachers). @param {any} ctx */
export async function standardTaskFormView(ctx) {
  const { app, params, navigate } = ctx;
  const isNew = !params.id;
  const existing = isNew ? null : await app.repo.getStandardTask(params.id);
  if (!isNew && !existing) return missing('Task not found', 'This standard task no longer exists.', '#/library/standard-tasks', 'Back to Standard Tasks');
  const commands = await app.repo.listCommands();

  const name = textInput({ value: existing?.name || '', maxlength: 60 });
  const description = textArea({ value: existing?.description || '', maxlength: 500, rows: 4 });
  const command = selectInput([{ value: '', label: 'No linked command' }, ...commands.map((/** @type {any} */ c) => ({ value: c.id, label: c.name }))], { value: existing?.commandId || '' });
  const save = h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add task' : 'Save changes');
  let saving = false;
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      if (saving) return;
      saving = true; save.disabled = true;
      try {
        await app.repo.saveStandardTask({ id: existing?.id, name: name.value, description: description.value, commandId: command.value || null });
        toast(isNew ? 'Standard task added' : 'Changes saved');
        navigate('/library/standard-tasks', { replace: true });
      } catch (err) {
        saving = false; save.disabled = false;
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    field({ name: 'name', label: 'Task name', control: name }),
    field({ name: 'description', label: 'What the dog does', control: description }),
    field({ name: 'commandId', label: 'Training steps', control: command, optional: true, hint: 'Link a command from the Library that teaches this task.' }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    h('div', { class: 'button-row' }, save, h('a', { class: 'btn btn-secondary', href: '#/library/standard-tasks' }, 'Cancel')),
  );

  const del = existing
    ? h('section', { class: 'card danger-zone' },
        h('h2', null, 'Remove this task from the list'),
        h('p', null, existing.source === 'blue-star' ? 'This is one of Blue Star\'s standard tasks. Removing it hides it from the Library on this device.' : 'This removes the task from the Library.'),
        h('button', {
          type: 'button', class: 'btn btn-danger',
          onClick: async () => {
            const ok = await confirmDialog({ title: `Remove ${existing.name}?`, message: 'Calendar tasks made from it are not affected.', confirmLabel: 'Remove', danger: true });
            if (!ok) return;
            try { await app.repo.deleteStandardTask(existing.id); toast('Removed'); navigate('/library/standard-tasks', { replace: true }); } catch (err) { toastError(err); }
          },
        }, icon('trash'), 'Remove'),
      )
    : null;

  const title = isNew ? 'Add a standard task' : `Edit ${existing.name}`;
  return h('section', { class: 'page', dataset: { title } },
    backLink('#/library/standard-tasks', 'Standard Tasks'),
    h('h1', null, title),
    h('div', { class: 'stack form-narrow' }, form, del),
  );
}
