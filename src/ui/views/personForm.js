// @ts-check
// Add or edit a handler or trainer in the training program.
import { h } from '../../lib/dom.js';
import { PERSON_ROLES } from '../../lib/validate.js';
import { field, chipGroup, textInput, textArea, showErrors } from '../forms.js';
import { confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing } from '../common.js';

/** @param {any} ctx */
export async function personFormView(ctx) {
  const { app, params, query, navigate } = ctx;
  const { repo } = app;
  const isNew = !params.id;
  const person = isNew ? null : await repo.getPerson(params.id);
  if (!isNew && !person) return missing('Person not found', 'This person is no longer in the program.', '#/settings', 'Go to Settings');

  const nameInput = textInput({ value: person?.name || '', maxlength: 60, autocomplete: 'off' });
  let role = person?.role || (PERSON_ROLES.some((r) => r.id === query.role) ? query.role : 'handler');
  const roleField = chipGroup({
    name: 'role', legend: 'Role', value: role,
    options: PERSON_ROLES.map((r) => ({ value: r.id, label: r.label })),
    onChange: (v) => { role = v; },
  });
  const notesInput = textArea({ value: person?.notes || '', maxlength: 2000 });

  const form = h('form', {
    class: 'form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      try {
        const saved = await repo.savePerson({ id: person?.id, name: nameInput.value, role, notes: notesInput.value });
        toast(`${saved.name} saved`);
        navigate('/settings', { replace: true });
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    h('section', { class: 'card' },
      field({ name: 'name', label: 'Name', control: nameInput, hint: 'A first name or program ID is enough.' }),
      roleField,
      field({ name: 'notes', label: 'Notes', control: notesInput, optional: true, hint: 'For example: unit, class, or schedule. Avoid sensitive personal details.' }),
    ),
    h('div', { class: 'button-row' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add person' : 'Save changes'),
      h('a', { class: 'btn btn-secondary', href: '#/settings' }, 'Cancel'),
    ),
  );

  const archiveCard = !isNew && !person.archivedAt
    ? h('section', { class: 'card', style: { marginTop: '24px' } },
        h('h2', null, 'Remove from the program'),
        h('p', null, `${person.name} is hidden from lists. Practice they logged keeps their name.`),
        h('button', {
          type: 'button', class: 'btn btn-secondary',
          onClick: async () => {
            const ok = await confirmDialog({ title: `Remove ${person.name}?`, message: 'Past records keep their name. You can restore them from Settings.', confirmLabel: 'Remove' });
            if (!ok) return;
            try {
              await repo.archivePerson(person.id, true);
              await app.reload();
              toast(`${person.name} removed`);
              navigate('/settings', { replace: true });
            } catch (err) { toastError(err); }
          },
        }, 'Remove from program'),
      )
    : null;

  const title = isNew ? 'Add a handler or trainer' : `Edit ${person.name}`;
  return h('section', { class: 'page', dataset: { title } },
    backLink('#/settings', 'Back to Settings'),
    h('h1', null, title),
    form,
    archiveCard,
  );
}
