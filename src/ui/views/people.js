// @ts-check
// Teachers manage accounts here: add students and teachers with a one-time
// PIN, give someone a new PIN, choose the dogs each person works with, or turn
// an account off. Accounts are never deleted, so their task history and
// feedback keep a name. Active/Inactive switches which accounts are listed.
import { h } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, chipGroup, showErrors } from '../forms.js';
import { openDialog, confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, emptyState, avatar } from '../common.js';
import { MIN_PIN, MAX_PIN, roleLabel } from '../../lib/validate.js';

const pinBox = () => h('input', { type: 'password', class: 'input', autocomplete: 'new-password', inputmode: 'numeric', maxlength: MAX_PIN });

/** "Numbers only, at least 4 digits." for a role. @param {string} role */
export const pinHint = (role) => `Numbers only, ${role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student} to ${MAX_PIN} digits. It works once: the person signs in with it and then chooses their own password. Give it to them privately.`;

/**
 * Checkboxes for the dogs a person works with.
 * @param {any[]} dogs @param {string[]} selected
 */
export function dogChecks(dogs, selected) {
  const boxes = dogs.map((/** @type {any} */ d) => h('label', { class: 'checkbox' },
    h('input', { type: 'checkbox', name: 'dogIds', value: d.id, checked: selected.includes(d.id) }),
    h('span', null, d.name)));
  const el = h('fieldset', { class: 'field', 'data-field': 'dogIds' },
    h('legend', { class: 'field-label' }, 'Dogs they work with'),
    dogs.length ? h('div', { class: 'dog-checks' }, boxes) : h('p', { class: 'muted small' }, 'No dogs yet. Add one in Settings.'),
    h('p', { class: 'field-error', 'data-error-for': 'dogIds' }),
  );
  return {
    el,
    value: () => boxes.map((b) => /** @type {HTMLInputElement} */ (b.querySelector('input'))).filter((i) => i.checked).map((i) => i.value),
  };
}

/** Names of a person's dogs, in the order of the dog list. @param {any} person @param {any[]} dogs */
export function dogNames(person, dogs) {
  const ids = new Set(person.dogIds || []);
  return dogs.filter((d) => ids.has(d.id)).map((d) => d.name);
}

/** @param {any} app @param {'student'|'teacher'} [presetRole] @returns {Promise<boolean>} */
async function addPersonDialog(app, presetRole = 'student') {
  let role = presetRole;
  const name = textInput({ maxlength: 60, autocomplete: 'off' });
  const username = textInput({ maxlength: 40, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const email = textInput({ type: 'email', maxlength: 120, autocomplete: 'off', inputmode: 'email', spellcheck: 'false' });
  const pin = pinBox();
  const pin2 = pinBox();
  const hint = h('span');
  const syncHint = () => { hint.textContent = pinHint(role); };
  syncHint();
  const dogs = dogChecks(app.dogs, app.dog && role === 'student' ? [app.dog.id] : []);
  const form = h('div', { class: 'form' },
    chipGroup({
      name: 'role', legend: 'Account type', value: role,
      options: [{ value: 'student', label: 'Student' }, { value: 'teacher', label: 'Teacher' }],
      onChange: (v) => { role = /** @type {any} */ (v); syncHint(); },
    }),
    field({ name: 'name', label: 'Name', control: name }),
    dogs.el,
    field({ name: 'username', label: 'Sign-in name', control: username, hint: 'For example tjones. Spaces are ignored, so "Joe Blue" signs in as joeblue.' }),
    field({ name: 'pin', label: 'One-time PIN', control: pin }),
    h('p', { class: 'field-hint' }, hint),
    field({ name: 'pinConfirm', label: 'Type the PIN again', control: pin2 }),
    field({ name: 'email', label: 'Email address', control: email, optional: true, hint: 'For "Forgot your password?" codes. The person can add or change it later.' }),
  );
  const res = await openDialog({
    title: 'Add a person',
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Add account', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        const p = await app.repo.createPerson({ role, name: name.value, username: username.value, pin: pin.value, pinConfirm: pin2.value, email: email.value });
        const dogIds = dogs.value();
        if (dogIds.length) await app.repo.updatePerson(p.id, { dogIds });
        toast(`${roleLabel(p.role)} account added for ${p.name}. Sign-in name: ${p.username}`);
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  });
  return res === true;
}

/** @param {any} app @param {any} person */
export async function resetPinDialog(app, person) {
  const pin = pinBox();
  const pin2 = pinBox();
  const form = h('div', { class: 'form' },
    h('p', null, `Give ${person.name} a new one-time PIN. Their current password stops working. They sign in with the PIN once, then choose a new password.`),
    field({ name: 'pin', label: 'New one-time PIN', control: pin, hint: pinHint(person.role) }),
    field({ name: 'pinConfirm', label: 'Type it again', control: pin2 }),
  );
  return (await openDialog({
    title: `New PIN for ${person.name}`,
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Set PIN', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        await app.repo.resetPin(person.id, pin.value, pin2.value);
        toast(`New one-time PIN set for ${person.name}`);
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  })) === true;
}

const SHOW = [
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
  { id: 'all', label: 'All' },
];

/** @param {any} ctx */
export async function peopleView(ctx) {
  const { app, query, setQuery } = ctx;
  const people = await app.repo.listPeople();
  let show = SHOW.some((s) => s.id === query.show) ? query.show : 'active';
  const isActive = (/** @type {any} */ p) => p.active !== false;
  const counts = {
    active: people.filter(isActive).length,
    inactive: people.filter((/** @type {any} */ p) => !isActive(p)).length,
    all: people.length,
  };

  /** @param {any} p */
  const row = (p) => {
    const dogs = dogNames(p, app.dogs);
    return h('li', { class: ['person-row', p.active === false && 'is-inactive'], 'data-person': p.username },
      h('span', { class: 'person-main' },
        avatar(p),
        h('span', null,
          h('a', { href: `#/profile/${encodeURIComponent(p.id)}`, 'data-action': 'open-profile' }, h('strong', null, p.name)),
          p.id === app.user.id ? h('span', { class: 'muted' }, ' (you)') : null,
          h('span', { class: 'small person-dogs' }, dogs.length ? `Dogs: ${dogs.join(', ')}` : 'No dogs yet'),
          h('span', { class: 'muted small person-sub' }, `Sign-in name: ${p.username}`),
          p.active === false ? h('span', { class: 'badge' }, 'Inactive') : null,
          p.hasOneTimePin ? h('span', { class: 'badge badge-info' }, 'Has a one-time PIN') : null,
          p.demo ? h('span', { class: 'badge badge-warn' }, 'Demo') : null,
        ),
      ),
      h('span', { class: 'button-row' },
        h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: async () => { if (await resetPinDialog(app, p)) ctx.refresh(); } }, icon('lock'), 'New PIN'),
        p.id !== app.user.id
          ? h('button', {
              type: 'button', class: 'btn btn-secondary btn-small', 'data-action': 'toggle-active',
              onClick: async () => {
                const turningOff = p.active !== false;
                if (turningOff) {
                  const ok = await confirmDialog({
                    title: `Make ${p.name} inactive?`,
                    message: `${p.name} will not be able to sign in. Their tasks, feedback, and homework stay saved, and you can make the account active again later.`,
                    confirmLabel: 'Make inactive', danger: true,
                  });
                  if (!ok) return;
                }
                try {
                  await app.repo.updatePerson(p.id, { active: !turningOff });
                  await app.reload();
                  toast(turningOff ? `${p.name} is inactive and can no longer sign in` : `${p.name} is active and can sign in again`, { type: 'info' });
                  ctx.refresh();
                } catch (err) { toastError(err); }
              },
            }, p.active === false ? 'Make active' : 'Make inactive')
          : null,
      ),
    );
  };

  const listWrap = h('div', { class: 'grid-2' });
  function renderLists() {
    listWrap.replaceChildren();
    const shown = people.filter((/** @type {any} */ p) => show === 'all' || (show === 'active') === isActive(p));
    const students = shown.filter((/** @type {any} */ p) => p.role === 'student');
    const teachers = shown.filter((/** @type {any} */ p) => p.role === 'teacher');
    const none = show === 'inactive' ? 'No inactive accounts.' : 'No students yet. Add one to start assigning tasks.';
    listWrap.append(
      h('section', { class: 'card', 'aria-labelledby': 'students-h' },
        h('h2', { id: 'students-h' }, `Students (${students.length})`),
        h('p', { class: 'muted small' }, 'Students see tasks assigned to them and tasks for everyone, can tick them off, give feedback, and fill in their weekly homework.'),
        students.length ? h('ul', { class: 'person-list' }, students.map(row)) : emptyState(none),
      ),
      h('section', { class: 'card', 'aria-labelledby': 'teachers-h' },
        h('h2', { id: 'teachers-h' }, `Teachers (${teachers.length})`),
        h('p', { class: 'muted small' }, 'Teachers can do everything: manage dogs, accounts, the Library, and backups.'),
        teachers.length ? h('ul', { class: 'person-list' }, teachers.map(row)) : emptyState(show === 'inactive' ? 'No inactive teachers.' : 'No teachers.'),
      ),
    );
  }

  const toggle = h('div', { class: 'filter-chips', role: 'group', 'aria-label': 'Show accounts' },
    SHOW.map((o) => h('button', {
      type: 'button', class: 'filter-chip', 'data-show': o.id, 'aria-pressed': show === o.id ? 'true' : 'false',
      onClick: () => {
        show = o.id;
        setQuery({ show: o.id === 'active' ? null : o.id });
        for (const b of toggle.querySelectorAll('button')) b.setAttribute('aria-pressed', b.getAttribute('data-show') === o.id ? 'true' : 'false');
        renderLists();
      },
    }, `${o.label} (${counts[/** @type {'active'|'inactive'|'all'} */ (o.id)]})`)));

  const add = h('button', {
    type: 'button', class: 'btn btn-primary',
    onClick: async () => { if (await addPersonDialog(app)) { await app.reload(); ctx.refresh(); } },
  }, icon('plus'), 'Add a person');

  const demoNote = people.some((/** @type {any} */ p) => p.demo && p.active !== false)
    ? h('div', { class: 'banner banner-info', role: 'note' }, icon('alert'),
        h('p', null, 'Accounts marked "Demo" (Joe Blue and Jessia Blue) are for trying the app. Once your own teacher account works, make them inactive.'))
    : null;

  renderLists();
  return h('section', { class: 'page', dataset: { title: 'Students and teachers' } },
    pageHeader({ title: 'Students and teachers', eyebrow: 'Accounts on this device', actions: add }),
    demoNote,
    h('p', { class: 'field-label' }, 'Show'),
    toggle,
    listWrap,
  );
}
