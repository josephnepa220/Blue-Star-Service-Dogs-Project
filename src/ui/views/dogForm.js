// @ts-check
// Add or edit a dog profile.
import { h } from '../../lib/dom.js';
import { today } from '../../lib/dates.js';
import { field, textInput, textArea, selectInput, showErrors } from '../forms.js';
import { confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing } from '../common.js';

/** @param {any} ctx */
export async function dogFormView(ctx) {
  const { app, params, navigate } = ctx;
  const { repo } = app;
  const isNew = !params.id;
  const dog = isNew ? null : await repo.getDog(params.id);
  if (!isNew && !dog) return missing('Dog not found', 'This profile no longer exists.', '#/settings', 'Go to Settings');

  const nameInput = textInput({ value: dog?.name || '', maxlength: 60, autocomplete: 'off' });
  const birthInput = h('input', { type: 'date', class: 'input', value: dog?.birthDate || '', max: today() });
  const breedInput = textInput({ value: dog?.breed || '', maxlength: 60 });
  const notesInput = textArea({ value: dog?.notes || '', maxlength: 2000 });
  const allPeople = await repo.listPeople({ includeArchived: true });
  const people = allPeople.filter((/** @type {any} */ p) => !p.archivedAt);
  /** @param {string} role @param {string|null|undefined} current */
  const personSelect = (role, current) => {
    // A removed person stays assigned until someone picks another, so saving never clears them silently.
    const list = allPeople.filter((/** @type {any} */ p) => (p.role === role && !p.archivedAt) || p.id === current);
    const sel = selectInput([{ value: '', label: 'Not assigned' }, ...list.map((/** @type {any} */ p) => ({ value: p.id, label: p.archivedAt ? `${p.name} (removed)` : p.name }))]);
    sel.value = list.some((/** @type {any} */ p) => p.id === current) ? /** @type {string} */ (current) : '';
    return sel;
  };
  const handlerSelect = personSelect('handler', dog?.handlerId);
  const trainerSelect = personSelect('trainer', dog?.trainerId);
  const photoInput = h('input', { type: 'file', class: 'input', accept: 'image/*' });
  const removePhoto = h('input', { type: 'checkbox' });
  /** @type {string} */
  let previewUrl = '';
  ctx.onCleanup(() => { if (previewUrl) URL.revokeObjectURL(previewUrl); });
  const preview = h('img', { class: 'photo-preview', alt: '', hidden: true });
  const setPreview = (/** @type {Blob|null} */ blob) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = blob ? URL.createObjectURL(blob) : '';
    preview.hidden = !blob;
    if (blob) { preview.src = previewUrl; preview.alt = 'Photo preview'; }
  };
  if (dog?.photo instanceof Blob) setPreview(dog.photo);
  photoInput.addEventListener('change', () => {
    const f = photoInput.files && photoInput.files[0];
    if (f) { removePhoto.checked = false; setPreview(f); }
  });

  const form = h('form', {
    class: 'form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      const file = photoInput.files && photoInput.files[0];
      /** @type {any} */
      const input = { id: dog?.id, isSample: !!dog?.isSample && nameInput.value.trim() === dog.name, name: nameInput.value, birthDate: birthInput.value || null, breed: breedInput.value, notes: notesInput.value, handlerId: handlerSelect.value || null, trainerId: trainerSelect.value || null };
      if (file) input.photo = file;
      else if (removePhoto.checked) input.photo = null;
      try {
        const saved = await repo.saveDog(input);
        if (isNew) await repo.updateSettings({ activeDogId: saved.id });
        await app.reload();
        toast(`${saved.name} saved`);
        navigate(isNew && app.dogs.length === 1 ? '/' : '/settings', { replace: true });
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    h('section', { class: 'card' },
      field({ name: 'name', label: "Dog's name", control: nameInput }),
      h('div', { class: 'field', 'data-field': 'photo' },
        h('label', { class: 'field-label', for: (photoInput.id = 'dog-photo') }, 'Photo', h('span', { class: 'optional' }, ' (optional)')),
        preview,
        photoInput,
        dog?.photo ? h('label', { class: 'checkbox' }, removePhoto, h('span', null, 'Remove photo')) : null,
        h('p', { class: 'field-error', 'data-error-for': 'photo' }),
      ),
      field({ name: 'birthDate', label: 'Birth date', control: birthInput, optional: true }),
      field({ name: 'breed', label: 'Breed', control: breedInput, optional: true }),
      field({ name: 'notes', label: 'Notes', control: notesInput, optional: true, hint: 'Avoid storing sensitive medical details here.' }),
    ),
    h('section', { class: 'card' },
      h('h2', null, 'Training program'),
      people.length
        ? h('div', null,
            field({ name: 'handlerId', label: 'Handler', control: handlerSelect, optional: true }),
            field({ name: 'trainerId', label: 'Trainer', control: trainerSelect, optional: true }),
          )
        : h('p', { class: 'muted' }, 'Add handlers and trainers in Settings to assign them to this dog.'),
    ),
    h('div', { class: 'button-row' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add dog' : 'Save changes'),
      h('a', { class: 'btn btn-secondary', href: app.dog ? '#/settings' : '#/welcome' }, 'Cancel'),
    ),
  );

  const activeCount = app.dogs.length;
  const archiveSection = !isNew && !dog.archivedAt
    ? h('section', { class: 'card', style: { marginTop: '24px' } },
        h('h2', null, 'Archive'),
        activeCount > 1
          ? h('div', null,
              h('p', null, `Archiving hides ${dog.name} but keeps all records. You can restore from Settings.`),
              h('button', {
                type: 'button', class: 'btn btn-secondary',
                onClick: async () => {
                  const ok = await confirmDialog({ title: `Archive ${dog.name}?`, message: 'Their records are kept and you can restore them from Settings.', confirmLabel: 'Archive' });
                  if (!ok) return;
                  try {
                    await repo.archiveDog(dog.id, true);
                    await app.reload();
                    toast(`${dog.name} archived`);
                    navigate('/settings', { replace: true });
                  } catch (err) { toastError(err); }
                },
              }, 'Archive this dog'))
          : h('p', { class: 'muted' }, 'Add another dog before archiving this one.'),
      )
    : null;

  const title = isNew ? 'Add a dog' : `Edit ${dog.name}`;
  return h('section', { class: 'page', dataset: { title } },
    backLink(app.dog ? '#/settings' : '#/welcome', 'Back'),
    h('h1', null, title),
    form,
    archiveSection,
  );
}
