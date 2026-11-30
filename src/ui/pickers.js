// @ts-check
// Modern pickers for every drop-down, date and time box in the app.
//
// Browsers draw <select>, <input type="date"> and <input type="time"> with
// their own lists and spinners. On Windows those look dated, ignore the app's
// 12-hour/24-hour setting, and can drop below the bottom navigation bar. This
// module keeps each real control in the page (hidden) as the source of truth,
// and puts a styled button in front of it that opens a panel drawn by the app:
//   - drop-downs open a list,
//   - dates open a month calendar,
//   - times open hour and minute grids in the app's clock format.
// Choosing in the panel writes the real control's value and fires the same
// input and change events a person would, so forms, validation and tests keep
// working unchanged. Code that sets `.value` or `.disabled` on the real control
// updates the button too.
//
// Panels use the Popover API, so they sit above everything (the bottom bar and
// dialogs included) and close on Escape or a tap outside. Browsers without it
// keep the plain controls. Add data-native to a control to keep it plain.
import { h, uid } from '../lib/dom.js';
import { icon } from './icons.js';
import {
  addDays, addMonths, compare, fmt, formatDate, formatMonthYear, formatTime,
  isValidDate, isValidTime, pad, parts, today, weekday, weekdayName,
} from '../lib/dates.js';

/** @typedef {{ hour12: boolean, firstDayOfWeek: number }} PickerPrefs */

/** @type {() => PickerPrefs} */
let prefs = () => ({ hour12: true, firstDayOfWeek: 0 });

const SELECTOR = 'select:not([multiple]):not([size]):not([data-native]), input[type="date"]:not([data-native]), input[type="time"]:not([data-native])';

/** Whether this browser can show the panels (Popover API). */
export const pickersSupported = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;

/** @type {WeakMap<HTMLElement, {sync: () => void, trigger: HTMLButtonElement}>} */
const enhanced = new WeakMap();

/**
 * Turns on the pickers for the whole page, now and for anything added later
 * (screens, dialogs). Safe to call more than once.
 * @param {{ getPrefs: () => PickerPrefs }} opts
 */
export function installPickers({ getPrefs }) {
  prefs = getPrefs;
  if (!pickersSupported || /** @type {any} */ (installPickers).done) return;
  /** @type {any} */ (installPickers).done = true;
  enhanceWithin(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType === 1) enhanceWithin(/** @type {Element} */ (n));
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** Redraws every picker button, after the clock or week setting changes. */
export function refreshPickers() {
  for (const el of document.querySelectorAll('[data-picker-native]')) enhanced.get(/** @type {HTMLElement} */ (el))?.sync();
}

/** @param {Element} root */
export function enhanceWithin(root) {
  if (!pickersSupported) return;
  if (root.matches?.(SELECTOR)) enhance(/** @type {any} */ (root));
  for (const el of root.querySelectorAll?.(SELECTOR) || []) enhance(/** @type {any} */ (el));
}

/**
 * Lets code and tests set `.value` (and `.disabled`, `.selectedIndex`) on the
 * hidden control and see the button follow.
 * @param {HTMLElement} el @param {string[]} props @param {() => void} after
 */
function watchProps(el, props, after) {
  let proto = Object.getPrototypeOf(el);
  for (const prop of props) {
    /** @type {PropertyDescriptor|undefined} */
    let desc;
    for (let p = proto; p && !desc; p = Object.getPrototypeOf(p)) desc = Object.getOwnPropertyDescriptor(p, prop);
    if (!desc || !desc.set || !desc.get) continue;
    const { get, set } = desc;
    Object.defineProperty(el, prop, {
      configurable: true,
      enumerable: true,
      get() { return get.call(this); },
      set(v) { set.call(this, v); after(); },
    });
  }
}

/** Sets the real control's value and fires input and change, as typing would. @param {any} native @param {string} value */
function commit(native, value) {
  native.value = value;
  native.dispatchEvent(new Event('input', { bubbles: true }));
  native.dispatchEvent(new Event('change', { bubbles: true }));
}

/** @param {HTMLElement} native */
function labelFor(native) {
  /** @type {HTMLElement|null} */
  let label = native.id ? document.querySelector(`label[for="${CSS.escape(native.id)}"]`) : null;
  if (!label) label = native.closest('label');
  if (!label) {
    // A legend-less field such as "Time" in the task form labels by id only.
    const fieldEl = native.closest('.field');
    label = fieldEl ? fieldEl.querySelector(':scope > .field-label') : null;
  }
  return label;
}

/**
 * The accessible name for a control's button and list. A <label> that wraps
 * the control would also read out every option, so use only its own words.
 * @param {HTMLElement} native
 * @returns {{ label: HTMLElement|null, text: string }}
 */
function nameFor(native) {
  const label = labelFor(native);
  const own = native.getAttribute('aria-label');
  if (own) return { label, text: own };
  if (label && label.contains(native)) {
    const copy = /** @type {HTMLElement} */ (label.cloneNode(true));
    for (const el of copy.querySelectorAll('select, input, textarea, button, .picker, [popover]')) el.remove();
    return { label, text: (copy.textContent || '').replace(/\s+/g, ' ').trim() };
  }
  return { label, text: '' };
}

/**
 * Wraps one control.
 * @param {HTMLSelectElement|HTMLInputElement} native
 */
function enhance(native) {
  if (enhanced.has(native) || native.closest('[data-picker]') || !native.isConnected) return;
  const kind = native.tagName === 'SELECT' ? 'select' : /** @type {HTMLInputElement} */ (native).type;
  if (kind !== 'select' && kind !== 'date' && kind !== 'time') return;

  if (!native.id) native.id = uid(`${kind}-native`);
  const { label, text: nameText } = nameFor(native);
  if (label && !label.id) label.id = uid('picker-label');

  const valueEl = h('span', { class: 'picker-value', id: uid('picker-value') });
  const trigger = /** @type {HTMLButtonElement} */ (h('button', {
    type: 'button',
    class: ['input', 'picker-trigger', native.classList.contains('input-compact') ? 'input-compact' : null],
    'aria-haspopup': kind === 'select' ? 'listbox' : 'dialog',
    'aria-expanded': 'false',
    'data-picker-for': native.id,
  }, valueEl, icon(kind === 'select' ? 'down' : kind === 'date' ? 'calendar' : 'clock')));
  // A combobox (select-only, or opening a dialog for dates and times): its
  // name is the field's label, its value is the text on the button, and it can
  // carry required and invalid states.
  trigger.setAttribute('role', 'combobox');
  if (nameText) trigger.setAttribute('aria-label', nameText);
  else if (label) trigger.setAttribute('aria-labelledby', label.id);

  const pop = h('div', { popover: 'auto', class: ['picker-pop', `picker-pop-${kind}`], id: uid('picker-pop') });
  trigger.setAttribute('aria-controls', pop.id);

  const wrap = h('span', { class: ['picker', native.classList.contains('input-compact') ? 'picker-compact' : null], 'data-picker': kind });
  // Inside a <label>, a click on the panel's padding would be forwarded to the
  // hidden control and close the panel. Clicks in the panel stay in the panel.
  wrap.addEventListener('click', (/** @type {Event} */ e) => {
    if (pop.contains(/** @type {Node} */ (e.target)) && wrap.closest('label')) e.preventDefault();
  });
  // Moving a focused control drops focus; hand it to the button instead.
  const hadFocus = document.activeElement === native;
  native.parentNode?.insertBefore(wrap, native);
  wrap.append(native, trigger, pop);
  native.classList.add('picker-native');
  native.setAttribute('data-picker-native', kind);
  native.setAttribute('tabindex', '-1');
  native.setAttribute('aria-hidden', 'true');
  // A label tap or an error message focuses the real control; send it on.
  native.addEventListener('focus', () => trigger.focus());

  pop.addEventListener('picker-layout', () => { if (pop.matches(':popover-open')) place(pop, trigger, kind); });
  const panel = kind === 'select' ? selectPanel(/** @type {HTMLSelectElement} */ (native), pop, close, nameText) : kind === 'date' ? datePanel(/** @type {HTMLInputElement} */ (native), pop, close) : timePanel(/** @type {HTMLInputElement} */ (native), pop, close);

  function sync() {
    valueEl.textContent = panel.display();
    valueEl.classList.toggle('is-placeholder', panel.isEmpty());
    trigger.disabled = native.disabled;
    const invalid = native.getAttribute('aria-invalid');
    if (invalid) trigger.setAttribute('aria-invalid', invalid); else trigger.removeAttribute('aria-invalid');
    const req = native.hasAttribute('required');
    if (req) trigger.setAttribute('aria-required', 'true'); else trigger.removeAttribute('aria-required');
    const described = native.getAttribute('aria-describedby');
    if (described) trigger.setAttribute('aria-describedby', described); else trigger.removeAttribute('aria-describedby');
    if (native.disabled && pop.matches(':popover-open')) pop.hidePopover();
  }
  watchProps(native, kind === 'select' ? ['value', 'selectedIndex', 'disabled'] : ['value', 'disabled'], sync);
  native.addEventListener('input', sync);
  native.addEventListener('change', sync);
  new MutationObserver(sync).observe(native, { attributes: true, attributeFilter: ['aria-invalid', 'aria-describedby', 'disabled', 'required', 'min', 'max'], childList: true, subtree: true });

  let returnFocus = false;
  function open() {
    if (native.disabled || pop.matches(':popover-open')) return;
    panel.render();
    pop.showPopover();
    place(pop, trigger, kind);
    // With no room above or below, place() puts the panel over its button.
    // On a page, scroll just enough to show it beside the button instead. A
    // dialog doesn't move with the page, so there it stays like a phone's
    // own picker sheet.
    const pr = pop.getBoundingClientRect();
    const tr = trigger.getBoundingClientRect();
    if (pr.top < tr.bottom && pr.bottom > tr.top && !trigger.closest('dialog')) {
      window.scrollBy({ top: tr.bottom + 6 - pr.top });
      place(pop, trigger, kind);
    }
    panel.focusInitial();
  }
  /** @param {boolean} [refocus] */
  function close(refocus = true) {
    returnFocus = refocus;
    if (!pop.matches(':popover-open')) return;
    // Hand focus back before hiding. Otherwise the browser sends it to
    // whatever had focus when the panel opened, which is the page heading
    // when a tap on the button did not focus it (Safari, Firefox on a Mac).
    const active = document.activeElement;
    if (refocus && (!active || active === document.body || pop.contains(active))) trigger.focus({ preventScroll: true });
    // Moving focus to the button already closed it (see focusout below).
    if (pop.matches(':popover-open')) pop.hidePopover();
  }
  pop.addEventListener('toggle', (/** @type {any} */ e) => {
    const isOpen = e.newState === 'open';
    trigger.setAttribute('aria-expanded', String(isOpen));
    wrap.classList.toggle('is-open', isOpen);
    if (isOpen) {
      returnFocus = true;
      window.addEventListener('resize', reposition);
      document.addEventListener('scroll', reposition, true);
    } else {
      window.removeEventListener('resize', reposition);
      document.removeEventListener('scroll', reposition, true);
      // Escape or a choice: back to the button. A tap elsewhere: leave focus there.
      const active = document.activeElement;
      if (returnFocus && (!active || active === document.body || pop.contains(active))) trigger.focus();
    }
  });
  /** @param {Event} [e] */
  function reposition(e) {
    // The panel's own scrolling (a long list, a finger drag) is not a reason to move it.
    if (e && e.type === 'scroll' && e.target instanceof Node && pop.contains(e.target)) return;
    // Removed from the page while open (a screen change): no toggle event comes, so stop here.
    if (!pop.isConnected) { window.removeEventListener('resize', reposition); document.removeEventListener('scroll', reposition, true); return; }
    if (!pop.matches(':popover-open')) return;
    // The button scrolled out of sight: a panel left floating there points at nothing.
    const r = trigger.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { close(false); return; }
    place(pop, trigger, kind);
  }
  // A tap outside closes the panel; don't pull focus back then.
  pop.addEventListener('focusout', (/** @type {FocusEvent} */ e) => {
    const to = /** @type {Node|null} */ (e.relatedTarget);
    // Focus went elsewhere (Tab or Shift+Tab out, a tap outside, back to its
    // own button): close and leave focus there.
    if (to && !pop.contains(to)) { returnFocus = false; close(false); }
  });

  // A press on the button of an open panel light-dismisses it before the click
  // arrives; remember it was open so the click closes instead of reopening.
  let openAtPress = false;
  trigger.addEventListener('pointerdown', () => { openAtPress = pop.matches(':popover-open'); });
  trigger.addEventListener('click', () => {
    const wasOpen = openAtPress || pop.matches(':popover-open');
    openAtPress = false;
    if (wasOpen) close();
    else open();
  });
  trigger.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) || (e.altKey && e.key === 'ArrowDown')) {
      e.preventDefault();
      open();
    }
  });
  // Keep Tab inside the page order: leaving the panel closes it.
  pop.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab' && kind === 'select') { close(false); trigger.focus(); }
  });

  enhanced.set(native, { sync, trigger });
  sync();
  if (hadFocus) trigger.focus({ preventScroll: true });
}

/**
 * Places the panel under the button, or above it when there is more room
 * there, and never under the bottom navigation bar.
 * @param {HTMLElement} pop @param {HTMLElement} trigger @param {string} kind
 */
function place(pop, trigger, kind) {
  const r = trigger.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const gap = 6;
  let floor = vh - 8;
  const nav = document.getElementById('nav');
  if (nav && getComputedStyle(nav).display !== 'none') {
    const nr = nav.getBoundingClientRect();
    // The phone and tablet layout has the bar along the bottom.
    if (nr.top > vh / 2 && nr.width > vw / 2) floor = Math.min(floor, nr.top - 8);
  }
  const keepScroll = pop.scrollTop;
  pop.style.maxHeight = '';
  pop.style.minWidth = kind === 'select' ? `${Math.round(r.width)}px` : '';
  pop.style.left = '0px';
  pop.style.top = '0px';
  const natural = pop.scrollHeight + 2;
  const pw = Math.min(pop.offsetWidth, vw - 16);
  const below = floor - r.bottom - gap;
  const above = r.top - 8 - gap;
  let top;
  let maxH;
  if (natural <= below || below >= above) {
    maxH = below;
    top = r.bottom + gap;
  } else {
    maxH = above;
    top = r.top - gap - Math.min(natural, above);
  }
  if (maxH < (kind === 'select' ? Math.min(natural, 220) : natural)) {
    // Not enough room on either side (a short landscape screen, a button in
    // the middle of a phone screen): use the whole visible area, over the
    // button. open() then scrolls the page when it can.
    maxH = floor - 8;
    top = Math.max(8, floor - Math.min(natural, maxH));
  }
  let left = r.left;
  if (left + pw > vw - 8) left = vw - 8 - pw;
  left = Math.max(8, left);
  pop.style.maxHeight = `${Math.max(120, Math.floor(maxH))}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;
  pop.scrollTop = keepScroll;
}

/**
 * Moves focus between buttons with the arrow keys, one tab stop per group.
 * Up and Down move one row of the grid as drawn; at the top or bottom row
 * they stay where they are.
 * @param {HTMLElement} group @param {number | (() => number)} cols columns in the grid, or a function when that changes
 * @param {(btn: HTMLElement) => void} [onMove]
 */
function roving(group, cols, onMove) {
  group.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    const items = /** @type {HTMLElement[]} */ ([...group.querySelectorAll('button:not([disabled])')]);
    const i = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (i < 0) return;
    const c = typeof cols === 'function' ? cols() : cols;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: c, ArrowUp: -c }[e.key];
    let next = -1;
    if (step && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && (i + step < 0 || i + step >= items.length)) {
      e.preventDefault();
      return;
    }
    if (step) next = Math.min(items.length - 1, Math.max(0, i + step));
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    for (const b of items) b.tabIndex = -1;
    items[next].tabIndex = 0;
    items[next].focus();
    onMove?.(items[next]);
  });
}

/** Makes exactly one button in the group reachable with Tab. @param {HTMLElement} group @param {HTMLElement|null} current */
function setTabStop(group, current) {
  const items = /** @type {HTMLElement[]} */ ([...group.querySelectorAll('button')]);
  const target = current && !(/** @type {any} */ (current).disabled) ? current : items.find((b) => !(/** @type {any} */ (b).disabled)) || null;
  for (const b of items) b.tabIndex = b === target ? 0 : -1;
}

// ---------------------------------------------------------------- Drop-down

/**
 * @param {HTMLSelectElement} native @param {HTMLElement} pop @param {(refocus?: boolean) => void} close
 * @param {string} nameText
 */
function selectPanel(native, pop, close, nameText) {
  pop.setAttribute('role', 'listbox');
  pop.tabIndex = -1;
  const label = labelFor(native);
  if (nameText) pop.setAttribute('aria-label', nameText);
  else if (label?.id) pop.setAttribute('aria-labelledby', label.id);
  /** @type {HTMLElement[]} */
  let optionEls = [];
  let active = -1;
  let typed = '';
  /** @type {any} */
  let typedTimer = 0;

  function setActive(/** @type {number} */ i, scroll = true) {
    if (i < 0 || i >= optionEls.length) return;
    optionEls[active]?.classList.remove('is-active');
    active = i;
    const el = optionEls[i];
    el.classList.add('is-active');
    pop.setAttribute('aria-activedescendant', el.id);
    if (scroll) el.scrollIntoView({ block: 'nearest' });
  }
  /** @param {number} from @param {number} dir */
  function nextEnabled(from, dir) {
    for (let i = from; i >= 0 && i < optionEls.length; i += dir) if (optionEls[i].getAttribute('aria-disabled') !== 'true') return i;
    return -1;
  }
  /** @param {number} i */
  function choose(i) {
    const el = optionEls[i];
    if (!el || el.getAttribute('aria-disabled') === 'true') return;
    const v = /** @type {string} */ (el.dataset.value);
    close();
    if (native.value !== v) commit(native, v);
  }

  pop.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    let i = -1;
    if (e.key === 'ArrowDown') i = nextEnabled(active + 1, 1);
    else if (e.key === 'ArrowUp') i = nextEnabled(active - 1, -1);
    else if (e.key === 'Home') i = nextEnabled(0, 1);
    else if (e.key === 'End') i = nextEnabled(optionEls.length - 1, -1);
    else if (e.key === 'PageDown') i = nextEnabled(Math.min(optionEls.length - 1, active + 8), -1);
    else if (e.key === 'PageUp') i = nextEnabled(Math.max(0, active - 8), 1);
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); return; }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Type the first letters of an option to jump to it.
      clearTimeout(typedTimer);
      typed += e.key.toLowerCase();
      typedTimer = setTimeout(() => { typed = ''; }, 700);
      const n = optionEls.length;
      const start = typed.length === 1 ? active + 1 : active;
      for (let k = 0; k < n; k++) {
        const idx = (start + k + n) % n;
        if ((optionEls[idx].textContent || '').trim().toLowerCase().startsWith(typed) && optionEls[idx].getAttribute('aria-disabled') !== 'true') { i = idx; break; }
      }
      e.preventDefault();
    }
    if (i >= 0) { e.preventDefault(); setActive(i); }
  });

  return {
    display() {
      const o = native.selectedIndex >= 0 ? native.options[native.selectedIndex] : null;
      return o ? (o.textContent || '').trim() : 'Choose…';
    },
    isEmpty() { return native.selectedIndex < 0; },
    render() {
      pop.replaceChildren();
      optionEls = [...native.options].map((o, i) => {
        const el = h('div', {
          role: 'option',
          class: 'picker-option',
          id: `${pop.id}-o${i}`,
          'data-value': o.value,
          'aria-selected': String(o.selected),
          'aria-disabled': o.disabled ? 'true' : null,
          onPointerdown: (/** @type {Event} */ e) => e.preventDefault(),
          onClick: () => choose(i),
          onPointermove: () => { if (active !== i && !o.disabled) setActive(i, false); },
        }, h('span', { class: 'picker-option-text' }, (o.textContent || '').trim()), o.selected ? icon('check') : null);
        return el;
      });
      pop.append(...optionEls);
      active = -1;
    },
    focusInitial() {
      const sel = native.selectedIndex >= 0 && !native.options[native.selectedIndex].disabled ? native.selectedIndex : nextEnabled(0, 1);
      pop.focus({ preventScroll: true });
      if (sel >= 0) setActive(sel);
    },
  };
}

// ---------------------------------------------------------------- Date

/**
 * @param {HTMLInputElement} native @param {HTMLElement} pop @param {(refocus?: boolean) => void} close
 */
function datePanel(native, pop, close) {
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Choose a date');
  pop.tabIndex = -1;
  let month = '';
  const valueOk = () => isValidDate(native.value);
  const min = () => (isValidDate(native.min) ? native.min : null);
  const max = () => (isValidDate(native.max) ? native.max : null);
  /** @param {string} d */
  const allowed = (d) => (!min() || compare(d, /** @type {string} */ (min())) >= 0) && (!max() || compare(d, /** @type {string} */ (max())) <= 0);
  /** @param {string} d */
  const clampDay = (d) => (min() && compare(d, /** @type {string} */ (min())) < 0 ? /** @type {string} */ (min()) : max() && compare(d, /** @type {string} */ (max())) > 0 ? /** @type {string} */ (max()) : d);

  // Three views, like a phone's calendar: days of a month; the twelve months
  // of a year; and twelve years. The title button steps out (days, then
  // months, then years); choosing a year or a month steps back in.
  /** @type {'days'|'months'|'years'} */
  let mode = 'days';
  let yearBase = 0;
  const titleText = h('span', null);
  const titleIcon = icon('down');
  const title = h('button', { type: 'button', class: 'picker-cal-title', onClick: () => zoomOut() }, titleText, titleIcon);
  const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'picker-nav-btn', 'aria-label': 'Previous month', onClick: () => step(-1) }, icon('back'));
  const next = h('button', { type: 'button', class: 'picker-nav-btn', 'aria-label': 'Next month', onClick: () => step(1) }, icon('next'));
  const grid = h('div', { class: 'picker-cal-grid', role: 'grid' });
  const zoom = h('div', { class: 'picker-zoom-grid', role: 'group', hidden: true });
  roving(zoom, 3);
  const todayBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => pick(today()) }, 'Today');
  const clearBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: () => { close(); if (native.value) commit(native, ''); } }, 'Clear');
  pop.append(
    h('div', { class: 'picker-cal-head' }, prev, title, next),
    live,
    grid,
    zoom,
    h('div', { class: 'picker-foot' }, todayBtn, clearBtn),
  );
  const minYear = () => (min() ? parts(/** @type {string} */ (min())).y : -Infinity);
  const maxYear = () => (max() ? parts(/** @type {string} */ (max())).y : Infinity);
  /** Whether any day of the month (given as its first day) can be chosen. @param {string} m */
  const monthAllowed = (m) => (!max() || compare(m, /** @type {string} */ (max())) <= 0) && (!min() || compare(addDays(addMonths(m, 1), -1), /** @type {string} */ (min())) >= 0);
  /** Asks the picker to fit the panel again after its height changed. */
  const relayout = () => pop.dispatchEvent(new CustomEvent('picker-layout'));

  /** @param {'days'|'months'|'years'} m */
  function setMode(m) {
    mode = m;
    grid.hidden = m !== 'days';
    zoom.hidden = m === 'days';
    title.disabled = m === 'years';
    titleIcon.style.visibility = m === 'years' ? 'hidden' : '';
    const [p, n] = m === 'days' ? ['Previous month', 'Next month'] : m === 'months' ? ['Previous year', 'Next year'] : ['Earlier years', 'Later years'];
    prev.setAttribute('aria-label', p);
    next.setAttribute('aria-label', n);
  }
  /** @param {string} text @param {string} label */
  function setTitle(text, label) {
    titleText.textContent = text;
    title.setAttribute('aria-label', label);
    live.textContent = text;
  }
  /** @param {number} dir */
  function step(dir) {
    if (mode === 'days') show(addMonths(month, dir));
    else if (mode === 'months') showMonths(parts(month).y + dir);
    else showYears(yearBase + 12 * dir);
  }
  function zoomOut() {
    if (mode === 'days') { showMonths(parts(month).y); focusZoom(); }
    else if (mode === 'months') { showYears(parts(month).y - 6); focusZoom(); }
  }
  function focusZoom() {
    /** @type {HTMLElement|null} */ (zoom.querySelector('button[tabindex="0"]'))?.focus({ preventScroll: true });
  }

  /** The twelve months of a year. @param {number} y */
  function showMonths(y) {
    setMode('months');
    month = fmt(y, parts(month).m, 1);
    setTitle(String(y), `${y}, choose a year`);
    zoom.setAttribute('aria-label', `Months of ${y}`);
    const sel = valueOk() ? parts(native.value) : null;
    const t = parts(today());
    zoom.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
      const m = fmt(y, i + 1, 1);
      const on = !!sel && sel.y === y && sel.m === i + 1;
      return h('button', {
        type: 'button',
        class: ['picker-cell', 'picker-zoom-cell', on ? 'is-selected' : null, t.y === y && t.m === i + 1 ? 'is-today' : null],
        'data-month': m,
        'aria-label': formatMonthYear(m),
        'aria-pressed': String(on),
        disabled: !monthAllowed(m),
        onClick: () => {
          const target = show(m);
          relayout();
          target?.focus({ preventScroll: true });
        },
      }, formatDate(m, { month: 'short' }));
    }));
    prev.disabled = y - 1 < minYear();
    next.disabled = y + 1 > maxYear();
    setTabStop(zoom, /** @type {HTMLElement|null} */ (zoom.querySelector(`[data-month="${month}"]`)));
    relayout();
  }

  /** Twelve years starting at base. @param {number} base */
  function showYears(base) {
    setMode('years');
    yearBase = base;
    setTitle(`${base} to ${base + 11}`, `Years ${base} to ${base + 11}`);
    zoom.setAttribute('aria-label', `Years ${base} to ${base + 11}`);
    const selY = valueOk() ? parts(native.value).y : null;
    const ty = parts(today()).y;
    const shownY = parts(month).y;
    zoom.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
      const y = base + i;
      return h('button', {
        type: 'button',
        class: ['picker-cell', 'picker-zoom-cell', y === selY ? 'is-selected' : null, y === ty ? 'is-today' : null],
        'data-year': String(y),
        'aria-pressed': String(y === selY),
        disabled: y < minYear() || y > maxYear(),
        onClick: () => { showMonths(y); focusZoom(); },
      }, String(y));
    }));
    prev.disabled = base - 1 < minYear();
    next.disabled = base + 12 > maxYear();
    setTabStop(zoom, /** @type {HTMLElement|null} */ (zoom.querySelector(`[data-year="${shownY}"]`)));
    relayout();
  }

  /** @param {string} d */
  function pick(d) {
    if (!allowed(d)) return;
    close();
    if (native.value !== d) commit(native, d);
  }

  /** @param {string} m any day in the month to show @param {string} [focusDay] */
  function show(m, focusDay) {
    setMode('days');
    const { y, m: mm } = parts(m);
    month = fmt(y, mm, 1);
    setTitle(formatMonthYear(month), `${formatMonthYear(month)}, choose a month or year`);
    const first = prefs().firstDayOfWeek || 0;
    const lead = (weekday(month) - first + 7) % 7;
    const start = addDays(month, -lead);
    const sel = valueOk() ? native.value : null;
    const t = today();
    const head = h('div', { role: 'row', class: 'picker-cal-row' },
      Array.from({ length: 7 }, (_, i) => h('span', { role: 'columnheader', class: 'picker-cal-wd', title: weekdayName((first + i) % 7, 'long'), 'aria-label': weekdayName((first + i) % 7, 'long') },
        h('span', { 'aria-hidden': 'true' }, weekdayName((first + i) % 7, 'narrow')))));
    const rows = [];
    for (let w = 0; w < 6; w++) {
      const cells = [];
      for (let i = 0; i < 7; i++) {
        const d = addDays(start, w * 7 + i);
        const inMonth = parts(d).m === mm;
        cells.push(h('span', { role: 'gridcell' },
          h('button', {
            type: 'button',
            class: ['picker-day', inMonth ? null : 'is-outside', d === t ? 'is-today' : null, d === sel ? 'is-selected' : null],
            'data-day': d,
            'aria-label': formatDate(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) + (d === t ? ', today' : ''),
            'aria-pressed': d === sel ? 'true' : 'false',
            disabled: !allowed(d),
            tabindex: '-1',
            onClick: () => pick(d),
          }, String(parts(d).d))));
      }
      rows.push(h('div', { role: 'row', class: 'picker-cal-row' }, cells));
    }
    grid.replaceChildren(head, ...rows);
    prev.disabled = !!min() && compare(addDays(month, -1), /** @type {string} */ (min())) < 0;
    next.disabled = !!max() && compare(addMonths(month, 1), /** @type {string} */ (max())) > 0;
    todayBtn.disabled = !allowed(t);
    clearBtn.hidden = native.required;
    const want = focusDay && parts(focusDay).m === mm ? focusDay : sel && parts(sel).m === mm ? sel : (parts(t).m === mm && parts(t).y === y ? t : month);
    const target = /** @type {HTMLElement|null} */ (grid.querySelector(`[data-day="${want}"]`));
    setTabStop(grid, target);
    return target;
  }

  /** @param {string} d */
  function focusDay(d) {
    const target = /** @type {HTMLElement|null} */ (grid.querySelector(`[data-day="${d}"]:not([disabled])`));
    if (target && !target.classList.contains('is-outside')) {
      setTabStop(grid, target);
      target.focus();
    } else {
      show(d, d);
      /** @type {HTMLElement|null} */ (grid.querySelector(`[data-day="${d}"]`))?.focus();
    }
  }

  grid.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    const cur = /** @type {HTMLElement} */ (document.activeElement)?.dataset?.day;
    if (!cur) return;
    /** @type {string|null} */
    let d = null;
    const first = prefs().firstDayOfWeek || 0;
    if (e.key === 'ArrowLeft') d = addDays(cur, -1);
    else if (e.key === 'ArrowRight') d = addDays(cur, 1);
    else if (e.key === 'ArrowUp') d = addDays(cur, -7);
    else if (e.key === 'ArrowDown') d = addDays(cur, 7);
    else if (e.key === 'PageUp') d = addMonths(cur, e.shiftKey ? -12 : -1);
    else if (e.key === 'PageDown') d = addMonths(cur, e.shiftKey ? 12 : 1);
    else if (e.key === 'Home') d = addDays(cur, -((weekday(cur) - first + 7) % 7));
    else if (e.key === 'End') d = addDays(cur, 6 - ((weekday(cur) - first + 7) % 7));
    if (!d) return;
    e.preventDefault();
    focusDay(clampDay(d));
  });

  return {
    display() {
      return valueOk() ? formatDate(native.value, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : (native.dataset.emptyLabel || 'Choose a date');
    },
    isEmpty() { return !valueOk(); },
    render() { show(valueOk() ? native.value : clampDay(today())); },
    focusInitial() {
      const target = /** @type {HTMLElement|null} */ (grid.querySelector('button.picker-day[tabindex="0"]'));
      (target || prev).focus({ preventScroll: true });
    },
  };
}

// ---------------------------------------------------------------- Time

/**
 * @param {HTMLInputElement} native @param {HTMLElement} pop @param {(refocus?: boolean) => void} close
 */
function timePanel(native, pop, close) {
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Choose a time');
  pop.tabIndex = -1;
  const hoursGroup = h('div', { class: 'picker-time-grid', role: 'group', 'aria-label': 'Hour' });
  const minutesGroup = h('div', { class: 'picker-time-grid', role: 'group', 'aria-label': 'Minute' });
  const periodGroup = h('div', { class: 'picker-period', role: 'group', 'aria-label': 'AM or PM' });
  const preview = h('p', { class: 'picker-time-preview', 'aria-live': 'polite' });
  const done = h('button', { type: 'button', class: 'btn btn-primary btn-small', onClick: () => close() }, 'Done');
  const hoursHead = h('p', { class: 'picker-time-head' }, 'Hour');
  const minutesHead = h('p', { class: 'picker-time-head' }, 'Minute');
  pop.append(preview, hoursHead, hoursGroup, h('div', { class: 'picker-period-row' }, periodGroup), minutesHead, minutesGroup, h('div', { class: 'picker-foot' }, done));
  // The 24-hour grid is drawn with six columns (css .picker-time-grid.is-24).
  roving(hoursGroup, () => (prefs().hour12 ? 4 : 6));
  roving(minutesGroup, 4);
  roving(periodGroup, 2);

  // A time saved with seconds (14:30:00) is read as 14:30.
  const hhmm = () => native.value.slice(0, 5);
  const current = () => {
    if (isValidTime(hhmm())) {
      const [hh, mm] = hhmm().split(':').map(Number);
      return { hh, mm };
    }
    return null;
  };
  /** @param {number} hh @param {number} mm */
  function set(hh, mm) {
    const v = `${pad(hh)}:${pad(mm)}`;
    if (native.value !== v) commit(native, v);
    draw(false);
  }

  /** @param {boolean} first */
  function draw(first) {
    const c = current();
    const h12 = prefs().hour12;
    const focusedGroup = /** @type {HTMLElement|null} */ (document.activeElement?.closest?.('.picker-time-grid, .picker-period') ?? null);
    const focusedValue = /** @type {HTMLElement|null} */ (document.activeElement)?.dataset?.v;
    preview.textContent = c ? formatTime(hhmm(), h12) : 'No time chosen yet';
    periodGroup.parentElement?.toggleAttribute('hidden', !h12);
    hoursGroup.classList.toggle('is-24', !h12);

    // Hours
    const hourValues = h12 ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : Array.from({ length: 24 }, (_, i) => i);
    const isPm = c ? c.hh >= 12 : false;
    hoursGroup.replaceChildren(...hourValues.map((v) => {
      const hh = h12 ? (v % 12) + (isPm ? 12 : 0) : v;
      const on = !!c && c.hh === hh;
      return h('button', {
        type: 'button', class: ['picker-cell', on ? 'is-selected' : null], 'aria-pressed': String(on), 'data-v': String(hh),
        'aria-label': h12 ? `${v} ${isPm ? 'PM' : 'AM'}` : `${pad(v)}:00`,
        onClick: () => {
          const mm = c ? c.mm : 0;
          set(hh, mm);
          // Next step: the minutes.
          const m = /** @type {HTMLElement|null} */ (minutesGroup.querySelector('[tabindex="0"]'));
          m?.focus();
        },
      }, h12 ? String(v) : pad(v));
    }));

    // AM / PM
    periodGroup.replaceChildren(...['AM', 'PM'].map((p) => {
      const on = !!c && (p === 'PM') === isPm;
      return h('button', {
        type: 'button', class: ['picker-seg', on ? 'is-selected' : null], 'aria-pressed': String(on), 'data-v': p,
        onClick: () => {
          const base = c || { hh: 8, mm: 0 };
          const hh12 = base.hh % 12;
          set(p === 'PM' ? hh12 + 12 : hh12, base.mm);
          /** @type {HTMLElement|null} */ (periodGroup.querySelector(`[data-v="${p}"]`))?.focus();
        },
      }, p);
    }));

    // Minutes, every 5, plus the saved minute when it is not on a 5.
    const mins = Array.from({ length: 12 }, (_, i) => i * 5);
    if (c && !mins.includes(c.mm)) { mins.push(c.mm); mins.sort((a, b) => a - b); }
    minutesGroup.replaceChildren(...mins.map((mm) => {
      const on = !!c && c.mm === mm;
      return h('button', {
        type: 'button', class: ['picker-cell', on ? 'is-selected' : null], 'aria-pressed': String(on), 'data-v': String(mm),
        'aria-label': `${pad(mm)} minutes`,
        onClick: () => {
          const hh = c ? c.hh : 8;
          set(hh, mm);
          close();
        },
      }, `:${pad(mm)}`);
    }));

    setTabStop(hoursGroup, c ? hoursGroup.querySelector('.is-selected') : hoursGroup.querySelector('[data-v="8"]'));
    setTabStop(minutesGroup, c ? minutesGroup.querySelector('.is-selected') : null);
    setTabStop(periodGroup, periodGroup.querySelector('.is-selected'));
    if (!first && focusedGroup && focusedValue != null) {
      const again = /** @type {HTMLElement|null} */ (focusedGroup.querySelector(`[data-v="${focusedValue}"]`));
      if (again) { setTabStop(focusedGroup, again); again.focus(); }
    }
  }

  return {
    display() {
      return isValidTime(hhmm()) ? formatTime(hhmm(), prefs().hour12) : (native.dataset.emptyLabel || 'Choose a time');
    },
    isEmpty() { return !isValidTime(hhmm()); },
    render() { draw(true); },
    focusInitial() {
      /** @type {HTMLElement|null} */ (hoursGroup.querySelector('[tabindex="0"]'))?.focus({ preventScroll: true });
    },
  };
}
