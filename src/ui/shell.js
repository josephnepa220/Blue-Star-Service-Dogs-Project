// @ts-check
// App frame: navigation (bottom bar or side rail), the dog switcher, and who
// is signed in. Tasks live in the Calendar, so there is no separate tasks tab.
import { h, clear } from '../lib/dom.js';
import { icon } from './icons.js';
import { roleLabel } from '../lib/validate.js';
import { avatar, dogLabel } from './common.js';

/** @typedef {{href:string, label:string, icon:string, match:(p:string)=>boolean, teacherOnly?:boolean}} NavItem */
/** @type {NavItem[]} */
const NAV = [
  { href: '#/', label: 'Home', icon: 'home', match: (p) => p === '/' },
  { href: '#/calendar', label: 'Calendar', icon: 'calendar', match: (p) => p.startsWith('/calendar') || p.startsWith('/task') },
  { href: '#/training', label: 'Library', icon: 'book', match: (p) => p.startsWith('/training') || p.startsWith('/library') },
  { href: '#/progress', label: 'Progress', icon: 'progress', match: (p) => p.startsWith('/progress') },
  { href: '#/people', label: 'Students', icon: 'users', match: (p) => p.startsWith('/people'), teacherOnly: true },
  { href: '#/settings', label: 'Settings', icon: 'settings', match: (p) => p.startsWith('/settings') || p.startsWith('/dog') },
];

/** @type {any} */
let appRef = null;
let renderedFor = '';

/** @param {any} app */
function navItems(app) {
  const teacher = app.user && app.user.role === 'teacher';
  return NAV.filter((n) => !n.teacherOnly || teacher);
}

/** @param {any} app */
export function renderShell(app) {
  appRef = app;
  const nav = /** @type {HTMLElement} */ (document.getElementById('nav'));
  const items = navItems(app);
  renderedFor = items.map((i) => i.href).join();
  clear(nav);
  nav.style.setProperty('--nav-cols', String(items.length));
  nav.appendChild(
    h('div', { class: 'nav-brand' }, icon('brand'), h('span', null, 'Blue Star')),
  );
  nav.appendChild(
    h('ul', { class: 'nav-list' },
      items.map((item) =>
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

/** Re-draws the dog switcher and the signed-in person after changes. @param {any} app */
export function updateShell(app) {
  appRef = app;
  if (document.getElementById('nav') && navItems(app).map((i) => i.href).join() !== renderedFor) {
    renderShell(app);
    return;
  }
  const slot = document.getElementById('dog-switcher');
  if (slot) {
    clear(slot);
    if (app.user && app.dogs.length > 1 && app.dog) {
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
              await render({ focus: false });
              // The switcher was drawn again; keep focus on it rather than the page top.
              const again = /** @type {HTMLElement|null} */ (document.querySelector('#dog-switcher .picker-trigger, #dog-switcher select'));
              again?.focus({ preventScroll: true });
            },
          }, app.dogs.map((/** @type {any} */ d) => h('option', { value: d.id }, dogLabel(app, d)))),
        ),
      );
    }
  }
  const who = document.getElementById('who');
  if (who) {
    clear(who);
    if (app.user) {
      who.appendChild(
        h('div', { class: 'who' },
          h('span', { class: ['role-pill', `role-${app.user.role}`] }, icon(app.user.role === 'teacher' ? 'starFilled' : 'user'), roleLabel(app.user.role)),
          app.user.needsPassword
            ? h('span', { class: 'who-name' }, app.user.name)
            : h('a', { class: 'who-name who-link', href: '#/profile', 'aria-label': `My profile: ${app.user.name}` }, avatar(app.user, { size: 32 }), h('span', null, app.user.name)),
          h('button', {
            type: 'button',
            class: 'btn btn-secondary btn-small',
            'data-action': 'sign-out',
            onClick: () => app.signOut(),
          }, icon('logout'), h('span', null, 'Sign out')),
        ),
      );
    }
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
