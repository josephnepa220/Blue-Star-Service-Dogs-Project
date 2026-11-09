// @ts-check
// Tiny DOM builder. Text is always inserted as text nodes, never as HTML, so
// anything a user types is displayed safely.

/**
 * h('button', { class: 'btn', onClick: fn }, 'Save')
 * - `class`, `style` (object), `dataset` (object) are special.
 * - `on<Event>` functions become listeners.
 * - `value`, `checked`, `selected`, `indeterminate` are set as properties after children.
 * - true sets an empty attribute; false/null/undefined skip it.
 * @param {string} tag
 * @param {Record<string, any>|null} [props]
 * @param {...any} children
 * @returns {any}
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  /** @type {Record<string, any>} */
  const late = {};
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'indeterminate') late[k] = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  for (const [k, v] of Object.entries(late)) /** @type {any} */ (el)[k] = v;
  return el;
}

/** @param {Node} parent @param {any[]} children */
export function append(parent, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === true) continue;
    parent.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return parent;
}

/** @param {Element} el */
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Inline SVG from a trusted static string (icons only). @param {string} markup */
export function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  const node = /** @type {SVGElement} */ (t.content.firstElementChild);
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  return node;
}

let idCounter = 0;
/** @param {string} [prefix] */
export function uid(prefix = 'f') {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

/** Debounce. @param {Function} fn @param {number} ms */
export function debounce(fn, ms) {
  /** @type {any} */
  let t;
  return (/** @type {any[]} */ ...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
