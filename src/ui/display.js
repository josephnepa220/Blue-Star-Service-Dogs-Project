// @ts-check
// Applies display preferences (text size, theme) to the page.

/** Text-size slider presets: where each named size sits on the 0 to 100 slider. */
export const TEXT_SCALE_PRESETS = { xsmall: 17, small: 33, normal: 50, large: 67, xlarge: 84 };

/**
 * Root font size, in percent, for a slider position. 0 is 12px, 50 is Normal
 * (18px), 100 is 26px.
 * @param {number} v
 */
export function textScalePercent(v) {
  const n = Math.min(100, Math.max(0, Math.round(v)));
  return n <= 50 ? 75 + n * 0.75 : 112.5 + (n - 50);
}

/** The named size closest to a slider position. @param {number} v */
export function nearestTextSize(v) {
  let best = 'normal';
  for (const [k, p] of Object.entries(TEXT_SCALE_PRESETS)) {
    if (Math.abs(p - v) < Math.abs(/** @type {any} */ (TEXT_SCALE_PRESETS)[best] - v)) best = k;
  }
  return best;
}

/**
 * The slider position in effect, or null when a named size applies. A slider
 * value counts only while it agrees with the stored named size (the slider
 * always saves both). A value left over from elsewhere, such as a backup or a
 * size picked on a version without the slider, is ignored.
 * @param {{textSize?:string, textScale?:any}|null|undefined} settings
 * @returns {number|null}
 */
export function activeTextScale(settings) {
  const scale = settings ? settings.textScale : null;
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return null;
  const v = Math.min(100, Math.max(0, Math.round(scale)));
  return nearestTextSize(v) === (settings.textSize || 'normal') ? v : null;
}

/** @param {{textSize:string, theme:string, textScale?:number|null}} settings */
export function applyDisplaySettings(settings) {
  const root = document.documentElement;
  const scale = activeTextScale(settings);
  if (scale !== null) {
    const pct = textScalePercent(scale);
    root.style.fontSize = `${pct}%`;
    // Below 16px, keep form fields at 16px so phones do not zoom in on them.
    root.dataset.textSize = pct < 100 ? 'xsmall' : nearestTextSize(scale);
  } else {
    root.style.removeProperty('font-size');
    root.dataset.textSize = settings.textSize || 'normal';
  }
  root.dataset.theme = settings.theme || 'system';
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#12161c' : '#1b5cb8');
}
