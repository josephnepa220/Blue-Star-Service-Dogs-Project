// @ts-check
// The Library's sections. Training commands keep their original addresses
// (#/training) so existing links still work.
import { h } from '../lib/dom.js';
import { icon } from './icons.js';

export const LIBRARY_SECTIONS = [
  { id: 'commands', label: 'Commands', icon: 'training', href: '#/training' },
  { id: 'standard', label: 'Standard Tasks', icon: 'list', href: '#/library/standard-tasks' },
  { id: 'manual', label: 'Handler Manual', icon: 'book', href: '#/library/manual' },
  { id: 'homework', label: 'Weekly Homework', icon: 'clipboard', href: '#/library/homework' },
];

/** @param {string} active one of LIBRARY_SECTIONS ids */
export function librarySubnav(active) {
  return h('nav', { class: 'library-tabs', 'aria-label': 'Library sections' },
    h('ul', null,
      LIBRARY_SECTIONS.map((s) =>
        h('li', null,
          h('a', { href: s.href, 'aria-current': s.id === active ? 'page' : null, 'data-library': s.id },
            icon(s.icon), h('span', null, s.label)),
        ),
      ),
    ),
  );
}
