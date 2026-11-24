// @ts-check
// Sign-in screens: the welcome screen (choose Teacher or Student), Teacher
// Login, Student Login, first-teacher setup, and teacher PIN recovery.
//
// Which login a person uses only decides which account type is checked. The
// role stored on the account decides what they can do, so choosing "Teacher
// Login" never gives anyone teacher access.
import { h } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { openDialog } from '../dialog.js';
import { restoreBackupFile } from '../importFlow.js';
import { safeNext } from '../router.js';
import { MIN_PIN } from '../../lib/validate.js';

/** @param {string} title @param {any[]} children */
function authPage(title, ...children) {
  return h('section', { class: 'auth-page', dataset: { title } },
    h('div', { class: 'brand' }, icon('starFilled'), h('strong', null, 'Service Dog Companion')),
    ...children,
  );
}

/** A password-style input that works for number PINs and passwords. @param {Record<string, any>} [attrs] */
const pinInput = (attrs = {}) => h('input', { type: 'password', class: 'input', autocomplete: 'current-password', maxlength: 64, spellcheck: 'false', ...attrs });

/**
 * Runs a submit handler once at a time and shows the button as busy.
 * @param {HTMLButtonElement} button @param {() => Promise<void>} fn
 */
async function busy(button, fn) {
  if (button.getAttribute('aria-busy') === 'true') return;
  button.setAttribute('aria-busy', 'true');
  button.disabled = true;
  try { await fn(); } finally {
    button.removeAttribute('aria-busy');
    button.disabled = false;
  }
}

/** Shows a new recovery code and waits until the teacher confirms they saved it. @param {string} code */
export async function showRecoveryCode(code) {
  const box = h('input', { type: 'checkbox', name: 'saved' });
  const err = h('p', { class: 'field-error', role: 'alert' });
  await openDialog({
    title: 'Write down your recovery code',
    className: 'recovery-dialog',
    // The code is shown once, so a stray tap or Escape must not close it.
    dismissible: false,
    body: h('div', null,
      h('p', null, 'If you forget your teacher PIN, this code lets you set a new one. It is shown only now. Keep it somewhere safe, away from this device.'),
      h('p', { class: 'recovery-code', 'data-recovery-code': code }, code),
      h('label', { class: 'checkbox' }, box, h('span', null, 'I wrote the code down or saved it somewhere safe.')),
      err,
    ),
    actions: [{ label: 'Done', value: true, variant: 'primary', submit: true }],
    onAction: () => {
      if (!box.checked) { err.textContent = 'Tick the box once the code is saved.'; box.focus(); return false; }
      return true;
    },
  });
}

/** @param {any} ctx */
export async function loginView(ctx) {
  const { app, query, navigate } = ctx;
  if (app.userCount === 0) {
    navigate('/setup', { replace: true });
    return h('div');
  }
  const expiredBanner = query.expired
    ? h('div', { class: 'banner banner-info', role: 'status' }, icon('clock'), h('p', null, 'You were signed out after 30 minutes without use, or after 12 hours signed in. Sign in again to continue.'))
    : null;
  // The signed-out note and the page that was opened carry over to the login.
  const carry = new URLSearchParams();
  if (query.expired) carry.set('expired', '1');
  if (query.next) carry.set('next', query.next);
  const keep = carry.toString() ? `&${carry}` : '';

  // First screen: welcome, then one button for each kind of login.
  if (query.as !== 'teacher' && query.as !== 'student') {
    return authPage('Sign in',
      h('h1', null, 'Welcome to Blue Star Service Dogs'),
      h('p', { class: 'muted' }, 'Choose how you are signing in.'),
      expiredBanner,
      h('div', { class: 'role-choice' },
        h('a', { class: 'role-choice-btn', href: `#/login?as=teacher${keep}`, 'data-login': 'teacher' },
          icon('starFilled'),
          h('span', null, h('strong', null, 'Teacher'), h('span', { class: 'muted small' }, 'Trainers and staff')),
          icon('next')),
        h('a', { class: 'role-choice-btn', href: `#/login?as=student${keep}`, 'data-login': 'student' },
          icon('user'),
          h('span', null, h('strong', null, 'Student'), h('span', { class: 'muted small' }, 'Handlers in the program')),
          icon('next')),
      ),
      h('p', { class: 'muted small', style: { marginTop: '16px' } },
        'Accounts and everything you enter stay on this device. Sign out when you finish on a shared tablet.'),
    );
  }

  const role = query.as;
  const label = role === 'teacher' ? 'Teacher Login' : 'Student Login';

  const nameInput = textInput({ autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 30, autofocus: true });
  const pin = pinInput();
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, icon('lock'), h('span', null, `Sign in as ${role === 'teacher' ? 'a teacher' : 'a student'}`));
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    'aria-labelledby': 'login-title',
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(submit, async () => {
        /** @type {Record<string,string>} */
        const errors = {};
        if (!nameInput.value.trim()) errors.username = 'Enter your sign-in name.';
        if (!pin.value) errors.pin = 'Enter your PIN or password.';
        if (showErrors(form, errors)) return;
        try {
          await app.auth.signIn(role, nameInput.value, pin.value);
          pin.value = '';
          toast(`Signed in as ${app.user.name}`);
          navigate(safeNext(query.next, app.user), { replace: true });
        } catch (err) {
          pin.value = '';
          if (err && err.name === 'AuthError') showErrors(form, { pin: err.message });
          else toastError(err);
        }
      });
    },
  },
    h('p', { class: 'muted' }, role === 'teacher'
      ? 'For trainers and staff. Teachers set up students, assign tasks, and review homework.'
      : 'For handlers in the program. Use the sign-in name and PIN your teacher gave you.'),
    field({ name: 'username', label: 'Sign-in name', control: nameInput }),
    field({ name: 'pin', label: 'PIN or password', control: pin }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    submit,
    role === 'teacher'
      ? h('p', { class: 'small', style: { marginTop: '12px' } }, h('a', { href: '#/recover' }, 'Forgot your PIN? Use your recovery code'))
      : h('p', { class: 'muted small', style: { marginTop: '12px' } }, 'Forgot your PIN? Ask your teacher to reset it.'),
  );

  return authPage(label,
    h('a', { class: 'back-link', href: `#/login${keep ? `?${keep.slice(1)}` : ''}`, 'data-action': 'choose-login' }, icon('back'), h('span', null, 'Choose Teacher or Student')),
    h('h1', { id: 'login-title' }, label),
    expiredBanner,
    form,
    h('p', { class: 'muted small', style: { marginTop: '16px' } },
      'Accounts and everything you enter stay on this device. Sign out when you finish on a shared tablet.'),
  );
}

/** First run on a device with no accounts: create the first teacher. @param {any} ctx */
export async function setupView(ctx) {
  const { app, navigate } = ctx;
  if (app.userCount > 0) {
    navigate('/login', { replace: true });
    return h('div');
  }
  const nameInput = textInput({ autocomplete: 'name', maxlength: 60, autofocus: true });
  const userInput = textInput({ autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 30 });
  const pin = pinInput({ autocomplete: 'new-password' });
  const pin2 = pinInput({ autocomplete: 'new-password' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Create teacher account');
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(submit, async () => {
        try {
          const code = await app.auth.setupFirstTeacher({ name: nameInput.value, username: userInput.value, pin: pin.value, pinConfirm: pin2.value });
          pin.value = ''; pin2.value = '';
          await app.reload();
          await showRecoveryCode(code);
          toast('Teacher account created');
          navigate(app.dog ? '/' : '/welcome', { replace: true });
        } catch (err) {
          if (err && err.errors) showErrors(form, err.errors);
          else toastError(err);
        }
      });
    },
  },
    h('h2', null, 'Create the first teacher account'),
    h('p', { class: 'muted' }, 'This account can add students and other teachers, assign tasks, and manage the Library. Everything already saved in the app stays as it is.'),
    field({ name: 'name', label: 'Your name', control: nameInput }),
    field({ name: 'username', label: 'Sign-in name', control: userInput, hint: 'Lowercase letters and numbers, for example jsmith.' }),
    field({ name: 'pin', label: 'PIN or password', control: pin, hint: `At least ${MIN_PIN.teacher} characters. Avoid easy ones like 123456.` }),
    field({ name: 'pinConfirm', label: 'Type it again', control: pin2 }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    submit,
  );

  const restoreInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'setup-backup-file' });
  restoreInput.addEventListener('change', async () => {
    const f = restoreInput.files && restoreInput.files[0];
    restoreInput.value = '';
    if (f) await restoreBackupFile(app, f, navigate);
  });

  return authPage('Set up',
    h('h1', null, 'Welcome to Blue Star'),
    h('p', null, 'Set up this device with a teacher account. Students sign in with their own accounts, which the teacher creates.'),
    form,
    h('div', { class: 'divider' }, 'or'),
    restoreInput,
    h('label', { class: 'btn btn-secondary btn-block file-label', for: 'setup-backup-file' }, icon('upload'), h('span', null, 'Restore from a backup file')),
    h('p', { class: 'muted small', style: { marginTop: '16px' } }, 'A backup made on another device brings its accounts with it.'),
  );
}

/** Teacher PIN reset with a recovery code. @param {any} ctx */
export async function recoverView(ctx) {
  const { navigate } = ctx;
  const userInput = textInput({ autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 30, autofocus: true });
  const codeInput = textInput({ autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 24 });
  const pin = pinInput({ autocomplete: 'new-password' });
  const pin2 = pinInput({ autocomplete: 'new-password' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Set new PIN');
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(submit, async () => {
        try {
          const next = await ctx.app.auth.recover(userInput.value, codeInput.value, pin.value, pin2.value);
          pin.value = ''; pin2.value = ''; codeInput.value = '';
          await showRecoveryCode(next);
          toast('PIN changed. Sign in with your new PIN.');
          navigate('/login?as=teacher', { replace: true });
        } catch (err) {
          if (err && err.errors) showErrors(form, err.errors);
          else if (err && err.name === 'AuthError') showErrors(form, { code: err.message });
          else toastError(err);
        }
      });
    },
  },
    field({ name: 'username', label: 'Sign-in name', control: userInput }),
    field({ name: 'code', label: 'Recovery code', control: codeInput, hint: 'The code shown when the teacher account was made, like ABCD-EFGH-JKLM-NPQR.' }),
    field({ name: 'pin', label: 'New PIN or password', control: pin, hint: `At least ${MIN_PIN.teacher} characters.` }),
    field({ name: 'pinConfirm', label: 'Type it again', control: pin2 }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    submit,
  );
  return authPage('Reset teacher PIN',
    h('a', { class: 'back-link', href: '#/login?as=teacher' }, icon('back'), h('span', null, 'Back to Teacher Login')),
    h('h1', null, 'Reset a teacher PIN'),
    h('p', null, 'Students who forget their PIN can ask a teacher to set a new one.'),
    form,
  );
}
