// @ts-check
// "Install the app": puts Blue Star on a device's home screen, dock, or app
// list, so it opens full screen from the Blue Star star icon and works without
// internet, like an app from a store. Chrome, Edge, and Android browsers offer
// their own Install button; iPhone, iPad, and Safari on a Mac use a menu, so
// they get short steps instead. Also shows "A new version is ready" when an
// update to the hosted site has arrived.
import { h, svg } from '../lib/dom.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { openDialog } from './dialog.js';

/** How long "Not now" hides the install panel on the sign-in screen. */
export const HIDE_DAYS = 30;
const HIDE_KEY = 'bs-install-hidden-until';

/** @type {any} The browser's saved install prompt (Chrome, Edge, Android). */
let deferredPrompt = null;
/** True after the person installed Blue Star from this tab. */
let installedHere = false;

/**
 * Install sections on screen. Each redraws when the browser becomes ready to
 * install; one that has left the page is forgotten.
 * @type {Map<HTMLElement, {render: () => void, seen: boolean}>}
 */
const sections = new Map();
function notify() {
  for (const [box, s] of [...sections]) {
    if (box.isConnected) { s.seen = true; s.render(); }
    else if (s.seen) sections.delete(box);
    else s.render(); // Built but not on the page yet.
  }
}

if (typeof window !== 'undefined') {
  // Fires when the browser is ready to install the app. Saving it lets the
  // app's own Install button open the browser's install window.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    // The browser only offers this when Blue Star is not installed (say, it
    // was removed again), so the tab no longer points to an icon.
    installedHere = false;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedHere = true;
    notify();
    toast('Blue Star is installed. Open it from its star icon on your home screen or in your apps.', { timeout: 10000 });
  });
}

/**
 * Works out how this browser installs web apps. Pure, so it can be tested.
 * @param {{ua?: string, maxTouchPoints?: number, standalone?: boolean, secure?: boolean, canPrompt?: boolean, installedHere?: boolean}} env
 * @returns {'installed'|'just-installed'|'insecure'|'prompt'|'ios'|'android'|'mac-safari'|'other'}
 */
export function installMode(env) {
  if (env.standalone) return 'installed';
  // Installed from this browser tab a moment ago: the tab itself is still a tab.
  if (env.installedHere) return 'just-installed';
  if (!env.secure) return 'insecure';
  if (env.canPrompt) return 'prompt';
  const ua = env.ua || '';
  // iPadOS reports itself as a Mac, but a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (env.maxTouchPoints || 0) > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh/.test(ua) && /Version\/\d+.*Safari\//.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(ua)) return 'mac-safari';
  return 'other';
}

/** True when Blue Star is running as the installed app rather than in a browser tab. */
export function isStandalone() {
  try {
    return matchMedia('(display-mode: standalone)').matches
      || matchMedia('(display-mode: fullscreen)').matches
      || matchMedia('(display-mode: minimal-ui)').matches
      || /** @type {any} */ (navigator).standalone === true;
  } catch {
    return false;
  }
}

/** This browser's install mode right now. */
export function currentInstallMode() {
  return installMode({
    ua: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: isStandalone(),
    secure: window.isSecureContext,
    canPrompt: !!deferredPrompt,
    installedHere,
  });
}

// The iPhone and iPad Share symbol: a square with an arrow out of the top.
const shareIcon = () => svg('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M8 10H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-2"/></svg>');

/**
 * The steps for browsers without an Install button.
 * @param {ReturnType<typeof installMode>} mode
 * @returns {HTMLElement}
 */
export function installSteps(mode) {
  const ol = (/** @type {any[]} */ ...items) => h('ol', { class: 'install-steps' }, items.map((i) => h('li', null, i)));
  if (mode === 'ios') {
    return h('div', { class: 'install-help', 'data-install-steps': 'ios' },
      ol(
        h('span', null, 'Tap the ', h('strong', null, 'Share'), ' button ', shareIcon(), '. In Safari it is next to the address bar. If you only see ', h('strong', null, '•••'), ', tap that first, then ', h('strong', null, 'Share'), '.'),
        h('span', null, 'Scroll down and tap ', h('strong', null, 'Add to Home Screen'), '.'),
        h('span', null, 'If you see ', h('strong', null, 'Open as Web App'), ', leave it on. Tap ', h('strong', null, 'Add'), '.'),
        h('span', null, 'Open Blue Star from the new star icon on your Home Screen.'),
      ),
      h('p', { class: 'muted small' }, 'Install first, then sign in from the icon. On iPhone and iPad the installed app can keep its information apart from Safari, so anything entered in Safari may not show in the app. A teacher can bring it over: Export my data in Safari, then Import a backup in the app.'),
      h('p', { class: 'muted small' }, 'Please install rather than use a Safari tab: Safari can clear Blue Star\'s information after about a week of not opening it. The installed app keeps it.'),
    );
  }
  if (mode === 'android') {
    return h('div', { class: 'install-help', 'data-install-steps': 'android' },
      ol(
        h('span', null, 'Open the browser menu: ', h('strong', null, '⋮'), ' at the top right in Chrome, or ', h('strong', null, '≡'), ' at the bottom in Samsung Internet.'),
        h('span', null, 'Tap ', h('strong', null, 'Install app'), ' or ', h('strong', null, 'Add to Home screen'), ', then ', h('strong', null, 'Install'), '.'),
        h('span', null, 'Open Blue Star from the new star icon.'),
      ),
    );
  }
  if (mode === 'mac-safari') {
    return h('div', { class: 'install-help', 'data-install-steps': 'mac-safari' },
      ol(
        h('span', null, "In Safari's menu bar, choose ", h('strong', null, 'File'), ', then ', h('strong', null, 'Add to Dock'), '.'),
        h('span', null, 'Click ', h('strong', null, 'Add'), '. Blue Star opens from the Dock and Launchpad.'),
      ),
    );
  }
  return h('div', { class: 'install-help', 'data-install-steps': 'other' },
    ol(
      h('span', null, 'In Chrome or Edge, click the install icon at the right end of the address bar, or open the browser menu and choose ', h('strong', null, 'Install Blue Star'), ' (in Edge: ', h('strong', null, 'Apps'), ', then ', h('strong', null, 'Install this site as an app'), ').'),
      h('span', null, 'Blue Star then opens in its own window, from the Start menu, the taskbar, or the app list.'),
    ),
    h('p', { class: 'muted small' }, 'If your browser has no install option, open this page in Chrome, Edge, or Safari.'),
  );
}

/** Opens the browser's own install window. Resolves true when the person installs. */
async function promptInstall() {
  const e = deferredPrompt;
  if (!e) return false;
  deferredPrompt = null; // A saved prompt can only be used once.
  notify();
  try {
    await e.prompt();
    const choice = await e.userChoice;
    return choice && choice.outcome === 'accepted';
  } catch {
    return false;
  }
}

/** Shows the steps for this device in a dialog. @param {ReturnType<typeof installMode>} mode */
export async function showInstallSteps(mode) {
  const opener = document.activeElement;
  const section = opener instanceof HTMLElement ? /** @type {HTMLElement|null} */ (opener.closest('[data-install-section]')) : null;
  const result = await openDialog({
    title: 'Add Blue Star to this device',
    body: installSteps(mode),
    actions: [{ label: 'Done', value: true, variant: 'primary' }],
    className: 'install-dialog',
  });
  // If the section redrew while the dialog was open, the button that opened
  // it is gone; put focus on its replacement instead of the top of the page.
  if (opener instanceof HTMLElement && !opener.isConnected && section?.isConnected) {
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) focusAfterRedraw(section, 'install-steps');
    }, 0);
  }
  return result;
}

/** @returns {boolean} */
function hiddenOnSignIn() {
  try {
    const until = localStorage.getItem(HIDE_KEY);
    return !!until && Date.now() < Number(until);
  } catch {
    return false;
  }
}

/**
 * Builds a self-updating install section. It redraws itself when the browser
 * becomes ready to install, and stops listening once it leaves the page.
 * @param {(mode: ReturnType<typeof installMode>) => (HTMLElement|null)} draw
 * @param {Record<string, any>} attrs
 * @param {() => HTMLElement|null} [heading] where focus goes if no button is left
 */
function liveSection(draw, attrs, heading) {
  // Forget sections from pages that have closed.
  for (const [old, s] of [...sections]) if (s.seen && !old.isConnected) sections.delete(old);
  const box = h('div', { ...attrs, 'data-install-section': '' });
  if (heading) headings.set(box, heading);
  const entry = {
    render: () => {
      // Keep keyboard and screen-reader users in place when the section
      // redraws under them (after Install, Not now, or the browser offering
      // to install).
      const active = /** @type {HTMLElement|null} */ (document.activeElement);
      const hadFocus = !!active && active !== document.body && box.contains(active);
      const action = hadFocus ? active.getAttribute('data-action') : null;
      const content = draw(currentInstallMode());
      box.replaceChildren(...(content ? [content] : []));
      box.hidden = !content;
      if (hadFocus) focusAfterRedraw(box, action);
    },
    seen: false,
  };
  sections.set(box, entry);
  entry.render();
  const mark = () => { if (box.isConnected) entry.seen = true; };
  requestAnimationFrame(mark);
  setTimeout(mark, 1000);
  return box;
}

/** @type {WeakMap<HTMLElement, () => HTMLElement|null>} */
const headings = new WeakMap();

/**
 * Puts focus back after a section redrew: on the same kind of button if it is
 * still there, else on the section's first button, else on the section's own
 * heading, else on the page heading.
 * @param {HTMLElement} box @param {string|null} action
 */
function focusAfterRedraw(box, action) {
  /** @type {HTMLElement|null} */
  let target = box.hidden ? null : (action && box.querySelector(`[data-action="${action}"]`)) || box.querySelector('button, a[href]');
  if (!target && !box.hidden) target = headings.get(box)?.() || null;
  if (!target) target = document.querySelector('main h1');
  if (target && !target.matches('button, a[href], input, select, textarea') && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target?.focus({ preventScroll: true });
}

/** The install button, or "Show me how" for browsers that need steps. @param {ReturnType<typeof installMode>} mode */
function installButton(mode, label = 'Install Blue Star') {
  if (mode === 'prompt') {
    return h('button', {
      type: 'button', class: 'btn btn-primary', 'data-action': 'install',
      onClick: async () => {
        const ok = await promptInstall();
        if (!ok) toast('Blue Star was not installed. You can install it any time from Settings.', { type: 'info' });
      },
    }, icon('download'), label);
  }
  return h('button', { type: 'button', class: 'btn btn-primary', 'data-action': 'install-steps', onClick: () => showInstallSteps(mode) }, icon('download'), 'Show me how');
}

/**
 * A small panel for the first sign-in screen. Hidden when the app is already
 * installed, cannot be installed from this address, or "Not now" was pressed.
 */
export function installPanel() {
  return liveSection((mode) => {
    if (mode === 'installed' || mode === 'just-installed' || mode === 'insecure' || hiddenOnSignIn()) return null;
    const panel = h('section', { class: 'install-panel', 'aria-labelledby': 'install-panel-h', 'data-install-mode': mode },
      h('div', { class: 'install-panel-text' },
        h('h2', { id: 'install-panel-h' }, 'Add Blue Star to this device'),
        h('p', { class: 'muted small' }, 'It opens full screen from its own star icon and works without internet.'),
      ),
      h('div', { class: 'button-row' },
        installButton(mode),
        h('button', {
          type: 'button', class: 'btn btn-secondary', 'data-action': 'install-later',
          onClick: () => {
            try { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 86400000)); } catch { /* private mode */ }
            notify();
          },
        }, 'Not now'),
      ),
    );
    return panel;
  }, { class: 'install-slot' });
}

/** The "Install the app" card in Settings, for teachers and students. */
export function installCard() {
  const body = liveSection((mode) => {
    if (mode === 'installed') {
      return h('div', { 'data-install-mode': mode },
        h('p', null, icon('check'), ' You are using the installed Blue Star app.'),
        h('p', { class: 'muted small' }, 'Updates arrive on their own when the device is online. When one is ready, Blue Star asks you to reload.'),
      );
    }
    if (mode === 'just-installed') {
      return h('div', { 'data-install-mode': mode },
        h('p', null, icon('check'), ' Blue Star is installed on this device.'),
        h('p', { class: 'muted small' }, 'Open it from its star icon on your home screen, dock, or app list. You can close this browser tab.'),
      );
    }
    if (mode === 'insecure') {
      return h('div', { 'data-install-mode': mode },
        h('p', null, "Blue Star can't be installed from this address. Open it from its web address, which starts with https://, then install it from there. Ask your teacher for the address."),
        h('p', { class: 'muted small' }, 'This Wi-Fi test address only works while the computer running it stays on.'),
      );
    }
    return h('div', { 'data-install-mode': mode },
      h('p', null, 'Put Blue Star on this device like an app: it opens full screen from its own star icon, works without internet, and keeps itself up to date.'),
      mode === 'prompt' ? h('div', { class: 'button-row' }, installButton(mode)) : installSteps(mode),
    );
  }, {}, () => document.getElementById('install-h'));
  return h('section', { class: 'card settings-section', 'aria-labelledby': 'install-h', 'data-section': 'install' },
    h('h2', { id: 'install-h' }, 'Install the app'),
    body,
  );
}

/** The version this page was loaded from (written by the publish step). */
export function pageBuild() {
  return document.querySelector('meta[name="blue-star-build"]')?.getAttribute('content') || 'dev';
}

/**
 * Asks a service worker which version it serves.
 * @param {ServiceWorker | null} worker
 * @returns {Promise<string|null>} null when it does not answer (an older version)
 */
export function askWorkerBuild(worker) {
  return new Promise((resolve) => {
    if (!worker) { resolve(null); return; }
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 3000);
    channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(typeof e.data === 'string' ? e.data : null); };
    worker.postMessage('blue-star-build', [channel.port2]);
  });
}

/**
 * Shows "A new version of Blue Star is ready" until the person reloads or
 * closes it. It has its own message area (in index.html, empty until now, so
 * screen readers announce it), and other messages never push it out.
 */
export function showUpdateNotice() {
  let region = document.getElementById('update-notice');
  if (!region) {
    region = h('div', { id: 'update-notice', role: 'status', 'aria-live': 'polite' });
    (document.querySelector('.toasts') || document.body).prepend(region);
  }
  if (region.firstElementChild) return;
  const note = h('div', { class: 'toast toast-info' },
    h('span', { class: 'toast-text' }, 'A new version of Blue Star is ready.'),
    h('button', { type: 'button', class: 'btn btn-small btn-ghost-inverse', 'data-action': 'reload', onClick: () => location.reload() }, 'Reload'),
    h('button', {
      type: 'button', class: 'toast-close', 'aria-label': 'Dismiss message',
      onClick: () => {
        // Keyboard users go back to the page, not to the top of the document.
        if (note.contains(document.activeElement)) document.getElementById('main')?.focus({ preventScroll: true });
        note.remove();
      },
    }, '×'),
  );
  region.append(note);
}

/**
 * Tells the person when a new version has arrived, and checks for one each
 * time the app comes back to the screen. Never reloads by itself, so nothing
 * being typed is lost. A new worker that serves the same version as this page
 * (the first visit, or the first open after an update, when the page already
 * loaded the new files) is not announced.
 * @param {Promise<ServiceWorkerRegistration>} registration
 */
export function watchForUpdates(registration) {
  const sw = navigator.serviceWorker;
  // Each new version announces itself, also after an earlier notice was
  // closed; showUpdateNotice never shows two at once.
  sw.addEventListener('controllerchange', async () => {
    const build = await askWorkerBuild(sw.controller);
    if (build !== null && build === pageBuild()) return;
    showUpdateNotice();
  });
  // A version that took over while the app was still starting (on a slow
  // first visit while a publish landed, say) announces itself too.
  if (sw.controller) {
    askWorkerBuild(sw.controller).then((build) => {
      if (build !== null && build !== pageBuild()) showUpdateNotice();
    });
  }
  registration.then((reg) => {
    const check = () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', check);
    setInterval(check, 60 * 60 * 1000);
  }).catch((e) => console.warn('Offline support unavailable:', e));
}
