// @ts-check
// Static inline icons. Always shown next to a text label.
import { svg } from '../lib/dom.js';

const base = (paths) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon">${paths}</svg>`;

/** @type {Record<string,string>} */
const ICONS = {
  home: base('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
  calendar: base('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>'),
  care: base('<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>'),
  training: base('<rect x="2" y="5" width="15" height="14" rx="2"/><path d="M17 10l5-3v10l-5-3"/>'),
  progress: base('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  settings: base('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  check: base('<path d="M5 12l5 5L20 7"/>'),
  plus: base('<path d="M12 5v14M5 12h14"/>'),
  back: base('<path d="M15 18l-6-6 6-6"/>'),
  next: base('<path d="M9 18l6-6-6-6"/>'),
  star: base('<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>'),
  starFilled: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" class="icon"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>',
  search: base('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  play: base('<path d="M6 4l14 8-14 8z"/>'),
  alert: base('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'),
  video: base('<rect x="2" y="5" width="15" height="14" rx="2"/><path d="M17 10l5-3v10l-5-3"/>'),
  paw: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" class="icon"><ellipse cx="6" cy="9" rx="2.2" ry="2.8"/><ellipse cx="10" cy="5.5" rx="2.2" ry="2.8"/><ellipse cx="14" cy="5.5" rx="2.2" ry="2.8"/><ellipse cx="18" cy="9" rx="2.2" ry="2.8"/><path d="M12 11c-3.3 0-6 3.6-6 6.2 0 1.8 1.4 2.8 3 2.8 1.2 0 2-.6 3-.6s1.8.6 3 .6c1.6 0 3-1 3-2.8 0-2.6-2.7-6.2-6-6.2z"/></svg>',
  trash: base('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
  edit: base('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  clock: base('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'),
  skip: base('<path d="M5 4l10 8-10 8z"/><path d="M19 5v14"/>'),
  download: base('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
  upload: base('<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>'),
  close: base('<path d="M18 6L6 18M6 6l12 12"/>'),
  user: base('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  users: base('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>'),
  logout: base('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>'),
  lock: base('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
  book: base('<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>'),
  list: base('<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>'),
  // Blue Star's faceted navy star (the app icon), for the brand name.
  brand: '<svg viewBox="0 0 24 24" width="24" height="24" class="icon brand-mark" aria-hidden="true"><path class="brand-edge" d="M12.00 2.05 L14.59 9.49 L22.46 9.65 L16.18 14.41 L18.47 21.95 L12.00 17.45 L5.53 21.95 L7.82 14.41 L1.54 9.65 L9.41 9.49Z" fill="#08102e" stroke="#08102e" stroke-width="1" stroke-linejoin="round"/><path d="M12.00 13.05 L9.41 9.49 L12.00 2.05Z" fill="#1f3166"/><path d="M12.00 13.05 L12.00 2.05 L14.59 9.49Z" fill="#0b1640"/><path d="M12.00 13.05 L14.59 9.49 L22.46 9.65Z" fill="#1f3166"/><path d="M12.00 13.05 L22.46 9.65 L16.18 14.41Z" fill="#0b1640"/><path d="M12.00 13.05 L16.18 14.41 L18.47 21.95Z" fill="#1f3166"/><path d="M12.00 13.05 L18.47 21.95 L12.00 17.45Z" fill="#0b1640"/><path d="M12.00 13.05 L12.00 17.45 L5.53 21.95Z" fill="#1f3166"/><path d="M12.00 13.05 L5.53 21.95 L7.82 14.41Z" fill="#0b1640"/><path d="M12.00 13.05 L7.82 14.41 L1.54 9.65Z" fill="#1f3166"/><path d="M12.00 13.05 L1.54 9.65 L9.41 9.49Z" fill="#0b1640"/></svg>',
  clipboard: base('<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2"/><path d="M9 12l2 2 4-4"/>'),
  message: base('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  up: base('<path d="M18 15l-6-6-6 6"/>'),
  down: base('<path d="M6 9l6 6 6-6"/>'),
  print: base('<path d="M6 9V2h12v7"/><rect x="2" y="9" width="20" height="8" rx="2"/><path d="M6 14h12v8H6z"/>'),
};

/** @param {keyof typeof ICONS | string} name */
export function icon(name) {
  return svg(ICONS[name] || ICONS.starFilled);
}
