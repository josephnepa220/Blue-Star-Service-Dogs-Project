// @ts-check
// Sign-in screens: the welcome screen (choose Teacher or Student), Teacher
// Login, Student Login, first-teacher setup, teacher recovery, "Forgot your
// password?" by email, and choosing a password after a one-time PIN.
//
// A teacher gives each person a one-time PIN (numbers). The first sign-in
// with it asks the person to choose their own password; after that the PIN
// stops working and they sign in with the password.
//
// Which login a person uses only decides which account type is checked. The
// role stored on the account decides what they can do, so choosing "Teacher
// Login" never gives anyone teacher access.
import { h } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, showErrors, showPasswordToggle } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { openDialog } from '../dialog.js';
import { restoreBackupFile } from '../importFlow.js';
import { safeNext } from '../router.js';
import { MIN_PASSWORD } from '../../lib/validate.js';
import { installPanel } from '../install.js';

/** Said when a teacher's own account works and the demo accounts go off. */
const DEMO_OFF = 'The demo accounts, Joe Blue and Jessia Blue, are now inactive, because anyone can look up their passwords. A teacher can turn them back on under Students.';

/** @param {string} title @param {any[]} children */
function authPage(title, ...children) {
  return h('section', { class: 'auth-page', dataset: { title } },
    h('div', { class: 'brand' }, icon('brand'), h('strong', null, 'Blue Star')),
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
      h('p', null, 'If you forget your teacher password, this code lets you set a new one. It is shown only now. Keep it somewhere safe, away from this device.'),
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
      // A no-break space keeps "Blue Star" on one line at big text sizes.
      h('h1', null, 'Welcome to Blue Star Service Dogs'),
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
      installPanel(),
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
        if (!pin.value) errors.pin = 'Enter your password, or the PIN your teacher gave you.';
        if (showErrors(form, errors)) return;
        try {
          const { demoTurnedOff } = await app.auth.signIn(role, nameInput.value, pin.value);
          pin.value = '';
          if (app.user.needsPassword) {
            toast(`Welcome, ${app.user.name}. Choose your password to finish signing in.`);
            navigate(`/set-password${query.next ? `?next=${encodeURIComponent(query.next)}` : ''}`, { replace: true });
            return;
          }
          if (demoTurnedOff) toast(`Signed in as ${app.user.name}. ${DEMO_OFF}`, { timeout: 12000 });
          else toast(`Signed in as ${app.user.name}`);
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
      : 'For handlers in the program. Use the sign-in name your teacher gave you.'),
    field({ name: 'username', label: 'Sign-in name', control: nameInput }),
    field({ name: 'pin', label: 'PIN or password', control: pin, hint: 'Your password. The first time, use the PIN your teacher gave you; you will then choose a password.' }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    submit,
    h('div', { class: 'stack', style: { marginTop: '12px', gap: '4px' }, 'data-forgot-help': '' },
      h('p', { class: 'small' }, h('strong', null, 'Forgot your password? '),
        role === 'teacher'
          ? 'Another teacher can reset it on the Students page, or use your recovery code.'
          : 'Ask your teacher to reset it. They give you a one-time PIN to sign in with, then you choose a new password.'),
      app.auth.emailReady()
        ? h('p', { class: 'small' }, h('a', { href: `#/forgot?as=${role}`, 'data-action': 'forgot' }, 'Get a code by email instead'))
        : null,
      role === 'teacher'
        ? h('p', { class: 'small' }, h('a', { href: '#/recover' }, 'Use my teacher recovery code'))
        : null,
    ),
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
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Create teacher account');
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(submit, async () => {
        try {
          const code = await app.auth.setupFirstTeacher({ name: nameInput.value, username: userInput.value, password: pin.value });
          pin.value = '';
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
    field({ name: 'password', label: 'Password', control: pin, hint: `At least ${MIN_PASSWORD} characters. Avoid easy ones like 123456.` }),
    showPasswordToggle(pin),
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
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Set new password');
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(submit, async () => {
        try {
          const next = await ctx.app.auth.recover(userInput.value, codeInput.value, pin.value);
          pin.value = ''; codeInput.value = '';
          await showRecoveryCode(next);
          toast('Password changed. Sign in with your new password.');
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
    field({ name: 'password', label: 'New password', control: pin, hint: `At least ${MIN_PASSWORD} characters.` }),
    showPasswordToggle(pin),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    submit,
  );
  return authPage('Reset teacher password',
    h('a', { class: 'back-link', href: '#/login?as=teacher' }, icon('back'), h('span', null, 'Back to Teacher Login')),
    h('h1', null, 'Reset a teacher password'),
    h('p', null, 'Students who forget their password can ask a teacher to reset it.'),
    form,
  );
}

/** "Forgot your password?": a code by email, then a new password. @param {any} ctx */
export async function forgotView(ctx) {
  const { app, query, navigate } = ctx;
  const role = query.as === 'teacher' ? 'teacher' : 'student';
  const backHref = `#/login?as=${role}`;
  const back = h('a', { class: 'back-link', href: backHref }, icon('back'), h('span', null, `Back to ${role === 'teacher' ? 'Teacher' : 'Student'} Login`));

  if (!app.auth.emailReady()) {
    return authPage('Forgot your password',
      back,
      h('h1', null, 'Forgot your password?'),
      h('div', { class: 'card stack', 'data-state': 'no-email' },
        h('p', null, 'Email is not set up on this device yet, so a code cannot be sent.'),
        h('p', null, role === 'teacher'
          ? 'Use your teacher recovery code, or ask another teacher to reset your password on the Students page.'
          : 'Ask your teacher to reset your password. They give you a one-time PIN; sign in with it, then choose a new password.'),
        role === 'teacher' ? h('a', { class: 'btn btn-secondary', href: '#/recover' }, 'Use my recovery code') : null,
      ),
    );
  }

  const userInput = textInput({ autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 40, autofocus: true, value: typeof query.u === 'string' ? query.u : '' });
  const sendButton = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, icon('message'), h('span', null, 'Email me a code'));
  const codeInput = textInput({ autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: 9, spellcheck: 'false' });
  const pw = pinInput({ autocomplete: 'new-password' });
  const saveButton = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Set new password');
  const sentNote = h('p', { class: 'banner banner-info', role: 'status' });

  const step2 = h('form', {
    class: 'card form', novalidate: true, hidden: true, 'data-step': 'code',
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(saveButton, async () => {
        try {
          await app.auth.finishEmailReset(userInput.value, codeInput.value, pw.value);
          pw.value = ''; codeInput.value = '';
          toast('Password changed. Sign in with your new password.');
          navigate(`/login?as=${role}`, { replace: true });
        } catch (err) {
          if (err && err.errors) showErrors(step2, err.errors);
          else toastError(err);
        }
      });
    },
  },
    sentNote,
    field({ name: 'code', label: 'Code from the email', control: codeInput, hint: 'Six numbers. It works for 15 minutes.' }),
    field({ name: 'password', label: 'New password', control: pw, hint: `At least ${MIN_PASSWORD} characters.` }),
    showPasswordToggle(pw),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    saveButton,
  );

  const step1 = h('form', {
    class: 'card form', novalidate: true, 'data-step': 'name',
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(sendButton, async () => {
        if (!userInput.value.trim()) { showErrors(step1, { username: 'Enter your sign-in name.' }); return; }
        try {
          const sentTo = await app.auth.startEmailReset(userInput.value);
          if (!sentTo) {
            showErrors(step1, { username: role === 'teacher'
              ? 'No email address is saved for that sign-in name. Use your recovery code, or ask another teacher to reset your password.'
              : 'No email address is saved for that sign-in name. Ask your teacher to reset your password.' });
            return;
          }
          showErrors(step1, {});
          sentNote.textContent = `We emailed a code to ${sentTo}. Check your inbox (and spam folder).`;
          userInput.readOnly = true;
          sendButton.hidden = true;
          step2.hidden = false;
          codeInput.focus();
        } catch (err) {
          showErrors(step1, { username: err && err.message ? err.message : String(err) });
        }
      });
    },
  },
    field({ name: 'username', label: 'Sign-in name', control: userInput }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    sendButton,
  );

  return authPage('Forgot your password',
    back,
    h('h1', null, 'Forgot your password?'),
    h('p', null, 'We will email a code to the address saved on your account. Then you choose a new password.'),
    step1,
    step2,
  );
}

/** After a one-time PIN: the person chooses their own password. @param {any} ctx */
export async function setPasswordView(ctx) {
  const { app, query, navigate } = ctx;
  const user = app.user;
  const pw = pinInput({ autocomplete: 'new-password', autofocus: true });
  const email = textInput({ type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: 120, spellcheck: 'false', value: user.email || '' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, icon('check'), h('span', null, 'Save password and continue'));
  const form = h('form', {
    class: 'card form', novalidate: true,
    onSubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      busy(submit, async () => {
        try {
          const saved = await app.repo.setFirstPassword(pw.value, undefined, email.value);
          pw.value = '';
          await app.reload();
          if (saved && saved.demoTurnedOff) toast(`Password saved. Use it next time you sign in. ${DEMO_OFF}`, { timeout: 12000 });
          else toast('Password saved. Use it next time you sign in.');
          navigate(safeNext(query.next, app.user), { replace: true });
        } catch (err) {
          if (err && err.errors) showErrors(form, err.errors);
          else toastError(err);
        }
      });
    },
  },
    h('p', null, `Hi ${user.name}. Choose a password you will remember. You use it to sign in from now on.`),
    field({ name: 'password', label: 'New password', control: pw, hint: `At least ${MIN_PASSWORD} characters. Not your PIN or your sign-in name.` }),
    showPasswordToggle(pw),
    // Only asked for when "Forgot your password?" emails are set up.
    app.auth.emailReady()
      ? field({ name: 'email', label: 'Email address', control: email, optional: true, hint: 'If you forget your password, a code can be sent here. Only you and your teachers can see it.' })
      : null,
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    submit,
    h('button', { type: 'button', class: 'btn btn-secondary btn-block', style: { marginTop: '8px' }, 'data-action': 'sign-out', onClick: () => app.signOut() }, icon('logout'), h('span', null, 'Not you? Sign out')),
  );
  return authPage('Choose your password',
    h('h1', null, 'Choose your password'),
    form,
  );
}
