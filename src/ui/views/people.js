// @ts-check
// Teachers manage accounts here: add students and teachers with a one-time
// PIN, reset someone's password, choose the dogs each person works with, or
// turn an account off. Accounts are never deleted, so their task history and
// feedback keep a name. Active/Inactive switches which accounts are listed.
import { h } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, chipGroup, showErrors } from '../forms.js';
import { openDialog, confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, emptyState, avatar } from '../common.js';
import { MIN_PIN, MAX_PIN, roleLabel, pinProblem } from '../../lib/validate.js';

/** A random 6-digit one-time PIN that passes the PIN rules for any role. */
export function randomPin() {
  const n = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(n);
    const pin = String(n[0] % 1000000).padStart(6, '0');
    if (!pinProblem(pin, 'teacher')) return pin;
  }
}

/**
 * The one-time PIN box, already filled with a random PIN the teacher can read
 * out. It is shown, not hidden, so there is no "type it again" box.
 */
function pinBox() {
  const input = h('input', { type: 'text', class: 'input', autocomplete: 'off', inputmode: 'numeric', maxlength: MAX_PIN, spellcheck: 'false', value: randomPin() });
  const again = h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-action': 'new-pin', onClick: () => { input.value = randomPin(); input.focus(); } }, 'Make a different PIN');
  return { input, again };
}

/** "Numbers only, at least 4 digits." for a role. @param {string} role */
export const pinHint = (role) => `Already filled in for you, or type your own: numbers only, ${role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student} to ${MAX_PIN} digits. It works once: the person signs in with it and then chooses their own password.`;

/** After saving: the sign-in name and PIN to give the person. @param {any} person @param {string} pin */
async function pinHandout(person, pin) {
  await openDialog({
    title: `Give this to ${person.name}`,
    className: 'pin-handout',
    body: h('div', null,
      h('p', null, 'Sign-in name: ', h('strong', { 'data-handout-username': '' }, person.username)),
      h('p', null, 'One-time PIN:'),
      h('p', { class: 'recovery-code', 'data-one-time-pin': pin }, pin),
      h('p', { class: 'muted small' }, `${person.name} picks ${person.role === 'teacher' ? 'Teacher' : 'Student'} on the sign-in screen, signs in with this PIN once, then chooses their own password. The PIN stops working after that.`)),
    actions: [{ label: 'Done', value: true, variant: 'primary', submit: true }],
  });
}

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
    field({ name: 'name', label: 'Name', control: name, hint: 'Their real name, for example Jane Smith. The app shows this name.' }),
    dogs.el,
    field({ name: 'username', label: 'Sign-in name', control: username, hint: 'For example tjones. Spaces are ignored, so "Joe Blue" signs in as joeblue.' }),
    field({ name: 'pin', label: 'One-time PIN', control: pin.input }),
    h('p', { class: 'field-hint' }, hint),
    pin.again,
    field({ name: 'email', label: 'Email address', control: email, optional: true, hint: 'For "Forgot your password?" codes. The person can add or change it later.' }),
  );
  /** @type {{person:any, pin:string}} */
  const added = { person: null, pin: '' };
  const res = await openDialog({
    title: 'Add a person',
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Add account', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        const p = await app.repo.createPerson({ role, name: name.value, username: username.value, pin: pin.input.value, email: email.value });
        const dogIds = dogs.value();
        if (dogIds.length) await app.repo.updatePerson(p.id, { dogIds });
        toast(`${roleLabel(p.role)} account added for ${p.name}. Sign-in name: ${p.username}`);
        added.person = p;
        added.pin = pin.input.value.trim();
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  });
  if (added.person) await pinHandout(added.person, added.pin);
  return res === true;
}

/**
 * Resets someone's password: their password stops working and they get a
 * one-time PIN (made by the app), which the teacher hands over.
 * @param {any} app @param {any} person
 */
export async function resetPinDialog(app, person) {
  const pin = pinBox();
  const form = h('div', { class: 'form' },
    h('p', null, `${person.name}'s current password stops working. They sign in once with this one-time PIN, then choose a new password.`),
    field({ name: 'pin', label: 'One-time PIN', control: pin.input, hint: pinHint(person.role) }),
    pin.again,
  );
  /** @type {string|null} */
  let saved = null;
  await openDialog({
    title: `Reset ${person.name}'s password`,
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Reset password', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        await app.repo.resetPin(person.id, pin.input.value);
        saved = pin.input.value.trim();
        toast(`Password reset for ${person.name}`);
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  });
  if (saved) await pinHandout(person, saved);
  return !!saved;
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
        h('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-action': 'reset-password', onClick: async () => { if (await resetPinDialog(app, p)) ctx.refresh(); } }, icon('lock'), 'Reset password'),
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
        h('p', null, 'Accounts marked "Demo" (Joe Blue and Jessia Blue) are for trying the app, and anyone can look up their passwords. They turn off by themselves once your own teacher account signs in with its password.'))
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
