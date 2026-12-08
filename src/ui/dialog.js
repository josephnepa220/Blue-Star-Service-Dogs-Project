// @ts-check
// Modal dialogs built on the native <dialog> element (focus trapping and
// Escape-to-close come from the browser).
import { h, uid } from '../lib/dom.js';
import { pickersSupported } from './pickers.js';

/**
 * @typedef {{label:string, value:any, variant?:'primary'|'danger'|'secondary', submit?:boolean}} DialogAction
 * @param {{title:string, body?:any, actions:DialogAction[], onAction?:(value:any, dialog:HTMLDialogElement)=>boolean|Promise<boolean>|void, className?:string, dismissible?:boolean}} opts
 *   onAction may return false to keep the dialog open (e.g. validation failed).
 *   dismissible: false means Escape and a tap outside do not close it, so the
 *   person has to use one of the actions (for example to confirm a one-time code).
 *   Enter in any text field presses the action marked submit (or primary).
 * @returns {Promise<any>} resolves with the chosen value, or null when cancelled.
 */
export function openDialog({ title, body, actions, onAction, className, dismissible = true }) {
  return new Promise((resolve) => {
    const titleId = uid('dlg');
    /** @type {HTMLDialogElement} */
    const dialog = h('dialog', { class: ['dialog', className], 'aria-labelledby': titleId });
    let settled = false;
    const finish = (/** @type {any} */ value) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };

    // While an action is still saving, further taps are ignored, so a double
    // tap on "Add account" or similar never runs the action twice.
    let busy = false;
    const buttons = actions.map((a) =>
      h('button', {
        type: 'button',
        class: `btn ${a.variant === 'danger' ? 'btn-danger' : a.variant === 'primary' ? 'btn-primary' : 'btn-secondary'}`,
        onClick: async (/** @type {Event} */ e) => {
          if (busy || settled) return;
          if (onAction) {
            const btn = /** @type {HTMLButtonElement} */ (e.currentTarget);
            busy = true;
            btn.setAttribute('aria-busy', 'true');
            let keep;
            try {
              keep = await onAction(a.value, dialog);
            } finally {
              busy = false;
              btn.removeAttribute('aria-busy');
            }
            if (keep === false) return;
          }
          finish(a.value);
        },
      }, a.label),
    );

    const form = h('form', {
      method: 'dialog',
      class: 'dialog-inner',
      // The app checks the fields itself and shows its own messages.
      novalidate: true,
      onSubmit: (/** @type {Event} */ e) => {
        e.preventDefault();
        const primary = actions.findIndex((a) => a.submit || a.variant === 'primary');
        if (primary >= 0) buttons[primary].click();
      },
    },
      h('h2', { id: titleId, class: 'dialog-title' }, title),
      body ? h('div', { class: 'dialog-body' }, body) : null,
      h('div', { class: 'dialog-actions' }, buttons),
    );
    // Browsers only submit on Enter by themselves when a form has a single
    // text field. Dialogs with several fields (name, sign-in name, PIN) get
    // the same behavior here. preventDefault stops a single-field dialog
    // from submitting twice.
    form.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      const el = /** @type {any} */ (e.target);
      if (e.key !== 'Enter' || e.isComposing || !(el instanceof HTMLInputElement)) return;
      if (['checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(el.type)) return;
      e.preventDefault();
      form.requestSubmit();
    });
    dialog.appendChild(form);
    // While an action is saving, Escape and a tap outside wait for it: closing
    // then would look like Cancel although the save still finishes.
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); if (dismissible && !busy) finish(null); });
    // A tap on the backdrop that only closes an open picker panel must not close the dialog too.
    let pickerOpenAtPress = false;
    // Browsers without popovers keep plain controls and don't know :popover-open.
    if (pickersSupported) dialog.addEventListener('pointerdown', () => { pickerOpenAtPress = !!dialog.querySelector('.picker-pop:popover-open'); }, true);
    dialog.addEventListener('click', (e) => { if (dismissible && !busy && e.target === dialog && !pickerOpenAtPress) finish(null); });
    // Some browsers close a dialog on a repeated Escape even when the cancel
    // event is stopped. Treat that as Cancel, or reopen a dialog that must
    // be answered.
    dialog.addEventListener('close', () => {
      if (settled) return;
      if (dismissible && !busy) finish(null);
      else dialog.showModal();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    const first = /** @type {HTMLElement|null} */ (dialog.querySelector('[autofocus], input:not([type=hidden]), select, textarea, .choice'));
    (first || buttons[buttons.length - 1])?.focus();
  });
}

/**
 * Yes/no confirmation. With requireText, the user must type that word.
 * @param {{title:string, message:string, confirmLabel?:string, cancelLabel?:string, danger?:boolean, requireText?:string}} opts
 */
export async function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, requireText }) {
  const inputId = uid('confirm');
  const errId = uid('err');
  const input = requireText ? h('input', { id: inputId, type: 'text', autocomplete: 'off', 'aria-describedby': errId, class: 'input' }) : null;
  const err = h('p', { id: errId, class: 'field-error', role: 'alert' });
  const body = h('div', null,
    h('p', null, message),
    requireText ? h('div', { class: 'field' },
      h('label', { for: inputId }, `Type ${requireText} to confirm`),
      input,
      err,
    ) : null,
  );
  const result = await openDialog({
    title,
    body,
    actions: [
      { label: cancelLabel, value: false },
      { label: confirmLabel, value: true, variant: danger ? 'danger' : 'primary', submit: true },
    ],
    onAction: (value) => {
      if (value && requireText && input.value.trim().toUpperCase() !== requireText.toUpperCase()) {
        err.textContent = `Type ${requireText} exactly to continue.`;
        input.focus();
        return false;
      }
      return true;
    },
  });
  return result === true;
}

/**
 * Pick one of several options (e.g. "This day only / This and future days").
 * @param {{title:string, message?:string, options:{value:string,label:string,description?:string}[], cancelLabel?:string}} opts
 * @returns {Promise<string|null>}
 */
export async function chooseDialog({ title, message, options, cancelLabel = 'Cancel' }) {
  /** @type {string|null} */
  let chosen = null;
  const list = h('div', { class: 'choice-list' },
    options.map((o) =>
      h('button', { type: 'button', class: 'choice', 'data-value': o.value },
        h('span', { class: 'choice-label' }, o.label),
        o.description ? h('span', { class: 'choice-desc' }, o.description) : null,
      ),
    ),
  );
  // A choice records its value, then closes the dialog via the Cancel button.
  list.addEventListener('click', (e) => {
    const btn = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('.choice'));
    if (!btn) return;
    chosen = btn.dataset.value ?? null;
    /** @type {HTMLButtonElement|null} */ (list.closest('dialog')?.querySelector('.dialog-actions button'))?.click();
  });
  await openDialog({ title, body: h('div', null, message ? h('p', null, message) : null, list), actions: [{ label: cancelLabel, value: null }] });
  return chosen;
}
