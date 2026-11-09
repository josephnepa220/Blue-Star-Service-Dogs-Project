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

const OPEN_PATHS = ['/welcome', '/dog/new'];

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
  const path = (i >= 0 ? raw.slice(0, i) : raw) || '/';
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

  if (!app.dog && !OPEN_PATHS.includes(path)) {
    navigate('/welcome', { replace: true });
    return;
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
    node = match ? await match.view(ctx) : notFound();
  } catch (err) {
    console.error(err);
    node = errorView(err);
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
  updateNav(path, !!app.dog && !OPEN_PATHS.includes(path));
  const title = node instanceof HTMLElement ? node.dataset.title : '';
  document.title = title ? `${title} · Service Dog Companion` : 'Service Dog Companion';

  if (focus) {
    window.scrollTo(0, 0);
    const h1 = /** @type {HTMLElement|null} */ (main.querySelector('h1'));
    if (h1) {
      h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    }
  } else {
    window.scrollTo(0, scrollY);
    if (focusSelector) /** @type {HTMLElement|null} */ (main.querySelector(focusSelector))?.focus({ preventScroll: true });
  }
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
