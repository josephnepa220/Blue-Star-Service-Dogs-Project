// @ts-check
// Library, Commands section: search, favorites, progress filter, and
// category chips. The other Library sections have their own screens.
import { h, clear, debounce } from '../../lib/dom.js';
import { relativeDay, today } from '../../lib/dates.js';
import { PROGRESS_STATES, progressLabel, progressBadgeClass } from '../../lib/validate.js';
import { formatBytes } from '../../lib/video.js';
import { icon } from '../icons.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, sampleBanner } from '../common.js';
import { librarySubnav } from '../library.js';

const SHOW = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  ...PROGRESS_STATES,
];

/** Short badge text for where a command's video comes from. @param {any} v */
function videoBadge(v) {
  if (!v || v.type === 'none') return 'No video yet';
  if (v.type === 'file') return `Video on this device · ${formatBytes(v.sizeBytes)}`;
  if (v.type === 'embed') return v.provider === 'youtube' ? 'YouTube video' : 'Vimeo video';
  return 'Video link';
}

/** @param {any} ctx */
export async function trainingView(ctx) {
  const { app, query, setQuery } = ctx;
  const { repo, dog, settings } = app;
  const teacher = app.user.role === 'teacher';
  const [categories, allCommands, progress, lastPracticed] = await Promise.all([
    repo.listCategories(), repo.listCommands(), repo.progressMap(dog.id), repo.lastPracticedMap(dog.id),
  ]);
  const commands = allCommands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample);
  const catName = new Map(categories.map((/** @type {any} */ c) => [c.id, c.name]));
  const hasSample = commands.some((/** @type {any} */ c) => c.isSample);

  const state = {
    q: query.q || '',
    cat: catName.has(query.cat) ? query.cat : 'all',
    show: SHOW.some((s) => s.id === query.show) ? query.show : 'all',
  };

  /** @param {any} c */
  const prog = (c) => progress.get(c.id) || { state: 'not_started', isFavorite: false };

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return commands.filter((/** @type {any} */ c) => {
      if (state.cat !== 'all' && c.categoryId !== state.cat) return false;
      const p = prog(c);
      if (state.show === 'favorites' && !p.isFavorite) return false;
      if (state.show !== 'all' && state.show !== 'favorites' && p.state !== state.show) return false;
      if (!q) return true;
      const hay = [c.name, c.summary, catName.get(c.categoryId) || '', ...(c.steps || [])].join(' ').toLowerCase();
      return q.split(/\s+/).every((word) => hay.includes(word));
    });
  }

  const results = h('div', { class: 'results' });
  const countLine = h('p', { class: 'muted', 'aria-live': 'polite', role: 'status' });

  /** @param {any} c */
  function card(c) {
    const p = prog(c);
    const last = lastPracticed.get(c.id);
    const fav = h('button', {
      type: 'button',
      class: 'fav-toggle',
      'data-fav': c.id,
      'aria-pressed': p.isFavorite ? 'true' : 'false',
      'aria-label': p.isFavorite ? `Remove ${c.name} from favorites` : `Add ${c.name} to favorites`,
      title: p.isFavorite ? 'Remove from favorites' : 'Add to favorites',
      onClick: async () => {
        try {
          const next = await repo.updateProgress(dog.id, c.id, { isFavorite: !p.isFavorite });
          progress.set(c.id, next);
          toast(next.isFavorite ? `${c.name} added to favorites` : `${c.name} removed from favorites`, { type: 'info' });
          renderResults();
          /** @type {HTMLElement|null} */ (results.querySelector(`[data-fav="${c.id}"]`))?.focus();
        } catch (err) { toastError(err); }
      },
    }, icon(p.isFavorite ? 'starFilled' : 'star'));
    return h('article', { class: 'command-card', 'data-command': c.id },
      fav,
      h('h3', null, h('a', { href: `#/training/${encodeURIComponent(c.id)}` }, c.name)),
      h('p', null, c.summary),
      h('p', { class: 'small' }, last ? `Last practiced: ${relativeDay(last, today())}` : 'Not practiced yet'),
      h('div', { class: 'badges' },
        h('span', { class: progressBadgeClass(p.state), 'data-progress': p.state }, progressLabel(p.state)),
        c.isSample ? h('span', { class: 'badge badge-warn' }, 'Sample') : null,
        !c.isSample && c.manualPages ? h('span', { class: 'badge badge-info', 'data-manual': c.manualPages }, 'Handler Manual') : null,
        h('span', { class: !c.video || c.video.type === 'none' ? 'badge' : 'badge badge-accent', 'data-video-badge': c.video?.type || 'none' }, videoBadge(c.video)),
      ),
    );
  }

  function renderResults() {
    clear(results);
    const list = filtered();
    countLine.textContent = list.length === 1 ? 'Showing 1 command' : `Showing ${list.length} commands`;
    if (!commands.length) {
      results.appendChild(h('div', { class: 'empty' },
        h('p', null, 'There are no commands yet. Add your first command, or turn on sample commands in Settings.'),
        teacher ? h('a', { class: 'btn btn-primary', href: '#/training/new' }, icon('plus'), 'Add a command') : null));
      return;
    }
    if (!list.length) {
      results.appendChild(h('div', { class: 'empty' },
        h('p', null, state.q ? `No commands match "${state.q}". Try a different word, or add a new command.` : 'No commands match these filters.'),
        h('div', { class: 'button-row', style: { justifyContent: 'center' } },
          h('button', { type: 'button', class: 'btn btn-secondary', onClick: resetFilters }, 'Clear search and filters'),
          teacher ? h('a', { class: 'btn btn-primary', href: '#/training/new' }, icon('plus'), 'Add a command') : null)));
      return;
    }
    if (state.cat === 'all' && !state.q) {
      for (const cat of categories) {
        const items = list.filter((/** @type {any} */ c) => c.categoryId === cat.id);
        if (!items.length) continue;
        results.appendChild(h('section', { class: 'cat-section', 'aria-label': cat.name },
          h('h2', { class: 'section-title' }, cat.name),
          h('div', { class: 'card-grid' }, items.map(card))));
      }
      const orphans = list.filter((/** @type {any} */ c) => !catName.has(c.categoryId));
      if (orphans.length) results.appendChild(h('div', { class: 'card-grid' }, orphans.map(card)));
    } else {
      results.appendChild(h('div', { class: 'card-grid' }, list.map(card)));
    }
  }

  const search = h('input', {
    type: 'search', class: 'input', value: state.q, placeholder: 'Search commands', 'aria-label': 'Search commands', autocomplete: 'off',
  });
  const onSearch = debounce(() => {
    state.q = search.value;
    setQuery({ q: state.q || null });
    renderResults();
  }, 150);
  search.addEventListener('input', onSearch);

  /** @param {'show'|'cat'} key @param {{id:string,label:string}[]} options @param {string} label */
  function chipBar(key, options, label) {
    const bar = h('div', { class: 'filter-chips', role: 'group', 'aria-label': label },
      options.map((o) => h('button', {
        type: 'button',
        class: 'filter-chip',
        'data-value': o.id,
        'aria-pressed': state[key] === o.id ? 'true' : 'false',
        onClick: () => {
          state[key] = o.id;
          setQuery({ [key]: o.id === 'all' ? null : o.id });
          for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', b.getAttribute('data-value') === o.id ? 'true' : 'false');
          renderResults();
        },
      }, o.label)));
    return bar;
  }

  // Each level shows how many commands are at it, so the list reads as a summary.
  const levelCount = (/** @type {string} */ id) => commands.filter((/** @type {any} */ c) => (id === 'favorites' ? prog(c).isFavorite : id === 'all' ? true : prog(c).state === id)).length;
  const showBar = chipBar('show', SHOW.map((o) => ({ ...o, label: `${o.label} (${levelCount(o.id)})` })), 'Show');
  const catBar = chipBar('cat', [{ id: 'all', label: 'All categories' }, ...categories.map((/** @type {any} */ c) => ({ id: c.id, label: c.name }))], 'Category');

  function resetFilters() {
    state.q = '';
    state.cat = 'all';
    state.show = 'all';
    search.value = '';
    setQuery({ q: null, cat: null, show: null });
    for (const bar of [showBar, catBar]) {
      for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', b.getAttribute('data-value') === 'all' ? 'true' : 'false');
    }
    renderResults();
    search.focus();
  }

  renderResults();

  return h('section', { class: 'page', dataset: { title: 'Library' } },
    pageHeader({
      title: 'Training commands',
      eyebrow: 'Library',
      actions: teacher ? h('a', { class: 'btn btn-primary', href: '#/training/new' }, icon('plus'), 'Add command') : null,
    }),
    librarySubnav('commands'),
    hasSample && teacher ? sampleBanner('Commands marked "Sample" contain general example guidance and no videos. Have your trainer review them, then edit each one to add their video and instructions.') : null,
    h('div', { class: 'search-box' }, icon('search'), search),
    h('p', { class: 'field-label', id: 'show-label' }, 'Show'),
    showBar,
    h('p', { class: 'field-label' }, 'Category'),
    catBar,
    countLine,
    results,
  );
}
