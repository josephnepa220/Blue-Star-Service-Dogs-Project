// End-to-end tests. They load the real app in an iframe with its own temporary
// database, click and type like a person would, reload to check persistence,
// and inspect layout and accessibility at several screen widths.
import { describe, test, assert, run } from './runner.js';
import { today, addDays } from '../src/lib/dates.js';

const frame = /** @type {HTMLIFrameElement} */ (document.getElementById('app-frame'));
const RUN = Date.now();
const DB = `sdc-e2e-${RUN}`;
const DB2 = `sdc-e2e-restore-${RUN}`;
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

async function loadApp(hash = '', db = DB) {
  await new Promise((resolve) => {
    frame.onload = resolve;
    frame.src = `../index.html?db=${db}&load=${++loads}${hash ? `#${hash}` : ''}`;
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

const go = (hash) => rendered(() => { win().location.hash = `#${hash}`; }, hash.split('?')[0]);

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
    for (const el of $$('main button, main .btn, main .filter-chip, main .chip span, nav a')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) problems.push(`touch target ${Math.round(r.width)}x${Math.round(r.height)} px: "${text(el).slice(0, 30)}"`);
    }
  }
  return problems;
}

const state = { feedId: '', breakfastId: '', exported: null };

// ---------------------------------------------------------------------------

describe('first run', () => {
  test('welcome screen validates the dog name', async () => {
    await loadApp();
    assert.equal(main().dataset.path, '/welcome');
    assert.equal(h1(), "Let's start with your dog");
    assert.deepEqual(audit(), []);
    const form = $('main form');
    form.requestSubmit();
    await waitFor(() => text($('[data-error-for="name"]')) === "Enter your dog's name.", { message: 'name error' });
    assert.equal(doc().activeElement, control("Your dog's name"), 'focus moves to the field with the problem');
    assert.equal((await app().repo.listDogs()).length, 0, 'nothing saved');
  });

  test('adding a dog shows helpful empty states', async () => {
    setValue(control("Your dog's name"), 'Rex');
    setChecked($('input[name="starter"]'), false);
    await rendered(() => $('main form').requestSubmit(), '/');
    assert.equal(h1(), "Rex's day");
    assert.ok(text(main()).includes('Nothing is scheduled for today.'));
    await go('/tracker');
    assert.ok(text(main()).includes('No care tasks yet'));
  });
});

describe('care tasks', () => {
  test('an invalid task form shows errors and saves nothing', async () => {
    await rendered(() => byText('main a', 'Add task').click(), '/task/new');
    assert.equal(h1(), 'Add a care task');
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="title"]')) === 'Enter a name for this task.', { message: 'title error' });
    assert.equal(text($('[data-error-for="category"]')), 'Choose a category.');
    assert.equal(doc().activeElement.getAttribute('name'), 'title');
    assert.equal((await app().repo.listTasks(app().dog.id)).length, 0);
  });

  test('a recurring daily task can be completed and the record survives a refresh', async () => {
    setValue(control('Task name'), 'Feed');
    pickRadio('category', 'feeding');
    setChecked(control('Any time of day'), false);
    setValue(control('Time'), '07:00');
    setValue(control('How often'), 'daily');
    assert.ok(text($('main')).includes('Every day'), 'plain-language summary updates');
    await rendered(() => $('main form').requestSubmit(), '/tracker');
    const row = byText('#tr-today ~ * .task-row, .task-row', 'Feed');
    const check = $('.check', row);
    assert.equal(check.getAttribute('aria-pressed'), 'false');
    await rendered(() => check.click());
    await waitFor(() => toastText().includes('marked done'), { message: 'confirmation message' });
    state.feedId = (await app().repo.listTasks(app().dog.id))[0].id;

    await loadApp('/tracker');
    const todayCard = $('#tr-today').closest('section');
    const todayRow = byText('.task-row', 'Feed', todayCard);
    assert.equal($('.check', todayRow).getAttribute('aria-pressed'), 'true', 'still done after refresh');
    const nextRows = $$('.task-row', $('#tr-next').closest('section'));
    assert.equal(nextRows.length, 7, 'next 7 days each have one Feed');
    assert.ok(nextRows.every((r) => $('.check', r).getAttribute('aria-pressed') === 'false'), 'future days are not done');
    const completions = await app().db.getAll('taskCompletions');
    assert.equal(completions.length, 1);
    assert.equal(completions[0].titleSnapshot, 'Feed');
    assert.equal(completions[0].occurrenceDate, T);
  });

  test('an appointment can be rescheduled and every calendar view shows the new date', async () => {
    const d1 = addDays(T, 3);
    const d2 = addDays(T, 5);
    await go(`/task/new?date=${d1}&back=${encodeURIComponent(`/calendar?view=day&date=${d1}`)}`);
    setValue(control('Task name'), 'Vet checkup');
    pickRadio('category', 'appointment');
    setChecked(control('Any time of day'), false);
    setValue(control('Time'), '10:00');
    setValue(control('Location'), 'Main Street Clinic');
    await rendered(() => $('main form').requestSubmit(), '/calendar');
    assert.ok(byText('.task-row', 'Vet checkup'));

    await rendered(() => byText('.task-row a', 'Vet checkup').click(), `/task/${(await app().repo.listTasks(app().dog.id)).find((t) => t.title === 'Vet checkup').id}`);
    assert.equal(h1(), 'Vet checkup');
    byText('main button', 'Reschedule').click();
    const dlg = await openDialog();
    setValue(control('New date', dlg), d2);
    setValue(control('New time', dlg), '14:30');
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

  test('editing "this and future days" keeps earlier history and the schedule consistent', async () => {
    const tomorrow = addDays(T, 1);
    await go(`/task/${state.feedId}?d=${tomorrow}`);
    byText('main button', 'Edit').click();
    const dlg = await openDialog();
    await rendered(() => byText('.choice', 'This and future days', dlg).click(), `/task/${state.feedId}/edit`);
    assert.ok(text(main()).includes('Earlier days keep their current details'));
    setValue(control('Task name'), 'Breakfast');
    await rendered(() => $('main form').requestSubmit());
    assert.equal(h1(), 'Breakfast');
    state.breakfastId = main().dataset.path.split('/')[2];
    assert.ok(state.breakfastId && state.breakfastId !== state.feedId, 'a new series starts');

    await go('/tracker');
    const todayCard = $('#tr-today').closest('section');
    const todayRow = byText('.task-row', 'Feed', todayCard);
    assert.equal($('.check', todayRow).getAttribute('aria-pressed'), 'true', "today's completion is untouched");
    const nextTitles = $$('.task-row .task-title', $('#tr-next').closest('section')).map(text);
    assert.equal(nextTitles.filter((t) => t === 'Breakfast').length, 7);
    assert.equal(nextTitles.filter((t) => t === 'Feed').length, 0, 'no duplicate old-series days');

    await go('/progress?range=7');
    const item = byText('.history-item', 'Feed');
    assert.ok(text(item).includes('Completed'));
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
    await rendered(() => byText('.video-panel button', 'Add a video').click(), '/training/sit/edit');

    pickRadio('videoMode', 'file');
    const webm = await makeWebm();
    const file = new (win().File)([webm], 'sit-demo.webm', { type: 'video/webm' });
    setFiles($('input[type=file][accept="video/*"]'), [file]);
    await rendered(() => $('main form').requestSubmit(), '/training/sit');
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
    setValue(control('Video link'), `${location.origin}/tests/fixtures/missing-video.mp4`);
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
    assert.match(captured.name, /^service-dog-companion-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const data = await (await win().fetch(captured.href)).json();
    assert.equal(data.app, 'service-dog-companion');
    assert.equal(data.schemaVersion, 2);
    assert.equal(data.stores.dogs[0].name, 'Rex');
    assert.equal(data.stores.careTasks.length, 3, 'Feed, Breakfast, Vet checkup');
    assert.equal(data.stores.trainingSessions.length, 1);
    assert.equal(data.stores.videoAssets.length, 1);
    assert.ok(data.stores.videoAssets[0].blob.__blob && data.stores.videoAssets[0].blob.base64.length > 100, 'video is embedded');
    state.exported = data;
    await waitFor(() => text(main()).includes('Last backup: Today'), { message: 'last backup date' });
  });

  test('the exported file restores on a fresh device from the welcome screen', async () => {
    await loadApp('', DB2);
    assert.equal(main().dataset.path, '/welcome');
    const file = new (win().File)([JSON.stringify(state.exported)], 'backup.json', { type: 'application/json' });
    setFiles($('#welcome-backup-file'), [file]);
    const choose = await openDialog();
    assert.ok(text(choose).includes('1 dog'));
    byText('.choice', 'Replace everything', choose).click();
    await waitFor(() => $('dialog[open]') && text($('dialog[open]')).includes('Replace everything?'), { message: 'confirm dialog' });
    await rendered(() => byText('dialog[open] .dialog-actions button', 'Replace everything').click(), '/');
    assert.equal(h1(), "Rex's day");
    const p = await app().repo.getProgress(app().dog.id, 'sit');
    assert.equal(p.state, 'learning');
    assert.equal((await app().repo.listSessions(app().dog.id)).length, 1);
    await go('/training/sit');
    await waitFor(() => $('main video'), { message: 'restored video' });
  });

  test('an invalid backup file is rejected without changing anything', async () => {
    await go('/settings');
    const bad = new (win().File)(['{"hello": "world"}'], 'notes.json', { type: 'application/json' });
    setFiles($('#backup-file'), [bad]);
    await waitFor(() => toastText().includes("isn't a Service Dog Companion backup"), { message: 'error message' });
    assert.equal((await app().repo.listDogs()).length, 1);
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

describe('training program', () => {
  test('a preventive medication preset fills in a monthly reminder', async () => {
    await go('/task/new');
    $('[data-preset="combo"]').click();
    assert.equal(control('Task name').value, 'Flea, tick, and heartworm prevention');
    assert.ok($('input[name="category"][value="medication"]').checked, 'category is Medication');
    assert.equal(control('How often').value, 'monthly');
    assert.ok(text(main()).includes('Monthly'), 'repeat summary updates');
    await rendered(() => $('main form').requestSubmit(), '/tracker');
    const tasks = await app().repo.listTasks(app().dog.id);
    const med = tasks.find((t) => t.title === 'Flea, tick, and heartworm prevention');
    assert.ok(med, 'saved');
    assert.equal(med.category, 'medication');
    assert.equal(med.recurrence.frequency, 'monthly');
    assert.equal(med.recurrence.dayOfMonth, Number(T.slice(8, 10)));
    assert.ok(text(main()).includes('Flea, tick, and heartworm prevention'), 'shows on the Care Tracker today');
  });

  test('handlers and trainers are added, assigned to the dog, and a trainer signs off a command', async () => {
    await go('/person/new');
    assert.equal(h1(), 'Add a handler or trainer');
    $('main form').requestSubmit();
    await waitFor(() => text($('[data-error-for="name"]')) === 'Enter a name.', { message: 'name error' });
    setValue(control('Name'), 'Sam');
    await rendered(() => $('main form').requestSubmit(), '/settings');
    await go('/person/new?role=trainer');
    setValue(control('Name'), 'Ms. Lee');
    assert.ok($('input[name="role"][value="trainer"]').checked);
    await rendered(() => $('main form').requestSubmit(), '/settings');
    assert.ok(text(main()).includes('Sam') && text(main()).includes('Ms. Lee'));
    const people = await app().repo.listPeople();
    const sam = people.find((p) => p.name === 'Sam');
    const lee = people.find((p) => p.name === 'Ms. Lee');

    await go(`/dog/${app().dog.id}`);
    setValue(control('Handler'), sam.id);
    setValue(control('Trainer'), lee.id);
    await rendered(() => $('main form').requestSubmit(), '/settings');
    const dog = await app().repo.getDog(app().dog.id);
    assert.equal(dog.handlerId, sam.id);
    assert.equal(dog.trainerId, lee.id);

    await go('/training/sit');
    byText('main button', 'Trainer sign-off').click();
    const dlg = await openDialog();
    assert.equal(control('Trainer', dlg).value, lee.id, "defaults to the dog's trainer");
    await rendered(() => byText('button', 'Sign off', dlg).click(), '/training/sit');
    assert.ok(text(main()).includes('Trainer sign-off: Ms. Lee'));
    assert.ok($('input[name="state"][value="learning"]').checked, 'sign-off did not change progress');
  });

  test('weekly homework: assign, log a day from the grid, tick behaviors, and keep it after a refresh', async () => {
    await go('/homework');
    assert.equal(h1(), 'Weekly homework');
    assert.ok(text(main()).includes('Handler: Sam') && text(main()).includes('Trainer: Ms. Lee'));
    byText('main button', 'Assign homework').click();
    let dlg = await openDialog();
    setValue(control('Command', dlg), 'sit');
    setValue(control('Repetitions a day', dlg), '10');
    await rendered(() => byText('button', 'Save homework', dlg).click(), '/homework');
    const row = await waitFor(() => $('.sheet tr[data-command="sit"]'), { message: 'homework row' });
    assert.ok(text(row).includes('10 reps a day'));

    $('td.is-today .cell-btn', row).click();
    dlg = await openDialog();
    setValue(control('Repetitions', dlg), '10');
    assert.ok($('input[name="result"][value="okay"]', dlg).checked, 'result defaults to Okay');
    await rendered(() => byText('button', 'Save practice', dlg).click(), '/homework');
    const todayCell = $('.sheet tr[data-command="sit"] td.is-today');
    assert.ok(todayCell.classList.contains('met'), 'today meets the homework');
    assert.ok(text(todayCell).includes('10 reps'));
    const logged = (await app().repo.listSessions(app().dog.id, { commandId: 'sit' })).find((s) => s.reps === 10);
    assert.equal(logged.handlerNameSnapshot, 'Sam', "recorded for the dog's handler");

    const box = $('tr[data-behavior="loose-leash"] td.is-today input');
    box.click();
    await waitFor(async () => (await app().repo.listBehaviorChecks(app().dog.id, T, T)).length === 1, { message: 'behavior tick saved' });
    await waitFor(() => text($('tr[data-behavior="loose-leash"] .bx-count')) === '1 of 7', { message: 'week count' });
    const future = $$('tr[data-behavior="loose-leash"] input').filter((i) => i.disabled).length;
    const todayIndex = $$('tr[data-behavior="loose-leash"] td').findIndex((td) => td.classList.contains('is-today'));
    assert.equal(future, 6 - todayIndex, 'days that have not happened are locked');

    byText('main button', 'Edit list').click();
    dlg = await openDialog();
    setValue(control('Add a behavior', dlg), 'Settles on a mat during meals');
    byText('button', 'Add', dlg).click();
    await waitFor(() => text(dlg).includes('Settles on a mat during meals') && control('Add a behavior', dlg).value === '', { message: 'behavior added' });
    assert.ok($('button[aria-label="Remove Settles on a mat during meals"]', dlg), 'a just-added behavior can be removed');
    await rendered(() => byText('button', 'Done', dlg).click(), '/homework');
    assert.ok($$('tr[data-behavior]').some((r) => text(r).includes('Settles on a mat during meals')));

    await loadApp('/homework');
    assert.ok($('.sheet tr[data-command="sit"] td.is-today').classList.contains('met'), 'homework persisted');
    assert.ok($('tr[data-behavior="loose-leash"] td.is-today input').checked, 'tick persisted');
    await rendered(() => byText('main a', 'Previous week').click(), '/homework');
    assert.ok(!$('tr[data-behavior="loose-leash"] input:checked'), 'last week has its own checklist');
  });

  test('saving a dog keeps a handler who was removed from the program', async () => {
    const sam = (await app().repo.listPeople()).find((p) => p.name === 'Sam');
    await app().repo.archivePerson(sam.id);
    await go(`/dog/${app().dog.id}`);
    assert.equal(control('Handler').value, sam.id);
    assert.ok(text(control('Handler')).includes('Sam (removed)'));
    await rendered(() => $('main form').requestSubmit(), '/settings');
    assert.equal((await app().repo.getDog(app().dog.id)).handlerId, sam.id, 'handler kept');
    await app().repo.archivePerson(sam.id, false);
  });
});

describe('layout and accessibility', () => {
  const routes = () => [
    '/', '/calendar', `/calendar?view=week&date=${T}`, `/calendar?view=day&date=${T}`, '/tracker',
    `/task/${state.breakfastId}?d=${addDays(T, 1)}`, '/task/new', '/training', '/training/sit', '/training/sit/edit',
    '/progress', '/settings', `/dog/${app().dog.id}`, '/homework', '/person/new',
  ];

  test('no horizontal scrolling at phone, tablet, and desktop widths', async () => {
    const problems = [];
    for (const width of [360, 375, 768, 1024, 1280]) {
      frame.style.width = `${width}px`;
      await sleep(80);
      for (const r of routes()) {
        await go(r);
        await sleep(30);
        const de = doc().documentElement;
        const over = de.scrollWidth - de.clientWidth;
        if (over > 1) problems.push(`${width}px ${r}: page is ${over}px too wide`);
        const nav = doc().getElementById('nav').getBoundingClientRect();
        if (width < 900 && Math.abs(nav.bottom - win().innerHeight) > 2) problems.push(`${width}px ${r}: bottom navigation not at the bottom`);
        if (width >= 900 && (nav.left !== 0 || nav.width < 200)) problems.push(`${width}px ${r}: side navigation missing`);
      }
    }
    frame.style.width = '1024px';
    assert.deepEqual(problems, []);
  });

  test('every screen has labeled controls, one heading, and large touch targets', async () => {
    const problems = [];
    for (const width of [375, 1024]) {
      frame.style.width = `${width}px`;
      await sleep(80);
      for (const r of routes()) {
        await go(r);
        for (const p of audit()) problems.push(`${width}px ${r}: ${p}`);
      }
    }
    frame.style.width = '1024px';
    assert.deepEqual(problems, []);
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
    await rendered(() => byText('button', 'Delete everything', dlg).click(), '/welcome');
    assert.equal((await app().repo.listDogs()).length, 0);
  });
});

// ---------------------------------------------------------------------------

const results = await run(document.getElementById('out'), { title: 'End-to-end tests', timeoutMs: 60000 });
// Clean up the temporary databases.
frame.src = 'about:blank';
await sleep(100);
for (const name of [DB, DB2]) indexedDB.deleteDatabase(name);
results.cleanedUp = true;
