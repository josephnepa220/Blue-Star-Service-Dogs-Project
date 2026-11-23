// @ts-check
// App start-up: open storage, load sample content, start the router.
import { openDatabase } from './data/db.js';
import { createRepo } from './data/repo.js';
import { ensureSeed } from './data/seed.js';
import { addRoute, startRouter } from './ui/router.js';
import { renderShell, updateShell } from './ui/shell.js';
import { applyDisplaySettings } from './ui/display.js';
import { h, clear } from './lib/dom.js';
import { welcomeView } from './ui/views/welcome.js';
import { dashboardView } from './ui/views/dashboard.js';
import { calendarView } from './ui/views/calendar.js';
import { trackerView } from './ui/views/tracker.js';
import { taskFormView } from './ui/views/taskForm.js';
import { taskDetailView } from './ui/views/taskDetail.js';
import { trainingView } from './ui/views/training.js';
import { commandDetailView } from './ui/views/commandDetail.js';
import { commandFormView } from './ui/views/commandForm.js';
import { progressView } from './ui/views/progress.js';
import { settingsView } from './ui/views/settings.js';
import { dogFormView } from './ui/views/dogForm.js';
import { homeworkView } from './ui/views/homework.js';
import { personFormView } from './ui/views/personForm.js';

export const APP_VERSION = '1.1.0';

const params = new URLSearchParams(location.search);
// ?db=<name> uses a separate database. Automated tests rely on this.
const dbName = params.get('db') || 'sdc';
const testMode = params.has('db');

function registerRoutes() {
  addRoute('/', dashboardView);
  addRoute('/welcome', welcomeView);
  addRoute('/calendar', calendarView);
  addRoute('/tracker', trackerView);
  addRoute('/task/new', taskFormView);
  addRoute('/task/:id/edit', taskFormView);
  addRoute('/task/:id', taskDetailView);
  addRoute('/training', trainingView);
  addRoute('/training/new', commandFormView);
  addRoute('/training/:id/edit', commandFormView);
  addRoute('/training/:id', commandDetailView);
  addRoute('/progress', progressView);
  addRoute('/settings', settingsView);
  addRoute('/dog/new', dogFormView);
  addRoute('/dog/:id', dogFormView);
  addRoute('/homework', homeworkView);
  addRoute('/person/new', personFormView);
  addRoute('/person/:id', personFormView);
}

/** @param {any} err */
function showFatal(err) {
  console.error(err);
  const main = document.getElementById('main');
  if (!main) return;
  document.body.classList.add('no-nav');
  clear(main);
  main.appendChild(
    h('section', { class: 'fatal card' },
      h('h1', null, 'The app could not start'),
      h('p', null, err && err.message ? err.message : String(err)),
      h('p', null, 'If you are in a private or incognito window, open the app in a normal window. Otherwise, try reloading.'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => location.reload() }, 'Reload'),
    ),
  );
}

async function boot() {
  document.getElementById('skip-link')?.addEventListener('click', () => document.getElementById('main')?.focus());

  const db = await openDatabase(dbName);
  const repo = createRepo(db);
  const app = {
    version: APP_VERSION,
    db,
    repo,
    testMode,
    /** @type {any} */ settings: null,
    /** @type {any[]} */ dogs: [],
    /** @type {any} */ dog: null,
    async reload() {
      app.settings = await repo.getSettings();
      app.dogs = await repo.listDogs();
      app.dog = await repo.getActiveDog();
      applyDisplaySettings(app.settings);
      updateShell(app);
    },
  };
  if (testMode) /** @type {any} */ (window).__sdcApp = app;

  try {
    await ensureSeed(repo);
  } catch (err) {
    // Sample content is optional; the app works without it.
    console.warn('Sample training content was not loaded:', err);
  }
  await app.reload();
  renderShell(app);
  registerRoutes();
  startRouter(app);

  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyDisplaySettings(app.settings));

  if (!testMode) {
    try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
    const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    if ('serviceWorker' in navigator && secure) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline support unavailable:', e));
    }
  }
}

boot().catch(showFatal);
