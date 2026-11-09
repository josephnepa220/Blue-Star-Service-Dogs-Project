// @ts-check
// Short status messages with an optional Undo action.
import { h } from '../lib/dom.js';

/**
 * @param {string} message
 * @param {{type?: 'info'|'success'|'error', actionLabel?: string, onAction?: () => void, timeout?: number}} [opts]
 */
export function toast(message, { type = 'success', actionLabel, onAction, timeout } = {}) {
  const region = document.getElementById(type === 'error' ? 'toast-alerts' : 'toasts');
  if (!region) return;
  const ms = timeout ?? (type === 'error' ? 8000 : actionLabel ? 6000 : 3500);
  const el = h('div', { class: `toast toast-${type}` },
    h('span', { class: 'toast-text' }, message),
    actionLabel && onAction
      ? h('button', {
          type: 'button',
          class: 'btn btn-small btn-ghost-inverse',
          onClick: () => { dismiss(); onAction(); },
        }, actionLabel)
      : null,
    h('button', { type: 'button', class: 'toast-close', 'aria-label': 'Dismiss message', onClick: () => dismiss() }, '×'),
  );
  const timer = setTimeout(dismiss, ms);
  function dismiss() {
    clearTimeout(timer);
    el.remove();
  }
  region.appendChild(el);
  // Keep at most three on screen.
  while (region.children.length > 3) region.firstElementChild?.remove();
}

/** Shows an error from a failed save. @param {any} err @param {string} [fallback] */
export function toastError(err, fallback = 'Something went wrong. Your change was not saved.') {
  console.error(err);
  toast(err && err.message ? err.message : fallback, { type: 'error' });
}
