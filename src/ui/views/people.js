// @ts-check
// Teachers manage accounts here: add students and teachers, reset a PIN, or
// turn an account off. Accounts are never deleted, so their task history and
// feedback keep a name.
import { h } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, chipGroup, showErrors } from '../forms.js';
import { openDialog, confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, emptyState } from '../common.js';
import { MIN_PIN, roleLabel } from '../../lib/validate.js';

const pinBox = () => h('input', { type: 'password', class: 'input', autocomplete: 'new-password', maxlength: 64 });

/** @param {any} app @param {'student'|'teacher'} [presetRole] @returns {Promise<boolean>} */
async function addPersonDialog(app, presetRole = 'student') {
  let role = presetRole;
  const name = textInput({ maxlength: 60, autocomplete: 'off' });
  const username = textInput({ maxlength: 30, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const pin = pinBox();
  const pin2 = pinBox();
  const pinHint = h('span');
  const syncHint = () => { pinHint.textContent = `At least ${role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student} characters. Give it to the person privately.`; };
  syncHint();
  const form = h('div', { class: 'form' },
    chipGroup({
      name: 'role', legend: 'Account type', value: role,
      options: [{ value: 'student', label: 'Student' }, { value: 'teacher', label: 'Teacher' }],
      onChange: (v) => { role = /** @type {any} */ (v); syncHint(); },
    }),
    field({ name: 'name', label: 'Name', control: name }),
    field({ name: 'username', label: 'Sign-in name', control: username, hint: 'Lowercase letters and numbers, for example tjones.' }),
    field({ name: 'pin', label: 'Starting PIN', control: pin }),
    h('p', { class: 'field-hint' }, pinHint),
    field({ name: 'pinConfirm', label: 'Type the PIN again', control: pin2 }),
  );
  const res = await openDialog({
    title: 'Add a person',
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Add account', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        const p = await app.repo.createPerson({ role, name: name.value, username: username.value, pin: pin.value, pinConfirm: pin2.value });
        toast(`${roleLabel(p.role)} account added for ${p.name}`);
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
async function resetPinDialog(app, person) {
  const pin = pinBox();
  const pin2 = pinBox();
  const form = h('div', { class: 'form' },
    h('p', null, `Set a new PIN for ${person.name}. Their old PIN stops working.`),
    field({ name: 'pin', label: 'New PIN', control: pin, hint: `At least ${person.role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student} characters.` }),
    field({ name: 'pinConfirm', label: 'Type it again', control: pin2 }),
  );
  await openDialog({
    title: `Reset ${person.name}'s PIN`,
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Set PIN', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        await app.repo.resetPin(person.id, pin.value, pin2.value);
        toast(`New PIN set for ${person.name}`);
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  });
}

/** @param {any} ctx */
export async function peopleView(ctx) {
  const { app } = ctx;
  const people = await app.repo.listPeople();
  const students = people.filter((/** @type {any} */ p) => p.role === 'student');
  const teachers = people.filter((/** @type {any} */ p) => p.role === 'teacher');

  /** @param {any} p */
  const row = (p) => h('li', { class: ['person-row', p.active === false && 'is-inactive'], 'data-person': p.username },
    h('span', { class: 'person-main' },
      h('span', { class: 'person-avatar', 'aria-hidden': 'true' }, icon(p.role === 'teacher' ? 'starFilled' : 'user')),
      h('span', null,
        h('strong', null, p.name), p.id === app.user.id ? h('span', { class: 'muted' }, ' (you)') : null,
        h('span', { class: 'muted small person-sub' }, `Sign-in name: ${p.username}`),
        p.active === false ? h('span', { class: 'badge' }, 'Turned off') : null,
      ),
    ),
    h('span', { class: 'button-row' },
      h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: async () => { await resetPinDialog(app, p); } }, icon('lock'), 'Reset PIN'),
      p.id !== app.user.id
        ? h('button', {
            type: 'button', class: 'btn btn-secondary btn-small',
            onClick: async () => {
              const turningOff = p.active !== false;
              if (turningOff) {
                const ok = await confirmDialog({
                  title: `Turn off ${p.name}'s account?`,
                  message: `${p.name} will not be able to sign in. Their tasks, feedback, and homework stay saved, and you can turn the account back on later.`,
                  confirmLabel: 'Turn off', danger: true,
                });
                if (!ok) return;
              }
              try {
                await app.repo.updatePerson(p.id, { active: !turningOff });
                await app.reload();
                toast(turningOff ? `${p.name} can no longer sign in` : `${p.name} can sign in again`, { type: 'info' });
                ctx.refresh();
              } catch (err) { toastError(err); }
            },
          }, p.active === false ? 'Turn on' : 'Turn off')
        : null,
    ),
  );

  const add = h('button', {
    type: 'button', class: 'btn btn-primary',
    onClick: async () => { if (await addPersonDialog(app)) { await app.reload(); ctx.refresh(); } },
  }, icon('plus'), 'Add a person');

  return h('section', { class: 'page', dataset: { title: 'Students and teachers' } },
    pageHeader({ title: 'Students and teachers', eyebrow: 'Accounts on this device', actions: add }),
    h('div', { class: 'grid-2' },
      h('section', { class: 'card', 'aria-labelledby': 'students-h' },
        h('h2', { id: 'students-h' }, `Students (${students.filter((/** @type {any} */ p) => p.active !== false).length})`),
        h('p', { class: 'muted small' }, 'Students see tasks assigned to them and tasks for everyone, can tick them off, give feedback, and fill in their weekly homework.'),
        students.length ? h('ul', { class: 'person-list' }, students.map(row)) : emptyState('No students yet. Add one to start assigning tasks.'),
      ),
      h('section', { class: 'card', 'aria-labelledby': 'teachers-h' },
        h('h2', { id: 'teachers-h' }, `Teachers (${teachers.filter((/** @type {any} */ p) => p.active !== false).length})`),
        h('p', { class: 'muted small' }, 'Teachers can do everything: manage dogs, accounts, the Library, and backups.'),
        h('ul', { class: 'person-list' }, teachers.map(row)),
      ),
    ),
  );
}
