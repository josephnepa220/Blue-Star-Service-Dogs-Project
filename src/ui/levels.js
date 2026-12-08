// @ts-check
// "What the levels mean": shown on Progress and on each command's page.
import { h } from '../lib/dom.js';
import { PROGRESS_STATES, RESULTS } from '../lib/validate.js';
import { LEVEL_HELP, RESULT_HELP, SUGGESTION_RULE, levelBadgeClass } from '../lib/levels.js';

/** @param {{open?: boolean}} [opts] */
export function levelsHelp({ open = false } = {}) {
  return h('details', { class: 'card levels-help', open, 'data-levels-help': '' },
    h('summary', null, h('strong', null, 'What the levels mean')),
    h('dl', { class: 'levels-list' },
      PROGRESS_STATES.map((p) => h('div', null,
        h('dt', null, h('span', { class: levelBadgeClass(p.id) }, p.label)),
        h('dd', null, /** @type {Record<string,string>} */ (LEVEL_HELP)[p.id])))),
    h('p', null, h('strong', null, 'Practice results. '), 'When you log practice, "How did it go?" means:'),
    h('ul', { class: 'levels-results' },
      RESULTS.map((r) => h('li', null, h('strong', null, `${r.label}: `), /** @type {Record<string,string>} */ (RESULT_HELP)[r.id]))),
    h('p', { class: 'muted small' }, SUGGESTION_RULE, ' A suggestion never changes the level by itself; a teacher confirms it.'),
  );
}
