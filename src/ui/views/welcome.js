// @ts-check
// First run: add a dog (optionally with a starter routine) or try a sample dog.
import { h } from '../../lib/dom.js';
import { today } from '../../lib/dates.js';
import { icon } from '../icons.js';
import { field, textInput, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { starterRoutine, medPresetTask } from '../../data/seed.js';
import { restoreBackupFile } from '../importFlow.js';

/** @param {any} ctx */
export async function welcomeView(ctx) {
  const { app, navigate } = ctx;

  /** @param {any} dogInput @param {boolean} withRoutine @param {boolean} [withMeds] */
  async function createDog(dogInput, withRoutine, withMeds = false) {
    const dog = await app.repo.saveDog(dogInput);
    if (withRoutine) {
      for (const t of starterRoutine(today())) await app.repo.createTask(dog.id, t);
    }
    if (withMeds) await app.repo.createTask(dog.id, medPresetTask('combo', today()));
    await app.repo.updateSettings({ activeDogId: dog.id });
    await app.reload();
    return dog;
  }

  const nameInput = textInput({ autocomplete: 'off', maxlength: 60, autofocus: true });
  const starter = h('input', { type: 'checkbox', name: 'starter', checked: true });
  const meds = h('input', { type: 'checkbox', name: 'meds' });
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      try {
        const dog = await createDog({ name: nameInput.value }, starter.checked, meds.checked);
        toast(`Welcome, ${dog.name}!`);
        navigate('/', { replace: true });
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    field({ name: 'name', label: "Your dog's name", control: nameInput }),
    h('label', { class: 'checkbox' }, starter,
      h('span', null, 'Add a starter routine: meals, walks, training practice, and weekly brushing. You can change or delete these later.')),
    h('label', { class: 'checkbox' }, meds,
      h('span', null, 'Add a monthly flea, tick, and heartworm reminder. Your veterinarian sets the product and dose.')),
    h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Continue'),
  );

  const sample = h('button', {
    type: 'button',
    class: 'btn btn-secondary btn-block',
    onClick: async () => {
      try {
        await createDog({ name: 'Luna', breed: 'Labrador Retriever', notes: 'Sample dog. Rename or replace in Settings.', isSample: true }, true);
        toast('Sample dog "Luna" added. Rename her any time in Settings.');
        navigate('/', { replace: true });
      } catch (err) {
        toastError(err);
      }
    },
  }, 'Try it with a sample dog');

  const restoreInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'welcome-backup-file' });
  restoreInput.addEventListener('change', async () => {
    const f = restoreInput.files && restoreInput.files[0];
    restoreInput.value = '';
    if (f) await restoreBackupFile(app, f, navigate);
  });

  return h('section', { class: 'welcome', dataset: { title: 'Welcome' } },
    h('div', { class: 'brand' }, icon('paw'), h('strong', null, 'Service Dog Companion')),
    h('h1', null, "Let's start with your dog"),
    h('p', null, 'Track daily care, appointments, and training in one place. Everything stays on this device.'),
    app.dog ? h('p', null, h('a', { href: '#/' }, 'Back to Home')) : null,
    form,
    h('div', { class: 'divider' }, 'or'),
    sample,
    h('p', { class: 'muted', style: { marginTop: '16px' } }, 'Moving from another device?'),
    restoreInput,
    h('label', { class: 'btn btn-secondary btn-block file-label', for: 'welcome-backup-file' }, 'Restore from a backup file'),
    h('p', { class: 'muted small', style: { marginTop: '16px' } },
      'No account needed. Your information is never sent anywhere unless you export it yourself.'),
  );
}
