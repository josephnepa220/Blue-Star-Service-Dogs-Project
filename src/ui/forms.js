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
 * A "Show password" tick box, so a person can check what they typed instead of
 * typing it twice. @param {...HTMLInputElement} inputs
 */
export function showPasswordToggle(...inputs) {
  const box = h('input', { type: 'checkbox', 'data-action': 'show-password' });
  box.addEventListener('change', () => { for (const i of inputs) i.type = box.checked ? 'text' : 'password'; });
  return h('label', { class: 'checkbox' }, box, h('span', null, 'Show password'));
}
