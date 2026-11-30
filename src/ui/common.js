// @ts-check
// Small shared pieces used by several screens.
import { h } from '../lib/dom.js';
import { icon } from './icons.js';
import { PROGRESS_SUMMARY_ORDER, progressLabel } from '../lib/validate.js';

/** @param {string} href @param {string} label */
export function backLink(href, label) {
  return h('a', { class: 'back-link', href }, icon('back'), h('span', null, label));
}

/**
 * @param {{title:string, eyebrow?:string|null, actions?:any}} opts
 */
export function pageHeader({ title, eyebrow, actions }) {
  return h('div', { class: 'page-header' },
    h('div', null,
      eyebrow ? h('p', { class: 'eyebrow' }, eyebrow) : null,
      h('h1', null, title),
    ),
    actions ? h('div', { class: 'button-row' }, actions) : null,
  );
}

/** @param {string} message @param {any} [action] */
export function emptyState(message, action) {
  return h('div', { class: 'empty' }, h('p', null, message), action || null);
}

/**
 * Accessible progress bar.
 * @param {number} value @param {number} max @param {string} label
 */
export function progressBar(value, max, label) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return h('div', {
    class: 'progress-bar', role: 'progressbar', 'aria-label': label,
    'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value,
    'aria-valuetext': `${value} of ${max}`,
  }, h('span', { style: { width: `${pct}%` } }));
}

/** Object URL for a stored image or video, released when the screen closes. @param {Blob} blob @param {(fn:()=>void)=>void} onCleanup */
export function objectUrl(blob, onCleanup) {
  const url = URL.createObjectURL(blob);
  onCleanup(() => URL.revokeObjectURL(url));
  return url;
}

/** Go back if there is somewhere to go, otherwise to a fallback route. @param {(p:string, o?:any)=>void} navigate @param {string} fallback */
export function goBack(navigate, fallback) {
  if (history.length > 1) history.back();
  else navigate(fallback, { replace: true });
}

/** "Not found" content for a record that was deleted. @param {string} title @param {string} message @param {string} href @param {string} label */
export function missing(title, message, href, label) {
  return h('section', { class: 'page', dataset: { title } },
    h('h1', null, title),
    h('p', null, message),
    h('a', { class: 'btn btn-primary', href }, label),
  );
}

/** @param {string} [message] */
export function sampleBanner(message) {
  return h('div', { class: 'banner', role: 'note' },
    icon('alert'),
    h('p', null, message || "Sample content. Replace it with your trainer's video and instructions, then mark it as verified."),
  );
}

/**
 * A person's round picture: their profile photo, or an icon for their role.
 * @param {any} person @param {{size?: number}} [opts]
 */
export function avatar(person, { size = 40 } = {}) {
  const style = { width: `${size}px`, height: `${size}px` };
  if (person && typeof person.photo === 'string' && person.photo.startsWith('data:image/')) {
    return h('span', { class: 'person-avatar has-photo', style, 'aria-hidden': 'true' },
      h('img', { src: person.photo, alt: '', width: size, height: size }));
  }
  const initials = String(person?.name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return h('span', { class: 'person-avatar', style: { ...style, fontSize: `${Math.max(12, Math.round(size * 0.38))}px` }, 'aria-hidden': 'true' },
    initials ? h('span', { class: 'initials' }, initials) : icon(person && person.role === 'teacher' ? 'starFilled' : 'user'));
}

/**
 * Shrinks a chosen photo to a small square JPEG (as a data: URL) so it fits in
 * the account record and in backups.
 * @param {File|Blob} file @param {number} [max] longest side in pixels
 * @returns {Promise<string>}
 */
export async function photoToDataUrl(file, max = 256) {
  if (!file || !/^image\//.test(file.type || '')) throw Object.assign(new Error('Choose a photo (JPEG or PNG).'), { errors: { photo: 'Choose a photo (JPEG or PNG).' } });
  if (file.size > 15 * 1024 * 1024) throw Object.assign(new Error('Choose a photo smaller than 15 MB.'), { errors: { photo: 'Choose a photo smaller than 15 MB.' } });
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(Object.assign(new Error('That photo could not be opened. Try a JPEG or PNG.'), { errors: { photo: 'That photo could not be opened. Try a JPEG or PNG.' } }));
      i.src = url;
    });
    // Crop to the middle square, then scale down.
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const out = Math.min(max, side);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Commands counted by progress level, strongest first. Each count opens the
 * Library filtered to that level. "Needs improvement" stands out when used.
 * @param {Record<string, number>} counts from countProgress()
 */
export function progressStats(counts) {
  return h('div', { class: 'stat-row progress-stats' },
    PROGRESS_SUMMARY_ORDER.map((id) => {
      const n = counts[id] || 0;
      return h('a', {
        class: ['stat', 'stat-link', id === 'needs_improvement' && n > 0 ? 'stat-attention' : null],
        href: `#/training?show=${id}`,
        'data-progress-count': id,
        'aria-label': `${n} ${n === 1 ? 'command' : 'commands'} ${progressLabel(id).toLowerCase()}. Show them in the Library.`,
      }, h('span', { class: 'stat-value' }, String(n)), h('span', { class: 'stat-label' }, progressLabel(id)));
    }));
}
