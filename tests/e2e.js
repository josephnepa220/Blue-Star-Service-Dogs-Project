// End-to-end tests. They load the real app in an iframe with its own temporary
// database, sign in as made-up teacher and student accounts, click and type
// like a person would, reload to check persistence, and inspect layout and
// accessibility at several screen widths.
import { describe, test, assert, run } from './runner.js';
import { today, addDays } from '../src/lib/dates.js';

const frame = /** @type {HTMLIFrameElement} */ (document.getElementById('app-frame'));
const RUN = Date.now();
const DB = `sdc-e2e-${RUN}`;
const DB2 = `sdc-e2e-restore-${RUN}`;
const DB3 = `sdc-e2e-demo-${RUN}`;
const T = today();
let loads = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const doc = () => /** @type {Document} */ (frame.contentDocument);
const win = () => /** @type {any} */ (frame.contentWindow);
const main = () => /** @type {HTMLElement} */ (doc().getElementById('main'));
const $ = (sel, root = doc()) => root.querySelector(sel);
const $$ = (sel, root = doc()) => [...root.querySelectorAll(sel)];
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const h1 = () => text($('main h1'));
const renders = () => Number(doc()?.getElementById('main')?.dataset.renders || 0);
const app = () => win().__sdcApp;

async function waitFor(fn, { timeout = 6000, message = 'condition' } = {}) {
  const end = performance.now() + timeout;
  let last;
  while (performance.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) { last = e; }
    await sleep(25);
  }
  throw new Error(`Timed out waiting for ${message}${last ? ` (${last.message})` : ''}`);
}

async function loadApp(hash = '', db = DB, extra = '') {
  await new Promise((resolve) => {
    frame.onload = resolve;
    frame.src = `../index.html?db=${db}&load=${++loads}${extra}${hash ? `#${hash}` : ''}`;
  });
  await waitFor(() => renders() > 0 && app(), { message: 'app to render' });
}

/** Performs an action and waits for the next screen render (optionally at a path). */
async function rendered(action, path) {
  const before = renders();
  await action();
  await waitFor(() => renders() > before && (!path || main().dataset.path === path), { message: `render${path ? ` of ${path}` : ''} (now at ${main()?.dataset.path})` });
  await sleep(10);
}

const go = (hash) => rendered(() => {
  // Setting the same hash fires no event, so ask the router to draw again.
  if (win().location.hash === `#${hash}`) win().dispatchEvent(new (win().HashChangeEvent)('hashchange'));
  else win().location.hash = `#${hash}`;
}, hash.split('?')[0]);

function byText(sel, needle, root = doc()) {
  const el = $$(sel, root).find((e) => text(e).includes(needle));
  if (!el) throw new Error(`No ${sel} containing "${needle}"`);
  return el;
}

/** Finds a form control by the start of its label text. */
function control(labelStart, root = doc()) {
  const label = $$('label', root).find((l) => text(l).startsWith(labelStart));
  if (!label) throw new Error(`No label starting with "${labelStart}"`);
  const id = label.getAttribute('for');
  const el = id ? doc().getElementById(id) : label.querySelector('input,select,textarea');
  if (!el) throw new Error(`Label "${labelStart}" has no control`);
  return el;
}

function setValue(el, value) {
  el.value = value;
  el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
  el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
}

/** Sets a time picker (hour, minutes, AM/PM) found through its label. */
function setTime(el, value) {
  const picker = el.closest('.time-picker');
  if (!picker) throw new Error('Not a time picker');
  picker.value = value;
  el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
}

function setChecked(el, on) {
  if (el.checked !== on) el.click();
}

function pickRadio(name, value, root = doc()) {
  const r = $(`input[type=radio][name="${name}"][value="${value}"]`, root);
  if (!r) throw new Error(`No radio ${name}=${value}`);
  r.click();
  return r;
}

const openDialog = () => waitFor(() => $('dialog[open]'), { message: 'dialog to open' });
const dialogClosed = () => waitFor(() => !$('dialog[open]'), { message: 'dialog to close' });
const toastText = () => text(doc().getElementById('toasts')) + ' ' + text(doc().getElementById('toast-alerts'));

function setFiles(input, files) {
  const dt = new (win().DataTransfer)();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new (win().Event)('change', { bubbles: true }));
}

/**
 * A short real video for playback tests: recorded from a canvas where the
 * browser can (MediaRecorder), otherwise a small sample file in
 * tests/fixtures (WebM, or MP4 for browsers without WebM).
 * @returns {Promise<{blob: Blob, name: string}>}
 */
async function makeTestVideo() {
  if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.('video/webm')) {
    return { blob: await makeWebm(), name: 'sit-demo.webm' };
  }
  const probe = document.createElement('video');
  const name = probe.canPlayType('video/webm') ? 'sit-demo.webm' : 'sit-demo.mp4';
  const res = await fetch(`fixtures/${name}`);
  if (!res.ok) throw new Error(`Sample video ${name} could not be loaded (${res.status})`);
  return { blob: await res.blob(), name };
}

/** Records a short real WebM video from a canvas so playback can be tested offline. */
async function makeWebm(ms = 1500) {
  if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder is not available in this browser, so a test video cannot be generated');
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 120;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(25);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  let i = 0;
  const timer = setInterval(() => {
    ctx.fillStyle = `hsl(${(i += 15) % 360} 70% 50%)`;
    ctx.fillRect(0, 0, 160, 120);
  }, 40);
  rec.start(100);
  await sleep(ms);
  const stopped = new Promise((r) => { rec.onstop = r; });
  rec.stop();
  await stopped;
  clearInterval(timer);
  return new Blob(chunks, { type: 'video/webm' });
}

/** WCAG contrast ratio of two CSS rgb() colors. */
function contrast(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function accessibleName(el) {
  const d = doc();
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(/\s+/).map((id) => text(d.getElementById(id))).join(' ').trim();
  if (el.id) {
    const l = d.querySelector(`label[for="${el.id}"]`);
    if (l && text(l)) return text(l);
  }
  const wrap = el.closest('label');
  if (wrap && text(wrap)) return text(wrap);
  if (el.title) return el.title;
  return text(el);
}

/** Basic automated accessibility checks for the current screen. */
function audit({ checkTargets = true } = {}) {
  const problems = [];
  const visible = (el) => !el.closest('[hidden]') && el.getClientRects().length > 0;
  for (const el of $$('main a[href], main button, main input:not([type=hidden]), main select, main textarea, nav a')) {
    if (!visible(el) && !(el.matches('input') && el.classList.contains('sr-only'))) continue;
    if (!accessibleName(el)) problems.push(`unlabeled <${el.tagName.toLowerCase()}> ${el.outerHTML.slice(0, 90)}`);
  }
  const h1s = $$('main h1');
  if (h1s.length !== 1) problems.push(`expected one h1, found ${h1s.length}`);
  for (const img of $$('main img')) if (!img.hasAttribute('alt')) problems.push('image without alt text');
  const ids = $$('[id]').map((e) => e.id);
  const dups = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (dups.length) problems.push(`duplicate ids: ${dups.join(', ')}`);
  if (checkTargets) {
    for (const el of $$('main button, main .btn, main .filter-chip, main .chip span, nav a, main li > a[href]')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) problems.push(`touch target ${Math.round(r.width)}x${Math.round(r.height)} px: "${text(el).slice(0, 30)}"`);
    }
  }
  return problems;
}

// Made-up people for these tests. Never use real student names or PINs here.
const TEACHER = { role: 'teacher', name: 'Test Teacher', username: 'tteacher', pin: 'maple-cedar-91' };
const ALPHA = { role: 'student', name: 'Student Alpha', username: 'salpha', pin: '4826' };
const BRAVO = { role: 'student', name: 'Student Bravo', username: 'sbravo', pin: '7351' };

const state = { feedId: '', breakfastId: '', practiceId: '', practiceDate: '', bravoTaskId: '', sectionId: '', exported: null, ids: {} };
const navLabels = () => $$('#nav a').filter((a) => a.getClientRects().length).map((a) => text(a));
const whoAmI = () => app().user && { role: app().user.role, name: app().user.name };
const findTask = async (title) => (await app().db.getAll('careTasks')).find((t) => t.title === title);

/** Opens Student Login or Teacher Login (a no-op when it is already showing). */
async function openLogin(as) {
  if (win().location.hash !== `#/login?as=${as}`) await go(`/login?as=${as}`);
}

/** Signs in through the Student Login or Teacher Login screen. */
async function signIn(person, { as = person.role, expectPath = '/' } = {}) {
  await openLogin(as);
  setValue(control('Sign-in name'), person.username);
  setValue(control('PIN or password'), person.password || person.pin);
  await rendered(() => $('main form').requestSubmit());
  if (main().dataset.path === '/set-password') await choosePassword(person, expectPath);
  else if (main().dataset.path !== expectPath) await waitFor(() => main().dataset.path === expectPath, { message: `render of ${expectPath} (now at ${main().dataset.path})` });
}

/** After a one-time PIN: choose a password, which the person uses from then on. */
async function choosePassword(person, expectPath = '/') {
  assert.equal(h1(), 'Choose your password');
  const password = `${person.username}-trail-${person.pin}`;
  setValue(control('New password'), password);
  setValue(control('Type it again'), password);
  await rendered(() => $('main form').requestSubmit(), expectPath);
  person.password = password;
}

async function signOut() {
  await rendered(() => $('#who [data-action="sign-out"]').click(), '/login');
  assert.equal(app().user, null, 'nobody is signed in');
}

/** Tries a sign-in that should fail, and returns the message shown. */
async function failedSignIn(as, username, pin) {
  await openLogin(as);
  const err = $('[data-error-for="pin"]');
  if (err) err.textContent = '';
  setValue(control('Sign-in name'), username);
  setValue(control('PIN or password'), pin);
  $('main form').requestSubmit();
  const msg = await waitFor(() => text($('[data-error-for="pin"]')), { message: 'sign-in error' });
  assert.equal(main().dataset.path, '/login', 'still on the sign-in screen');
  assert.equal(app().user, null, 'nobody is signed in');
  assert.equal(control('PIN or password').value, '', 'the PIN is cleared after a failed try');
  return msg;
}

async function addPerson(person, { doubleTap = false, enter = false } = {}) {
  byText('main button', 'Add a person').click();
  const dlg = await openDialog();
  pickRadio('role', person.role, dlg);
  setValue(control('Name', dlg), person.name);
  setValue(control('Sign-in name', dlg), person.username);
  setValue(control('One-time PIN', dlg), person.pin);
  setValue(control('Type the PIN again', dlg), person.pin);
  const add = byText('button', 'Add account', dlg);
  const pressEnter = () => control('Type the PIN again', dlg).dispatchEvent(new (win().KeyboardEvent)('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await rendered(() => { if (enter) pressEnter(); else add.click(); if (doubleTap) add.click(); }, '/people');
  await dialogClosed();
  assert.ok($(`[data-person="${person.username}"]`), `${person.name} is listed`);
}

// ---------------------------------------------------------------------------

describe('first run and sign-in', () => {
  test('a new device asks for a teacher account and shows a recovery code once', async () => {
    await loadApp();
    assert.equal(main().dataset.path, '/setup');
    assert.equal(h1(), 'Welcome to Blue Star');
    assert.deepEqual(audit(), []);
    assert.equal(navLabels().length, 0, 'no app navigation before sign-in');
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="name"]')), { message: 'name error' });
    setValue(control('Your name'), TEACHER.name);
    setValue(control('Sign-in name'), TEACHER.username);
    setValue(control('Password'), '123456');
    setValue(control('Type it again'), '123456');
    $('main form').requestSubmit();
    await waitFor(() => /too easy/.test(text($('[data-error-for="password"]'))), { message: 'easy password refused' });
    assert.equal(await app().auth.countUsers(), 0, 'nothing saved');

    setValue(control('Password'), TEACHER.pin);
    setValue(control('Type it again'), TEACHER.pin);
    $('main form').requestSubmit();
    const dlg = await openDialog();
    const code = $('[data-recovery-code]', dlg).dataset.recoveryCode;
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    byText('button', 'Done', dlg).click();
    await waitFor(() => text($('.field-error', dlg)).includes('Tick the box'), { message: 'must confirm the code is saved' });
    dlg.dispatchEvent(new (win().Event)('cancel', { cancelable: true }));
    dlg.click(); // a tap on the backdrop
    await sleep(50);
    assert.ok(dlg.open && dlg.isConnected, 'Escape or a tap outside does not close the one-time code');
    setChecked($('input[name="saved"]', dlg), true);
    await rendered(() => byText('button', 'Done', dlg).click(), '/welcome');
    assert.deepEqual(whoAmI(), { role: 'teacher', name: TEACHER.name });
    const users = await app().db.getAll('users');
    assert.equal(users.length, 1);
    assert.ok(users[0].passwordHash && users[0].passwordHash !== TEACHER.pin && !JSON.stringify(users[0]).includes(TEACHER.pin), 'the password is stored only as a hash');
    assert.ok(!JSON.stringify(users[0]).includes(code), 'the recovery code is stored only as a hash');
    state.ids.teacher = users[0].id;
  });

  test('welcome screen validates the dog name', async () => {
    assert.equal(h1(), "Let's start with the dog");
    assert.deepEqual(audit(), []);
    assert.ok(text($('input[name="starter"]').closest('label')).includes('hand-fed meals, walks, training practice, and daily brushing'),
      'the starter routine is described the way it is set up');
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="name"]')) === "Enter your dog's name.", { message: 'name error' });
    assert.equal(doc().activeElement, control("Your dog's name"), 'focus moves to the field with the problem');
    assert.equal((await app().repo.listDogs()).length, 0, 'nothing saved');
  });

  test('adding a dog shows helpful empty states, and the Care tab is gone', async () => {
    setValue(control("Your dog's name"), 'Rex');
    setChecked($('input[name="starter"]'), false);
    await rendered(() => $('main form').requestSubmit(), '/');
    assert.equal(h1(), "Rex's day");
    assert.ok(text(main()).includes('Nothing is scheduled for today.'));
    assert.deepEqual(navLabels(), ['Home', 'Calendar', 'Library', 'Progress', 'Students', 'Settings']);
    assert.ok(text($('#who')).includes('Teacher') && text($('#who')).includes(TEACHER.name), 'header shows who is signed in');
    await go('/calendar?view=day');
    assert.ok(text(main()).includes('Nothing is scheduled for today.'));
    await rendered(() => { win().location.hash = '#/tracker'; }, '/calendar');
    assert.ok(win().location.hash.includes('view=day'), 'old Care links open the day view');
  });

  test('teachers add students, and each login checks the account type', async () => {
    await go('/people');
    assert.equal(h1(), 'Students and teachers');
    await addPerson(ALPHA, { enter: true });
    await addPerson(BRAVO, { doubleTap: true });
    const users = await app().db.getAll('users');
    assert.deepEqual(users.map((u) => u.username).sort(), [ALPHA.username, BRAVO.username, TEACHER.username], 'a double tap adds one account');
    state.ids.alpha = users.find((u) => u.username === ALPHA.username).id;
    state.ids.bravo = users.find((u) => u.username === BRAVO.username).id;
    await signOut();
    assert.equal(h1(), 'Welcome to Blue Star Service Dogs', 'the first screen welcomes, then asks Teacher or Student');
    assert.deepEqual($$('main [data-login]').map((a) => a.dataset.login), ['teacher', 'student']);
    assert.ok(!$('main form'), 'no sign-in form until a button is chosen');
    await rendered(() => $('main [data-login="teacher"]').click(), '/login');
    assert.equal(h1(), 'Teacher Login');
    assert.ok(control('Sign-in name') && control('PIN or password'));
    await rendered(() => $('[data-action="choose-login"]').click(), '/login');
    await rendered(() => $('main [data-login="student"]').click(), '/login');
    assert.equal(h1(), 'Student Login');

    const roleMismatch = await failedSignIn('teacher', ALPHA.username, ALPHA.pin);
    assert.match(roleMismatch, /don't match a teacher account/);
    const unknown = await failedSignIn('teacher', 'nobody-here', 'whatever-123');
    assert.equal(unknown, roleMismatch, 'an unknown name and the wrong account type get the same message');
    const wrongPin = await failedSignIn('student', ALPHA.username, '0000');
    assert.match(wrongPin, /don't match a student account/);

    await signIn(ALPHA);
    assert.deepEqual(whoAmI(), { role: 'student', name: ALPHA.name });
    assert.deepEqual(navLabels(), ['Home', 'Calendar', 'Library', 'Progress', 'Settings'], 'no Students page for students');
    await go('/people');
    assert.equal(h1(), 'This page is for teachers');
    await go('/training/new');
    assert.equal(h1(), 'This page is for teachers');
    await go('/library/standard-tasks/new');
    assert.equal(h1(), 'This page is for teachers');
    await signOut();
    await signIn(TEACHER);
    assert.equal(whoAmI().role, 'teacher');
  });
});

describe('calendar tasks', () => {
  test('clicking a date opens a menu, and Add task starts on that date', async () => {
    const d = addDays(T, 2);
    state.practiceDate = d;
    await go(`/calendar?view=month&date=${d}`);
    assert.equal(navLabels().includes('Care'), false);
    const cell = $(`a.day-cell[data-date="${d}"]`);
    cell.click();
    const dlg = await openDialog();
    assert.ok(dlg.classList.contains('date-menu-dialog'));
    assert.ok(text(dlg).includes('Nothing scheduled yet'));
    assert.equal(doc().activeElement, $('[data-action="add-task"]', dlg), 'Add task has focus');
    dlg.dispatchEvent(new (win().Event)('cancel', { cancelable: true }));
    await dialogClosed();
    assert.equal(doc().activeElement?.dataset.date, d, 'focus returns to the date');

    const space = new (win().KeyboardEvent)('keydown', { key: ' ', bubbles: true, cancelable: true });
    cell.dispatchEvent(space);
    assert.ok(space.defaultPrevented, 'Space does not scroll the page');
    const dlg2 = await openDialog();
    await rendered(() => $('[data-action="add-task"]', dlg2).click(), '/task/new');
    assert.match(h1(), /^Add a task for /);
    assert.equal(control('Due date').value, d, 'due date is filled in from the calendar');
    const assignee = control('Assigned to');
    assert.deepEqual([...assignee.options].map((o) => o.textContent), ['Everyone (all students)', ALPHA.name, BRAVO.name]);

    setChecked(control('Any time of day'), false);
    setTime(control('Time'), '');
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="title"]')) === 'Enter a name for this task.', { message: 'title error' });
    assert.equal(text($('[data-error-for="category"]')), 'Choose a category.');
    assert.ok(text($('[data-error-for="time"]')).includes('Any time of day'), 'the missing time is reported with the other problems');
    assert.equal(doc().activeElement.getAttribute('name'), 'title', 'focus goes to the first problem on screen');
    setChecked(control('Any time of day'), true);
    assert.equal((await app().db.getAll('careTasks')).length, 0, 'nothing saved');

    setValue(control('Title'), 'Practice Back');
    setValue(control('Description'), 'Five short reps before dinner.');
    pickRadio('category', 'training');
    setValue(assignee, state.ids.alpha);
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="commandId"]')) === 'Choose which command to practice.', { message: 'a Training task asks which command' });
    const commandPick = control('Command to practice');
    const backOption = [...commandPick.options].find((o) => /watch my back/i.test(o.textContent));
    assert.ok(backOption, 'the Library\'s commands are listed');
    setValue(commandPick, backOption.value);
    setValue(control('How many times each day'), '5');
    // Two quick submits must make only one task.
    await rendered(() => { $('main form').requestSubmit(); $('main form').requestSubmit(); }, '/calendar');
    await sleep(150);
    const saved = (await app().db.getAll('careTasks')).filter((t) => t.title === 'Practice Back');
    assert.equal(saved.length, 1, 'double submit makes one task');
    assert.equal(saved[0].startDate, d);
    assert.equal(saved[0].assigneeId, state.ids.alpha);
    assert.equal(saved[0].commandId, backOption.value, 'the command is saved with the task');
    assert.equal(saved[0].targetReps, 5, 'and the daily count');
    assert.equal(saved[0].createdBy, state.ids.teacher);
    assert.equal(saved[0].notes, 'Five short reps before dinner.');
    state.practiceId = saved[0].id;
    assert.ok(win().location.hash.includes('view=month'), 'back on the same calendar view');
    assert.ok(text($(`a.day-cell[data-date="${d}"]`)).includes('Practice Back'), 'the task shows on its date');
    $(`a.day-cell[data-date="${d}"]`).click();
    const menu = await openDialog();
    const link = byText('.date-menu-tasks a', 'Practice Back', menu);
    assert.ok(link.getBoundingClientRect().height >= 43.5, 'task links in the date menu are easy to tap');
    menu.dispatchEvent(new (win().Event)('cancel', { cancelable: true }));
    await dialogClosed();
  });

  test('Cancel leaves the calendar unchanged, and week view has an Add button per day', async () => {
    const d = addDays(T, 4);
    await go(`/calendar?view=week&date=${d}`);
    const before = (await app().db.getAll('careTasks')).length;
    await rendered(() => $(`section[data-date="${d}"] [data-action="add-task"]`).click(), '/task/new');
    assert.equal(control('Due date').value, d);
    setValue(control('Title'), 'Not saved');
    await rendered(() => byText('main a', 'Cancel').click(), '/calendar');
    assert.equal((await app().db.getAll('careTasks')).length, before);
  });

  test('a teacher can assign a task to one student only', async () => {
    await go(`/task/new?date=${T}&assignee=${state.ids.bravo}&back=${encodeURIComponent('/calendar?view=day')}`);
    assert.equal(control('Assigned to').value, state.ids.bravo, 'student filled in from the link');
    setValue(control('Title'), 'Bravo only task');
    pickRadio('category', 'walk');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    state.bravoTaskId = (await findTask('Bravo only task')).id;
    assert.ok(text(byText('.task-row', 'Bravo only task')).includes(`For ${BRAVO.name}`), 'teachers see who it is for');

    // The student filter redraws in place and keeps keyboard focus.
    const filter = $('main select[name="student"]');
    filter.focus();
    await rendered(() => setValue(filter, state.ids.alpha), '/calendar');
    assert.equal(doc().activeElement?.getAttribute('name'), 'student', 'focus stays on the filter');
    assert.ok(win().location.hash.includes(`student=${state.ids.alpha}`) && win().location.hash.includes('view=day'));
    assert.ok(!$$('.task-row').some((r) => text(r).includes('Bravo only task')), "Bravo's task is hidden for Alpha");
    await rendered(() => setValue($('main select[name="student"]'), ''), '/calendar');
    assert.ok(byText('.task-row', 'Bravo only task'));
  });

  test('a recurring daily task can be completed and the record survives a refresh', async () => {
    await go('/calendar?view=day');
    await rendered(() => $('[data-action="add-task-header"]').click(), '/task/new');
    setValue(control('Title'), 'Feed');
    pickRadio('category', 'feeding');
    setChecked(control('Any time of day'), false);
    setTime(control('Time'), '07:00');
    setValue(control('How often'), 'daily');
    assert.ok(text($('main')).includes('Every day'), 'plain-language summary updates');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    const row = byText('.task-row', 'Feed');
    const check = $('.check', row);
    assert.equal(check.getAttribute('aria-pressed'), 'false');
    await rendered(() => check.click());
    await waitFor(() => toastText().includes('marked done'), { message: 'confirmation message' });
    state.feedId = (await findTask('Feed')).id;

    await loadApp(`/calendar?view=day&date=${T}`);
    assert.equal($('.check', byText('.task-row', 'Feed')).getAttribute('aria-pressed'), 'true', 'still done after refresh');
    await go(`/calendar?view=day&date=${addDays(T, 1)}`);
    assert.equal($('.check', byText('.task-row', 'Feed')).getAttribute('aria-pressed'), 'false', 'tomorrow is not done');
    const completions = await app().db.getAll('taskCompletions');
    assert.equal(completions.length, 1);
    assert.equal(completions[0].titleSnapshot, 'Feed');
    assert.equal(completions[0].occurrenceDate, T);
    assert.equal(completions[0].completedBy, state.ids.teacher);
  });

  test("Home's Students today counts tasks for everyone too, as the student's calendar does", async () => {
    await go('/');
    const row = (name) => text(byText('section[aria-labelledby="students-home-h"] li', name));
    assert.ok(row(ALPHA.name).includes('1 of 1 tasks done'), row(ALPHA.name));
    assert.ok(row(BRAVO.name).includes('1 of 2 tasks done'), row(BRAVO.name));
  });

  test('an appointment can be rescheduled and every calendar view shows the new date', async () => {
    const d1 = addDays(T, 3);
    const d2 = addDays(T, 5);
    await go(`/task/new?date=${d1}&back=${encodeURIComponent(`/calendar?view=day&date=${d1}`)}`);
    setValue(control('Title'), 'Vet checkup');
    pickRadio('category', 'appointment');
    setChecked(control('Any time of day'), false);
    setTime(control('Time'), '10:00');
    setValue(control('Location'), 'Main Street Clinic');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    assert.ok(byText('.task-row', 'Vet checkup'));

    await rendered(() => byText('.task-row a', 'Vet checkup').click(), `/task/${(await findTask('Vet checkup')).id}`);
    assert.equal(h1(), 'Vet checkup');
    assert.equal($('main .back-link').getAttribute('href'), `#/calendar?view=day&date=${d1}`, 'Back returns to the same calendar day');
    byText('main button', 'Reschedule').click();
    const dlg = await openDialog();
    setValue(control('New date', dlg), '');
    control('New date', dlg).dispatchEvent(new (win().KeyboardEvent)('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(() => text($('.field-error', dlg)), { message: "the app's own message for an empty date" });
    assert.ok(dlg.open, 'the dialog stays open');
    setValue(control('New date', dlg), d2);
    setTime(control('New time', dlg), '14:30');
    await rendered(() => byText('button', 'Save new date', dlg).click());
    await dialogClosed();
    assert.ok(win().location.hash.includes(`d=${d2}`), 'details now show the new date');
    assert.ok(text(main()).includes('2:30 PM'));

    const count = (root) => $$('.task-row, .day-items li', root).filter((e) => text(e).includes('Vet checkup')).length;
    await go(`/calendar?view=day&date=${d1}`);
    assert.equal(count(main()), 0, 'gone from the old day');
    await go(`/calendar?view=day&date=${d2}`);
    assert.equal(count(main()), 1, 'on the new day');
    await go(`/calendar?view=week&date=${d2}`);
    assert.equal(count($(`section[data-date="${d2}"]`)), 1, 'week view, new day');
    const oldWeekDay = $(`section[data-date="${d1}"]`);
    if (oldWeekDay) assert.equal(count(oldWeekDay), 0, 'week view, old day');
    await go(`/calendar?view=month&date=${d2}`);
    assert.equal(count($(`a.day-cell[data-date="${d2}"]`)), 1, 'month view, new day');
    const oldCell = $(`a.day-cell[data-date="${d1}"]`);
    if (oldCell) assert.equal(count(oldCell), 0, 'month view, old day');

    const title = h1();
    await rendered(() => $('a[aria-label="Next month"]').click(), '/calendar');
    assert.ok(h1() !== title, 'next month');
    await rendered(() => $('a[aria-label="Previous month"]').click(), '/calendar');
    assert.equal(h1(), title, 'back to the same month');
    assert.equal(count($(`a.day-cell[data-date="${d2}"]`)), 1, 'still consistent after navigating');
  });

  test('the year view shows twelve months, marks days with tasks, and opens a date or a month', async () => {
    const tomorrow = addDays(T, 1);
    await go(`/calendar?view=year&date=${tomorrow}`);
    assert.equal(h1(), tomorrow.slice(0, 4));
    assert.equal($$('.mini-month').length, 12);
    assert.deepEqual($$('.segmented a').map(text), ['Day', 'Week', 'Month', 'Year']);
    assert.equal($('.segmented a[aria-current="page"]').textContent, 'Year');
    const cell = $(`a.mini-day[data-date="${tomorrow}"]`);
    assert.ok(cell.classList.contains('has-tasks'), 'a day with a daily task is marked');
    assert.equal($(`a.mini-day[aria-current="date"]`).dataset.date, T, 'today is marked');
    cell.click();
    const dlg = await openDialog();
    assert.ok(dlg.classList.contains('date-menu-dialog'), 'tapping a day opens its date menu');
    assert.ok($('[data-action="add-task"]', dlg), 'with Add task');
    dlg.dispatchEvent(new (win().Event)('cancel', { cancelable: true }));
    await dialogClosed();
    const year = Number(tomorrow.slice(0, 4));
    await rendered(() => $('a[aria-label="Next year"]').click(), '/calendar');
    assert.equal(h1(), String(year + 1));
    await rendered(() => $('a[aria-label="Previous year"]').click(), '/calendar');
    await rendered(() => byText('.mini-month h2 a', 'March').click(), '/calendar');
    assert.ok(win().location.hash.includes('view=month') && win().location.hash.includes(`date=${year}-03-01`), 'a month name opens that month');
  });

  test('editing "this and future days" keeps earlier history and the schedule consistent', async () => {
    const tomorrow = addDays(T, 1);
    await go(`/task/${state.feedId}?d=${tomorrow}`);
    byText('main button', 'Edit').click();
    const dlg = await openDialog();
    await rendered(() => byText('.choice', 'This and future days', dlg).click(), `/task/${state.feedId}/edit`);
    assert.ok(text(main()).includes('Earlier days keep their current details'));
    setValue(control('Title'), 'Breakfast');
    await rendered(() => $('main form').requestSubmit());
    assert.equal(h1(), 'Breakfast');
    state.breakfastId = main().dataset.path.split('/')[2];
    assert.ok(state.breakfastId && state.breakfastId !== state.feedId, 'a new series starts');

    await go(`/calendar?view=day&date=${T}`);
    assert.equal($('.check', byText('.task-row', 'Feed')).getAttribute('aria-pressed'), 'true', "today's completion is untouched");
    const next = await app().repo.getOccurrences(app().dog.id, tomorrow, addDays(T, 7));
    assert.equal(next.filter((o) => o.title === 'Breakfast').length, 7);
    assert.equal(next.filter((o) => o.title === 'Feed').length, 0, 'no duplicate old-series days');

    await go('/progress/overview?range=7');
    const item = byText('.history-item', 'Feed');
    assert.ok(text(item).includes('Completed'));
  });
});

describe('single-day edits', () => {
  test('changing one day keeps category and assignment for the whole series', async () => {
    await go(`/task/${state.breakfastId}?d=${addDays(T, 2)}`);
    byText('main button', 'Edit').click();
    const dlg = await openDialog();
    await rendered(() => byText('.choice', 'This day only', dlg).click(), `/task/${state.breakfastId}/edit`);
    assert.ok(!$('main select[name="assigneeId"]'), 'no student choice for one day');
    assert.ok(!$('main input[name="category"]'), 'no category choice for one day');
    assert.ok(text(main()).includes('apply to every day of this task'));
    setValue(control('Title'), 'Late breakfast');
    await rendered(() => $('main form').requestSubmit());
    assert.equal(h1(), 'Late breakfast');
    const next = await app().repo.getOccurrences(app().dog.id, addDays(T, 2), addDays(T, 3));
    assert.deepEqual(next.filter((o) => o.taskId === state.breakfastId).map((o) => o.title), ['Late breakfast', 'Breakfast']);
  });
});

describe('feedback and student access', () => {
  test('a teacher leaves feedback on a task without completing it', async () => {
    const d = state.practiceDate;
    await go(`/task/${state.practiceId}?d=${d}`);
    assert.ok(text(main()).includes(`Assigned to`) && text(main()).includes(ALPHA.name));
    assert.ok(!$('main select[name="studentId"]'), 'an assigned task needs no student choice');
    setValue($('main textarea[name="body"]'), 'Nice tuck on the back. Shorten the reps.');
    await rendered(() => byText('main button', 'Send feedback').click());
    await waitFor(() => $$('.feedback-item').length === 1, { message: 'feedback listed' });
    assert.ok(byText('main button', 'Mark done'), 'feedback does not complete the task');

    // On an Everyone task the teacher picks which student it is for.
    await go(`/task/${state.breakfastId}?d=${addDays(T, 1)}`);
    setValue($('main select[name="studentId"]'), state.ids.bravo);
    setValue($('main textarea[name="body"]'), 'Bravo: try feeding after the walk.');
    await rendered(() => byText('main button', 'Send feedback').click());
    await waitFor(() => $$('.feedback-item').length === 1, { message: 'feedback for Bravo' });
    assert.ok(text($('.feedback-item')).includes(`for ${BRAVO.name}`));
  });

  test('a student sees only their tasks and feedback, and cannot change teacher tasks', async () => {
    await signOut();
    await signIn(ALPHA);
    assert.ok(text(main()).includes('Feedback from your teacher'), 'student dashboard shows teacher feedback');
    assert.ok(text(main()).includes('Nice tuck on the back'));

    await go(`/calendar?view=day&date=${T}`);
    assert.ok(!$$('.task-row').some((r) => text(r).includes('Bravo only task')), "another student's task is hidden");
    assert.ok($$('.task-row').some((r) => text(r).includes('Feed')), 'everyone tasks are shown');
    await go(`/task/${state.bravoTaskId}?d=${T}`);
    assert.equal(h1(), 'Task not found', "opening another student's task by link is refused");

    await go(`/task/${state.breakfastId}?d=${addDays(T, 1)}`);
    assert.equal($$('.feedback-item').length, 0, "feedback meant for Bravo is private");

    await go(`/task/${state.practiceId}?d=${state.practiceDate}`);
    assert.equal($$('.feedback-item').length, 1);
    assert.ok(!$$('main button').some((b) => ['Edit', 'Delete', 'Reschedule'].includes(text(b))), 'no edit controls on a teacher task');
    assert.ok(text(main()).includes('only a teacher can change'));
    setValue($('main textarea[name="body"]'), 'Should I use a mat?');
    await rendered(() => byText('main button', 'Send feedback').click());
    await waitFor(() => $$('.feedback-item').length === 2, { message: 'student feedback' });
    // A Training task asks how many times and how it went (the homework count).
    byText('main button', 'Mark done').click();
    const cdlg = await openDialog();
    assert.ok(text(cdlg).includes('Daily goal: 5 times'), 'the daily goal is shown');
    setValue(control('How many times', cdlg), '4');
    pickRadio('result', 'okay', cdlg);
    await rendered(() => byText('button', 'Mark done', cdlg).click());
    await waitFor(() => byText('main button', 'Mark not done'), { message: 'marked done' });
    assert.ok(text($('[data-count]')).includes('4 of 5 times'), 'the count shows on the task');
    const linked = (await app().db.getAll('trainingSessions')).filter((x) => x.taskCompletionId);
    assert.equal(linked.length, 1, 'the day is added to the practice log');
    assert.equal(linked[0].reps, 4);
    assert.equal(linked[0].result, 'okay');
    assert.equal(linked[0].loggedBy, state.ids.alpha);
    assert.equal($$('.feedback-item').length, 2, 'completing adds or removes no feedback');
    const fb = await app().db.getAll('taskFeedback');
    assert.ok(fb.filter((f) => f.taskId === state.practiceId).every((f) => f.studentId === state.ids.alpha));

    await go(`/task/new?date=${T}`);
    assert.ok(text(main()).includes(`You (${ALPHA.name})`), 'students add tasks only for themselves');
    assert.ok(!$('main select[name="assigneeId"]'));
  });

  test('a student cannot use data or account tools, even by calling them directly', async () => {
    await go('/settings');
    assert.ok(!$$('main button').some((b) => /Export my data|Delete all data/.test(text(b))), 'no backup or delete tools');
    for (const [name, call] of [
      ['export', () => app().repo.exportData()],
      ['delete all', () => app().repo.deleteAllData()],
      ['add person', () => app().repo.createPerson({ role: 'teacher', name: 'X', username: 'sneaky1', pin: 'abcdef12', pinConfirm: 'abcdef12' })],
      ['edit task', () => app().repo.updateTask(state.practiceId, { title: 'Changed', category: 'training', startDate: T })],
      ['Bravo homework', () => app().repo.getHomework(app().dog.id, state.ids.bravo, T)],
    ]) {
      const e = await assert.rejects(call, undefined, name);
      assert.equal(e.code, 'forbidden', `${name}: ${e.message}`);
    }
  });

  test('an idle session ends and asks the person to sign in again', async () => {
    const s = await app().db.get('authState', 'session');
    const old = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    await app().db.put('authState', { ...s, lastActiveAt: old });
    await rendered(() => { win().location.hash = '#/calendar'; }, '/login');
    assert.ok(text(main()).includes('You were signed out after 30 minutes without use'));
    await rendered(() => $('main [data-login="student"]').click(), '/login');
    assert.ok(text(main()).includes('You were signed out after 30 minutes without use'), 'the note stays after choosing');
    assert.equal(await app().db.get('authState', 'session'), undefined, 'the session is removed');
    await signIn(ALPHA);
  });

  test('a page opened by link while signed out opens right after signing in', async () => {
    const signInHere = async (person, expectPath) => {
      setValue(control('Sign-in name'), person.username);
      setValue(control('PIN or password'), person.password || person.pin);
      await rendered(() => $('main form').requestSubmit(), expectPath);
    };
    await signOut();
    await rendered(() => { win().location.hash = '#/library/homework'; }, '/login');
    assert.equal(h1(), 'Welcome to Blue Star Service Dogs');
    await rendered(() => $('main [data-login="teacher"]').click(), '/login');
    await rendered(() => $('[data-action="choose-login"]').click(), '/login');
    await rendered(() => $('main [data-login="student"]').click(), '/login');
    assert.equal(h1(), 'Student Login', 'choosing, going back, and choosing again keeps the page');
    await signInHere(ALPHA, '/library/homework');
    assert.equal(h1(), 'Weekly Homework');
    assert.equal(whoAmI().name, ALPHA.name);

    // A teachers' page is never where a student lands, and neither is an outside address.
    await signOut();
    await rendered(() => { win().location.hash = '#/people'; }, '/login');
    await rendered(() => $('main [data-login="student"]').click(), '/login');
    await signInHere(ALPHA, '/');
    await signOut();
    await go('/login?as=student&next=%2F%2Fexample.com');
    await signInHere(ALPHA, '/');
    assert.equal(win().location.hash, '#/');

    // Short addresses people type go to the screen they mean.
    for (const [typed, lands] of [['/library', '/training'], ['/manual', '/library/manual'], ['/standard-tasks', '/library/standard-tasks'], ['/tasks', '/calendar'], ['/student', '/']]) {
      await rendered(() => { win().location.hash = `#${typed}`; }, lands);
      assert.ok(h1() && h1() !== 'Page not found', typed);
    }
    // A trailing slash is the same address: teachers' forms stay closed to a
    // student, and sign-in screens are not a destination once signed in.
    await rendered(() => { win().location.hash = '#/training/new/'; }, '/training/new');
    assert.equal(h1(), 'This page is for teachers');
    await rendered(() => { win().location.hash = '#/login/'; }, '/');

    // A session that runs out while a page is open comes back to that page.
    await go(`/library/homework?week=${T}`);
    const s = await app().db.get('authState', 'session');
    await app().db.put('authState', { ...s, lastActiveAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() });
    await rendered(() => doc().dispatchEvent(new (win().Event)('visibilitychange')), '/login');
    assert.ok(text(main()).includes('You were signed out after 30 minutes without use'));
    assert.ok(new URLSearchParams(win().location.hash.split('?')[1]).get('next').startsWith('/library/homework'), win().location.hash);
    await rendered(() => $('main [data-login="student"]').click(), '/login');
    await signInHere(ALPHA, '/library/homework');

    await rendered(() => { win().location.hash = '#/library/standard-tasks/bss-find-an-exit'; }, '/library/standard-tasks');
    assert.ok($$('main li, main article, main .card').some((el) => /Find an Exit/i.test(text(el))), 'a link to one standard task shows it');
  });
});

describe('library', () => {
  test('the Library has four sections, and a standard task can be added to the calendar', async () => {
    await go('/library/standard-tasks');
    assert.deepEqual($$('.library-tabs a[data-library]').map(text), ['Commands', 'Standard Tasks', 'Handler Manual', 'Weekly Homework']);
    assert.equal($$('.standard-item').length, 21, "Blue Star's 21 standard tasks");
    assert.ok(!byText('main a', 'Add to calendar').closest('li').querySelector('a[href*="/edit"]'), 'students cannot edit standard tasks');
    setValue($('main input[type=search]'), 'alarm');
    await waitFor(() => $$('.standard-item').length === 1, { message: 'search' });
    const name = text($('.standard-item h2'));
    await rendered(() => $('.standard-item [data-action="practice"]').click(), '/task/new');
    assert.equal(control('Title').value, `Practice ${name}`);
    assert.ok($('input[name="category"][value="training"]').checked);
    await rendered(() => byText('main a', 'Cancel').click(), '/library/standard-tasks');
  });

  test('a student fills in weekly homework and the total adds up', async () => {
    await go('/library/homework');
    assert.equal(h1(), 'Weekly Homework');
    setValue($('main select[aria-label="Task to add"]'), $$('main select[aria-label="Task to add"] option')[1].value);
    byText('main button', 'Add task row').click();
    const first = await waitFor(() => $('main [data-kind="times"]'), { message: 'a homework row' });
    const day = first.dataset.day;
    setValue($(`main [data-day="${day}"][data-kind="times"]`), '3');
    setValue($(`main [data-day="${day}"][data-kind="minutes"]`), '15');
    setValue($(`main [data-day="${addDays(day, 1)}"][data-kind="minutes"]`), '10');
    // The manual asks for name recall at least 100 times a day.
    setValue($(`main [data-day="${addDays(day, 1)}"][data-kind="times"]`), '100');
    assert.equal(text($('[data-total-minutes]')), '25');
    setChecked($('main input[name="checks"]'), true);
    await rendered(() => byText('main button', 'Save homework').click());
    await waitFor(() => toastText().includes('Homework saved'), { message: 'saved' });
    assert.equal(doc().activeElement?.dataset.action, 'save-homework', 'focus stays on Save, not the top of the page');
    await loadApp('/library/homework');
    assert.equal($(`main [data-day="${day}"][data-kind="times"]`).value, '3', 'kept after refresh');
    assert.equal($(`main [data-day="${addDays(day, 1)}"][data-kind="times"]`).value, '100', '100 times a day is saved');
    assert.equal(text($('[data-total-minutes]')), '25');
  });

  test('ticked boxes on the homework sheet still show when printed', async () => {
    // Printers leave out background colours, so a tick must not rely on the
    // chip's blue fill. Apply the app's own print rules on screen and check
    // the real checkbox shows, with its tick, in both groups.
    const checked = $$('main .hw-checks input[name="checks"]').filter((b) => b.checked);
    assert.ok(checked.length >= 1, 'the saved tick is back after refresh');
    const health = $('main .hw-checks input[value="heartworm-prevention"]');
    setChecked(health, true);
    const boxes = [checked[0], health];
    for (const b of boxes) assert.equal(win().getComputedStyle(b).opacity, '0', 'on screen the box itself is hidden behind the chip');
    const printRules = [...doc().styleSheets].flatMap((sheet) => [...sheet.cssRules])
      .filter((r) => r instanceof win().CSSMediaRule && /\bprint\b/.test(r.media.mediaText))
      .flatMap((r) => [...r.cssRules].map((inner) => inner.cssText));
    assert.ok(printRules.length > 0, 'the app has print rules');
    const style = doc().createElement('style');
    style.textContent = printRules.join('\n');
    doc().head.append(style);
    try {
      // Chips fade between colours, so let that finish before measuring.
      await sleep(400);
      for (const b of boxes) {
        const cs = win().getComputedStyle(b);
        assert.equal(cs.opacity, '1', `the ${b.value} box prints`);
        assert.equal(cs.position, 'static', 'next to its label, not under it');
        const box = b.getBoundingClientRect();
        assert.ok(box.width >= 8 && box.height >= 8, `the ${b.value} box has a size (${box.width}x${box.height})`);
        assert.ok(b.matches(':checked'), 'and shows its tick');
        const label = /** @type {Element} */ (b.nextElementSibling);
        const ls = win().getComputedStyle(label);
        assert.equal(ls.backgroundColor, 'rgba(0, 0, 0, 0)', 'no fill that the printer would drop');
        assert.ok(ls.color !== 'rgb(255, 255, 255)', `the label is not white on white paper (${ls.color})`);
        assert.ok(label.getBoundingClientRect().left >= box.right, 'the box sits before its label');
      }
    } finally {
      style.remove();
      setChecked(health, false);
    }
  });

  test('a teacher loads the handler manual from a file and the text stays plain text', async () => {
    await signOut();
    await signIn(TEACHER);
    // Moving a standard task keeps focus on the button that was pressed, even
    // when the task's name contains "down" or "up".
    const first = (await app().db.getAll('standardTasks')).sort((x, y) => x.sortOrder - y.sortOrder)[0];
    await app().db.put('standardTasks', { ...first, name: 'Lie down then pick up' });
    await go('/library/standard-tasks');
    await rendered(() => $(`[data-standard="${first.id}"] [data-move="down"]`).click());
    assert.equal(doc().activeElement?.dataset.move, 'down', 'focus stays on Move down');
    assert.equal(doc().activeElement?.closest('[data-standard]')?.dataset.standard, first.id);
    await rendered(() => $(`[data-standard="${first.id}"] [data-move="up"]`).click());
    assert.equal(doc().activeElement?.dataset.move, 'down', 'back at the top, Move up is disabled, so focus goes to Move down');
    await app().db.put('standardTasks', { ...(await app().db.get('standardTasks', first.id)), name: first.name });
    await go('/library/manual');
    const pack = {
      format: 'sdc-manual-pack', version: 1, title: 'Test manual',
      notice: 'Test notice: this is not a real manual.',
      sections: [
        { id: 'intro', title: 'Test introduction', body: 'Welcome to the test manual.\n\n## Getting started\n• First point\n• Second point' },
        { id: 'safety', title: 'Test safety rules', body: 'Never leave the dog alone. <img src=x onerror="window.__xss=1">' },
      ],
    };
    const file = new (win().File)([JSON.stringify(pack)], 'manual.json', { type: 'application/json' });
    await rendered(() => setFiles($('#manual-file'), [file]), '/library/manual');
    await waitFor(() => toastText().includes('2 new sections'), { message: 'manual loaded' });
    assert.equal($$('.manual-toc li').length, 2);
    assert.equal(text($('main .manual-notice')), 'Test notice: this is not a real manual.', "the manual's notice is shown");
    await rendered(() => setFiles($('#manual-file'), [new (win().File)([JSON.stringify(pack)], 'manual.json', { type: 'application/json' })]), '/library/manual');
    await waitFor(() => toastText().includes('2 already here'), { message: 'loading again adds nothing' });
    assert.equal($$('.manual-toc li').length, 2);

    setValue($('main input[type=search]'), 'alone');
    await waitFor(() => $$('.manual-toc li').length === 1, { message: 'manual search' });
    state.sectionId = $('.manual-toc li').dataset.section;
    await rendered(() => $('.manual-toc a').click(), `/library/manual/${state.sectionId}`);
    assert.equal(h1(), 'Test safety rules');
    assert.equal($$('.manual-text img').length, 0, 'markup in the file is never turned into HTML');
    assert.ok(text($('.manual-text')).includes('<img'));
    assert.equal(win().__xss, undefined);
    await go('/library/manual/manual-intro');
    assert.equal($$('.manual-text .manual-list li').length, 2, 'bullets become a list');
    assert.equal(text($('.manual-text h3')), 'Getting started');
    assert.equal(text($('main .manual-notice')), 'Test notice: this is not a real manual.', 'and on each section');
    // Moving a section keeps focus on a move button. At either end the
    // clicked one is disabled, so focus goes to the other one.
    await rendered(() => $('main [data-move="later"]').click());
    assert.equal(doc().activeElement?.dataset.move, 'earlier', 'now last: focus on Move earlier');
    await rendered(() => $('main [data-move="earlier"]').click());
    assert.equal(doc().activeElement?.dataset.move, 'later', 'first again: focus on Move later');
  });

  test('a teacher reviews a student\'s homework', async () => {
    await go('/library/homework');
    await rendered(() => $(`a[data-student="${ALPHA.username}"]`).click(), '/library/homework');
    assert.equal(text($('[data-total-minutes]')), '25', "the student's saved week");
    setValue(control('Your review for the student'), 'Great week. Add one more Back session.');
    await rendered(() => byText('main button', 'Save review').click());
    await waitFor(() => toastText().includes('Review saved'), { message: 'review saved' });
    assert.equal(doc().activeElement?.dataset.action, 'save-review', 'focus stays on Save review');
    const hw = await app().db.getAll('homework');
    assert.equal(hw.length, 1);
    assert.equal(hw[0].studentId, state.ids.alpha);
    assert.equal(hw[0].review, 'Great week. Add one more Back session.');
  });
});

describe('training library', () => {
  test('search, favorites, video playback, notes, progress, and practice log all persist', async () => {
    await go('/training');
    assert.equal($$('.command-card').length, 32, 'sample commands are listed');
    assert.ok(text(main()).includes('Sample'), 'samples are clearly labeled');
    setValue($('main input[type=search]'), 'sit');
    // Search also looks inside steps, so "sit" finds Sit plus commands whose steps mention a sit.
    await waitFor(() => $('.command-card[data-command="sit"]') && $$('.command-card').length < 32, { message: 'search results' });
    assert.ok(!$('.command-card[data-command="open-door"]'), 'unrelated commands are filtered out');
    assert.match(text($('main [role="status"]')), /^Showing \d+ commands?$/);
    $('[data-fav="sit"]').click();
    await waitFor(() => $('[data-fav="sit"]')?.getAttribute('aria-pressed') === 'true', { message: 'favorite' });
    byText('.filter-chip', 'Favorites').click();
    await waitFor(() => $$('.command-card').length === 1, { message: 'favorites filter' });

    await rendered(() => $('.command-card[data-command="sit"] h3 a').click(), '/training/sit');
    assert.equal(h1(), 'Sit');
    await waitFor(() => text($('.video-panel')).includes('No video yet'), { message: 'no-video panel' });
    assert.ok(text($('[data-video-source]')).includes('No video yet'), 'the page says where the video comes from');
    // Adding a video is quick: a dialog on the command's page, no full edit form.
    byText('.video-panel button', 'Add a video').click();
    const vdlg = await openDialog();
    pickRadio('videoMode', 'file', vdlg);
    const sample = await makeTestVideo();
    const file = new (win().File)([sample.blob], sample.name, { type: sample.blob.type || (sample.name.endsWith('.mp4') ? 'video/mp4' : 'video/webm') });
    setFiles($('input[type=file][accept="video/*"]', vdlg), [file]);
    assert.match(text($('[data-file-size]', vdlg)), /\d+(\.\d)? (B|KB|MB)/, 'the file size shows before saving');
    await rendered(() => byText('button', 'Save video', vdlg).click(), '/training/sit');
    await dialogClosed();
    assert.ok(text($('[data-video-source]')).includes('Stored on this device'), 'and where it now comes from');
    const video = await waitFor(() => $('main video'), { message: 'video element' });
    video.muted = true;
    await video.play();
    await waitFor(() => video.currentTime > 0.2, { timeout: 8000, message: 'video to play' });
    video.pause();
    assert.ok(!$('.video-error'), 'no error panel');

    pickRadio('state', 'learning');
    await waitFor(() => toastText().includes('Progress set to Learning'), { message: 'progress saved' });
    setValue(control('Training notes'), 'Holds for 5 seconds');
    byText('main button', 'Save notes').click();
    await waitFor(() => toastText().includes('Notes saved'), { message: 'notes saved' });

    byText('main button', 'Log practice').click();
    const dlg = await openDialog();
    pickRadio('result', 'good', dlg);
    setValue(control('Minutes practiced', dlg), '10');
    setValue(control('Note', dlg), 'Calm and focused');
    await rendered(() => byText('button', 'Save practice', dlg).click(), '/training/sit');
    assert.equal($$('.practice-log li').length, 1);
    assert.ok($('input[name="state"][value="learning"]').checked, 'logging practice did not change progress');

    await loadApp('/training/sit');
    assert.ok($('input[name="state"][value="learning"]').checked, 'progress persisted');
    assert.equal(control('Training notes').value, 'Holds for 5 seconds');
    assert.equal($$('.practice-log li').length, 1);
    assert.ok(text($('.practice-log')).includes('Calm and focused'));
    await waitFor(() => $('main video'), { message: 'stored video after refresh' });
    assert.ok(!$('.video-error'));
    await go('/training');
    const card = $('.command-card[data-command="sit"]');
    assert.ok(text(card).includes('Learning') && text(card).includes('Video'));
    assert.equal($('[data-fav="sit"]').getAttribute('aria-pressed'), 'true');
  });

  test('a broken video link shows a helpful fallback and the page keeps working', async () => {
    await go('/training/down/edit');
    pickRadio('videoMode', 'link');
    // A local address that serves nothing, so the test works on any origin
    // (plain-http network addresses only accept https or localhost links).
    setValue(control('Video link'), 'http://localhost:1/missing-video.mp4');
    await rendered(() => $('main form').requestSubmit(), '/training/down');
    const panel = await waitFor(() => $('.video-error'), { message: 'fallback panel' });
    assert.ok(text(panel).includes("can't be played"));
    assert.ok(byText('.video-error button', 'Replace video'));
    assert.ok($$('main h2').some((h) => text(h) === 'Steps'), 'lesson still shows');
    byText('.video-error button', 'Try again').click();
    await waitFor(() => $('.video-error'), { message: 'fallback after retry' });
    assert.ok(byText('main button', 'Log practice'), 'other controls still work');
  });

  test('a YouTube link waits for the user before loading anything from YouTube', async () => {
    await go('/training/stay/edit');
    pickRadio('videoMode', 'link');
    setValue(control('Video link'), 'https://youtu.be/dQw4w9WgXcQ');
    await rendered(() => $('main form').requestSubmit(), '/training/stay');
    assert.ok(byText('main button', 'Play video from YouTube'));
    assert.equal($$('main iframe').length, 0, 'no third-party frame until play is pressed');
  });

  test('saving an invalid command shows errors', async () => {
    await go('/training/new');
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="name"]')) === 'Enter the command name.', { message: 'name error' });
    assert.ok(text($('[data-error-for="steps"]')).includes('step'));
  });
});

describe('backup and settings', () => {
  test('export downloads a complete, valid backup file', async () => {
    await go('/settings');
    let captured = null;
    const proto = win().HTMLAnchorElement.prototype;
    const original = proto.click;
    proto.click = function click() {
      if (this.download) { captured = { href: this.href, name: this.download }; return undefined; }
      return original.call(this);
    };
    try {
      byText('main button', 'Export my data').click();
      await waitFor(() => captured, { message: 'download', timeout: 10000 });
    } finally {
      proto.click = original;
    }
    assert.match(captured.name, /^blue-star-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const data = await (await win().fetch(captured.href)).json();
    assert.equal(data.app, 'service-dog-companion');
    assert.equal(data.schemaVersion, 3);
    assert.equal(data.stores.dogs[0].name, 'Rex');
    assert.equal(data.stores.careTasks.length, (await app().db.getAll('careTasks')).length);
    assert.deepEqual(data.stores.careTasks.map((t) => t.title).sort(), ['Bravo only task', 'Breakfast', 'Feed', 'Practice Back', 'Vet checkup']);
    assert.equal(data.stores.trainingSessions.length, 2, 'practice logged in the Library and from the calendar');
    assert.equal(data.stores.users.length, 3);
    assert.equal(data.stores.taskFeedback.length, 3);
    assert.equal(data.stores.homework.length, 1);
    assert.equal(data.stores.authState, undefined, 'sign-in sessions are never exported');
    assert.ok(!JSON.stringify(data.stores.users).includes(TEACHER.pin), 'PINs are stored only as hashes');
    assert.ok(data.stores.users.every((u) => (u.passwordHash && u.passwordSalt) || (u.pinOneTime && u.pinHash && u.pinSalt)), 'each account keeps its password hash, or a one-time PIN hash if it has not signed in yet');
    assert.ok(!JSON.stringify(data.stores.users).includes(ALPHA.password), 'passwords are stored only as hashes');
    assert.equal(data.stores.videoAssets.length, 1);
    assert.ok(data.stores.videoAssets[0].blob.__blob && data.stores.videoAssets[0].blob.base64.length > 100, 'video is embedded');
    state.exported = data;
    await waitFor(() => text(main()).includes('Last backup: Today'), { message: 'last backup date' });
  });

  test('the exported file restores on a fresh device, with its accounts', async () => {
    await loadApp('', DB2);
    assert.equal(main().dataset.path, '/setup');
    const file = new (win().File)([JSON.stringify(state.exported)], 'backup.json', { type: 'application/json' });
    setFiles($('#setup-backup-file'), [file]);
    const choose = await openDialog();
    assert.ok(text(choose).includes('1 dog'));
    byText('.choice', 'Replace everything', choose).click();
    await waitFor(() => $('dialog[open]') && text($('dialog[open]')).includes('Replace everything?'), { message: 'confirm dialog' });
    await rendered(() => byText('dialog[open] .dialog-actions button', 'Replace everything').click(), '/login');
    await signIn(TEACHER);
    assert.equal(h1(), "Rex's day");
    const p = await app().repo.getProgress(app().dog.id, 'sit');
    assert.equal(p.state, 'learning');
    assert.equal((await app().repo.listSessions(app().dog.id)).length, 2);
    await go('/training/sit');
    await waitFor(() => $('main video'), { message: 'restored video' });
    await signOut();
    await signIn(ALPHA);
    assert.ok(text(main()).includes('Nice tuck on the back'), 'student feedback came across');
  });

  test('an invalid backup file is rejected without changing anything', async () => {
    await loadApp('/settings');
    const bad = new (win().File)(['{"hello": "world"}'], 'notes.json', { type: 'application/json' });
    setFiles($('#backup-file'), [bad]);
    await waitFor(() => toastText().includes("isn't a Blue Star backup"), { message: 'error message' });
    assert.equal((await app().repo.listDogs()).length, 1);
    // The error toast must stay readable in the dark theme (WCAG AA, 4.5:1).
    const toastEl = await waitFor(() => $('.toast-error'), { message: 'error toast' });
    const root = doc().documentElement;
    const theme = root.dataset.theme;
    try {
      for (const t of ['light', 'dark']) {
        root.dataset.theme = t;
        const cs = win().getComputedStyle(toastEl);
        const ratio = contrast(cs.color, cs.backgroundColor);
        assert.ok(ratio >= 4.5, `${t} error toast contrast ${ratio.toFixed(2)}:1`);
        // ...and it still looks like an error: the theme's danger color.
        const probe = doc().createElement('span');
        probe.style.background = 'var(--danger)';
        doc().body.appendChild(probe);
        const danger = win().getComputedStyle(probe).backgroundColor;
        probe.remove();
        assert.equal(cs.backgroundColor, danger, `${t} error toast uses the danger color`);
      }
    } finally {
      root.dataset.theme = theme;
    }
  });

  test('text size setting applies immediately and persists', async () => {
    await loadApp('/settings');
    pickRadio('textSize', 'large');
    await waitFor(() => doc().documentElement.dataset.textSize === 'large', { message: 'text size' });
    await loadApp('/');
    assert.equal(doc().documentElement.dataset.textSize, 'large');
    await go('/settings');
    pickRadio('textSize', 'normal');
    await waitFor(() => doc().documentElement.dataset.textSize === 'normal', { message: 'text size reset' });
  });

  test('missing records show a recoverable screen instead of breaking', async () => {
    await go('/task/does-not-exist');
    assert.equal(h1(), 'Task not found');
    await go('/training/no-such-command');
    assert.equal(h1(), 'Command not found');
    await go('/no/such/page');
    assert.equal(h1(), 'Page not found');
    await go(`/task/${state.feedId}?d=1999-01-01`);
    assert.equal(h1(), 'Not on the schedule');
  });
});

// From the training-program release: repetitions on practice logs, trainer
// sign-off (by a teacher account), and its Weekly Homework address.
describe('training program', () => {
  test('practice logs repetitions and shows who logged it', async () => {
    await go('/training/sit');
    byText('main button', 'Log practice').click();
    const dlg = await openDialog();
    pickRadio('result', 'good', dlg);
    setValue(control('Repetitions', dlg), '12');
    await rendered(() => byText('button', 'Save practice', dlg).click(), '/training/sit');
    const entry = $$('.practice-log li').find((li) => text(li).includes('12 reps'));
    assert.ok(entry, 'the repetitions show in the practice log');
    assert.ok(text(entry).includes(TEACHER.name), 'with who logged it');
    const saved = (await app().repo.listSessions(app().dog.id, { commandId: 'sit' })).find((x) => x.reps === 12);
    assert.equal(saved.loggedBy, state.ids.teacher);
    await go('/progress/overview');
    assert.ok(text(main()).includes('Repetitions'), 'Progress totals the repetitions');
    const item = $$('.history-item').find((x) => text(x).includes('12 reps'));
    assert.ok(item && text(item).includes(TEACHER.name), 'Progress names who logged it too');
  });

  test('a teacher signs off a command; students see it but cannot sign off', async () => {
    const noSignOffButtons = () => !$$('main button').some((x) => /sign-off/i.test(text(x)));
    await signOut();
    await signIn(ALPHA);
    await go('/training/sit');
    assert.ok(!$('[data-signoff]') && noSignOffButtons(), 'a student gets no Trainer sign-off button');
    await assert.rejects(() => app().repo.signOff(app().dog.id, 'sit', true), /not allowed/);
    await signOut();
    await signIn(TEACHER);

    await go('/training/sit');
    const level = $('input[name="state"]:checked').value;
    byText('main button', 'Trainer sign-off').click();
    let dlg = await openDialog();
    await rendered(() => byText('button', 'Sign off', dlg).click(), '/training/sit');
    assert.ok(text($('[data-signoff]')).includes(`Trainer sign-off: ${TEACHER.name}`));
    assert.equal($('input[name="state"]:checked').value, level, 'sign-off did not change progress');

    await signOut();
    await signIn(ALPHA);
    await go('/training/sit');
    assert.ok(text($('[data-signoff]')).includes(`Trainer sign-off: ${TEACHER.name}`), 'students see the sign-off');
    assert.ok(noSignOffButtons(), 'but cannot remove it');
    await assert.rejects(() => app().repo.signOff(app().dog.id, 'sit', false), /not allowed/);
    await app().repo.updateProgress(app().dog.id, 'sit', { signOff: null, isFavorite: true });
    assert.ok((await app().repo.getProgress(app().dog.id, 'sit')).signOff, 'a progress update cannot remove it');
    await signOut();
    await signIn(TEACHER);

    await go('/training/sit');
    frame.style.width = '320px';
    await sleep(80);
    try {
      const btn = byText('main button', 'Remove sign-off');
      // One line is 44px; two lines are about 55px.
      assert.ok(btn.getBoundingClientRect().height < 50, `the button keeps its label on one line on a phone (${Math.round(btn.getBoundingClientRect().height)}px)`);
    } finally {
      frame.style.width = '1024px';
      await sleep(80);
    }
    byText('main button', 'Remove sign-off').click();
    dlg = await openDialog();
    await rendered(() => byText('button', 'Remove', dlg).click(), '/training/sit');
    assert.ok(!$('[data-signoff]'), 'removed');
    assert.equal((await app().repo.getProgress(app().dog.id, 'sit')).state, level);
  });

  test("the training program's Weekly Homework address opens the Library's Weekly Homework", async () => {
    await rendered(() => { win().location.hash = '#/homework'; }, '/library/homework');
    assert.equal(h1(), 'Weekly Homework');
    await rendered(() => { win().location.hash = '#/homework?week=2026-11-16'; }, '/library/homework');
    assert.ok(win().location.hash.includes('week=2026-11-16'), 'a link to one week keeps its week');
  });
});

describe('layout and accessibility', () => {
  const teacherRoutes = () => [
    '/', '/calendar', `/calendar?view=week&date=${T}`, `/calendar?view=day&date=${T}`, `/calendar?view=year&date=${T}`,
    `/task/${state.breakfastId}?d=${addDays(T, 1)}`, '/task/new', `/task/new?date=${T}`, '/training', '/training/sit', '/training/sit/edit',
    '/library/standard-tasks', '/library/standard-tasks/new', '/library/manual', `/library/manual/${state.sectionId}`,
    '/library/homework', `/library/homework?student=${state.ids.alpha}`,
    '/progress', '/progress/overview', `/progress/student/${state.ids.alpha}`, `/profile/${state.ids.alpha}`, '/profile',
    `/training/sit?dog=${app().dog.id}&back=${encodeURIComponent(`/progress/student/${state.ids.alpha}`)}`,
    '/settings', '/people', '/people?show=inactive', `/dog/${app().dog.id}`,
  ];
  const studentRoutes = () => [
    '/', `/calendar?view=day&date=${T}`, `/calendar?view=year&date=${T}`, `/task/${state.practiceId}?d=${state.practiceDate}`, '/task/new',
    '/library/standard-tasks', '/library/homework', '/progress', '/progress/overview', '/profile', '/settings', '/people',
  ];
  const signedOutRoutes = ['/login', '/login?as=teacher', '/login?as=student', '/recover', '/forgot?as=student', '/forgot?as=teacher'];

  async function checkWidths(routes, widths, { nav = true } = {}) {
    const problems = [];
    for (const width of widths) {
      frame.style.width = `${width}px`;
      await sleep(80);
      for (const r of routes) {
        await go(r);
        await sleep(30);
        const de = doc().documentElement;
        const over = de.scrollWidth - de.clientWidth;
        if (over > 1) problems.push(`${width}px ${r}: page is ${over}px too wide`);
        if (!nav) continue;
        const navBox = doc().getElementById('nav').getBoundingClientRect();
        if (width < 900 && Math.abs(navBox.bottom - win().innerHeight) > 2) problems.push(`${width}px ${r}: bottom navigation not at the bottom`);
        if (width >= 900 && (navBox.left !== 0 || navBox.width < 200)) problems.push(`${width}px ${r}: side navigation missing`);
      }
    }
    frame.style.width = '1024px';
    return problems;
  }
  async function auditWidths(routes, widths) {
    const problems = [];
    for (const width of widths) {
      frame.style.width = `${width}px`;
      await sleep(80);
      for (const r of routes) {
        await go(r);
        for (const p of audit()) problems.push(`${width}px ${r}: ${p}`);
      }
    }
    frame.style.width = '1024px';
    return problems;
  }

  /** Gives an account a long name for a layout check, then puts it back. */
  async function withLongName(id, fn) {
    const before = await app().db.get('users', id);
    await app().db.put('users', { ...before, name: 'Alexandria Montgomery-Fitzgerald' });
    await app().reload();
    try { return await fn(); } finally {
      await app().db.put('users', before);
      await app().reload();
    }
  }

  test('no horizontal scrolling at phone, tablet, and desktop widths (teacher)', async () => {
    await signOut();
    await signIn(TEACHER);
    // A long student name must not widen the calendar's student filter.
    const problems = await withLongName(state.ids.bravo, () => checkWidths(teacherRoutes(), [320, 360, 375, 768, 1024, 1280]));
    assert.deepEqual(problems, []);
  });

  test('every teacher screen has labeled controls, one heading, and large touch targets', async () => {
    assert.deepEqual(await auditWidths(teacherRoutes(), [375, 1024]), []);
  });

  test('dialogs trap focus and close with Escape', async () => {
    await go(`/task/${state.breakfastId}?d=${addDays(T, 1)}`);
    byText('main button', 'Delete').click();
    const dlg = await openDialog();
    assert.ok(dlg.contains(doc().activeElement), 'focus moves into the dialog');
    dlg.dispatchEvent(new (win().Event)('cancel', { cancelable: true }));
    await dialogClosed();
    assert.equal(h1(), 'Breakfast', 'nothing was deleted');
  });

  test('student screens pass the same checks', async () => {
    await signOut();
    await signIn(ALPHA);
    assert.deepEqual(await checkWidths(studentRoutes(), [320, 360, 768, 1280]), []);
    assert.deepEqual(await auditWidths(studentRoutes(), [375, 1024]), []);
  });

  test('a long name at Extra large text keeps the account bar on screen', async () => {
    await app().repo.updateSettings({ textSize: 'xlarge' });
    await app().reload();
    try {
      const problems = await withLongName(state.ids.alpha, () => checkWidths(['/', `/calendar?view=day&date=${T}`, '/settings'], [320, 375]));
      assert.deepEqual(problems, []);
    } finally {
      await app().repo.updateSettings({ textSize: 'normal' });
      await app().reload();
    }
  });

  test('sign-in screens pass the same checks', async () => {
    await signOut();
    assert.deepEqual(await checkWidths(signedOutRoutes, [360, 768, 1280], { nav: false }), []);
    assert.deepEqual(await auditWidths(signedOutRoutes, [375, 1024]), []);
    await signIn(TEACHER);
  });
});

describe('monthly prevention', () => {
  test('heartworm and flea/tick prevention are tracked on Home from the calendar', async () => {
    const row = (id) => $(`[data-care-item="${id}"]`);
    await go('/');
    await waitFor(() => row('heartworm-prevention'), { message: 'the Monthly prevention card' });
    assert.equal(row('heartworm-prevention').dataset.state, 'none');
    assert.equal(row('flea-tick-prevention').dataset.state, 'none');
    await rendered(() => byText('[data-care-item="heartworm-prevention"] a', 'Add to calendar').click(), '/task/new');
    assert.equal(control('Title').value, 'Heartworm prevention');
    assert.ok($('input[name="category"][value="medication"]').checked, 'Medication is chosen');
    assert.equal(control('How often').value, 'monthly');
    assert.match(control('Description').value, /must be given monthly/, "the manual's rule is in the description");
    assert.equal(control('Counts as').value, 'heartworm-prevention');
    await rendered(() => byText('main button', 'Save task').click(), '/');
    const task = await findTask('Heartworm prevention');
    assert.equal(task.careItem, 'heartworm-prevention');
    assert.equal(task.recurrence.frequency, 'monthly');
    assert.equal(task.assigneeId, null, 'for everyone');
    assert.equal(row('heartworm-prevention').dataset.state, 'due-today');
    assert.ok(text(row('heartworm-prevention')).includes('Due today'));
    assert.deepEqual(audit(), [], 'the card passes the same checks');
    await rendered(() => $('[data-care-item="heartworm-prevention"] a').click());
    await waitFor(() => byText('main button', 'Mark done'), { message: 'task details' });
    assert.ok(text(main()).includes('Counts as Heartworm prevention'));
    await rendered(() => byText('main button', 'Mark done').click());
    await go('/');
    assert.equal(row('heartworm-prevention').dataset.state, 'upcoming');
    assert.ok(text(row('heartworm-prevention')).includes('Last given today'));
    // Moving the whole series to another day of the month keeps today's dose.
    const dom = (Number(T.slice(8)) % 28) + 1;
    await go(`/task/${task.id}/edit?d=${T}&scope=all`);
    setValue(control('Day of the month'), String(dom));
    await rendered(() => byText('main button', 'Save changes').click());
    await go('/');
    assert.ok(text(row('heartworm-prevention')).includes('Last given today'), 'the dose is still on record after the edit');
    assert.ok(row('heartworm-prevention').dataset.state !== 'overdue', 'not overdue');
    // Students see the same status, without the button to add it.
    await signOut();
    await signIn(ALPHA);
    assert.equal(row('heartworm-prevention').dataset.state, 'upcoming');
    assert.equal(row('flea-tick-prevention').dataset.state, 'none');
    assert.ok(!$('[data-prevention] a[href*="care="]'), 'no Add to calendar for students');
    assert.ok(text(row('flea-tick-prevention')).includes('Your teacher can add it'));
    assert.deepEqual(audit(), []);
    await signOut();
    await signIn(TEACHER);
  });

  test("the training program's all-in-one medication reminder counts for both", async () => {
    const row = (id) => $(`[data-care-item="${id}"]`);
    const before = app().dog.id;
    const dog = await app().repo.saveDog({ name: 'Pepper' });
    await app().repo.updateSettings({ activeDogId: dog.id });
    try {
      // Saved the way the training-program release saved it: no careItem field.
      const made = await app().repo.createTask(dog.id, {
        title: 'Flea, tick, and heartworm prevention', category: 'medication', startDate: T, time: null,
        recurrence: { frequency: 'monthly', interval: 1, dayOfMonth: Number(T.slice(8)), endDate: null },
      });
      const { careItem, ...old } = await app().db.get('careTasks', made.id);
      await app().db.put('careTasks', old);
      await app().restoreBuiltInContent();
      await app().reload();
      await go('/');
      await waitFor(() => row('heartworm-prevention'), { message: 'the Monthly prevention card' });
      assert.equal(row('heartworm-prevention').dataset.state, 'due-today');
      assert.equal(row('flea-tick-prevention').dataset.state, 'due-today', 'one task covers both');
      assert.ok(!$('[data-prevention] a[href*="care="]'), 'Home does not offer to add the same medication again');
      assert.equal((await app().db.get('careTasks', made.id)).careItem, 'heartworm-flea-tick-prevention');
      await go(`/task/${made.id}/edit?d=${T}&scope=all`);
      assert.equal(control('Counts as').value, 'heartworm-flea-tick-prevention');
    } finally {
      await app().repo.updateSettings({ activeDogId: before });
      await app().reload();
    }
  });
});

describe('danger zone', () => {
  test('deleting all data requires typing DELETE', async () => {
    await go('/settings');
    byText('main button', 'Delete all data').click();
    const dlg = await openDialog();
    setValue($('input', dlg), 'nope');
    byText('button', 'Delete everything', dlg).click();
    await waitFor(() => text($('.field-error', dlg)).includes('Type DELETE exactly'), { message: 'typed confirmation error' });
    assert.ok($('dialog[open]'), 'dialog stays open');
    setValue($('input', dlg), 'DELETE');
    await rendered(() => byText('button', 'Delete everything', dlg).click(), '/setup');
    assert.equal((await app().db.getAll('dogs')).length, 0);
    assert.equal((await app().db.getAll('users')).length, 0);
    assert.equal((await app().db.getAll('standardTasks')).length, 21, "Blue Star's standard tasks are back without a reload");
    assert.equal((await app().db.getAll('trainingCommands')).length, 32, 'and the sample commands');
  });

  test('first-run setup can add monthly heartworm and flea/tick prevention', async () => {
    setValue(control('Your name'), TEACHER.name);
    setValue(control('Sign-in name'), TEACHER.username);
    setValue(control('Password'), TEACHER.pin);
    setValue(control('Type it again'), TEACHER.pin);
    $('main form').requestSubmit();
    const dlg = await openDialog();
    setChecked($('input[name="saved"]', dlg), true);
    await rendered(() => byText('button', 'Done', dlg).click(), '/welcome');
    setValue(control("Your dog's name"), 'Rex');
    setChecked($('input[name="starter"]'), false);
    setChecked($('input[name="prevention"]'), true);
    await rendered(() => $('main form').requestSubmit(), '/');
    const tasks = await app().db.getAll('careTasks');
    assert.deepEqual(tasks.map((x) => x.careItem).sort(), ['flea-tick-prevention', 'heartworm-prevention']);
    for (const x of tasks) {
      assert.equal(x.recurrence.frequency, 'monthly');
      assert.match(x.notes, /must be given monthly/);
    }
    for (const id of ['heartworm-prevention', 'flea-tick-prevention']) {
      assert.equal($(`[data-care-item="${id}"]`).dataset.state, 'due-today', `${id} is due today on Home`);
    }
  });
});


describe("Blue Star's notes", () => {
  const JOE = { role: 'teacher', name: 'Joe Blue', username: 'joe blue', pin: '124356', password: '124356' };
  const JESSIA = { role: 'student', name: 'Jessia Blue', username: 'jessia blue', pin: '8569' };
  const ids = {};

  test('the app is called Blue Star and uses the navy star icon', async () => {
    await loadApp('', DB3, '&demo=1');
    assert.match(doc().title, /Blue Star$/);
    const manifest = await (await win().fetch('manifest.webmanifest')).json();
    assert.equal(manifest.name, 'Blue Star');
    assert.equal(manifest.short_name, 'Blue Star');
    const svg = await (await win().fetch('assets/icon.svg')).text();
    assert.ok(svg.includes('#0b1640') && svg.includes('#ffffff'), 'navy star on white');
    assert.ok(text($('main .brand')).includes('Blue Star') && $('main .brand .brand-mark'), 'sign-in screens show the star and the name');
  });

  test('a new device has the demo accounts: joe blue / 124356 signs in as a teacher', async () => {
    assert.equal(main().dataset.path, '/login', 'no first-run setup: the demo accounts are there');
    await signIn(JOE, { expectPath: '/welcome' });
    assert.deepEqual(whoAmI(), { role: 'teacher', name: 'Joe Blue' });
    setValue(control("Your dog's name"), 'Rex');
    setChecked($('input[name="starter"]'), false);
    await rendered(() => $('main form').requestSubmit(), '/');
    assert.ok(text($('#nav')).includes('Blue Star'), 'the menu shows the name');
    const users = await app().db.getAll('users');
    ids.joe = users.find((u) => u.username === 'joeblue').id;
    ids.jessia = users.find((u) => u.username === 'jessiablue').id;
  });

  test('Students: Active and Inactive toggle, demo badges, name then dogs', async () => {
    await go('/people');
    assert.ok($('main .banner') && text($('main .banner')).includes('Demo'), 'a note says what the demo accounts are');
    const row = () => $('[data-person="jessiablue"]');
    assert.ok(text(row()).includes('Demo') && text(row()).includes('Has a one-time PIN'));
    assert.ok(text(row()).includes('No dogs yet'));
    byText('[data-person="jessiablue"] button', 'Make inactive').click();
    const dlg = await openDialog();
    await rendered(() => byText('button', 'Make inactive', dlg).click());
    assert.ok(!row(), 'an inactive student is not in the Active list');
    byText('main [data-show]', 'Inactive').click();
    await waitFor(() => row(), { message: 'the Inactive list shows her' });
    assert.ok(text(row()).includes('Inactive'));
    assert.equal(byText('main [data-show]', 'Inactive').getAttribute('aria-pressed'), 'true');
    assert.equal((await app().db.get('users', ids.jessia)).active, false, 'the account is inactive');
    await rendered(() => byText('[data-person="jessiablue"] button', 'Make active').click());
    await waitFor(() => toastText().includes('is active'), { message: 'made active' });
    await go('/people');
    assert.ok(row(), 'back in the Active list');
  });

  test("a teacher sets a student's dogs and picture on their profile", async () => {
    await rendered(() => $('[data-person="jessiablue"] [data-action="open-profile"]').click(), `/profile/${ids.jessia}`);
    assert.equal(h1(), 'Jessia Blue');
    setChecked($('input[name="dogIds"]'), true);
    await rendered(() => byText('main button', 'Save dogs').click());
    await waitFor(() => text($('[data-dogs]')).includes('Rex'), { message: 'dogs saved' });
    assert.ok(text($('[data-profile-dogs]')).includes('Works with Rex'), 'name, then dogs');
    // A picture: a small PNG made here.
    const c = doc().createElement('canvas');
    c.width = 400; c.height = 300;
    const g = c.getContext('2d'); g.fillStyle = '#1f3166'; g.fillRect(0, 0, 400, 300);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    setFiles($('#profile-photo-file'), [new (win().File)([blob], 'me.png', { type: 'image/png' })]);
    await waitFor(() => $('main .profile-head .person-avatar img'), { message: 'picture shows' });
    const saved = await app().db.get('users', ids.jessia);
    assert.match(saved.photo, /^data:image\/jpeg;base64,/, 'stored as a small JPEG');
    assert.ok(saved.photo.length < 60000, 'shrunk to a small size');
    await go('/people');
    assert.ok($('[data-person="jessiablue"] .person-avatar img'), 'the picture shows on the Students list');
    assert.ok(text($('[data-person="jessiablue"]')).includes('Dogs: Rex'));
    assert.deepEqual(audit(), []);
  });

  test("Jessia's PIN 8569 works once, then she chooses her own password", async () => {
    await signOut();
    await openLogin('student');
    setValue(control('Sign-in name'), JESSIA.username);
    setValue(control('PIN or password'), JESSIA.pin);
    await rendered(() => $('main form').requestSubmit(), '/set-password');
    assert.equal(h1(), 'Choose your password');
    assert.equal(navLabels().length, 0, 'no menu until a password is chosen');
    await rendered(() => { win().location.hash = '#/calendar'; }, '/set-password');
    assert.equal(h1(), 'Choose your password', 'other pages wait until the password is set');
    assert.deepEqual(audit(), []);
    setValue(control('New password'), JESSIA.pin);
    setValue(control('Type it again'), JESSIA.pin);
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="password"]')), { message: 'too short / same as PIN' });
    setValue(control('New password'), 'lake-shore-7');
    setValue(control('Type it again'), 'lake-shore-7');
    setValue(control('Email address'), 'jessia@example.com');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    JESSIA.password = 'lake-shore-7';
    assert.ok(text($('#who')).includes('Jessia Blue'), 'then the page she tried to open, signed in');
    assert.equal((await app().db.get('users', ids.jessia)).email, 'jessia@example.com');
    await signOut();
    const msg = await failedSignIn('student', JESSIA.username, JESSIA.pin);
    assert.match(msg, /don't match/, 'the PIN no longer works');
    await signIn(JESSIA);
    assert.deepEqual(whoAmI(), { role: 'student', name: 'Jessia Blue' });
  });

  test('a student can change their own picture from My profile, but not open other profiles', async () => {
    await go('/profile');
    assert.equal(h1(), 'Jessia Blue');
    assert.ok(!$('input[name="dogIds"]'), 'students cannot change their dogs');
    assert.ok(text(main()).includes('Change picture'));
    await go(`/profile/${ids.joe}`);
    assert.equal(h1(), 'This page is for teachers');
    await signOut();
  });

  test('Forgot your password: a code by email, then a new password', async () => {
    await openLogin('student');
    await rendered(() => $('[data-action="forgot"]').click(), '/forgot');
    assert.ok($('[data-state="no-email"]'), 'without email details, it says to ask a teacher');
    // A teacher fills in the EmailJS details in Settings.
    await signIn(JOE);
    await go('/settings');
    setValue(control('EmailJS Service ID'), 'service_test');
    $$('main form').find((f) => f.contains(control('EmailJS Service ID'))).requestSubmit();
    await waitFor(() => text($('[data-error-for="emailTemplateId"]')).includes('all three'), { message: 'all three needed' });
    setValue(control('EmailJS Template ID'), 'template_test');
    setValue(control('EmailJS Public Key'), 'public_test');
    await rendered(() => $$('main form').find((f) => f.contains(control('EmailJS Service ID'))).requestSubmit());
    await waitFor(() => $('[data-email-status="on"]'), { message: 'email set up' });
    await signOut();

    // Capture the email instead of sending it.
    const sent = [];
    const realFetch = win().fetch;
    win().fetch = async (url, opts) => {
      if (String(url).startsWith('https://api.emailjs.com/')) { sent.push(JSON.parse(opts.body)); return new (win().Response)('OK', { status: 200 }); }
      return realFetch(url, opts);
    };
    try {
      await go('/forgot?as=student');
      setValue(control('Sign-in name'), 'jessia blue');
      byText('main button', 'Email me a code').click();
      await waitFor(() => !$('[data-step="code"]').hidden, { message: 'code step' });
      assert.ok(text(main()).includes('je•••@example.com'), 'says where the code went, without the full address');
      assert.equal(sent.length, 1);
      assert.equal(sent[0].service_id, 'service_test');
      assert.equal(sent[0].template_params.to_email, 'jessia@example.com');
      const code = sent[0].template_params.code;
      assert.match(code, /^\d{6}$/);
      assert.ok(!text(main()).includes(code), 'the code is never shown on screen');
      setValue(control('Code from the email'), code);
      setValue(control('New password'), 'pine-ridge-4');
      setValue(control('Type it again'), 'pine-ridge-4');
      await rendered(() => $('[data-step="code"]').requestSubmit(), '/login');
    } finally {
      win().fetch = realFetch;
    }
    JESSIA.password = 'pine-ridge-4';
    await signIn(JESSIA);
    assert.deepEqual(whoAmI(), { role: 'student', name: 'Jessia Blue' });
  });

  test('a Training task picks a command and a daily count; the student logs the day', async () => {
    await signOut();
    await signIn(JOE);
    await go(`/task/new?date=${T}`);
    setValue(control('Title'), '');
    pickRadio('category', 'training');
    const pick = control('Command to practice');
    setValue(pick, 'sit');
    assert.equal(control('Title').value, 'Practice Sit', 'the title follows the command');
    setValue(control('How many times each day'), '20');
    setValue(control('Minutes each day'), '10');
    setValue(control('Assigned to'), ids.jessia);
    setValue(control('How often'), 'daily');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    await go(`/calendar?view=day&date=${T}`);
    const row = byText('.task-row', 'Practice Sit');
    assert.ok(text(row).includes('Goal: 20 times, 10 min'));
    await signOut();
    await signIn(JESSIA);
    await go(`/calendar?view=day&date=${T}`);
    $('.check', byText('.task-row', 'Practice Sit')).click();
    const dlg = await openDialog();
    setValue(control('How many times', dlg), '20');
    setValue(control('Minutes', dlg), '12');
    pickRadio('result', 'good', dlg);
    await rendered(() => byText('button', 'Mark done', dlg).click());
    await waitFor(() => text(byText('.task-row', 'Practice Sit')).includes('20 of 20 times'), { message: 'count on the row' });
    await rendered(() => byText('.task-row a', 'Practice Sit').click());
    assert.ok(text($('[data-count]')).includes('Goal met'));
    const cell = $(`.week-count td[data-day="${T}"]`);
    assert.ok(cell && cell.classList.contains('is-met') && text(cell).includes('20×'), "this week's grid marks the day");
    assert.deepEqual(audit(), []);
  });

  test('Progress: student list, then student, then commands, then progress, with a suggested level', async () => {
    // Two more good days, logged in the Library, make three in a row.
    for (const day of [addDays(T, -1), addDays(T, -2)]) {
      await app().repo.logSession(app().dog.id, 'sit', { practicedOn: day, result: 'good', reps: 20 });
    }
    await signOut();
    await signIn(JOE);
    await go('/progress');
    assert.equal(h1(), 'Progress');
    const card = $('[data-student="jessiablue"]');
    assert.ok(text(card).includes('Dogs: Rex'), 'student cards show their dogs');
    await rendered(() => $('a', card).click(), `/progress/student/${ids.jessia}`);
    assert.equal(h1(), 'Jessia Blue');
    assert.ok($('[data-levels-help]'), 'the levels are explained');
    const sitRow = $('[data-level="not_started"] [data-command="sit"]');
    assert.ok(sitRow, 'Sit is listed under its level');
    assert.ok($('[data-suggested="mastered"]', sitRow), 'with a suggested level from practice');
    await rendered(() => $('a', sitRow).click(), '/training/sit');
    assert.equal($('main .back-link').getAttribute('href'), `#/progress/student/${ids.jessia}?dog=${app().dog.id}`, 'Back returns to the student');
    assert.ok(text($('[data-suggestion]')).includes('Mastered') && text($('[data-suggestion]')).includes('Good, Good, Good'));
    await rendered(() => $('[data-action="use-suggestion"]').click());
    await waitFor(() => $('input[name="state"][value="mastered"]').checked, { message: 'level set' });
    assert.ok(!$('[data-suggestion]'), 'no suggestion once it matches');
    // Needs improvement is a level, and the Library list counts it.
    pickRadio('state', 'needs_improvement');
    await waitFor(() => toastText().includes('Progress set to Needs improvement'), { message: 'needs improvement saved' });
    await go('/training');
    const chip = byText('main [data-value="needs_improvement"]', 'Needs improvement');
    assert.ok(text(chip).includes('(1)'), 'the filter shows how many');
    chip.click();
    await waitFor(() => $$('main .command-card').length === 1, { message: 'filtered' });
    assert.ok($('.command-card[data-command="sit"]'));
  });

  test('times follow the clock in Settings, including the time picker', async () => {
    await go('/settings');
    pickRadio('hour12', '24');
    await waitFor(() => toastText().includes('Clock format updated'), { message: 'clock saved' });
    await go(`/task/new?date=${T}`);
    setChecked(control('Any time of day'), false);
    const picker = control('Time').closest('.time-picker');
    assert.equal(picker.dataset.clock, '24');
    assert.ok(!$('[data-part="ampm"]', picker), 'no AM/PM on the 24-hour clock');
    assert.ok([...control('Time').options].some((o) => o.textContent === '14'));
    setValue(control('Title'), 'Vet visit');
    pickRadio('category', 'appointment');
    setTime(control('Time'), '14:30');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    await go(`/calendar?view=day&date=${T}`);
    assert.ok(text(byText('.task-row', 'Vet visit')).includes('14:30'));
    await go('/settings');
    pickRadio('hour12', '12');
    await waitFor(() => app().settings.hour12 === true, { message: 'back to 12-hour' });
    await go(`/calendar?view=day&date=${T}`);
    assert.ok(text(byText('.task-row', 'Vet visit')).includes('2:30 PM'));
    await go(`/task/new?date=${T}`);
    setChecked(control('Any time of day'), false);
    assert.equal(control('Time').closest('.time-picker').dataset.clock, '12');
  });

  test('a video can be added quickly from a link, and the Library says where it comes from', async () => {
    await go('/training/down');
    byText('main button', 'Add video').click();
    const dlg = await openDialog();
    setValue(control('Video link', dlg), 'https://youtu.be/dQw4w9WgXcQ');
    await waitFor(() => text(dlg).includes('Recognized: YouTube'), { message: 'link recognized' });
    await rendered(() => byText('button', 'Save video', dlg).click(), '/training/down');
    assert.ok(text($('[data-video-source]')).includes('YouTube'));
    await go('/training');
    assert.equal(text($('.command-card[data-command="down"] [data-video-badge]')), 'YouTube video');
  });
});

// ---------------------------------------------------------------------------

const results = await run(document.getElementById('out'), { title: 'End-to-end tests', timeoutMs: 60000 });
// Clean up the temporary databases.
frame.src = 'about:blank';
await sleep(100);
for (const name of [DB, DB2, DB3]) indexedDB.deleteDatabase(name);
results.cleanedUp = true;
