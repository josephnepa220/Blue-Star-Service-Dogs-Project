// @ts-check
// A person's profile: photo, name, then the dogs they work with. Everyone can
// open their own (#/profile) to change their photo, email, and password.
// Teachers can open anyone's (#/profile/<id>) to choose their dogs, give a
// new PIN, or edit their name and email.
import { h } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, showErrors } from '../forms.js';
import { openDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { backLink, avatar, photoToDataUrl } from '../common.js';
import { roleLabel, MIN_PASSWORD } from '../../lib/validate.js';
import { dogChecks, dogNames, resetPinDialog } from './people.js';

/** @param {any} ctx */
export async function profileView(ctx) {
  const { app, params } = ctx;
  const me = app.user;
  const teacher = me.role === 'teacher';
  const id = params.id || me.id;
  const self = id === me.id;
  const person = await app.repo.getPerson(id);
  const canEdit = self || teacher;
  /** @param {any} patch */
  const save = (patch) => (self && !teacher ? app.repo.updateOwnProfile(patch) : app.repo.updatePerson(person.id, patch));

  // --- Photo
  const photoInput = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', id: 'profile-photo-file' });
  photoInput.addEventListener('change', async () => {
    const f = photoInput.files && photoInput.files[0];
    photoInput.value = '';
    if (!f) return;
    try {
      const photo = await photoToDataUrl(f);
      await save({ photo });
      await app.reload();
      toast('Profile picture saved');
      ctx.refresh();
    } catch (err) { toastError(err); }
  });
  const photoButtons = canEdit
    ? h('div', { class: 'button-row' },
        photoInput,
        h('label', { class: 'btn btn-secondary file-label', for: 'profile-photo-file', 'data-action': 'choose-photo' }, icon('upload'), h('span', null, person.photo ? 'Change picture' : 'Add a profile picture')),
        person.photo
          ? h('button', {
              type: 'button', class: 'btn btn-ghost',
              onClick: async () => {
                try { await save({ photo: null }); await app.reload(); toast('Profile picture removed', { type: 'info' }); ctx.refresh(); } catch (err) { toastError(err); }
              },
            }, icon('trash'), 'Remove picture')
          : null)
    : null;

  // --- Dogs (name, then dogs)
  const names = dogNames(person, app.dogs);
  let dogsEditor = null;
  if (teacher) {
    const checks = dogChecks(app.dogs, person.dogIds || []);
    dogsEditor = h('form', {
      class: 'form', novalidate: true,
      onSubmit: async (/** @type {Event} */ e) => {
        e.preventDefault();
        try {
          await app.repo.updatePerson(person.id, { dogIds: checks.value() });
          toast('Dogs saved');
          ctx.refresh();
        } catch (err) { toastError(err); }
      },
    }, checks.el, h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Save dogs'));
  }
  const dogsCard = h('section', { class: 'card', 'aria-labelledby': 'dogs-h' },
    h('h2', { id: 'dogs-h' }, 'Dogs'),
    names.length
      ? h('ul', { class: 'dog-chip-list', 'data-dogs': '' }, names.map((n) => h('li', null, icon('paw'), n)))
      : h('p', { class: 'muted' }, teacher ? 'No dogs chosen yet. Tick the dogs this person works with.' : 'No dogs yet. Your teacher chooses them.'),
    dogsEditor,
  );

  // --- Details: name and email
  let detailsCard = null;
  if (canEdit) {
    const nameInput = textInput({ value: person.name, maxlength: 60, autocomplete: 'off' });
    const emailInput = textInput({ type: 'email', value: person.email || '', maxlength: 120, inputmode: 'email', autocomplete: self ? 'email' : 'off', spellcheck: 'false' });
    const form = h('form', {
      class: 'form', novalidate: true,
      onSubmit: async (/** @type {Event} */ e) => {
        e.preventDefault();
        try {
          await save(teacher ? { name: nameInput.value, email: emailInput.value } : { email: emailInput.value });
          await app.reload();
          toast('Details saved');
          ctx.refresh();
        } catch (err) {
          if (err && err.errors) showErrors(form, err.errors);
          else toastError(err);
        }
      },
    },
      teacher ? field({ name: 'name', label: 'Name', control: nameInput }) : null,
      field({ name: 'email', label: 'Email address', control: emailInput, optional: true, hint: 'Used only for "Forgot your password?" codes. Only this person and teachers can see it.' }),
      h('p', { class: 'field-error form-error-summary', role: 'alert' }),
      h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Save details'),
    );
    detailsCard = h('section', { class: 'card', 'aria-labelledby': 'details-h' }, h('h2', { id: 'details-h' }, 'Details'), form);
  }

  // --- Sign-in
  const signInCard = h('section', { class: 'card', 'aria-labelledby': 'signin-h' },
    h('h2', { id: 'signin-h' }, 'Signing in'),
    h('p', null, `Sign-in name: ${person.username}`),
    h('p', { class: 'muted small' }, person.hasOneTimePin
      ? 'Has a one-time PIN from a teacher and has not chosen a password yet.'
      : 'Signs in with their own password.'),
    h('div', { class: 'button-row' },
      self ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => changePasswordDialog(app) }, icon('lock'), 'Change my password') : null,
      teacher && !self ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: async () => { if (await resetPinDialog(app, person)) ctx.refresh(); } }, icon('lock'), 'Give a new PIN') : null,
      person.role === 'student' ? h('a', { class: 'btn btn-secondary', href: `#/progress/student/${encodeURIComponent(person.id)}` }, icon('progress'), 'See progress') : null,
    ),
  );

  return h('section', { class: 'page', dataset: { title: self ? 'My profile' : person.name } },
    teacher && !self ? backLink('#/people', 'Students') : backLink('#/settings', 'Settings'),
    h('div', { class: 'profile-head' },
      avatar(person, { size: 96 }),
      h('div', null,
        h('h1', null, person.name),
        h('p', null,
          h('span', { class: ['role-pill', `role-${person.role}`] }, icon(person.role === 'teacher' ? 'starFilled' : 'user'), roleLabel(person.role)),
          person.active === false ? h('span', { class: 'badge', style: { marginLeft: '8px' } }, 'Inactive') : null,
          person.demo ? h('span', { class: 'badge badge-warn', style: { marginLeft: '8px' } }, 'Demo') : null),
        names.length ? h('p', { class: 'muted', 'data-profile-dogs': '' }, `Works with ${names.join(', ')}`) : null,
      ),
    ),
    photoButtons,
    h('div', { class: 'grid-2', style: { marginTop: '16px' } },
      h('div', { class: 'stack' }, dogsCard, signInCard),
      h('div', { class: 'stack' }, detailsCard),
    ),
  );
}

/** @param {any} app */
export async function changePasswordDialog(app) {
  const make = (/** @type {string} */ ac) => h('input', { type: 'password', class: 'input', autocomplete: ac, maxlength: 64 });
  const current = make('current-password');
  const next = make('new-password');
  const again = make('new-password');
  const form = h('div', { class: 'form' },
    field({ name: 'currentPassword', label: 'Current password', control: current }),
    field({ name: 'password', label: 'New password', control: next, hint: `At least ${MIN_PASSWORD} characters.` }),
    field({ name: 'passwordConfirm', label: 'Type the new password again', control: again }),
  );
  await openDialog({
    title: 'Change my password',
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Save new password', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        await app.repo.changeOwnPassword(current.value, next.value, again.value);
        toast('Password changed');
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  });
}
