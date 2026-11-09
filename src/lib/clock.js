// @ts-check
// Single source of "now" so tests can pin the clock.

/** @type {Date|null} */
let fixed = null;

export function now() {
  return fixed ? new Date(fixed.getTime()) : new Date();
}

/** @param {Date|string|null} date Pass null to return to the real clock. */
export function setNow(date) {
  fixed = date ? new Date(date) : null;
}
