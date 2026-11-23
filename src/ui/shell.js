// @ts-check
// App frame: navigation (bottom bar or side rail) and the dog switcher.
import { h, clear } from '../lib/dom.js';
import { icon } from './icons.js';

const NAV = [
  { href: '#/', label: 'Home', icon: 'home', match: (/** @type {string} */ p) => p === '/' },
  { href: '#/calendar', label: 'Calendar', icon: 'calendar', match: (/** @type {string} */ p) => p.startsWith('/calendar') },
  { href: '#/tracker', label: 'Care', icon: 'care', match: (/** @type {string} */ p) => p.startsWith('/tracker') || p.startsWith('/task') },
  { href: '#/training', label: 'Training', icon: 'training', match: (/** @type {string} */ p) => p.startsWith('/training') },
  { href: '#/homework', label: 'Homework', icon: 'homework', match: (/** @type {string} */ p) => p.startsWith('/homework') },
  { href: '#/progress', label: 'Progress', icon: 'progress', match: (/** @type {string} */ p) => p.startsWith('/progress') },
  { href: '#/settings', label: 'Settings', icon: 'settings', match: (/** @type {string} */ p) => p.startsWith('/settings') || p.startsWith('/dog') || p.startsWith('/person') },
];

/** @type {any} */
let appRef = null;

/** @param {any} app */
export function renderShell(app) {
  appRef = app;
  const nav = /** @type {HTMLElement} */ (document.getElementById('nav'));
  clear(nav);
  nav.appendChild(
    h('div', { class: 'nav-brand' }, icon('paw'), h('span', null, 'Service Dog Companion')),
  );
  nav.appendChild(
    h('ul', { class: 'nav-list' },
      NAV.map((item) =>
        h('li', null,
          h('a', { class: 'nav-link', href: item.href, 'data-nav': item.href },
            icon(item.icon),
            h('span', { class: 'nav-label' }, item.label),
          ),
        ),
      ),
    ),
  );
  updateShell(app);
}

/** Re-draws the dog switcher after dogs change. @param {any} app */
export function updateShell(app) {
  appRef = app;
  const slot = document.getElementById('dog-switcher');
  if (!slot) return;
  clear(slot);
  if (app.dogs.length > 1 && app.dog) {
    slot.appendChild(
      h('label', { class: 'dog-switch' },
        h('span', null, 'Showing'),
        h('select', {
          class: 'input input-compact',
          value: app.dog.id,
          'aria-label': 'Choose which dog to show',
          onChange: async (/** @type {Event} */ e) => {
            const id = /** @type {HTMLSelectElement} */ (e.target).value;
            await app.repo.updateSettings({ activeDogId: id });
            await app.reload();
            const { render } = await import('./router.js');
            render({ focus: false });
          },
        }, app.dogs.map((/** @type {any} */ d) => h('option', { value: d.id }, d.name))),
      ),
    );
  }
}

/** @param {string} path @param {boolean} visible */
export function updateNav(path, visible) {
  document.body.classList.toggle('no-nav', !visible);
  for (const a of document.querySelectorAll('[data-nav]')) {
    const item = NAV.find((n) => n.href === a.getAttribute('data-nav'));
    if (item && item.match(path)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  void appRef;
}
