// End-to-end tests. They load the real app in an iframe with its own temporary
// database, sign in as made-up teacher and student accounts, click and type
// like a person would, reload to check persistence, and inspect layout and
// accessibility at several screen widths.
import { describe, test, assert, run } from './runner.js';
import { today, addDays, addMonths, formatDate, startOfWeek } from '../src/lib/dates.js';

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

/** The real control behind the focused element: the app's pickers put a button in front of drop-downs, dates and times. */
function focusedControl() {
  const a = doc().activeElement;
  const id = a?.dataset?.pickerFor;
  return id ? doc().getElementById(id) : a;
}

function setValue(el, value) {
  el.value = value;
  el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
  el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
}

/** Sets a time box found through its label. The app's time panel sits in front of a real time input, which holds the value. */
function setTime(el, value) {
  if (el.type !== 'time') throw new Error('Not a time box');
  setValue(el, value);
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
 * A short real video for playback tests: the 2-second sample in tests/fixtures
 * (WebM, or MP4 for browsers without WebM). Only if that file can't be loaded
 * is one recorded from a canvas: a recording made on a busy computer can hold
 * so few frames that the browser can't play it, which made this test flaky.
 * @returns {Promise<{blob: Blob, name: string}>}
 */
async function makeTestVideo() {
  const probe = document.createElement('video');
  const name = probe.canPlayType('video/webm') ? 'sit-demo.webm' : 'sit-demo.mp4';
  const res = await fetch(`fixtures/${name}`).catch(() => null);
  if (res && res.ok) return { blob: await res.blob(), name };
  if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.('video/webm')) {
    return { blob: await makeWebm(), name: 'sit-demo.webm' };
  }
  throw new Error(`Sample video ${name} could not be loaded (${res ? res.status : 'network error'})`);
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
  assert.match(control('One-time PIN', dlg).value, /^\d{6}$/, 'a one-time PIN is already filled in');
  setValue(control('One-time PIN', dlg), person.pin);
  const add = byText('button', 'Add account', dlg);
  const pressEnter = () => control('One-time PIN', dlg).dispatchEvent(new (win().KeyboardEvent)('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  if (enter) pressEnter(); else add.click();
  if (doubleTap) add.click();
  // The teacher is shown what to hand over: the sign-in name and the PIN.
  const handout = await waitFor(() => $('dialog[open] [data-one-time-pin]'), { message: 'the PIN to hand over' });
  assert.equal(handout.dataset.oneTimePin, person.pin);
  assert.equal(text($('dialog[open] [data-handout-username]')), person.username);
  await rendered(() => byText('dialog[open] button', 'Done').click(), '/people');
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
    $('main form').requestSubmit();
    await waitFor(() => /too easy/.test(text($('[data-error-for="password"]'))), { message: 'easy password refused' });
    assert.equal(await app().auth.countUsers(), 0, 'nothing saved');

    setValue(control('Password'), TEACHER.pin);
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
    assert.equal(h1(), TEACHER.name, 'Home shows the person\'s real name, not their sign-in name');
    assert.equal(text($('main [data-home-dog]')), 'Rex', 'and the dog\'s name under it');
    assert.ok(!text($('main .hello')).includes(TEACHER.username), 'the sign-in name is not on Home');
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
    assert.ok($('main h1').textContent.includes('Blue Star'), '"Blue Star" never splits across lines');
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
    assert.equal(focusedControl()?.getAttribute('name'), 'student', 'focus stays on the filter');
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
    await rendered(() => byText('main button', 'Send comment').click());
    await waitFor(() => $$('.feedback-item').length === 1, { message: 'feedback listed' });
    assert.ok(byText('main button', 'Mark done'), 'feedback does not complete the task');

    // On an Everyone task the teacher picks which student it is for.
    await go(`/task/${state.breakfastId}?d=${addDays(T, 1)}`);
    setValue($('main select[name="studentId"]'), state.ids.bravo);
    setValue($('main textarea[name="body"]'), 'Bravo: try feeding after the walk.');
    await rendered(() => byText('main button', 'Send comment').click());
    await waitFor(() => $$('.feedback-item').length === 1, { message: 'feedback for Bravo' });
    assert.ok(text($('.feedback-item')).includes(`for ${BRAVO.name}`));
  });

  test('a student sees only their tasks and feedback, and cannot change teacher tasks', async () => {
    await signOut();
    await signIn(ALPHA);
    assert.equal(text($('#fb-home-h')), 'Comments', 'student Home has the same Comments card as teachers');
    assert.ok($('main [data-home-comments] [data-action="reply"]'), 'each comment has a Reply link');
    assert.ok($('main [data-action="add-task"]'), 'students can add a task from Home');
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
    await rendered(() => byText('main button', 'Send comment').click());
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
    assert.equal($$('.command-card').length, 64, 'built-in commands are listed');
    assert.ok(text(main()).includes('Sample'), 'samples are clearly labeled');
    assert.equal($$('.command-card [data-manual]').length, 51, "the Handler Manual's commands are labeled");
    assert.equal(text($('.command-card[data-command="sit"] [data-manual]')), 'Handler Manual');
    assert.ok(!$('.command-card[data-command="wait"] [data-manual]'), 'a sample is not');
    setValue($('main input[type=search]'), 'sit');
    // Search also looks inside steps, so "sit" finds Sit plus commands whose steps mention a sit.
    await waitFor(() => $('.command-card[data-command="sit"]') && $$('.command-card').length < 64, { message: 'search results' });
    assert.ok(!$('.command-card[data-command="open-door"]'), 'unrelated commands are filtered out');
    assert.match(text($('main [role="status"]')), /^Showing \d+ commands?$/);
    $('[data-fav="sit"]').click();
    await waitFor(() => $('[data-fav="sit"]')?.getAttribute('aria-pressed') === 'true', { message: 'favorite' });
    byText('.filter-chip', 'Favorites').click();
    await waitFor(() => $$('.command-card').length === 1, { message: 'favorites filter' });

    await rendered(() => $('.command-card[data-command="sit"] h3 a').click(), '/training/sit');
    assert.equal(h1(), 'Sit');
    assert.equal(text($('[data-manual-pages]')), "From Blue Star's Handler Manual, pages 69 to 70.");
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
    // The length check starts as soon as a file is chosen, and a person sees
    // its result before tapping Save. It can take a few seconds the first time
    // a device plays a video (the app gives up after 10).
    await waitFor(() => text($('[data-video-status]', vdlg)).startsWith('Selected:'), { timeout: 12000, message: 'length check' });
    await rendered(() => byText('button', 'Save video', vdlg).click(), '/training/sit');
    await dialogClosed();
    assert.ok(text($('[data-video-source]')).includes('Stored on this device'), 'and where it now comes from');
    // "Loading video…" shows while the file is read back from storage.
    const video = await waitFor(() => $('main video'), { timeout: 10000, message: 'video element' });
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

  test('a stored video can be up to 1:30 long, and a longer one is refused with a clear message', async () => {
    if (!document.createElement('video').canPlayType('video/webm')) return; // the length fixtures are WebM
    const load = async (name) => new (win().File)([await (await fetch(`fixtures/${name}`)).blob()], name, { type: 'video/webm' });
    await go('/training/come/edit');
    assert.ok(text(main()).includes('Up to 1:30 long'), 'the limit is shown next to the file picker');
    pickRadio('videoMode', 'file');
    const status = () => text($('[data-video-status]'));
    setFiles($('input[type=file][accept="video/*"]'), [await load('length-95s.webm')]);
    await waitFor(() => status().includes('1:35 long'), { timeout: 10000, message: 'length warning' });
    assert.ok($('[data-video-status]').classList.contains('field-error'));
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="video"]')).includes('Videos can be up to 1:30'), { message: 'save refused' });
    assert.equal(main().dataset.path, '/training/come/edit', 'still on the form');
    assert.equal((await app().repo.getCommand('come')).video.type, 'none', 'nothing was stored');
    // Cancelling the file dialog clears the box: the old message goes too.
    setFiles($('input[type=file][accept="video/*"]'), []);
    assert.equal(status(), '', 'no file chosen, and Come has no stored video');
    assert.ok(!$('[data-video-status]').classList.contains('field-error'));

    setFiles($('input[type=file][accept="video/*"]'), [await load('length-88s.webm')]);
    await waitFor(() => status().includes('1:28'), { timeout: 10000, message: 'length shown' });
    assert.ok(!$('[data-video-status]').classList.contains('field-error'));
    const assetsBefore = (await app().db.getAll('videoAssets')).length;
    const form = $('main form');
    const submitBtn = $('button[type=submit]', form);
    let afterFirst = null;
    await rendered(() => {
      form.requestSubmit();
      afterFirst = [submitBtn.disabled, text(submitBtn)];
      form.requestSubmit(); // a second tap while the first save is still going
    }, '/training/come');
    assert.deepEqual(afterFirst, [true, 'Saving…'], 'the button turns off at the first tap');
    assert.equal((await app().db.getAll('videoAssets')).length, assetsBefore + 1, 'one copy of the video is stored');
    const saved = (await app().repo.getCommand('come')).video;
    assert.equal(saved.type, 'file');
    assert.ok(Math.abs(saved.durationSeconds - 88) < 1.5, `stored length ${saved.durationSeconds}`);
    await waitFor(() => $('main video'), { message: 'stored video plays' });
    // Put the sample back so later tests see one stored video, as before.
    const come = await app().repo.getCommand('come');
    await app().repo.saveCommand({ ...come, video: { type: 'none' } });
    assert.equal(await app().repo.getVideoAsset(saved.assetId), undefined);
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
    assert.equal(h1(), TEACHER.name);
    assert.equal(text($('main [data-home-dog]')), 'Rex');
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
    // Text can be made smaller as well as bigger, and each step changes the size.
    const px = () => parseFloat(win().getComputedStyle(doc().documentElement).fontSize);
    const sizes = {};
    for (const size of ['xsmall', 'small', 'normal', 'large', 'xlarge']) {
      pickRadio('textSize', size);
      await waitFor(() => doc().documentElement.dataset.textSize === size, { message: `text size ${size}` });
      sizes[size] = px();
    }
    assert.ok(sizes.xsmall < sizes.small && sizes.small < sizes.normal && sizes.normal < sizes.large && sizes.large < sizes.xlarge, JSON.stringify(sizes));
    assert.equal(sizes.normal, 18);
    pickRadio('textSize', 'xsmall');
    await waitFor(() => doc().documentElement.dataset.textSize === 'xsmall', { message: 'extra small' });
    await loadApp('/settings');
    assert.equal(doc().documentElement.dataset.textSize, 'xsmall', 'smaller text persists');
    assert.ok($('input[name="textSize"][value="xsmall"]').checked);
    // Tap targets keep their size, and typing fields stay 16px so phones don't zoom in.
    const chip = $('input[name="textSize"][value="xsmall"]').closest('label').getBoundingClientRect();
    assert.ok(chip.height >= 44, `chip height ${chip.height}`);
    await go('/training/new');
    const name = control('Command name');
    assert.ok(parseFloat(win().getComputedStyle(name).fontSize) >= 16, 'typing field stays at least 16px');
    await go('/settings');
    pickRadio('textSize', 'normal');
    await waitFor(() => doc().documentElement.dataset.textSize === 'normal', { message: 'text size reset' });

    // The 0% to 100% slider: 0% is 12px, 50% is Normal, 100% is 26px, and it is saved.
    const slider = control('Text size (0% to 100%)');
    assert.equal(slider.value, '50', 'Normal sits at 50');
    setValue(slider, '0');
    await waitFor(() => px() === 12, { message: `slider 0 gives 12px, got ${px()}` });
    assert.equal(doc().documentElement.dataset.textSize, 'xsmall', 'small slider sizes keep typing fields at 16px');
    setValue(slider, '100');
    await waitFor(() => px() === 26, { message: `slider 100 gives 26px, got ${px()}` });
    await waitFor(async () => (await app().repo.getSettings()).textScale === 100, { message: 'slider saved' });
    await loadApp('/settings');
    assert.equal(px(), 26, 'slider size persists');
    assert.equal(control('Text size (0% to 100%)').value, '100');
    // 26px is not one of the named sizes, so none of them is ticked, and
    // tapping one applies that size and ends the slider size.
    assert.ok(![...doc().querySelectorAll('input[name="textSize"]')].some((r) => r.checked), 'no named size is ticked between sizes');
    pickRadio('textSize', 'xlarge');
    await waitFor(() => Math.abs(px() - 23.4) < 0.05, { message: `Extra large after the slider gives 23.4px, got ${px()}` });
    await waitFor(async () => (await app().repo.getSettings()).textScale === null, { message: 'the slider size is cleared' });
    assert.equal(control('Text size (0% to 100%)').value, '84', 'the slider moves to Extra large');
    // A slider value left over from elsewhere (a backup, or a size picked on an
    // older version) never overrides the named size the device has.
    await app().repo.updateSettings({ textSize: 'large', textScale: 5 });
    await loadApp('/settings');
    assert.ok(Math.abs(px() - 20.7) < 0.05, `a leftover slider value is ignored, got ${px()}`);
    assert.ok($('input[name="textSize"][value="large"]').checked, 'Large is ticked and in effect');
    pickRadio('textSize', 'normal');
    await waitFor(() => px() === 18, { message: 'a named size replaces the slider size' });
    assert.equal(control('Text size (0% to 100%)').value, '50');

    // It reads as a percentage, and A- and A+ move it 5% at a time.
    assert.equal(text($('[data-text-scale-value]')), '50%');
    assert.equal(control('Text size (0% to 100%)').getAttribute('aria-valuetext'), '50% (Normal)', 'screen readers hear the percent and the named size');
    $('[data-text-scale-step="5"]').click();
    await waitFor(() => text($('[data-text-scale-value]')) === '55%' && Math.abs(px() - 18.8) < 0.05, { message: `A+ gives 55%, 18.8px, got ${text($('[data-text-scale-value]'))} ${px()}` });
    assert.equal(control('Text size (0% to 100%)').value, '55');
    await waitFor(async () => (await app().repo.getSettings()).textScale === 55, { message: 'A+ saved' });
    assert.ok(![...doc().querySelectorAll('input[name="textSize"]')].some((r) => r.checked), 'no quick size is ticked at 55%');
    $('[data-text-scale-step="-5"]').click();
    $('[data-text-scale-step="-5"]').click();
    await waitFor(() => text($('[data-text-scale-value]')) === '45%' && Math.abs(px() - 17.4) < 0.05, { message: `A- twice gives 45%, 17.4px, got ${px()}` });
    await waitFor(async () => (await app().repo.getSettings()).textScale === 45, { message: 'A- saved once it stops' });
    setValue(control('Text size (0% to 100%)'), '0');
    await waitFor(() => $('[data-text-scale-step="-5"]').getAttribute('aria-disabled') === 'true' && px() === 12, { message: 'A- is off at 0%' });
    assert.equal($('[data-text-scale-step="5"]').getAttribute('aria-disabled'), 'false');
    $('[data-text-scale-step="-5"]').click();
    await sleep(50);
    assert.equal(control('Text size (0% to 100%)').value, '0', 'A- at 0% does nothing');
    for (const b of $$('[data-text-scale-step]')) {
      const r = b.getBoundingClientRect();
      assert.ok(r.width >= 44 && r.height >= 44, `A- and A+ are big enough to tap: ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    pickRadio('textSize', 'normal');
    await waitFor(() => px() === 18 && text($('[data-text-scale-value]')) === '50%', { message: 'back to Normal, 50%' });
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
  test("a page that was just opened has no focus ring on its heading; moving to another page focuses that page's heading", async () => {
    await loadApp('/training');
    await waitFor(() => main().dataset.path === '/training', { message: 'Library' });
    assert.ok(doc().activeElement?.tagName !== 'H1', 'the heading is not focused right after opening');
    await go('/settings');
    assert.equal(doc().activeElement, $('main h1'), "Settings' heading has focus");
  });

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
    assert.equal((await app().db.getAll('trainingCommands')).length, 64, 'and the built-in commands');
  });

  test('first-run setup can add monthly heartworm and flea/tick prevention', async () => {
    setValue(control('Your name'), TEACHER.name);
    setValue(control('Sign-in name'), TEACHER.username);
    setValue(control('Password'), TEACHER.pin);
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

describe('progress for each student', () => {
  const SIT_NOTE = 'Work on a faster sit at the door.';
  const ALPHA_PRACTICE = 'Alpha practice: sat on the second cue';
  const ALPHA_HOMEWORK = 'Alpha homework: Rex pulls near the yard.';
  const BRAVO_PRACTICE = 'Bravo practice: down from a stand';
  const REVIEW = 'Try a shorter leash and stop when he pulls.';
  /** A command's row under its level on a student's Progress page. */
  const commandRow = (level, id) => $(`[data-level="${level}"] [data-command="${id}"]`);
  const recent = () => $('#recent-h').closest('section');
  const notes = () => $('[data-notes]');

  /** Logs one practice on a command as whoever is signed in. */
  async function logPractice(commandId, result, minutes, note) {
    await go(`/training/${commandId}`);
    byText('main button', 'Log practice').click();
    const dlg = await openDialog();
    pickRadio('result', result, dlg);
    setValue(control('Minutes practiced', dlg), minutes);
    setValue(control('Note', dlg), note);
    await rendered(() => byText('button', 'Save practice', dlg).click(), `/training/${commandId}`);
  }

  test('a student sees the commands they are working on, their notes, and what they logged', async () => {
    // "Delete all data" above started over, so add the students again. They
    // are new accounts, so each signs in with the one-time PIN once more.
    await go('/people');
    delete ALPHA.password;
    delete BRAVO.password;
    await addPerson(ALPHA);
    await addPerson(BRAVO);
    const users = await app().db.getAll('users');
    state.ids.teacher = users.find((u) => u.username === TEACHER.username).id;
    state.ids.alpha = users.find((u) => u.username === ALPHA.username).id;
    state.ids.bravo = users.find((u) => u.username === BRAVO.username).id;

    await go('/training/sit');
    pickRadio('state', 'needs_improvement');
    await waitFor(() => toastText().includes('Progress set to Needs improvement'), { message: 'progress saved' });
    setValue(control('Training notes'), SIT_NOTE);
    byText('main button', 'Save notes').click();
    await waitFor(() => toastText().includes('Notes saved'), { message: 'notes saved' });

    await signOut();
    await signIn(ALPHA);
    await logPractice('sit', 'okay', '15', ALPHA_PRACTICE);
    await go('/library/homework');
    setValue(control('Comments and concerns'), ALPHA_HOMEWORK);
    await rendered(() => $('[data-action="save-homework"]').click(), '/library/homework');

    await go('/progress');
    assert.equal(h1(), ALPHA.name, 'a student goes straight to their own page');
    assert.equal(text($('main .eyebrow')), 'My progress');
    assert.ok(!$('[data-student]'), 'students get no student list');
    const sit = commandRow('needs_improvement', 'sit');
    assert.ok(sit, 'Sit is listed under Needs improvement');
    assert.equal(text($('.badge', sit)), 'Needs improvement');
    assert.ok(text(sit).includes('Last practiced today') && text(sit).includes('1 by you'), text(sit));
    assert.ok(text(notes()).includes(SIT_NOTE), 'the training note for the command');
    assert.ok(text(notes()).includes(ALPHA_HOMEWORK), 'their homework comment');
    const logged = byText('[data-history="training"]', 'Sit', recent());
    assert.ok(text(logged).includes('Okay') && text(logged).includes('15 min'), text(logged));
    assert.ok(text(logged).includes(ALPHA_PRACTICE), 'what they wrote when they logged it');
  });

  test("a student's page shows only what they logged, and another student's page stays closed", async () => {
    await signOut();
    await signIn(BRAVO);
    await logPractice('down', 'good', '12', BRAVO_PRACTICE);
    await go('/progress');
    assert.equal(h1(), BRAVO.name);
    const down = commandRow('not_started', 'down');
    assert.ok(down && text(down).includes('1 by you'), 'a command they practiced shows their practice');
    assert.ok(text(recent()).includes(BRAVO_PRACTICE));
    assert.ok(!text(main()).includes(ALPHA_PRACTICE), "another student's practice is not on their page");
    assert.ok(!text(notes()).includes(ALPHA_HOMEWORK), "another student's homework stays private");
    assert.ok(text(notes()).includes(SIT_NOTE), "the dog's training notes are shared");
    await go(`/progress/student/${state.ids.alpha}`);
    assert.ok(h1() !== ALPHA.name, "another student's page does not open");
    assert.ok(!text(main()).includes(ALPHA_PRACTICE) && !text(main()).includes(ALPHA_HOMEWORK));
  });

  test('a teacher picks a student and sees only that student', async () => {
    await signOut();
    await signIn(TEACHER);
    const week = startOfWeek(T, 1);
    await go(`/library/homework?week=${week}&student=${state.ids.alpha}`);
    setValue(control('Your review for the student'), REVIEW);
    await rendered(() => $('[data-action="save-review"]').click(), '/library/homework');

    await go('/progress');
    assert.equal(h1(), 'Progress');
    assert.deepEqual($$('[data-student]').map((c) => c.dataset.student).sort(), [ALPHA.username, BRAVO.username]);
    const alphaCard = $(`[data-student="${ALPHA.username}"]`);
    assert.ok(text(alphaCard).includes('Practice this week: 1 session'), text(alphaCard));
    assert.ok(text(alphaCard).includes('1 needs improvement'));
    await rendered(() => $('a', alphaCard).click(), `/progress/student/${state.ids.alpha}`);
    assert.equal(h1(), ALPHA.name);
    assert.equal($('main .back-link').getAttribute('href'), '#/progress', 'Back returns to the student list');
    const sit = commandRow('needs_improvement', 'sit');
    const badge = $('.badge', sit);
    assert.equal(text(badge), 'Needs improvement');
    assert.ok(badge.classList.contains('badge-danger'), 'in the danger color');
    assert.ok(text(sit).includes(`1 by ${ALPHA.name}`), text(sit));
    assert.ok(text(recent()).includes(ALPHA_PRACTICE), 'the practice note shows');
    assert.ok(!text(recent()).includes(BRAVO_PRACTICE), "another student's practice does not");
    assert.ok(text(notes()).includes(SIT_NOTE) && text(notes()).includes(ALPHA_HOMEWORK) && text(notes()).includes(REVIEW), text(notes()));
    assert.equal($('[data-note-week] a', notes()).getAttribute('href'), `#/library/homework?week=${week}&student=${encodeURIComponent(state.ids.alpha)}`);
    assert.ok($('[data-note-command="sit"] a', notes()).getAttribute('href').startsWith('#/training/sit?'));

    await go(`/progress/student/${state.ids.bravo}`);
    assert.equal(h1(), BRAVO.name);
    assert.ok(text(commandRow('not_started', 'down')).includes(`1 by ${BRAVO.name}`));
    assert.ok(text(recent()).includes(BRAVO_PRACTICE));
    assert.ok(!text(recent()).includes(ALPHA_PRACTICE));
    assert.ok(!text(notes()).includes(ALPHA_HOMEWORK));
  });

  test("one student's progress fits a phone and reads well in light and dark themes", async () => {
    await go(`/progress/student/${state.ids.alpha}`);
    frame.style.width = '375px';
    await sleep(80);
    const root = doc().documentElement;
    const theme = root.dataset.theme;
    try {
      const over = root.scrollWidth - root.clientWidth;
      assert.ok(over <= 1, `no sideways scrolling (${over}px)`);
      assert.deepEqual(audit(), []);
      for (const t of ['light', 'dark']) {
        root.dataset.theme = t;
        const sit = commandRow('needs_improvement', 'sit');
        for (const el of [$('.badge', sit), $('.person-sub', sit), $('.note-body', notes()), $('[data-history] .note-body', recent())]) {
          const cs = win().getComputedStyle(el);
          // The nearest background that is not see-through.
          let bg = cs.backgroundColor;
          for (let p = el.parentElement; p && /rgba\(0, 0, 0, 0\)|transparent/.test(bg); p = p.parentElement) bg = win().getComputedStyle(p).backgroundColor;
          const ratio = contrast(cs.color, bg);
          assert.ok(ratio >= 4.5, `${t} ${el.className}: contrast ${ratio.toFixed(2)}:1`);
        }
      }
    } finally {
      root.dataset.theme = theme;
      frame.style.width = '1024px';
      await sleep(80);
    }
  });
});

// ---------------------------------------------------------------------------
// The app-drawn pickers (src/ui/pickers.js), the military-time setting, and
// the Needs improvement level. These run after "danger zone" and "progress
// for each student", so the device has one teacher (signed in), Rex, and the
// students Alpha and Bravo.

/** The app's button in front of a hidden drop-down, date or time box. */
function pickerButton(native) {
  const btn = $(`[data-picker-for="${native.id}"]`);
  if (!btn) throw new Error(`No picker button for #${native.id}`);
  return btn;
}
/** The panel a picker button opens. */
const panelOf = (btn) => doc().getElementById(btn.getAttribute('aria-controls'));
const isOpen = (pop) => pop.matches(':popover-open');
const pickerClosed = (pop) => waitFor(() => !isOpen(pop) && $(`[aria-controls="${pop.id}"]`).getAttribute('aria-expanded') === 'false', { message: 'the panel to close' });
async function focusOn(el, what) {
  try {
    await waitFor(() => doc().activeElement === el, { message: `focus on ${what}` });
  } catch (e) {
    throw new Error(`${e.message}; it is on ${doc().activeElement?.outerHTML.slice(0, 100)}`);
  }
}

/** Opens a picker with a tap on its button, and returns the panel. */
async function openPicker(native) {
  const btn = pickerButton(native);
  const pop = panelOf(btn);
  btn.click();
  await waitFor(() => isOpen(pop) && btn.getAttribute('aria-expanded') === 'true', { message: `the panel for ${accessibleName(btn)} to open` });
  // Let its short slide-in finish, so measured positions are final.
  await Promise.all(pop.getAnimations().map((a) => a.finished.catch(() => {})));
  return pop;
}

/**
 * Presses a key on the focused element, as a keyboard does. Enter on a
 * button also clicks it, as the browser does when nothing stops it.
 */
function press(key, opts = {}) {
  const el = doc().activeElement;
  const e = new (win().KeyboardEvent)('keydown', { key, bubbles: true, cancelable: true, ...opts });
  el.dispatchEvent(e);
  if (key === 'Enter' && !e.defaultPrevented && el.tagName === 'BUTTON') el.click();
  return e;
}

/** The one button in `root` whose text is exactly `label` (so "2" never finds "12"). */
function cell(root, label) {
  const found = $$('button', root).filter((b) => text(b) === label);
  if (found.length !== 1) throw new Error(`Expected one "${label}" button, found ${found.length}`);
  return found[0];
}

/** Counts the input and change events a control fires. */
function countEvents(el) {
  const n = { input: 0, change: 0 };
  el.addEventListener('input', () => { n.input += 1; });
  el.addEventListener('change', () => { n.change += 1; });
  return n;
}

/** Runs fn with the app at a screen width, then puts the width back. */
async function atWidth(width, fn) {
  frame.style.width = `${width}px`;
  await sleep(80);
  try { return await fn(); } finally {
    frame.style.width = '1024px';
    await sleep(80);
  }
}

const longDate = (d) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

describe('pickers', () => {
  test('the task form Time box opens an app-drawn clock in the 12-hour format', async () => {
    assert.equal(app().settings.hour12, true, '12-hour is the default');
    await go(`/task/new?date=${T}`);
    const time = control('Time');
    assert.equal(time.type, 'time', 'the real time box is still in the form');
    assert.ok(time.classList.contains('picker-native') && time.getAttribute('aria-hidden') === 'true' && time.tabIndex === -1,
      'it is hidden and out of the Tab order');
    const btn = pickerButton(time);
    assert.ok(btn.closest('[data-picker="time"]').contains(time), 'the button stands in front of it');
    assert.equal(btn.type, 'button', 'the button never submits the form');
    assert.equal(btn.getAttribute('aria-haspopup'), 'dialog');
    assert.ok(btn.disabled, 'off while "Any time of day" is ticked');
    setChecked(control('Any time of day'), false);
    assert.ok(!btn.disabled, 'on once it is unticked');
    assert.equal(time.value, '08:00');
    assert.equal(text(btn), '8:00 AM', "the button shows the time in the app's format");
    assert.equal(btn.getAttribute('role'), 'combobox', 'a combobox: the label is its name and the time its value');
    assert.equal(accessibleName(btn), 'Time', 'its name is the label');
    assert.equal(doc().activeElement, btn, 'focus goes to the button, not the hidden box');

    // With the keyboard: Enter opens, arrows move, Enter picks the hour, then the minute.
    press('Enter');
    const pop = panelOf(btn);
    await waitFor(() => isOpen(pop), { message: 'Enter on the button opens the clock' });
    assert.equal(doc().activeElement.dataset.v, '8', 'focus starts on the saved hour');
    press('ArrowRight');
    assert.equal(text(doc().activeElement), '9', 'ArrowRight moves to the next hour');
    press('Enter');
    assert.equal(time.value, '09:00');
    assert.equal(text(doc().activeElement), ':00', 'after the hour, focus moves to the minutes');
    press('ArrowRight');
    press('Enter');
    await pickerClosed(pop);
    assert.equal(time.value, '09:05');
    assert.equal(text(btn), '9:05 AM');
    await focusOn(btn, 'the Time button after the keyboard');

    // With taps.
    const events = countEvents(time);
    await openPicker(time);
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.equal(btn.getAttribute('aria-controls'), pop.id);
    assert.equal(pop.getAttribute('role'), 'dialog');
    assert.equal(pop.getAttribute('aria-label'), 'Choose a time');
    assert.ok(pop.contains(doc().activeElement), 'focus moves into the panel');
    const hours = $('[role="group"][aria-label="Hour"]', pop);
    const minutes = $('[role="group"][aria-label="Minute"]', pop);
    const period = $('[role="group"][aria-label="AM or PM"]', pop);
    assert.deepEqual($$('button', hours).map(text), ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'], 'hours 1 to 12');
    assert.ok(!$('.picker-period-row', pop).hidden && period.getClientRects().length > 0, 'AM and PM show');
    assert.deepEqual($$('button', period).map(text), ['AM', 'PM']);
    assert.deepEqual($$('button', minutes).map(text), Array.from({ length: 12 }, (_, i) => `:${String(i * 5).padStart(2, '0')}`), 'minutes in fives');
    assert.equal(cell(hours, '9').getAttribute('aria-pressed'), 'true', 'the saved hour is marked');
    assert.equal(cell(minutes, ':05').getAttribute('aria-pressed'), 'true', 'and the minute');
    assert.equal(cell(period, 'AM').getAttribute('aria-pressed'), 'true');
    assert.equal(text($('.picker-time-preview', pop)), '9:05 AM');

    cell(hours, '2').click();
    assert.equal(time.value, '02:05', 'the hour is written to the real box, keeping the minutes');
    assert.ok(isOpen(pop), 'still open after the hour');
    cell(period, 'PM').click();
    assert.equal(time.value, '14:05');
    assert.ok(isOpen(pop), 'still open after PM');
    assert.equal(cell(period, 'PM').getAttribute('aria-pressed'), 'true');
    assert.equal(cell(hours, '2').getAttribute('aria-pressed'), 'true', 'the hour stays marked');
    assert.equal(text($('.picker-time-preview', pop)), '2:05 PM');
    cell(minutes, ':30').click();
    await pickerClosed(pop);
    assert.equal(time.value, '14:30');
    assert.equal(text(btn), '2:30 PM');
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(events, { input: 3, change: 3 }, 'each choice fires input and change once, as typing would');
    await focusOn(btn, 'the Time button');

    // A missing time is reported on the button, and focus goes to it.
    setValue(control('Title'), 'Afternoon walk');
    pickRadio('category', 'walk');
    setValue(time, '');
    assert.equal(text(btn), 'Choose a time', 'an empty time says so');
    $('main form').requestSubmit();
    await waitFor(() => btn.getAttribute('aria-invalid') === 'true', { message: 'the time button marked invalid' });
    assert.ok(text($('[data-error-for="time"]')).includes('Any time of day'));
    await focusOn(btn, 'the Time button with the problem');
    assert.equal(await findTask('Afternoon walk'), undefined, 'nothing saved');
    setValue(time, '14:30');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    assert.equal((await findTask('Afternoon walk')).time, '14:30', 'the picked time is saved');
    await go(`/calendar?view=day&date=${T}`);
    assert.ok(text(byText('.task-row', 'Afternoon walk')).includes('2:30 PM'));
  });

  test('military time: the 24-hour setting changes the clock panel and every time shown', async () => {
    const task = await findTask('Afternoon walk');
    await go('/settings');
    const choice = pickRadio('hour12', '24');
    assert.ok(text(choice.closest('label')).startsWith('Military time, 24-hour'), 'the setting says military time');
    await waitFor(() => app().settings.hour12 === false, { message: 'the setting to save' });
    await waitFor(() => toastText().includes('Times now show as military time'), { message: 'confirmation' });
    try {
      await go(`/calendar?view=day&date=${T}`);
      const row = text(byText('.task-row', 'Afternoon walk'));
      assert.ok(row.includes('14:30') && !/\b(AM|PM)\b/.test(row), `the task row: ${row}`);
      await go(`/calendar?view=month&date=${T}`);
      $(`a.day-cell[data-date="${T}"]`).click();
      const menu = await openDialog();
      const item = text(byText('.date-menu-tasks li', 'Afternoon walk', menu));
      assert.ok(item.includes('14:30') && !/\b(AM|PM)\b/.test(item), `the calendar's date menu: ${item}`);
      menu.dispatchEvent(new (win().Event)('cancel', { cancelable: true }));
      await dialogClosed();
      await go(`/task/${task.id}?d=${T}`);
      assert.ok(text(main()).includes('14:30') && !text(main()).includes('2:30 PM'), 'the task details');
      // When it was done, on the details page and in Progress.
      await rendered(() => byText('main button', 'Mark done').click());
      const doneAt = text(main()).match(/Done at (\d\d:\d\d)(\s*[AP]M)?/);
      assert.ok(doneAt && !doneAt[2], `the details say when it was done in 24-hour time (${doneAt && doneAt[0]})`);
      await go('/progress/overview?range=7');
      assert.ok(text(byText('.history-item', 'Afternoon walk')).includes(`at ${doneAt[1]}`), 'and so does Progress');
      await go(`/calendar?view=day&date=${T}`);
      await rendered(() => $('.check', byText('.task-row', 'Afternoon walk')).click());
      assert.equal($('.check', byText('.task-row', 'Afternoon walk')).getAttribute('aria-pressed'), 'false', 'marked not done again');

      await go(`/task/${task.id}/edit`);
      const time = control('Time');
      const btn = pickerButton(time);
      assert.equal(text(btn), '14:30', 'the time button');
      const pop = await openPicker(time);
      const hours = $('[aria-label="Hour"]', pop);
      assert.deepEqual($$('button', hours).map(text), Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), 'hours 00 to 23');
      assert.ok($('.picker-period-row', pop).hidden, 'no AM or PM');
      assert.equal($$('[aria-label="AM or PM"]', pop).filter((el) => el.getClientRects().length).length, 0, 'none on screen');
      assert.equal(cell(hours, '14').getAttribute('aria-pressed'), 'true');
      assert.equal(text($('.picker-time-preview', pop)), '14:30');
      assert.deepEqual(audit(), [], 'the 24-hour clock passes the same checks');
      cell(hours, '07').click();
      assert.equal(time.value, '07:30');
      cell($('[aria-label="Minute"]', pop), ':15').click();
      await pickerClosed(pop);
      assert.equal(time.value, '07:15');
      assert.equal(text(btn), '07:15');
      // A button already on screen follows the setting.
      await app().repo.updateSettings({ hour12: true });
      await app().reload();
      assert.equal(text(btn), '7:15 AM', 'redrawn in 12-hour');
      await app().repo.updateSettings({ hour12: false });
      await app().reload();
      assert.equal(text(btn), '07:15', 'and back');
    } finally {
      await go('/settings');
      pickRadio('hour12', '12');
      await waitFor(() => app().settings.hour12 === true, { message: '12-hour again' });
    }
    await go(`/calendar?view=day&date=${T}`);
    assert.ok(text(byText('.task-row', 'Afternoon walk')).includes('2:30 PM'), 'back to 12-hour; the edit was not saved');
  });

  test('the Due date box opens a month grid that works with the keyboard', async () => {
    await go(`/task/new?date=${T}`);
    const date = control('Due date');
    assert.equal(date.type, 'date');
    const btn = pickerButton(date);
    assert.equal(text(btn), longDate(T));
    const events = countEvents(date);
    const pop = await openPicker(date);
    assert.equal(pop.getAttribute('role'), 'dialog');
    assert.equal(pop.getAttribute('aria-label'), 'Choose a date');
    const days = () => $$('.picker-day', pop);
    assert.equal(days().length, 42, 'six weeks');
    assert.equal(doc().activeElement.dataset.day, T, 'focus starts on the chosen day');
    assert.equal($('.picker-day.is-selected', pop).dataset.day, T);
    assert.equal($('.picker-day.is-selected', pop).getAttribute('aria-pressed'), 'true');
    assert.ok($('.picker-day.is-today', pop).getAttribute('aria-label').endsWith(', today'), 'today is named');
    assert.equal(days().filter((b) => b.tabIndex === 0).length, 1, 'one Tab stop in the grid');
    assert.ok(byText('button', 'Clear', pop).hidden, 'a required date has no Clear');

    const next = addDays(T, 1);
    press('ArrowRight');
    assert.equal(doc().activeElement.dataset.day, next, 'ArrowRight moves one day (into next month if needed)');
    assert.ok(text($('.picker-cal-title', pop)) === formatDate(next, { month: 'long', year: 'numeric' }), "the title names that day's month");
    assert.equal(days().filter((b) => b.tabIndex === 0).length, 1, 'still one Tab stop');
    assert.equal(date.value, T, 'moving does not choose');
    press('ArrowLeft');
    assert.equal(doc().activeElement.dataset.day, T, 'ArrowLeft moves back');
    press('ArrowDown');
    assert.equal(doc().activeElement.dataset.day, addDays(T, 7), 'ArrowDown moves a week');
    press('ArrowUp');
    press('ArrowRight');
    press('Enter');
    await pickerClosed(pop);
    assert.equal(date.value, next, 'Enter picks the day');
    assert.deepEqual(events, { input: 1, change: 1 });
    assert.equal(text(btn), longDate(next));
    await focusOn(btn, 'the Due date button');

    press('ArrowDown');
    await waitFor(() => isOpen(pop), { message: 'ArrowDown on the button opens the panel' });
    assert.equal(doc().activeElement.dataset.day, next, 'it opens on the chosen date');
    press('PageDown');
    assert.equal(doc().activeElement.dataset.day, addMonths(next, 1), 'PageDown: the same day next month');
    press('Escape');
    await pickerClosed(pop);
    assert.equal(date.value, next, 'Escape changes nothing');
    assert.equal(events.change, 1);
    await focusOn(btn, 'the Due date button after Escape');
  });

  test('a date with a latest day blocks later days, and the grid follows the week setting', async () => {
    await go('/training/sit');
    byText('main button', 'Log practice').click();
    const dlg = await openDialog();
    const date = control('Date', dlg);
    assert.equal(date.max, T, 'practice cannot be in the future');
    let pop = await openPicker(date);
    assert.equal(doc().activeElement.dataset.day, T);
    const tomorrow = $(`.picker-day[data-day="${addDays(T, 1)}"]`, pop);
    if (tomorrow) assert.ok(tomorrow.disabled, 'tomorrow cannot be picked');
    assert.ok($('[aria-label="Next month"]', pop).disabled, 'no next month');
    assert.ok(!$('[aria-label="Previous month"]', pop).disabled, 'earlier months are fine');
    press('ArrowRight');
    assert.equal(doc().activeElement.dataset.day, T, 'ArrowRight stops at today');
    press('ArrowLeft');
    press('Enter');
    await pickerClosed(pop);
    assert.equal(date.value, addDays(T, -1));
    assert.ok(dlg.open, 'the dialog stays open');
    byText('button', 'Cancel', dlg).click();
    await dialogClosed();

    // Weeks start on Monday: so does the month grid.
    await app().repo.updateSettings({ firstDayOfWeek: 1 });
    await app().reload();
    try {
      await go(`/task/new?date=${T}`);
      pop = await openPicker(control('Due date'));
      assert.equal($('.picker-cal-wd', pop).getAttribute('title'), 'Monday');
      const first = $('.picker-day', pop).dataset.day;
      assert.equal(new Date(`${first}T12:00:00`).getDay(), 1, 'the first day shown is a Monday');
      press('Escape');
      await pickerClosed(pop);
    } finally {
      await app().repo.updateSettings({ firstDayOfWeek: 0 });
      await app().reload();
    }
  });

  test('the How often drop-down opens a list that works with the keyboard and by touch', async () => {
    await go(`/task/new?date=${T}`);
    const freq = control('How often');
    assert.equal(freq.tagName, 'SELECT');
    assert.ok(freq.classList.contains('picker-native'));
    const btn = pickerButton(freq);
    assert.equal(btn.getAttribute('role'), 'combobox');
    assert.equal(btn.getAttribute('aria-haspopup'), 'listbox');
    assert.equal(text(btn), 'Does not repeat');
    assert.ok($('.repeat-details').hidden, 'no repeat details yet');
    const events = countEvents(freq);

    btn.focus();
    press('ArrowDown');
    const pop = panelOf(btn);
    await waitFor(() => isOpen(pop), { message: 'ArrowDown opens the list' });
    assert.equal(pop.getAttribute('role'), 'listbox');
    assert.equal(doc().activeElement, pop, 'focus moves to the list');
    const options = $$('[role="option"]', pop);
    assert.deepEqual(options.map(text), ['Does not repeat', 'Daily', 'Weekly', 'Monthly']);
    assert.deepEqual(options.map((o) => o.getAttribute('aria-selected')), ['true', 'false', 'false', 'false']);
    assert.equal(pop.getAttribute('aria-activedescendant'), options[0].id, 'it starts on the chosen option');
    press('ArrowDown');
    assert.equal(pop.getAttribute('aria-activedescendant'), options[1].id, 'ArrowDown moves to Daily');
    assert.equal(freq.value, '', 'moving does not choose');
    press('Enter');
    await pickerClosed(pop);
    assert.equal(freq.value, 'daily', 'Enter chooses Daily');
    assert.deepEqual(events, { input: 1, change: 1 });
    assert.equal(text(btn), 'Daily');
    assert.ok(!$('.repeat-details').hidden, "the form's change handler ran: the repeat details show");
    assert.ok(text(main()).includes('Every day'), 'and the summary updates');
    assert.equal(text($('[data-field="date"] .field-label')), 'Starts on');
    await focusOn(btn, 'the How often button');

    press('Enter');
    await waitFor(() => isOpen(pop), { message: 'Enter opens the list' });
    press('m');
    assert.equal(pop.getAttribute('aria-activedescendant'), $$('[role="option"]', pop)[3].id, 'typing "m" jumps to Monthly');
    press('Escape');
    await pickerClosed(pop);
    assert.equal(freq.value, 'daily', 'Escape keeps the old choice');

    const pop2 = await openPicker(freq);
    byText('[role="option"]', 'Weekly', pop2).click();
    await pickerClosed(pop2);
    assert.equal(freq.value, 'weekly', 'a tap chooses');
    assert.ok(!$('[data-field="weekdays"]').hidden, 'the weekday choices show');

    // Code that sets the real drop-down moves the button too.
    setValue(freq, 'monthly');
    assert.equal(text(btn), 'Monthly');
    assert.ok(!$('[data-field="dayOfMonth"]').hidden);

    // An optional date shows its own empty text and can be cleared.
    const end = control('Ends on');
    const endBtn = pickerButton(end);
    assert.equal(text(endBtn), 'No end date');
    assert.ok(endBtn.querySelector('.picker-value').classList.contains('is-placeholder'));
    let endPop = await openPicker(end);
    byText('button', 'Today', endPop).click();
    await pickerClosed(endPop);
    assert.equal(end.value, T, 'Today picks today');
    assert.equal(text(endBtn), longDate(T));
    endPop = await openPicker(end);
    const clear = byText('button', 'Clear', endPop);
    assert.ok(!clear.hidden, 'an optional date can be cleared');
    clear.click();
    await pickerClosed(endPop);
    assert.equal(end.value, '');
    assert.equal(text(endBtn), 'No end date');
  });

  test('on a phone, panels stay on screen and above the bottom navigation', async () => {
    await atWidth(375, async () => {
      await go(`/task/new?date=${T}`);
      setChecked(control('Any time of day'), false);
      const nav = doc().getElementById('nav');
      const vw = doc().documentElement.clientWidth;
      const vh = win().innerHeight;
      for (const label of ['Due date', 'Time', 'How often']) {
        const native = control(label);
        const btn = pickerButton(native);
        // Put the button just above the bottom bar, where a panel that opens
        // downward would end up under the bar or off the screen.
        win().scrollBy(0, btn.getBoundingClientRect().bottom - (nav.getBoundingClientRect().top - 8));
        await sleep(40);
        const b = btn.getBoundingClientRect();
        const navTop = nav.getBoundingClientRect().top;
        assert.ok(navTop > vh / 2, 'the navigation is along the bottom');
        assert.ok(b.bottom <= navTop && b.bottom > navTop - 60, `${label}: the button is near the bottom (${Math.round(b.bottom)}, bar at ${Math.round(navTop)})`);
        const y = win().scrollY;
        const pop = await openPicker(native);
        await sleep(40);
        const p = pop.getBoundingClientRect();
        const box = `${Math.round(p.left)},${Math.round(p.top)} to ${Math.round(p.right)},${Math.round(p.bottom)} in ${vw}x${vh}, bar at ${Math.round(navTop)}`;
        assert.ok(p.bottom <= navTop + 0.5, `${label}: the panel ends above the bottom bar (${box})`);
        assert.ok(p.top >= 0 && p.left >= 0 && p.right <= vw && p.bottom <= vh, `${label}: the panel is inside the screen (${box})`);
        assert.ok(p.bottom <= b.top + 0.5, `${label}: it opens above its button (${box})`);
        assert.ok(p.height >= 120, `${label}: and is big enough to use (${box})`);
        assert.equal(win().scrollY, y, `${label}: opening does not scroll the page`);
        const at = doc().elementFromPoint(p.left + p.width / 2, p.top + Math.min(p.height / 2, 40));
        assert.ok(at && pop.contains(at), `${label}: nothing covers the panel`);
        press('Escape');
        await pickerClosed(pop);
      }
      // Near the top, the panel opens below its button, and still stops above the bar.
      win().scrollTo(0, 0);
      await go(`/task/new?date=${T}`);
      const date = control('Due date');
      const btn = pickerButton(date);
      win().scrollBy(0, btn.getBoundingClientRect().top - 160);
      await sleep(40);
      const pop = await openPicker(date);
      await sleep(40);
      const p = pop.getBoundingClientRect();
      const navTop = nav.getBoundingClientRect().top;
      assert.ok(p.top >= btn.getBoundingClientRect().bottom - 0.5, 'opens below the button');
      assert.ok(p.bottom <= navTop + 0.5 && p.right <= vw && p.left >= 0, `stays above the bar (${Math.round(p.bottom)}, bar at ${Math.round(navTop)})`);
      // Scrolling the page keeps the panel with its button.
      const gap = p.top - btn.getBoundingClientRect().bottom;
      win().scrollBy(0, 40);
      const before = pop.getBoundingClientRect().top;
      await waitFor(() => pop.getBoundingClientRect().top < before - 30 && Math.abs(pop.getBoundingClientRect().top - btn.getBoundingClientRect().bottom - gap) < 1.5,
        { message: 'the panel to follow its button' });
      press('Escape');
      await pickerClosed(pop);

      // Turning a box off closes its open panel.
      const time = control('Time');
      setChecked(control('Any time of day'), false);
      const timePop = await openPicker(time);
      setChecked(control('Any time of day'), true);
      await pickerClosed(timePop);
      assert.ok(pickerButton(time).disabled, 'and the button is off');
    });
  });

  test('a picker in a dialog opens above it, and Escape closes only the panel', async () => {
    const task = await findTask('Afternoon walk');
    await go(`/task/${task.id}?d=${T}`);
    byText('main button', 'Reschedule').click();
    const dlg = await openDialog();
    await focusOn(pickerButton(control('New date', dlg)), "the dialog's first field, the date button");
    const time = control('New time', dlg);
    const btn = pickerButton(time);
    assert.equal(text(btn), '2:30 PM');
    let pop = await openPicker(time);
    const p = pop.getBoundingClientRect();
    const at = doc().elementFromPoint(p.left + p.width / 2, p.top + 20);
    assert.ok(at && pop.contains(at), 'the panel is drawn above the dialog');
    press('Escape');
    await pickerClosed(pop);
    assert.ok(dlg.open, 'the dialog stays open');
    await focusOn(btn, 'the New time button');
    pop = await openPicker(time);
    cell($('[aria-label="Hour"]', pop), '3').click();
    cell($('[aria-label="Minute"]', pop), ':45').click();
    await pickerClosed(pop);
    assert.equal(time.value, '15:45', '3 PM stays PM');
    assert.ok(dlg.open, 'choosing a time does not close the dialog');
    await rendered(() => byText('button', 'Save new date', dlg).click());
    await dialogClosed();
    assert.ok(text(main()).includes('3:45 PM'), 'the new time shows');
    assert.equal((await app().db.get('careTasks', task.id)).time, '15:45');
  });

  test('the task form passes the accessibility checks with each picker open and closed', async () => {
    for (const width of [375, 1024]) {
      await atWidth(width, async () => {
        await go(`/task/new?date=${T}`);
        setChecked(control('Any time of day'), false);
        assert.deepEqual(audit(), [], `${width}px, all closed`);
        for (const label of ['Due date', 'Time', 'How often', 'Assigned to', 'Counts as']) {
          const native = control(label);
          const pop = await openPicker(native);
          assert.deepEqual(audit(), [], `${width}px, ${label} open`);
          const named = pop.getAttribute('aria-label') || text(doc().getElementById(pop.getAttribute('aria-labelledby') || ''));
          assert.ok(named, `${width}px, ${label}: the panel has a name`);
          press('Escape');
          await pickerClosed(pop);
          await focusOn(pickerButton(native), `the ${label} button`);
          assert.deepEqual(audit(), [], `${width}px, ${label} closed again`);
        }
      });
    }
    // The 24-hour clock has more hour buttons per row; they stay large on a phone too.
    await app().repo.updateSettings({ hour12: false });
    await app().reload();
    try {
      await atWidth(375, async () => {
        await go(`/task/new?date=${T}`);
        setChecked(control('Any time of day'), false);
        const pop = await openPicker(control('Time'));
        assert.equal($$('[aria-label="Hour"] button', pop).length, 24);
        assert.deepEqual(audit(), [], '375px, 24-hour Time open');
        const p = pop.getBoundingClientRect();
        assert.ok(p.left >= 0 && p.right <= doc().documentElement.clientWidth, 'the wider panel fits the phone');
        press('Escape');
        await pickerClosed(pop);
      });
    } finally {
      await app().repo.updateSettings({ hour12: true });
      await app().reload();
    }
  });
  test('the date panel jumps to another month or year in a few taps', async () => {
    await go('/dog/new');
    const date = control('Birth date');
    let pop = await openPicker(date);
    const title = $('.picker-cal-title', pop);
    assert.equal(text(title), formatDate(T.slice(0, 8) + '01', { month: 'long', year: 'numeric' }));
    // The title steps out to the months of the year, then to twelve years.
    title.click();
    const zoom = $('.picker-zoom-grid', pop);
    await waitFor(() => !zoom.hidden, { message: 'the months view' });
    assert.ok($('.picker-cal-grid', pop).hidden, 'the day grid is put away');
    assert.equal(text(title), T.slice(0, 4));
    assert.equal($$('button', zoom).length, 12, 'twelve months');
    assert.ok($('[aria-label="Previous year"]', pop), 'the arrows now move a year');
    assert.equal(doc().activeElement.dataset.month, `${T.slice(0, 7)}-01`, 'focus is on the month that was showing');
    title.click();
    await waitFor(() => $('[data-year]', zoom), { message: 'the years view' });
    assert.equal($$('button', zoom).length, 12, 'twelve years');
    assert.ok(title.disabled, 'no further step out');
    const year = Number(T.slice(0, 4)) - 8;
    if (!$(`[data-year="${year}"]`, zoom)) $('[aria-label="Earlier years"]', pop).click();
    $(`[data-year="${year}"]`, zoom).click();
    await waitFor(() => text(title) === String(year), { message: 'that year' });
    assert.equal(doc().activeElement.closest('.picker-zoom-grid'), zoom, 'focus stays in the panel');
    // Arrow keys move between months.
    $(`[data-month="${year}-01-01"]`, zoom).focus();
    press('ArrowDown');
    assert.equal(doc().activeElement.dataset.month, `${year}-04-01`, 'ArrowDown moves down a row of three');
    $(`[data-month="${year}-03-01"]`, zoom).click();
    await waitFor(() => !$('.picker-cal-grid', pop).hidden, { message: 'back to the days' });
    assert.equal(text(title), formatDate(`${year}-03-01`, { month: 'long', year: 'numeric' }));
    assert.ok($('[aria-label="Previous month"]', pop), 'the arrows move a month again');
    cell($('.picker-cal-grid', pop), '15').click();
    await pickerClosed(pop);
    assert.equal(date.value, `${year}-03-15`, 'a few taps reach a date eight years back');
    // Opening again starts on the days of the chosen month.
    pop = await openPicker(date);
    assert.ok(!$('.picker-cal-grid', pop).hidden);
    assert.equal(doc().activeElement.dataset.day, `${year}-03-15`);
    press('Escape');
    await pickerClosed(pop);
  });

  test('months and years past the latest allowed day cannot be chosen', async () => {
    await go('/training/sit');
    byText('main button', 'Log practice').click();
    const dlg = await openDialog();
    const pop = await openPicker(control('Date', dlg));
    $('.picker-cal-title', pop).click();
    const zoom = $('.picker-zoom-grid', pop);
    await waitFor(() => !zoom.hidden, { message: 'the months view' });
    assert.ok($('[aria-label="Next year"]', pop).disabled, 'no next year');
    const nextMonth = addMonths(`${T.slice(0, 7)}-01`, 1);
    const later = $(`[data-month="${nextMonth}"]`, zoom);
    if (later) assert.ok(later.disabled, 'later months are off');
    assert.ok(!$(`[data-month="${T.slice(0, 7)}-01"]`, zoom).disabled, 'this month is fine');
    press('Escape');
    await pickerClosed(pop);
    assert.ok(dlg.open, 'Escape closed only the panel');
    byText('button', 'Cancel', dlg).click();
    await dialogClosed();
  });

  test('pressing the button of an open panel closes it, and a tap outside a panel in a dialog keeps the dialog', async () => {
    await go(`/task/new?date=${T}`);
    const date = control('Due date');
    const btn = pickerButton(date);
    const pop = await openPicker(date);
    btn.dispatchEvent(new (win().PointerEvent)('pointerdown', { bubbles: true }));
    btn.click();
    await pickerClosed(pop);
    assert.ok(!isOpen(pop), 'the second press closed it instead of opening it again');

    const task = await findTask('Afternoon walk');
    await go(`/task/${task.id}?d=${T}`);
    byText('main button', 'Reschedule').click();
    const dlg = await openDialog();
    const dpop = await openPicker(control('New date', dlg));
    dlg.dispatchEvent(new (win().PointerEvent)('pointerdown', { bubbles: true }));
    dlg.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true }));
    await sleep(50);
    assert.ok(dlg.open, 'the dialog stays open, so nothing typed is lost');
    if (isOpen(dpop)) { $('.picker-day[tabindex="0"]', dpop).focus(); press('Escape'); await pickerClosed(dpop); }
    byText('button', 'Cancel', dlg).click();
    await dialogClosed();
  });

  test('a long list keeps its place while scrolling, and moving focus out closes a panel', async () => {
    await go('/library/standard-tasks/new');
    const select = $$('main select').find((s) => s.options.length > 20);
    assert.ok(select, 'a long drop-down is on the form');
    const pop = await openPicker(select);
    assert.ok(pop.scrollHeight > pop.clientHeight, 'the list scrolls');
    pop.scrollTop = 120;
    pop.dispatchEvent(new (win().Event)('scroll'));
    await sleep(50);
    assert.ok(pop.scrollTop >= 100, `the list stays where it was scrolled (${pop.scrollTop})`);
    press('End');
    const active = $('.picker-option.is-active', pop).getBoundingClientRect();
    const box = pop.getBoundingClientRect();
    assert.ok(active.bottom <= box.bottom + 1 && active.top >= box.top - 1, 'End shows the last option');
    press('Escape');
    await pickerClosed(pop);

    await go(`/task/new?date=${T}`);
    const dpop = await openPicker(control('Due date'));
    const cancel = byText('main a', 'Cancel');
    cancel.focus();
    await pickerClosed(dpop);
    assert.equal(doc().activeElement, cancel, 'focus stays where it went');
  });

  test('a drop-down inside a label reads its label once, and times saved with seconds still show', async () => {
    await go(`/calendar?view=month&date=${T}`);
    const filter = $('.cal-filter select');
    if (filter) {
      const btn = pickerButton(filter);
      assert.equal(btn.getAttribute('aria-label'), 'Show tasks for', 'the name is the label alone, not the options');
      const pop = await openPicker(filter);
      assert.equal(pop.getAttribute('aria-label'), 'Show tasks for');
      // A click on the list's padding stays in the list.
      pop.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true, cancelable: true }));
      await sleep(30);
      assert.ok(isOpen(pop), 'the list stays open');
      press('Escape');
      await pickerClosed(pop);
    }
    await go(`/task/new?date=${T}`);
    setChecked(control('Any time of day'), false);
    const time = $('input[name="time"]');
    setValue(time, '14:30:00');
    assert.equal(text(pickerButton(time)), '2:30 PM');
    const pop = await openPicker(time);
    assert.equal(text($('.picker-time-preview', pop)), '2:30 PM');
    assert.ok($('[aria-label="Hour"] .is-selected', pop), 'the hour is selected');
    press('Escape');
    await pickerClosed(pop);
    // The Time error message is linked to the button.
    const ids = (pickerButton(time).getAttribute('aria-describedby') || '').split(/\s+/);
    assert.ok(ids.some((id) => doc().getElementById(id)?.dataset.errorFor === 'time'), 'the error is read with the button');
  });
  test('arrow keys move one row of the clock as drawn, and focus leaving a panel closes it', async () => {
    await go(`/task/new?date=${T}`);
    setChecked(control('Any time of day'), false);
    const time = $('input[name="time"]');
    let pop = await openPicker(time);
    let hours = $('[aria-label="Hour"]', pop);
    cell(hours, '4').focus();
    press('ArrowDown');
    assert.equal(text(doc().activeElement), '8', 'ArrowDown moves down a row of four');
    press('ArrowDown');
    assert.equal(text(doc().activeElement), '8', 'on the bottom row it stays put');
    press('ArrowUp');
    press('ArrowUp');
    assert.equal(text(doc().activeElement), '12');
    press('ArrowUp');
    assert.equal(text(doc().activeElement), '12', 'and on the top row');
    // Shift+Tab from the panel lands on its own button: that closes it, as Tab out does.
    const btn = pickerButton(time);
    btn.focus();
    await pickerClosed(pop);
    assert.equal(doc().activeElement, btn, 'focus stays on the button');
    const date = control('Due date');
    const dpop = await openPicker(date);
    pickerButton(date).focus();
    await pickerClosed(dpop);

    await app().repo.updateSettings({ hour12: false });
    await app().reload();
    try {
      await go(`/task/new?date=${T}`);
      setChecked(control('Any time of day'), false);
      pop = await openPicker($('input[name="time"]'));
      hours = $('[aria-label="Hour"]', pop);
      cell(hours, '08').focus();
      press('ArrowDown');
      assert.equal(text(doc().activeElement), '14', 'the 24-hour clock has six columns, and ArrowDown follows them');
      press('ArrowUp');
      press('ArrowUp');
      assert.equal(text(doc().activeElement), '02');
      press('Escape');
      await pickerClosed(pop);
    } finally {
      await app().repo.updateSettings({ hour12: true });
      await app().reload();
    }
  });

  test('on a small phone the month arrows stay inside the calendar, and a calendar opens beside its button', async () => {
    await app().repo.updateSettings({ textSize: 'xlarge' });
    await app().reload();
    try {
      await atWidth(320, async () => {
        await go(`/task/new?date=${T}`);
        const date = control('Due date');
        setValue(date, `${T.slice(0, 4)}-09-15`);
        const pop = await openPicker(date);
        const box = pop.getBoundingClientRect();
        for (const label of ['Previous month', 'Next month']) {
          const r = $(`[aria-label="${label}"]`, pop).getBoundingClientRect();
          assert.ok(r.left >= box.left - 1 && r.right <= box.right + 1,
            `${label} is inside the panel (${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(box.left)}-${Math.round(box.right)})`);
        }
        assert.ok(pop.scrollWidth <= pop.clientWidth + 1, 'the panel does not scroll sideways');
        assert.ok(text($('.picker-cal-title', pop)).includes(`September ${T.slice(0, 4)}`), 'the month and year show in full');
        press('Escape');
        await pickerClosed(pop);
      });
    } finally {
      await app().repo.updateSettings({ textSize: 'normal' });
      await app().reload();
    }
    await atWidth(375, async () => {
      await go(`/task/new?date=${T}`);
      const date = control('Due date');
      const btn = pickerButton(date);
      // The middle of a phone screen: neither side has room for the whole month.
      win().scrollBy(0, btn.getBoundingClientRect().top - 330);
      await sleep(50);
      const pop = await openPicker(date);
      const p = pop.getBoundingClientRect();
      const b = btn.getBoundingClientRect();
      assert.ok(p.top >= b.bottom - 1 || p.bottom <= b.top + 1,
        `the panel (${Math.round(p.top)}-${Math.round(p.bottom)}) does not cover its button (${Math.round(b.top)}-${Math.round(b.bottom)})`);
      assert.ok(b.top >= 0 && b.bottom <= win().innerHeight, 'the button is still on screen');
      press('Escape');
      await pickerClosed(pop);
      win().scrollTo(0, 0);
    });
  });
});

describe('needs improvement', () => {
  test('a command marked Needs improvement shows on its card, in the Library filter, on Home and in Progress, and persists', async () => {
    // Earlier groups can leave other commands at Needs improvement. Move them
    // aside for this check and put them back at the end.
    const dogId = app().dog.id;
    const leftovers = [...(await app().repo.progressMap(dogId)).values()].filter((p) => p.state === 'needs_improvement');
    for (const p of leftovers) await app().repo.updateProgress(dogId, p.commandId, { state: 'practicing' });
    try {
      await go('/training/watch-me');
      const levels = $$('input[name="state"]');
      assert.deepEqual(levels.map((r) => r.value), ['not_started', 'learning', 'practicing', 'needs_improvement', 'mastered']);
      assert.equal(text(levels[3].closest('label')), 'Needs improvement');
      const before = $('input[name="state"]:checked').value;
      pickRadio('state', 'needs_improvement');
      await waitFor(() => toastText().includes('Progress set to Needs improvement'), { message: 'progress saved' });
      assert.equal((await app().repo.getProgress(app().dog.id, 'watch-me')).state, 'needs_improvement');
      try {
        await go('/training');
        const badge = $('.command-card[data-command="watch-me"] [data-progress]');
        assert.equal(badge.dataset.progress, 'needs_improvement');
        assert.equal(text(badge), 'Needs improvement');
        assert.ok(badge.classList.contains('badge-danger'), 'in the danger color');
        const chips = $$('[aria-label="Show"] .filter-chip');
        assert.deepEqual(chips.map((c) => text(c).replace(/ \(\d+\)$/, '')), ['All', 'Favorites', 'Not started', 'Learning', 'Practicing', 'Needs improvement', 'Mastered']);
        assert.equal(text(chips[5]), 'Needs improvement (1)', 'with how many');
        byText('[aria-label="Show"] .filter-chip', 'Needs improvement').click();
        await waitFor(() => $$('.command-card').length === 1, { message: 'the Needs improvement filter' });
        assert.equal($('.command-card').dataset.command, 'watch-me');
        assert.ok(win().location.hash.includes('show=needs_improvement'), 'the filter is in the address');
        assert.equal(byText('[aria-label="Show"] .filter-chip', 'Needs improvement').getAttribute('aria-pressed'), 'true');
        await go('/training?show=needs_improvement');
        assert.deepEqual($$('.command-card').map((c) => c.dataset.command), ['watch-me'], 'a link to the filter opens it');
        assert.equal(text($('main [role="status"]')), 'Showing 1 command');

        await go('/');
        const list = $('[data-needs-work]');
        assert.ok(list, 'Home lists what needs improvement');
        assert.equal($('[data-needs-work] a[href="#/training/watch-me"]').textContent, 'Watch me (focus)');
        assert.ok(text(list).includes('Not practiced yet'));
        const stat = $('[data-progress-count="needs_improvement"]');
        assert.equal(text($('.stat-value', stat)), '1');
        assert.ok(stat.classList.contains('stat-attention'), 'the count stands out');
        assert.deepEqual(audit(), [], 'Home passes the same checks');
        await rendered(() => stat.click(), '/training');
        assert.deepEqual($$('.command-card').map((c) => c.dataset.command), ['watch-me'], "Home's count opens the Library filtered to it");

        await go('/progress/overview');
        assert.equal(text($('[data-progress-count="needs_improvement"] .stat-value')), '1', 'Progress counts it');
        const total = $$('[data-progress-count] .stat-value').reduce((n, el) => n + Number(el.textContent), 0);
        assert.equal(total, (await app().repo.listCommands()).length, 'each command is counted once');

        await loadApp('/training/watch-me');
        assert.ok($('input[name="state"][value="needs_improvement"]').checked, 'still chosen after a reload');
        await go('/');
        assert.ok($('[data-needs-work] a[href="#/training/watch-me"]'), 'and still on Home');
      } finally {
        await go('/training/watch-me');
        pickRadio('state', before);
        await waitFor(async () => (await app().repo.getProgress(app().dog.id, 'watch-me')).state === before, { message: 'the earlier level back' });
      }
      await go('/');
      assert.ok(!$('[data-needs-work]'), 'Home has no Needs improvement list when nothing needs it');
      const stat = $('[data-progress-count="needs_improvement"]');
      assert.equal(text($('.stat-value', stat)), '0');
      assert.ok(!stat.classList.contains('stat-attention'));
    } finally {
      for (const p of leftovers) await app().repo.updateProgress(dogId, p.commandId, { state: 'needs_improvement' });
    }
  });

  test('on a narrow phone or at large text the level buttons stack, so "Needs improvement" never splits inside a word', async () => {
    await go('/training/sit');
    const columns = () => win().getComputedStyle($('.state-picker')).gridTemplateColumns.split(' ').length;
    /** True when every letter of "improvement" is on one line. */
    const wordWhole = () => {
      const span = $('input[name="state"][value="needs_improvement"] + span');
      const node = [...span.childNodes].find((n) => n.nodeType === 3 && n.data.includes('improvement')) || span.firstChild;
      const at = node.data.indexOf('improvement');
      const tops = new Set();
      for (let i = at; i < at + 'improvement'.length; i++) {
        const r = doc().createRange();
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        tops.add(Math.round(r.getClientRects()[0].top));
      }
      return tops.size === 1;
    };
    assert.ok(wordWhole(), 'on a tablet');
    await atWidth(768, async () => {
      assert.equal(columns(), 2, 'two columns when there is room (a tablet held upright)');
      assert.ok(wordWhole(), 'at 768 px');
    });
    await atWidth(320, async () => {
      assert.equal(columns(), 1, 'one column at 320 px');
      assert.ok(wordWhole(), 'at 320 px');
    });
    await app().repo.updateSettings({ textSize: 'xlarge' });
    await app().reload();
    try {
      for (const width of [375, 414, 1024]) {
        await atWidth(width, async () => assert.ok(wordWhole(), `at ${width} px and Extra large text`));
      }
    } finally {
      await app().repo.updateSettings({ textSize: 'normal' });
      await app().reload();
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
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="password"]')), { message: 'too short / same as PIN' });
    setValue(control('New password'), 'lake-shore-7');
    assert.ok(!$$('main label').some((l) => text(l).startsWith('Email address')), 'no email box while reset emails are not set up');
    setChecked($('main [data-action="show-password"]'), true);
    assert.equal(control('New password').type, 'text', 'Show password shows what was typed');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    JESSIA.password = 'lake-shore-7';
    assert.ok(text($('#who')).includes('Jessia Blue'), 'then the page she tried to open, signed in');
    // Her email for "Forgot your password?" goes on My profile.
    await go('/profile');
    setValue(control('Email address'), 'jessia@example.com');
    await rendered(() => byText('main button', 'Save details').click());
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

  test("signing in shows the person's own name with their own dog, even if the device was left on another dog", async () => {
    await signIn(JOE);
    const rex = app().dog;
    const scout = await app().repo.saveDog({ name: 'Scout' });
    await app().repo.updateSettings({ activeDogId: scout.id });
    try {
      await signOut();
      await signIn(JESSIA);
      assert.equal(app().dog.id, rex.id, 'her dog, Rex, is showing');
      assert.equal(h1(), 'Jessia Blue', 'Home shows her real name');
      assert.equal(text($('main [data-home-dog]')), 'Rex', 'with her own dog under it');
      // Picking another dog after signing in still works.
      await app().repo.updateSettings({ activeDogId: scout.id });
      await app().reload();
      await go('/');
      assert.equal(text($('main [data-home-dog]')), 'Scout', 'she can still look at another dog');
      await signOut();
      // A person with no dogs of their own keeps whichever dog the device shows.
      await signIn(JOE);
      assert.equal(app().dog.id, scout.id, 'Joe has no dogs set, so the device stays on Scout');
    } finally {
      if (!app().user || app().user.role !== 'teacher') { if (app().user) await signOut(); await signIn(JOE); }
      await app().repo.updateSettings({ activeDogId: rex.id });
      await app().repo.archiveDog(scout.id, true);
      await app().repo.deleteDogPermanently(scout.id);
      await signOut();
    }
  });

  test("a teacher sees whose dog each dog is: Home, the Showing picker, Settings, the dog's page, Students today", async () => {
    await signIn(JOE);
    const rex = app().dog;
    const scout = await app().repo.saveDog({ name: 'Scout' });
    await app().reload();
    try {
      await go('/');
      // Jessia has Rex on her profile (set above).
      assert.equal(text($('main [data-home-dog]')), 'Rex');
      assert.equal(text($('main [data-home-owner]')), 'Owner: Jessia Blue', "Joe's Home says whose dog Rex is");
      assert.ok(text($('main [data-student-dogs]')).includes('with Rex'), 'Students today puts Jessia with Rex');
      assert.deepEqual($$('#dog-switcher select option').map((o) => text(o)).sort(), ['Rex (Jessia Blue)', 'Scout'], 'the Showing picker names the owners');
      assert.deepEqual(audit(), []);
      await go('/settings');
      const rows = $$('main .dog-list li').map((li) => text(li));
      assert.ok(rows.some((r) => r.includes('Rex') && r.includes('Owner: Jessia Blue')), `Settings > Dogs: ${rows.join(' | ')}`);
      assert.ok(rows.some((r) => r.includes('Scout') && r.includes('No owner chosen yet')));
      await go(`/dog/${rex.id}`);
      assert.ok(text($('[data-dog-owners]')).includes('Jessia Blue'), "the dog's page lists the owner");
      assert.equal($('[data-dog-owners] a').getAttribute('href'), `#/profile/${ids.jessia}`, 'linked to her profile');
      // A dog with no owner: Home says so and points to Students.
      await app().repo.updateSettings({ activeDogId: scout.id });
      await app().reload();
      await go('/');
      assert.ok(text($('main [data-home-owner]')).startsWith('No owner chosen for Scout yet'));
      await signOut();
      // Jessia on her own dog: her name, Rex, and no "Owner: you" line.
      await signIn(JESSIA);
      assert.equal(app().dog.id, rex.id);
      assert.equal(h1(), 'Jessia Blue');
      assert.ok(!$('main [data-home-owner]'), 'she is the owner, so no owner line');
      assert.ok($$('#dog-switcher select option').some((o) => text(o) === 'Rex (you)'), 'her dog is marked as hers in the picker');
      await signOut();
    } finally {
      if (!app().user || app().user.role !== 'teacher') { if (app().user) await signOut(); await signIn(JOE); }
      await app().repo.updateSettings({ activeDogId: rex.id });
      await app().repo.archiveDog(scout.id, true);
      await app().repo.deleteDogPermanently(scout.id);
      await signOut();
    }
  });

  test('Forgot your password: a code by email, then a new password', async () => {
    await openLogin('student');
    assert.ok(text($('[data-forgot-help]')).includes('Ask your teacher to reset it'), 'the login says what to do');
    assert.ok(!$('[data-action="forgot"]'), 'no email link while email is not set up');
    await go('/forgot?as=student');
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
      await openLogin('student');
      await rendered(() => $('[data-action="forgot"]').click(), '/forgot');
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
    await waitFor(() => toastText().includes('Times now show as military time'), { message: 'clock saved' });
    await go(`/task/new?date=${T}`);
    setChecked(control('Any time of day'), false);
    const pop = await openPicker(control('Time'));
    assert.ok($('.picker-period-row', pop).hidden, 'no AM/PM on the 24-hour clock');
    assert.ok($$('button', $('[aria-label="Hour"]', pop)).some((b) => text(b) === '14'));
    pop.hidePopover();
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
    const pop12 = await openPicker(control('Time'));
    assert.ok(!$('.picker-period-row', pop12).hidden, 'AM and PM on the 12-hour clock');
    pop12.hidePopover();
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

  test('on phones, tablets and at Extra large text, words wrap whole and no page scrolls sideways: headings, level badges and the week', async () => {
    /** The widest a line around `node` can be: the nearest block that is not a flex, grid or table part. */
    const lineWidth = (node) => {
      let el = node.parentElement;
      const shrinks = (e) => /^(inline|inline-block|inline-flex|inline-grid|contents|table|table-cell|table-row|table-row-group|table-header-group)$/.test(win().getComputedStyle(e).display)
        || /flex|grid/.test(win().getComputedStyle(e.parentElement).display);
      while (el.parentElement && el !== $('main') && shrinks(el)) el = el.parentElement;
      const cs = win().getComputedStyle(el);
      return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    };
    /** Words in `el` whose letters land on more than one line, though the word fits on one. */
    const splitWords = (el) => {
      const bad = [];
      const walk = doc().createTreeWalker(el, 4 /* text */);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (n.parentElement.closest('.sr-only, .note-body, .pre')) continue; // typed notes may hold very long words
        for (const m of n.data.matchAll(/[A-Za-z]{2,}/g)) {
          const tops = new Set();
          let wordWidth = 0;
          for (let i = m.index; i < m.index + m[0].length; i++) {
            const r = doc().createRange();
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            const box = r.getClientRects()[0];
            if (box && box.width) { tops.add(Math.round(box.top)); wordWidth += box.width; }
          }
          // A word wider than the whole line has to break somewhere; that is not a layout fault.
          if (tops.size > 1 && wordWidth <= lineWidth(n)) bad.push(`${m[0]} (in ${n.parentElement.tagName.toLowerCase()}.${n.parentElement.className || ''})`);
        }
      }
      return bad;
    };
    await go(`/calendar?view=day&date=${T}`);
    const taskId = decodeURIComponent(byText('.task-row a', 'Practice Sit').getAttribute('href').match(/task\/([^?/]+)/)[1]);
    const tomorrow = addDays(T, 1);
    await app().repo.setStatus(taskId, tomorrow, 'skipped');
    const pages = ['/', '/progress', `/progress/student/${ids.jessia}`, '/training/sit', `/task/${encodeURIComponent(taskId)}?d=${tomorrow}`];
    try {
      for (const size of ['normal', 'xlarge']) {
        await app().repo.updateSettings({ textSize: size });
        await app().reload();
        for (const path of pages) {
          await go(path);
          if (path === '/') assert.ok($('[data-needs-work] .section-title'), 'Home lists what needs improvement');
          if (path.startsWith('/progress/student')) assert.ok($('.level-group[data-level="needs_improvement"] h3'), 'a Needs improvement group');
          if (path.startsWith('/task/')) assert.ok(text($(`.week-count td[data-day="${tomorrow}"]`)).includes('Skipped'), 'the grid shows the skipped day');
          for (const width of [320, 375, 768]) {
            await atWidth(width, async () => {
              const where = `${path} at ${width} px, ${size} text`;
              assert.deepEqual(splitWords($('main')), [], where);
              const page = doc().documentElement;
              assert.ok(page.scrollWidth <= page.clientWidth, `${where}: the page scrolls sideways (${page.scrollWidth} > ${page.clientWidth})`);
              if (path.startsWith('/task/')) {
                const week = $('.week-count');
                assert.ok(week.getBoundingClientRect().width <= week.parentElement.clientWidth + 1, `${where}: the whole week shows without scrolling`);
              }
              if (path === '/') {
                const title = $('[data-needs-work] .section-title');
                const mark = $('svg', title).getBoundingClientRect();
                const first = doc().createRange();
                first.setStart($('span', title).firstChild, 0);
                first.setEnd($('span', title).firstChild, 1);
                const n = first.getBoundingClientRect();
                assert.ok(mark.right <= n.left + 1 && mark.bottom > n.top && mark.top < n.bottom, `${where}: the warning icon stays next to "Needs"`);
              }
            });
          }
        }
      }
    } finally {
      await app().repo.clearStatus(taskId, tomorrow);
      await app().repo.updateSettings({ textSize: 'normal' });
      await app().reload();
    }
  });

  test("Home warns the demo teacher, and the demo accounts turn off once the teacher's own account works", async () => {
    if (!app().user || app().user.username !== 'joeblue') { if (app().user) await signOut(); await signIn(JOE); }
    await go('/');
    assert.ok(text($('[data-demo-warning]')).includes('Its password is public'), 'Home warns the demo teacher');
    const OWN = { role: 'teacher', name: 'Teacher Hill', username: 'thill', pin: '246813' };
    await app().repo.createPerson({ ...OWN, pinConfirm: OWN.pin });
    await signOut();
    await signIn(OWN);
    await waitFor(() => toastText().includes('Joe Blue and Jessia Blue, are now inactive'), { message: 'says the demo accounts are off' });
    assert.equal(main().dataset.path, '/');
    assert.ok(!$('[data-demo-warning]'), "no warning on a teacher's own account");
    const users = await app().db.getAll('users');
    assert.deepEqual(users.filter((u) => u.demo).map((u) => u.active), [false, false], 'both demo accounts are inactive');
    await signOut();
    assert.match(await failedSignIn('teacher', JOE.username, JOE.password), /match a teacher/, 'Joe Blue no longer signs in');
  });
});

describe('install the app', () => {
  const DB4 = `sdc-e2e-install-${RUN}`;
  const JOE = { role: 'teacher', name: 'Joe Blue', username: 'joe blue', pin: '124356', password: '124356' };
  const JESSIA = { role: 'student', name: 'Jessia Blue', username: 'jessia blue', pin: '8569' };
  const HIDE_KEY = 'bs-install-hidden-until';
  const panel = () => $('main .install-slot');
  const mode = () => $('main [data-install-mode]')?.dataset.installMode;
  /** A stand-in for the event Chrome, Edge, and Android send when the app can be installed. */
  function offerInstall(outcome = 'accepted') {
    const ev = new (win().Event)('beforeinstallprompt', { cancelable: true });
    ev.prompted = 0;
    ev.prompt = async () => { ev.prompted++; };
    ev.userChoice = Promise.resolve({ outcome, platform: 'web' });
    win().dispatchEvent(ev);
    return ev;
  }
  state.installDb = DB4;

  test('the first sign-in screen offers to install, with steps for this browser', async () => {
    await loadApp('/login', DB4, '&demo=1');
    win().localStorage.removeItem(HIDE_KEY);
    await go('/login');
    assert.equal(h1(), 'Welcome to Blue Star Service Dogs');
    assert.ok(panel() && !panel().hidden, 'the install panel shows');
    assert.equal(text($('#install-panel-h')), 'Add Blue Star to this device');
    assert.equal(mode(), 'other', 'this test browser has no install window, so it gets steps');
    assert.deepEqual(audit(), [], 'labels, one heading, and touch targets');
    byText('main button', 'Show me how').click();
    const dialog = await waitFor(() => $('dialog.install-dialog[open]'), { message: 'the steps dialog' });
    assert.match(text(dialog), /Install Blue Star.*Chrome, Edge, or Safari/);
    byText('button', 'Done', dialog).click();
    await waitFor(() => !$('dialog.install-dialog'), { message: 'the dialog to close' });
    // The browser becomes ready to install while the steps are open: when they
    // close, focus is on the new Install button, not the top of the page.
    const how = byText('main button', 'Show me how');
    how.focus();
    how.click();
    const again = await waitFor(() => $('dialog.install-dialog[open]'), { message: 'the steps dialog again' });
    offerInstall('dismissed');
    await waitFor(() => mode() === 'prompt', { message: 'the Install button behind the dialog' });
    byText('button', 'Done', again).click();
    await waitFor(() => !$('dialog.install-dialog'), { message: 'the dialog to close' });
    await waitFor(() => doc().activeElement?.getAttribute('data-action') === 'install', { message: 'focus on the new Install button' });
  });

  test('Not now hides the panel on this device for 30 days', async () => {
    const before = Date.now();
    const notNow = byText('main button', 'Not now');
    notNow.focus();
    notNow.click();
    await waitFor(() => panel().hidden, { message: 'the panel to hide' });
    assert.ok(doc().activeElement?.matches('main h1'), 'keyboard focus moves to the page heading, not the top of the page');
    const until = Number(win().localStorage.getItem(HIDE_KEY));
    assert.ok(until >= before + 29.9 * 86400000 && until <= Date.now() + 30.1 * 86400000, 'about 30 days');
    await go('/login?as=teacher');
    await go('/login');
    assert.ok(panel().hidden, 'still hidden on the next visit');
    win().localStorage.removeItem(HIDE_KEY);
    await go('/login');
    assert.ok(!panel().hidden, 'back after the 30 days');
  });

  test("when the browser can install, the button opens the browser's own install window", async () => {
    const ev = offerInstall('accepted');
    assert.ok(ev.defaultPrevented, 'the browser keeps its prompt for the button');
    await waitFor(() => mode() === 'prompt', { message: 'the Install button' });
    const button = byText('main button', 'Install Blue Star');
    button.focus();
    button.click();
    await waitFor(() => ev.prompted === 1, { message: 'the install window' });
    await waitFor(() => mode() === 'other', { message: 'the button to go after one use' });
    assert.equal(text(doc().activeElement), 'Show me how', 'keyboard focus stays in the panel');
    win().dispatchEvent(new (win().Event)('appinstalled'));
    await waitFor(() => text(doc().getElementById('toasts')).includes('Blue Star is installed'), { message: 'the installed message' });
    await waitFor(() => panel().hidden, { message: 'the panel to go once installed' });
  });

  test('saying no in the install window leaves a way back', async () => {
    offerInstall('dismissed');
    await waitFor(() => mode() === 'prompt', { message: 'the Install button' });
    byText('main button', 'Install Blue Star').click();
    await waitFor(() => text(doc().getElementById('toasts')).includes('You can install it any time from Settings'), { message: 'the not-installed message' });
  });

  test('teachers and students find Install the app in Settings', async () => {
    await signIn(JOE, { expectPath: '/welcome' });
    setValue(control("Your dog's name"), 'Rex');
    setChecked($('input[name="starter"]'), false);
    await rendered(() => $('main form').requestSubmit(), '/');
    await go('/settings');
    let card = $('main [data-section="install"]');
    assert.ok(card, 'teacher sees the card');
    assert.equal(text($('h2', card)), 'Install the app');
    assert.match(text(card), /opens full screen from its own star icon/);
    assert.ok($('[data-install-steps="other"]', card), 'with the steps for this browser');
    offerInstall('dismissed');
    const settingsInstall = await waitFor(() => $('main [data-section="install"] [data-action="install"]'), { message: 'the Install button in Settings' });
    settingsInstall.focus();
    settingsInstall.click();
    await waitFor(() => !$('main [data-section="install"] [data-action="install"]'), { message: 'the button to go after one use' });
    assert.equal(doc().activeElement?.id, 'install-h', 'focus stays on the Install the app card');
    await waitFor(() => text(doc().getElementById('toasts')).includes('You can install it any time from Settings'), { message: 'the not-installed message' });
    await signOut();
    await signIn(JESSIA);
    await go('/settings');
    card = $('main [data-section="install"]');
    assert.ok(card, 'student sees the card');
    assert.deepEqual(audit(), [], 'Settings still passes the accessibility checks');
  });

  test('the installed app says so, and the sign-in screen stops offering', async () => {
    Object.defineProperty(win().navigator, 'standalone', { value: true, configurable: true });
    try {
      await go('/settings');
      assert.equal(mode(), 'installed');
      assert.match(text($('main [data-section="install"]')), /You are using the installed Blue Star app/);
      await signOut();
      assert.ok(!$('main [data-install-mode]') && panel().hidden, 'no install panel when already installed');
    } finally {
      delete win().navigator.standalone;
    }
  });
});

describe("inside another site's page", () => {
  test('shows an Open Blue Star card instead of the app, and opens no storage', async () => {
    const db = `sdc-e2e-embedded-${RUN}`;
    await new Promise((resolve) => {
      frame.onload = resolve;
      frame.src = `../index.html?db=${db}&embedded=1&load=${++loads}#/calendar`;
    });
    const card = await waitFor(() => $('main .embedded-card'), { message: 'the Open Blue Star card' });
    assert.equal(text($('h1', card)), 'Blue Star');
    const open = /** @type {HTMLButtonElement} */ ($('[data-action="open-app"]', card));
    assert.equal(text(open), 'Open Blue Star');
    const address = new URL('../index.html', location.href).href;
    assert.equal(text($('.embedded-url', card)), address, 'the address people install from, without test or screen parts');
    assert.ok(doc().body.classList.contains('no-nav'), 'no menu');
    assert.equal(win().__sdcApp, undefined, 'the app did not start');
    const names = (await indexedDB.databases()).map((d) => d.name);
    assert.ok(!names.includes(db), 'no storage was opened in the box');

    const opened = [];
    win().open = (url, target) => { opened.push([url, target]); return {}; };
    open.click();
    assert.deepEqual(opened, [[address, '_blank']], 'the button opens the app in a new tab');
    assert.equal(text($('.embedded-status', card)), '', 'no warning when the tab opened');

    for (const width of [320, 1024]) {
      frame.style.width = `${width}px`;
      await sleep(50);
      const d = doc().documentElement;
      assert.ok(d.scrollWidth <= d.clientWidth + 1, `nothing runs off the side at ${width}px`);
      const r = open.getBoundingClientRect();
      assert.ok(r.width > 0 && r.height >= 44, `the button is easy to tap at ${width}px (${Math.round(r.height)}px tall)`);
    }
    frame.style.width = '1024px';
  });
});

// ---------------------------------------------------------------------------

const results = await run(document.getElementById('out'), { title: 'End-to-end tests', timeoutMs: 60000 });
// Clean up the temporary databases.
frame.src = 'about:blank';
await sleep(100);
for (const name of [DB, DB2, DB3, state.installDb]) if (name) indexedDB.deleteDatabase(name);
results.cleanedUp = true;
