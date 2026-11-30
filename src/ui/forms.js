// @ts-check
// Form building blocks with accessible labels, hints, and error messages.
import { h, uid } from '../lib/dom.js';

/**
 * A labeled field. The control gets aria-describedby for its hint and error.
 * @param {{name:string, label:string, control:HTMLElement, hint?:string, optional?:boolean, className?:string}} opts
 */
export function field({ name, label, control, hint, optional, className }) {
  const id = control.id || uid(name);
  control.id = id;
  const hintId = hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  control.setAttribute('aria-describedby', [hintId, errId].filter(Boolean).join(' '));
  if (!control.getAttribute('name')) control.setAttribute('name', name);
  return h('div', { class: ['field', className], 'data-field': name },
    h('label', { for: id, class: 'field-label' }, label, optional ? h('span', { class: 'optional' }, ' (optional)') : null),
    hint ? h('p', { id: hintId, class: 'field-hint' }, hint) : null,
    control,
    h('p', { id: errId, class: 'field-error', 'data-error-for': name }),
  );
}

/**
 * A group of radio buttons styled as large chips, inside a fieldset.
 * @param {{name:string, legend:string, options:{value:string,label:string}[], value?:string, onChange?:(v:string)=>void, className?:string}} opts
 */
export function chipGroup({ name, legend, options, value, onChange, className }) {
  const errId = uid(`${name}-err`);
  return h('fieldset', { class: ['field', 'chip-group', className], 'data-field': name, 'aria-describedby': errId },
    h('legend', { class: 'field-label' }, legend),
    h('div', { class: 'chips' },
      options.map((o) =>
        h('label', { class: 'chip' },
          h('input', {
            type: 'radio', name, value: o.value, checked: o.value === value,
            onChange: () => onChange && onChange(o.value),
          }),
          h('span', null, o.label),
        ),
      ),
    ),
    h('p', { id: errId, class: 'field-error', 'data-error-for': name }),
  );
}

/**
 * Shows validation messages next to fields and focuses the first problem.
 * @param {HTMLElement} form @param {Record<string,string>} errors
 * @returns {boolean} true when there were errors
 */
export function showErrors(form, errors) {
  for (const el of form.querySelectorAll('[data-error-for]')) el.textContent = '';
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  const summary = form.querySelector('.form-error-summary');
  if (summary) summary.textContent = '';
  /** @type {HTMLElement|null} */
  let first = null;
  for (const [name, msg] of Object.entries(errors || {})) {
    const slot = form.querySelector(`[data-error-for="${name}"]`);
    if (slot) slot.textContent = msg;
    else if (summary) summary.textContent = msg;
    const control = /** @type {HTMLElement|null} */ (form.querySelector(`[name="${name}"]`));
    if (control) control.setAttribute('aria-invalid', 'true');
    if (!first) first = control || /** @type {HTMLElement|null} */ (slot && slot.closest('[data-field]')?.querySelector('input,select,textarea,button'));
  }
  // Focus the first problem on screen, top to bottom, whatever order the
  // errors came in.
  const firstOnScreen = /** @type {HTMLElement|null} */ (form.querySelector('[aria-invalid="true"]'));
  if (firstOnScreen && (!first || (firstOnScreen.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING))) first = firstOnScreen;
  if (first) first.focus();
  return Object.keys(errors || {}).length > 0;
}

/** @param {Record<string, any>} [attrs] */
export const textInput = (attrs = {}) => h('input', { type: 'text', class: 'input', ...attrs });
/** @param {Record<string, any>} [attrs] */
export const textArea = (attrs = {}) => h('textarea', { class: 'input textarea', rows: 3, ...attrs });
/**
 * @param {{value:string,label:string}[]} options @param {Record<string, any>} [attrs]
 */
export const selectInput = (options, attrs = {}) =>
  h('select', { class: 'input', ...attrs }, options.map((o) => h('option', { value: o.value }, o.label)));

/**
 * A time picker that follows the 12-hour or 24-hour clock chosen in
 * Settings, whatever the device's own clock setting is (a plain time input
 * would follow the device instead). Hour, minute, and (12-hour) AM/PM lists.
 *
 * The returned element has `value` ('HH:mm', or '' while no hour is chosen),
 * `disabled`, and `focus()`. Label it with `picker.hourSelect.id`; the hour
 * list carries the form field's name, so error messages find it.
 * @param {{value?: string|null, hour12?: boolean, name?: string, disabled?: boolean}} [opts]
 */
export function timePicker({ value = '', hour12 = true, name = 'time', disabled = false } = {}) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const hourSelect = /** @type {HTMLSelectElement} */ (h('select', { class: 'input time-part', name, id: uid(name), 'data-part': 'hour' }));
  const minuteSelect = /** @type {HTMLSelectElement} */ (h('select', { class: 'input time-part', 'aria-label': 'Minutes', 'data-part': 'minute' }));
  const ampmSelect = /** @type {HTMLSelectElement} */ (h('select', { class: 'input time-part', 'aria-label': 'AM or PM', 'data-part': 'ampm' },
    h('option', { value: 'AM' }, 'AM'), h('option', { value: 'PM' }, 'PM')));
  hourSelect.appendChild(h('option', { value: '' }, 'Hour'));
  const hours = hour12 ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : Array.from({ length: 24 }, (_, i) => i);
  for (const n of hours) hourSelect.appendChild(h('option', { value: String(n) }, hour12 ? String(n) : pad(n)));
  /** @param {number} m */
  const addMinute = (m) => {
    if (minuteSelect.querySelector(`option[value="${pad(m)}"]`)) return;
    const opt = h('option', { value: pad(m) }, pad(m));
    const after = [...minuteSelect.options].find((o) => Number(o.value) > m);
    minuteSelect.insertBefore(opt, after || null);
  };
  for (let m = 0; m < 60; m += 5) addMinute(m);

  const wrap = /** @type {any} */ (h('span', { class: 'time-picker', role: 'group', 'data-clock': hour12 ? '12' : '24' },
    hourSelect, h('span', { class: 'time-sep', 'aria-hidden': 'true' }, ':'), minuteSelect, hour12 ? ampmSelect : null));
  wrap.hourSelect = hourSelect;

  /** @param {string|null|undefined} v */
  function set(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
    if (!m) {
      hourSelect.value = '';
      minuteSelect.value = '00';
      ampmSelect.value = 'AM';
      return;
    }
    const hh = Math.min(23, Number(m[1]));
    const mm = Math.min(59, Number(m[2]));
    addMinute(mm);
    minuteSelect.value = pad(mm);
    if (hour12) {
      hourSelect.value = String(hh % 12 || 12);
      ampmSelect.value = hh < 12 ? 'AM' : 'PM';
    } else {
      hourSelect.value = String(hh);
    }
  }
  function get() {
    if (hourSelect.value === '') return '';
    let hh = Number(hourSelect.value);
    if (hour12) hh = (hh % 12) + (ampmSelect.value === 'PM' ? 12 : 0);
    return `${pad(hh)}:${minuteSelect.value || '00'}`;
  }
  Object.defineProperty(wrap, 'value', { get, set });
  Object.defineProperty(wrap, 'disabled', {
    get: () => hourSelect.disabled,
    set: (d) => { for (const el of [hourSelect, minuteSelect, ampmSelect]) el.disabled = !!d; },
  });
  wrap.focus = (/** @type {any} */ o) => hourSelect.focus(o);
  set(value);
  wrap.disabled = disabled;
  return wrap;
}
