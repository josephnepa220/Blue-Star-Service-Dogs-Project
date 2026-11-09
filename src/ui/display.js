// @ts-check
// Applies display preferences (text size, theme) to the page.

/** @param {{textSize:string, theme:string}} settings */
export function applyDisplaySettings(settings) {
  const root = document.documentElement;
  root.dataset.textSize = settings.textSize || 'normal';
  root.dataset.theme = settings.theme || 'system';
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#12161c' : '#0f6b5c');
}
