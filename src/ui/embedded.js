// @ts-check
// Blue Star inside another site's page, such as a box on Blue Star's Wix
// website. There the browser gives the app a separate store that is not the
// one the app uses in its own window (and that Safari may empty after a week),
// it cannot be installed, and the host page may block the camera and
// downloads. So the app does not start there: it shows its name and an
// "Open Blue Star" button that opens it in its own window, where everything
// works and information stays on the device. It opens no storage and starts
// no offline support in the box, so nothing is left behind there.
import { h, clear } from '../lib/dom.js';

/**
 * Whether this page is shown inside another site's page. Blue Star's own
 * pages may show it in a frame (the screen-size preview, the tests): the
 * browser then keeps the app's usual store. A page that may not even look
 * at the page around it is inside another site's page.
 * @param {any} [win]
 */
export function isEmbedded(win = window) {
  try {
    if (win.self === win.top) return false;
  } catch {
    return true;
  }
  try {
    return win.top.location.origin !== win.location.origin;
  } catch {
    return true;
  }
}

/**
 * The app's own start address: this page without its search part or
 * screen address, so it is the address people install from.
 * @param {string} href
 */
export function appAddress(href) {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  return url.href;
}

/**
 * Opens the app in its own window: a new tab where the host page allows it,
 * else the whole browser window. Returns 'tab', 'window', or 'blocked' when
 * the host page allows neither (then people type the address shown).
 * @param {string} url @param {any} [win]
 * @returns {'tab'|'window'|'blocked'}
 */
export function openApp(url, win = window) {
  let opened = null;
  try {
    opened = win.open(url, '_blank');
  } catch {
    opened = null;
  }
  if (opened) {
    // The new tab is the app itself; it has no need to reach back into the box.
    try { opened.opener = null; } catch { /* not allowed */ }
    return 'tab';
  }
  try {
    win.top.location.href = url;
    return 'window';
  } catch {
    return 'blocked';
  }
}

/**
 * Draws the "Open Blue Star" card in place of the app.
 * @param {Document} doc
 * @param {{href?: string, open?: (url: string) => 'tab'|'window'|'blocked'}} [o]
 */
export function showEmbedded(doc = document, o = {}) {
  const address = appAddress(o.href || doc.location.href);
  const open = o.open || ((/** @type {string} */ url) => openApp(url));
  doc.body.classList.add('no-nav', 'embedded');
  doc.title = 'Blue Star';
  const main = /** @type {HTMLElement} */ (doc.getElementById('main'));
  clear(main);
  const status = h('p', { class: 'embedded-status', role: 'status', 'aria-live': 'polite' });
  main.appendChild(
    h('section', { class: 'embedded-card card', 'aria-labelledby': 'embedded-title' },
      h('img', { class: 'embedded-icon', src: 'assets/icon.svg', alt: '', width: 72, height: 72 }),
      h('h1', { id: 'embedded-title' }, 'Blue Star'),
      h('p', { class: 'embedded-lead' }, 'Care calendar, training library and progress for Blue Star Service Dogs handlers and teachers.'),
      h('button', {
        type: 'button', class: 'btn btn-primary embedded-open', 'data-action': 'open-app',
        onClick: () => {
          const how = open(address);
          status.textContent = how === 'blocked'
            ? 'This page could not open Blue Star. Type the address below into your browser.'
            : '';
        },
      }, 'Open Blue Star'),
      status,
      h('p', { class: 'embedded-note' }, 'Blue Star opens in its own window, so your information stays on this device. To keep it on your home screen, open it and choose Add Blue Star to this device.'),
      h('p', { class: 'embedded-address' }, 'Address: ', h('span', { class: 'embedded-url', translate: 'no' }, address)),
    ),
  );
  main.dataset.path = 'embedded';
}
