// @ts-check
// Hash router. Each view is `async (ctx) => Node`. A view that throws is
// replaced by a recoverable error screen instead of a blank page.
import { h, clear } from '../lib/dom.js';
import { updateNav } from './shell.js';

/** @type {{re:RegExp, keys:string[], view:(ctx:any)=>Promise<Node>|Node}[]} */
const routes = [];
/** @type {any} */
let app = null;
/** @type {(() => void)[]} */
let cleanups = [];
let renderToken = 0;

/** Screens for people who are not signed in. */
const SIGNED_OUT_PATHS = ['/login', '/setup', '/recover', '/forgot'];
/** Where someone who signed in with a one-time PIN chooses their password. */
const SET_PASSWORD_PATH = '/set-password';
/** Screens that work before a dog profile exists. */
const NO_DOG_PATHS = ['/welcome', '/dog/new'];
/** Screens only teachers can open. The data layer refuses their actions for anyone else too. */
const TEACHER_PATHS = [/^\/people/, /^\/dog\//, /^\/training\/new$/, /^\/training\/[^/]+\/edit$/, /^\/library\/(standard-tasks|manual)\/(new|[^/]+\/edit)$/];

/** @param {string} path */
export const isTeacherPath = (path) => TEACHER_PATHS.some((re) => re.test(path));

/**
 * Short addresses people type or bookmark, sent to the screen they mean.
 * The query string is kept.
 */
const ALIASES = /** @type {Record<string,string>} */ ({
  '/home': '/',
  '/library': '/training',
  '/commands': '/training',
  '/manual': '/library/manual',
  '/standard-tasks': '/library/standard-tasks',
  '/tasks': '/calendar',
  '/students': '/people',
  '/student': '/login?as=student',
  '/teacher': '/login?as=teacher',
  '/me': '/profile',
  '/account': '/profile',
});

/**
 * The sign-in address for someone whose session just ended (or who opened a
 * page while signed out): notes why, and keeps the page that was open so
 * signing in goes straight back to it.
 * @param {string} [reason] 'expired' shows the signed-out note
 */
export function loginPath(reason) {
  const raw = location.hash.replace(/^#/, '');
  const path = raw.split('?')[0].replace(/\/+$/, '') || '/';
  const q = new URLSearchParams();
  if (reason === 'expired') q.set('expired', '1');
  if (path !== '/' && !SIGNED_OUT_PATHS.includes(path) && raw.length <= 500) q.set('next', raw);
  const qs = q.toString();
  return `/login${qs ? `?${qs}` : ''}`;
}

/**
 * Where to go after signing in: the page someone opened before they were
 * asked to sign in. Only an address inside this app, never a sign-in screen,
 * and never a teachers' page for a student.
 * @param {unknown} next @param {any} user
 */
export function safeNext(next, user) {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.length > 500) return '/';
  if (/[\\\s]/.test(next)) return '/';
  const path = next.split('?')[0].replace(/\/+$/, '') || '/';
  if (SIGNED_OUT_PATHS.includes(path) || path === SET_PASSWORD_PATH || ALIASES[path]?.startsWith('/login')) return '/';
  if (!user || (user.role !== 'teacher' && isTeacherPath(path))) return '/';
  return next;
}

/** @param {string} path e.g. '/task/:id/edit' @param {(ctx:any)=>Promise<Node>|Node} view */
export function addRoute(path, view) {
  /** @type {string[]} */
  const keys = [];
  const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}/?$`);
  routes.push({ re, keys, view });
}

export function currentLocation() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const i = raw.indexOf('?');
  // "/training/new/" is the same screen as "/training/new", so every check
  // (teachers only, signed-out screens) sees one spelling.
  const path = (i >= 0 ? raw.slice(0, i) : raw).replace(/\/+$/, '') || '/';
  /** @type {Record<string,string>} */
  const query = Object.fromEntries(new URLSearchParams(i >= 0 ? raw.slice(i + 1) : ''));
  return { path, query };
}

/** @param {string} to e.g. '/calendar?view=week' @param {{replace?: boolean}} [opts] */
export function navigate(to, { replace = false } = {}) {
  const hash = `#${to}`;
  if (replace) {
    history.replaceState(history.state, '', hash);
    render({ focus: true });
  } else if (location.hash === hash) {
    render({ focus: true });
  } else {
    location.hash = hash;
  }
}

/** Updates query parameters in the address bar without re-rendering. @param {Record<string, string|null|undefined>} patch */
export function setQuery(patch) {
  const { path, query } = currentLocation();
  const q = new URLSearchParams(query);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === '') q.delete(k);
    else q.set(k, v);
  }
  const s = q.toString();
  history.replaceState(history.state, '', `#${path}${s ? `?${s}` : ''}`);
}

function runCleanups() {
  for (const fn of cleanups) {
    try { fn(); } catch (e) { console.error(e); }
  }
  cleanups = [];
}

/** @param {{focus?: boolean, focusSelector?: string}} [opts] */
export async function render({ focus = true, focusSelector } = {}) {
  const token = ++renderToken;
  const main = /** @type {HTMLElement} */ (document.getElementById('main'));
  const { path, query } = currentLocation();
  /** @type {Node|null} */
  let node0 = null;

  if (ALIASES[path]) {
    const to = ALIASES[path];
    const qs = new URLSearchParams(query).toString();
    navigate(qs ? `${to}${to.includes('?') ? '&' : '?'}${qs}` : to, { replace: true });
    return;
  }

  // Who is signed in is read from storage on every screen change, so an
  // expired session or a sign-out in another tab takes effect here.
  const session = await app.auth.session();
  if (token !== renderToken) return;
  if (!session.user) {
    if (app.user) await app.reload();
    if (!SIGNED_OUT_PATHS.includes(path)) {
      const users = await app.auth.countUsers();
      // Remember the page that was opened so signing in goes straight there.
      navigate(users === 0 ? '/setup' : loginPath(session.reason), { replace: true });
      return;
    }
  } else {
    if (!app.user || app.user.id !== session.user.id || app.user.role !== session.user.role || app.user.needsPassword !== session.user.needsPassword) await app.reload();
    if (app.user.needsPassword) {
      // Signed in with a one-time PIN: choose a password before anything else.
      if (path !== SET_PASSWORD_PATH) {
        const next = SIGNED_OUT_PATHS.includes(path) ? query.next : currentLocation().path === '/' ? '' : location.hash.replace(/^#/, '');
        navigate(`${SET_PASSWORD_PATH}${next ? `?next=${encodeURIComponent(next)}` : ''}`, { replace: true });
        return;
      }
    } else if (path === SET_PASSWORD_PATH) {
      navigate(safeNext(query.next, app.user), { replace: true });
      return;
    }
    if (SIGNED_OUT_PATHS.includes(path)) {
      navigate(safeNext(query.next, app.user), { replace: true });
      return;
    }
    if (!app.dog && !NO_DOG_PATHS.includes(path) && path !== SET_PASSWORD_PATH) {
      navigate('/welcome', { replace: true });
      return;
    }
  }
  const teacherOnly = isTeacherPath(path);
  if (teacherOnly && app.user && app.user.role !== 'teacher') {
    node0 = forbiddenView();
  }

  /** @type {Record<string,string>} */
  const params = {};
  const match = routes.find((r) => {
    const m = r.re.exec(path);
    if (!m) return false;
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    return true;
  });

  const ctx = {
    app,
    path,
    query,
    params,
    navigate,
    setQuery,
    /** @param {{focusSelector?: string}} [o] */
    refresh: (o) => render({ focus: false, ...(o || {}) }),
    /** @param {() => void} fn */
    onCleanup: (fn) => { pending.push(fn); },
  };
  /** @type {(() => void)[]} */
  const pending = [];

  /** @type {Node} */
  let node;
  try {
    node = node0 || (match ? await match.view(ctx) : notFound());
  } catch (err) {
    if (err && err.name === 'AuthError' && err.code === 'needs_password') {
      await app.reload();
      navigate(SET_PASSWORD_PATH, { replace: true });
      return;
    }
    if (err && err.name === 'AuthError' && (err.code === 'signed_out' || err.code === 'expired')) {
      await app.reload();
      navigate(loginPath(err.code), { replace: true });
      return;
    }
    console.error(err);
    node = err && err.name === 'AuthError' && err.code === 'forbidden' ? forbiddenView(err.message) : errorView(err);
  }
  if (token !== renderToken) {
    for (const fn of pending) fn();
    return;
  }

  const scrollY = window.scrollY;
  runCleanups();
  cleanups = pending;
  clear(main);
  main.appendChild(node);
  // Lets automated tests know a screen finished rendering.
  main.dataset.path = path;
  main.dataset.renders = String(Number(main.dataset.renders || 0) + 1);
  updateNav(path, !!app.user && !!app.dog && !app.user.needsPassword && !SIGNED_OUT_PATHS.includes(path) && path !== '/welcome');
  const title = node instanceof HTMLElement ? node.dataset.title : '';
  document.title = title ? `${title} · Blue Star` : 'Blue Star';

  if (focus) {
    window.scrollTo(0, 0);
    const h1 = /** @type {HTMLElement|null} */ (main.querySelector('h1'));
    if (h1) {
      h1.setAttribute('tabindex', '-1');
      // Moving to a new screen puts focus on its heading, so screen readers
      // announce it. Not on the first screen after the page opens: nobody has
      // moved anywhere yet, and browsers would draw a focus ring around it.
      if (main.dataset.renders !== '1') h1.focus({ preventScroll: true });
    }
  } else {
    window.scrollTo(0, scrollY);
    if (focusSelector) {
      // "a || b" tries each selector in turn. Disabled controls cannot take
      // focus, so they are skipped; the page heading is the last resort, so
      // focus never falls back to the top of the document.
      /** @type {HTMLElement|null} */
      let el = null;
      for (const sel of focusSelector.split('||')) {
        el = /** @type {HTMLElement[]} */ ([...main.querySelectorAll(sel.trim())]).find((e) => !(/** @type {any} */ (e).disabled)) || null;
        if (el) break;
      }
      if (!el) {
        el = /** @type {HTMLElement|null} */ (main.querySelector('h1'));
        el?.setAttribute('tabindex', '-1');
      }
      el?.focus({ preventScroll: true });
    }
  }
}

/** @param {string} [message] */
function forbiddenView(message) {
  return h('section', { class: 'page', dataset: { title: 'Teachers only' } },
    h('h1', null, 'This page is for teachers'),
    h('p', null, message || 'Your account is a student account, so this page is not available. Ask a teacher if you need something changed.'),
    h('a', { class: 'btn btn-primary', href: '#/' }, 'Go to Home'),
  );
}

function notFound() {
  return h('section', { class: 'page', dataset: { title: 'Not found' } },
    h('h1', null, 'Page not found'),
    h('p', null, 'This page does not exist. It may have been deleted.'),
    h('a', { class: 'btn btn-primary', href: '#/' }, 'Go to Home'),
  );
}

/** @param {any} err */
function errorView(err) {
  return h('section', { class: 'page', dataset: { title: 'Something went wrong' } },
    h('h1', null, 'Something went wrong on this screen'),
    h('p', null, 'Your saved information is safe. Reloading usually fixes this.'),
    h('p', { class: 'muted' }, `Details: ${err && err.message ? err.message : String(err)}`),
    h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => location.reload() }, 'Reload'),
      h('a', { class: 'btn btn-secondary', href: '#/' }, 'Go to Home'),
    ),
  );
}

/** @param {any} appState */
export function startRouter(appState) {
  app = appState;
  window.addEventListener('hashchange', () => render({ focus: true }));
  render({ focus: false });
}
