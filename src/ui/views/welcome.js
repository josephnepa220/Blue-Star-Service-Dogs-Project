// @ts-check
// First run: add a dog (optionally with a starter routine) or try a sample dog.
import { h } from '../../lib/dom.js';
import { today } from '../../lib/dates.js';
import { icon } from '../icons.js';
import { field, textInput, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { starterRoutine, preventionTask } from '../../data/seed.js';
import { CARE_ITEMS } from '../../lib/validate.js';
import { restoreBackupFile } from '../importFlow.js';

/** @param {any} ctx */
export async function welcomeView(ctx) {
  const { app, navigate } = ctx;
  if (app.user.role !== 'teacher') {
    return h('section', { class: 'welcome', dataset: { title: 'Welcome' } },
      h('div', { class: 'brand' }, icon('starFilled'), h('strong', null, 'Service Dog Companion')),
      h('h1', null, `Welcome, ${app.user.name}`),
      h('p', null, 'A teacher needs to add a dog profile on this device before you can see tasks and training. Ask your teacher, then sign in again.'),
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => app.signOut() }, icon('logout'), 'Sign out'),
    );
  }

  /** @param {any} dogInput @param {boolean} withRoutine @param {boolean} [withPrevention] */
  async function createDog(dogInput, withRoutine, withPrevention = false) {
    const dog = await app.repo.saveDog(dogInput);
    if (withRoutine) {
      for (const t of starterRoutine(today())) await app.repo.createTask(dog.id, t);
    }
    // Heartworm and flea/tick prevention, one monthly task each, shown under
    // "Monthly prevention" on Home.
    if (withPrevention) for (const item of CARE_ITEMS) await app.repo.createTask(dog.id, preventionTask(item.id, today()));
    await app.repo.updateSettings({ activeDogId: dog.id });
    await app.reload();
    return dog;
  }

  const nameInput = textInput({ autocomplete: 'off', maxlength: 60, autofocus: true });
  const starter = h('input', { type: 'checkbox', name: 'starter', checked: true });
  const prevention = h('input', { type: 'checkbox', name: 'prevention' });
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      try {
        const dog = await createDog({ name: nameInput.value }, starter.checked, prevention.checked);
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
      h('span', null, 'Add a starter routine: hand-fed meals, walks, training practice, and daily brushing. You can change or delete these later.')),
    h('label', { class: 'checkbox' }, prevention,
      h('span', null, "Add heartworm and flea/tick prevention to the calendar, monthly from today. Blue Star's handler manual says they must be given monthly.")),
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
    h('div', { class: 'brand' }, icon('starFilled'), h('strong', null, 'Service Dog Companion')),
    h('h1', null, "Let's start with the dog"),
    h('p', null, 'Track daily care, appointments, training, and homework in one place. Everything stays on this device.'),
    app.dog ? h('p', null, h('a', { href: '#/' }, 'Back to Home')) : null,
    form,
    h('div', { class: 'divider' }, 'or'),
    sample,
    h('p', { class: 'muted', style: { marginTop: '16px' } }, 'Moving from another device?'),
    restoreInput,
    h('label', { class: 'btn btn-secondary btn-block file-label', for: 'welcome-backup-file' }, 'Restore from a backup file'),
    h('p', { class: 'muted small', style: { marginTop: '16px' } },
      'Your information is never sent anywhere unless a teacher exports it.'),
  );
}
