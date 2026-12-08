// @ts-check
// App start-up: open storage, load sample content, start the router.
import { openDatabase } from './data/db.js';
import { createRepo } from './data/repo.js';
import { ensureSeed, ensureBlueStarContent, fetchBlueStarPack } from './data/seed.js';
import { createAccounts, maskEmail, RESET_CODE_MINUTES } from './data/accounts.js';
import { emailReady, sendResetCode } from './lib/email.js';
import { seedDemoAccounts } from './data/demo.js';
import { createGuardedRepo } from './data/guard.js';
import { addRoute, startRouter } from './ui/router.js';
import { renderShell, updateShell } from './ui/shell.js';
import { applyDisplaySettings } from './ui/display.js';
import { installPickers, refreshPickers } from './ui/pickers.js';
import { h, clear } from './lib/dom.js';
import { welcomeView } from './ui/views/welcome.js';
import { dashboardView } from './ui/views/dashboard.js';
import { calendarView } from './ui/views/calendar.js';
import { loginView, setupView, recoverView, forgotView, setPasswordView } from './ui/views/login.js';
import { profileView } from './ui/views/profile.js';
import { peopleView } from './ui/views/people.js';
import { standardTasksView, standardTaskFormView } from './ui/views/standardTasks.js';
import { manualView, manualSectionView, manualSectionFormView } from './ui/views/manual.js';
import { homeworkView } from './ui/views/homework.js';
import { taskFormView } from './ui/views/taskForm.js';
import { taskDetailView } from './ui/views/taskDetail.js';
import { trainingView } from './ui/views/training.js';
import { commandDetailView } from './ui/views/commandDetail.js';
import { commandFormView } from './ui/views/commandForm.js';
import { progressView, studentProgressView, dogOverviewView } from './ui/views/progress.js';
import { settingsView } from './ui/views/settings.js';
import { dogFormView } from './ui/views/dogForm.js';
import { watchForUpdates } from './ui/install.js';
import { isEmbedded, showEmbedded } from './ui/embedded.js';

export const APP_VERSION = '1.5.2';

const params = new URLSearchParams(location.search);
// ?db=<name> uses a separate database. Automated tests rely on this.
const dbName = params.get('db') || 'sdc';
const testMode = params.has('db');
// A new device gets the demo accounts (see data/demo.js). Tests ask for them with ?demo=1.
const demoAccounts = !testMode || params.get('demo') === '1';
// Inside another site's page (say, a box on Blue Star's Wix website) the app
// does not start: it shows an "Open Blue Star" button (see ui/embedded.js).
// ?embedded=1 shows that card anywhere; the tests use it.
const embedded = params.get('embedded') === '1' || isEmbedded();

function registerRoutes() {
  addRoute('/', dashboardView);
  addRoute('/login', loginView);
  addRoute('/setup', setupView);
  addRoute('/recover', recoverView);
  addRoute('/forgot', forgotView);
  addRoute('/set-password', setPasswordView);
  addRoute('/profile', profileView);
  addRoute('/profile/:id', profileView);
  addRoute('/welcome', welcomeView);
  addRoute('/calendar', calendarView);
  // The old Care Tracker address opens today in the calendar.
  addRoute('/tracker', (/** @type {any} */ ctx) => { ctx.navigate(`/calendar?view=day`, { replace: true }); return document.createElement('div'); });
  addRoute('/task/new', taskFormView);
  addRoute('/task/:id/edit', taskFormView);
  addRoute('/task/:id', taskDetailView);
  addRoute('/training', trainingView);
  addRoute('/training/new', commandFormView);
  addRoute('/training/:id/edit', commandFormView);
  addRoute('/training/:id', commandDetailView);
  addRoute('/library/standard-tasks', standardTasksView);
  addRoute('/library/standard-tasks/new', standardTaskFormView);
  addRoute('/library/standard-tasks/:id/edit', standardTaskFormView);
  // A link to one standard task opens the list filtered to it.
  addRoute('/library/standard-tasks/:id', async (/** @type {any} */ ctx) => {
    const t = await ctx.app.repo.getStandardTask(ctx.params.id).catch(() => null);
    ctx.navigate(t ? `/library/standard-tasks?q=${encodeURIComponent(t.name)}` : '/library/standard-tasks', { replace: true });
    return document.createElement('div');
  });
  addRoute('/library/manual', manualView);
  addRoute('/library/manual/new', manualSectionFormView);
  addRoute('/library/manual/:id/edit', manualSectionFormView);
  addRoute('/library/manual/:id', manualSectionView);
  addRoute('/library/homework', homeworkView);
  addRoute('/people', peopleView);
  addRoute('/progress', progressView);
  addRoute('/progress/overview', dogOverviewView);
  addRoute('/progress/student/:id', studentProgressView);
  addRoute('/settings', settingsView);
  addRoute('/dog/new', dogFormView);
  addRoute('/dog/:id', dogFormView);
  // The training-program release kept Weekly Homework at #/homework.
  addRoute('/homework', (/** @type {any} */ ctx) => {
    const week = typeof ctx.query.week === 'string' ? `?week=${encodeURIComponent(ctx.query.week)}` : '';
    ctx.navigate(`/library/homework${week}`, { replace: true });
    return document.createElement('div');
  });
}

/** @param {any} err */
function showFatal(err) {
  console.error(err);
  const main = document.getElementById('main');
  if (!main) return;
  document.body.classList.add('no-nav');
  clear(main);
  // On a first visit nothing is saved on the device yet: start saving now, so
  // Reload (and the next start) can open a fix once it is published, instead
  // of the browser's own copy of this version's scripts.
  try { registerWorker()?.catch(() => {}); } catch { /* not allowed here */ }
  main.appendChild(
    h('section', { class: 'fatal card' },
      h('h1', null, 'The app could not start'),
      h('p', null, err && err.message ? err.message : String(err)),
      h('p', null, 'If you are in a private or incognito window, open the app in a normal window. Otherwise, try reloading.'),
      // Asks the web host for a newer version first (for up to 4 seconds), so
      // a fix that is already published is opened (src/boot.js reloads when
      // it arrives).
      h('button', {
        type: 'button', class: 'btn btn-primary', 'data-action': 'reload-start',
        onClick: () => {
          let done = false;
          const reload = () => { if (!done) { done = true; location.reload(); } };
          setTimeout(reload, 4000);
          Promise.resolve(navigator.serviceWorker?.getRegistration?.())
            .then((r) => r?.update()).catch(() => {}).finally(reload);
        },
      }, 'Reload'),
    ),
  );
}

async function boot() {
  if (embedded) {
    // No storage and no offline support here: they would belong to the other
    // site's page, apart from the app's own (see ui/embedded.js).
    showEmbedded();
    return;
  }
  document.getElementById('skip-link')?.addEventListener('click', () => document.getElementById('main')?.focus());

  const db = await openDatabase(dbName);
  // The plain repository is only used here, for start-up content. Screens get
  // the guarded one, which checks who is signed in on every call.
  const rawRepo = createRepo(db);
  const accounts = createAccounts(db);
  const repo = createGuardedRepo(rawRepo, accounts, {
    // A data call found the session over (idle, 12 hours, or signed out in
    // another tab). Leave the screen at once instead of waiting for the next tap.
    onSessionEnded: (reason) => {
      if (!app.user) return;
      app.user = null;
      updateShell(app);
      setTimeout(() => {
        import('./ui/router.js').then(({ navigate, loginPath }) => {
          if (!/^#\/(login|setup|recover|forgot)\b/.test(location.hash)) navigate(loginPath(reason), { replace: true });
        }).catch(() => {});
      }, 0);
    },
  });
  const app = {
    version: APP_VERSION,
    repo,
    testMode,
    /** @type {any} */ user: null,
    /** Set at sign-in, so the next full load shows one of the person's own dogs. */
    pickOwnDog: false,
    /** @type {any} */ settings: null,
    /** @type {any[]} */ dogs: [],
    /** @type {any} */ dog: null,
    /** @type {Map<string, {name:string, role:string, active:boolean}>} */ people: new Map(),
    userCount: 0,
    auth: {
      countUsers: () => accounts.countUsers(),
      /**
       * Signs in with a password, or with a one-time PIN from a teacher (then
       * app.user.needsPassword is true and the app asks for a password first).
       * @param {'student'|'teacher'} role @param {string} username @param {string} secret
       */
      async signIn(role, username, secret) {
        const { demoTurnedOff } = await accounts.authenticate(role, username, secret);
        app.pickOwnDog = true;
        await app.reload();
        return { demoTurnedOff };
      },
      /** First teacher account. Only allowed while the device has no accounts. @param {any} input */
      async setupFirstTeacher(input) {
        if ((await accounts.countUsers()) > 0) throw new Error('This device already has accounts. Sign in instead.');
        const { recoveryCode } = await accounts.createUser({ ...input, role: 'teacher' }, { withRecoveryCode: true, secret: 'password' });
        await accounts.authenticate('teacher', input.username, input.password);
        return recoveryCode;
      },
      /** @param {string} username @param {string} code @param {string} password @param {string} confirm */
      recover: (username, code, password, confirm) => accounts.recoverWithCode(username, code, password, confirm),
      /** Whether "Forgot your password?" can send email on this device. */
      emailReady: () => emailReady(app.settings),
      /**
       * Emails a reset code to the account's address. Returns where it went
       * (masked), or null when the account has no email address.
       * @param {string} username
       */
      async startEmailReset(username) {
        const settings = await rawRepo.getSettings();
        if (!emailReady(settings)) throw new Error('Email is not set up on this device yet. Ask your teacher to reset your password.');
        const target = await accounts.startEmailReset(username);
        if (!target) return null;
        await sendResetCode(settings, { ...target, minutes: RESET_CODE_MINUTES });
        return maskEmail(target.to);
      },
      /** @param {string} username @param {string} code @param {string} password @param {string} confirm */
      finishEmailReset: (username, code, password, confirm) => accounts.finishEmailReset(username, code, password, confirm),
      touch: () => accounts.touch(),
      session: () => accounts.currentSession(),
    },
    /** Reads who is signed in and what they can see. Safe to call when signed out. */
    async reload() {
      const s = await accounts.currentSession();
      app.user = s.user;
      app.userCount = await accounts.countUsers();
      if (app.user && app.user.needsPassword) {
        // Signed in with a one-time PIN: nothing else loads until they choose a password.
        app.settings = await rawRepo.getSettings();
        app.dogs = [];
        app.dog = null;
        app.people = new Map();
      } else if (app.user) {
        app.settings = await repo.getSettings();
        app.dogs = await repo.listDogs();
        app.dog = await repo.getActiveDog();
        if (app.pickOwnDog) {
          // Just signed in (or just chose a password after a one-time PIN): if
          // the shared device was left on someone else's dog, show one of theirs,
          // so Home puts their name with their own dog.
          app.pickOwnDog = false;
          const own = Array.isArray(app.user.dogIds) ? app.user.dogIds : [];
          const mine = app.dogs.find((/** @type {any} */ d) => own.includes(d.id));
          if (mine && app.dog && !own.includes(app.dog.id)) {
            await repo.updateSettings({ activeDogId: mine.id });
            app.settings = await repo.getSettings();
            app.dog = mine;
          }
        }
        app.people = new Map((await repo.peopleNames()).map((p) => [p.id, p]));
      } else {
        // Display preferences still apply on the sign-in screen.
        app.settings = await rawRepo.getSettings();
        app.dogs = [];
        app.dog = null;
        app.people = new Map();
      }
      applyDisplaySettings(app.settings);
      refreshPickers();
      updateShell(app);
    },
    /**
     * Adds the sample commands and Blue Star's standard tasks when they are
     * missing: at start-up, and again after "Delete all data" or a Replace
     * restore empties the Library. Existing entries are never changed, except
     * that sample commands nobody has edited get corrected sample text. Uses
     * the plain repository because nobody may be signed in at that point.
     */
    async restoreBuiltInContent() {
      try {
        await ensureSeed(rawRepo);
      } catch (err) {
        // Sample content is optional; the app works without it.
        console.warn('Sample training content was not loaded:', err);
      }
      try {
        await ensureBlueStarContent(rawRepo, await fetchBlueStarPack());
      } catch (err) {
        console.warn('Blue Star standard tasks were not loaded:', err);
      }
      try {
        // Medication reminders from the training-program release count on Home
        // (a restore also does this, in the data layer).
        await rawRepo.linkTrainingProgramPresets();
      } catch (err) {
        console.warn('Earlier medication reminders were not linked:', err);
      }
    },
    async signOut() {
      await accounts.signOut();
      await app.reload();
      const { navigate } = await import('./ui/router.js');
      navigate('/login', { replace: true });
    },
  };
  if (testMode) {
    // Automated tests read storage directly to check results.
    /** @type {any} */ (window).__sdcApp = app;
    /** @type {any} */ (app).db = db;
  }

  // App-drawn drop-downs and date and time pickers, in the app's clock format.
  installPickers({
    getPrefs: () => ({ hour12: app.settings?.hour12 !== false, firstDayOfWeek: Number(app.settings?.firstDayOfWeek) || 0 }),
  });

  await app.restoreBuiltInContent();
  if (demoAccounts) {
    try {
      await seedDemoAccounts(accounts);
    } catch (err) {
      console.warn('Demo accounts were not added:', err);
    }
  }
  await app.reload();
  renderShell(app);
  registerRoutes();
  startRouter(app);

  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyDisplaySettings(app.settings));

  // Counts taps and key presses as activity, and checks once a minute whether
  // the session has run out so a shared device does not stay signed in.
  let lastTouch = 0;
  const activity = () => {
    const t = Date.now();
    if (app.user && t - lastTouch > 30000) { lastTouch = t; accounts.touch().catch(() => {}); }
  };
  document.addEventListener('pointerdown', activity, { passive: true });
  document.addEventListener('keydown', activity);
  const check = async () => {
    if (!app.user) return;
    const s = await accounts.currentSession();
    if (!s.user) {
      app.user = null;
      await app.reload();
      const { navigate, loginPath } = await import('./ui/router.js');
      navigate(loginPath(/** @type {any} */ (s).reason), { replace: true });
    }
  };
  setInterval(() => { check().catch(() => {}); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check().catch(() => {}); });

  if (!testMode) {
    try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
    // Also shows "A new version is ready" after an update to the hosted site.
    const registering = registerWorker();
    if (registering) watchForUpdates(registering);
  }
}

/**
 * Starts offline support, which browsers allow on https and on this computer
 * (not in the tests). @returns {Promise<ServiceWorkerRegistration>|null}
 */
function registerWorker() {
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (testMode || !secure || !('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('sw.js');
}

boot().catch(showFatal);
