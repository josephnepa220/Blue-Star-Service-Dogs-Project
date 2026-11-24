// @ts-check
// Library, Handler Manual section: the program's handler manual, split into
// sections with a contents list and search. Teachers load it from a manual
// file and can add or edit sections. Text is always shown as plain text.
import { h, debounce } from '../../lib/dom.js';
import { icon } from '../icons.js';
import { field, textInput, textArea, showErrors } from '../forms.js';
import { confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, emptyState, backLink, missing } from '../common.js';
import { librarySubnav } from '../library.js';
import { readJsonFile } from '../importFlow.js';

/**
 * Turns section text into headings, paragraphs, and bullet lists.
 * "## " starts a sub-heading, "• " or "- " starts a bullet, a blank line
 * separates paragraphs. Nothing is ever read as HTML.
 * @param {string} body
 */
export function renderManualText(body) {
  const out = [];
  /** @type {any[]} */
  let list = [];
  const flush = () => {
    if (list.length) out.push(h('ul', { class: 'manual-list' }, list));
    list = [];
  };
  for (const block of String(body || '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) continue;
      const bullet = /^(\s*)[•\-]\s+(.*)$/.exec(line);
      if (bullet) {
        list.push(h('li', { class: bullet[1].length >= 2 ? 'nested' : null }, bullet[2]));
        continue;
      }
      flush();
      if (line.startsWith('## ')) out.push(h('h3', { class: 'manual-subhead' }, line.slice(3)));
      else out.push(h('p', null, line));
    }
    flush();
  }
  return out;
}

/** Where a search term appears, with a little text around it. @param {string} body @param {string} q */
function snippet(body, q) {
  const i = body.toLowerCase().indexOf(q);
  if (i < 0) return '';
  const start = Math.max(0, i - 60);
  return `${start > 0 ? '…' : ''}${body.slice(start, i + q.length + 80).replace(/\s+/g, ' ').trim()}…`;
}

/** @param {any} ctx */
/** The manual's disclaimer, shown as plain text. @param {any} settings */
function noticeLine(settings) {
  const notice = settings && typeof settings.manualNotice === 'string' ? settings.manualNotice : '';
  return notice ? h('p', { class: 'muted small manual-notice' }, notice) : null;
}

export async function manualView(ctx) {
  const { app, query, setQuery } = ctx;
  const teacher = app.user.role === 'teacher';
  const [sections, settings] = await Promise.all([app.repo.listManualSections(), app.repo.getSettings()]);

  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'manual-file' });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!f) return;
    try {
      const res = await app.repo.importManualPack(await readJsonFile(f));
      toast(`Handler manual loaded: ${res.added} new section${res.added === 1 ? '' : 's'}${res.skipped ? `, ${res.skipped} already here` : ''}.`);
      ctx.refresh();
    } catch (err) { toastError(err); }
  });
  const importButton = teacher
    ? [fileInput, h('label', { class: 'btn btn-secondary file-label', for: 'manual-file' }, icon('upload'), h('span', null, 'Load manual file'))]
    : null;

  if (!sections.length) {
    return h('section', { class: 'page', dataset: { title: 'Handler Manual' } },
      pageHeader({ title: 'Handler Manual', eyebrow: 'Library', actions: teacher ? h('a', { class: 'btn btn-primary', href: '#/library/manual/new' }, icon('plus'), 'Add a section') : null }),
      librarySubnav('manual'),
      emptyState(
        teacher
          ? 'The handler manual is not loaded on this device yet. Load the manual file you were given, or add sections by hand.'
          : 'Your teacher has not added the handler manual to this device yet.',
        importButton ? h('div', { class: 'button-row' }, importButton) : null,
      ),
    );
  }

  const search = h('input', { type: 'search', class: 'input', placeholder: 'Search the manual', 'aria-label': 'Search the handler manual', value: query.q || '' });
  const results = h('div');
  function draw() {
    const q = search.value.trim().toLowerCase();
    const shown = q
      ? sections.filter((/** @type {any} */ s) => s.title.toLowerCase().includes(q) || s.body.toLowerCase().includes(q))
      : sections;
    results.replaceChildren(
      h('p', { class: 'sr-only', 'aria-live': 'polite' }, q ? `${shown.length} section${shown.length === 1 ? '' : 's'} match.` : ''),
      shown.length
        ? h('ol', { class: 'manual-toc' }, shown.map((/** @type {any} */ s) =>
            h('li', { 'data-section': s.id },
              h('a', { href: `#/library/manual/${encodeURIComponent(s.id)}${q ? `?q=${encodeURIComponent(q)}` : ''}` },
                h('span', { class: 'toc-title' }, s.title),
                q ? h('span', { class: 'muted small toc-snippet' }, snippet(s.body, q) || 'Title matches') : null,
              ),
            )))
        : emptyState('Nothing in the manual matches that search.'),
    );
  }
  search.addEventListener('input', debounce(() => { setQuery({ q: search.value.trim() || null }); draw(); }, 150));
  draw();

  return h('section', { class: 'page', dataset: { title: 'Handler Manual' } },
    pageHeader({
      title: 'Handler Manual',
      eyebrow: 'Library',
      actions: teacher ? [h('a', { class: 'btn btn-primary', href: '#/library/manual/new' }, icon('plus'), 'Add a section'), importButton] : null,
    }),
    librarySubnav('manual'),
    h('div', { class: 'search-box' }, icon('search'), search),
    h('section', { class: 'card', 'aria-labelledby': 'toc-h' },
      h('h2', { id: 'toc-h' }, `Contents (${sections.length} sections)`),
      results,
    ),
    noticeLine(settings),
  );
}

/** @param {any} ctx */
export async function manualSectionView(ctx) {
  const { app, params, query } = ctx;
  const teacher = app.user.role === 'teacher';
  const [sections, settings] = await Promise.all([app.repo.listManualSections(), app.repo.getSettings()]);
  const i = sections.findIndex((/** @type {any} */ s) => s.id === params.id);
  if (i < 0) return missing('Section not found', 'This part of the manual no longer exists.', '#/library/manual', 'Back to the Handler Manual');
  const s = sections[i];
  const prev = sections[i - 1];
  const next = sections[i + 1];
  const pager = h('nav', { class: 'manual-pager', 'aria-label': 'Manual pages' },
    prev ? h('a', { class: 'btn btn-secondary', href: `#/library/manual/${encodeURIComponent(prev.id)}`, rel: 'prev' }, icon('back'), h('span', null, prev.title)) : h('span'),
    next ? h('a', { class: 'btn btn-secondary', href: `#/library/manual/${encodeURIComponent(next.id)}`, rel: 'next' }, h('span', null, next.title), icon('next')) : h('span'),
  );

  /** Moves this section and keeps focus on the button (or the other one at either end). @param {-1|1} dir */
  async function move(dir) {
    try {
      await app.repo.moveManualSection(s.id, dir);
      const [a, b] = dir < 0 ? ['earlier', 'later'] : ['later', 'earlier'];
      ctx.refresh({ focusSelector: `[data-move="${a}"] || [data-move="${b}"]` });
    } catch (err) { toastError(err); }
  }

  return h('section', { class: 'page', dataset: { title: s.title } },
    backLink(`#/library/manual${query.q ? `?q=${encodeURIComponent(query.q)}` : ''}`, 'Handler Manual'),
    h('div', { class: 'page-header' },
      h('div', null, h('p', { class: 'eyebrow' }, `Handler Manual · ${i + 1} of ${sections.length}`), h('h1', null, s.title)),
      teacher ? h('div', { class: 'button-row' }, h('a', { class: 'btn btn-secondary', href: `#/library/manual/${encodeURIComponent(s.id)}/edit` }, icon('edit'), 'Edit')) : null,
    ),
    h('article', { class: 'card manual-text' }, renderManualText(s.body)),
    teacher ? h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-move': 'earlier', disabled: i === 0, onClick: () => move(-1) }, icon('up'), 'Move earlier'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-move': 'later', disabled: i === sections.length - 1, onClick: () => move(1) }, icon('down'), 'Move later'),
    ) : null,
    pager,
    noticeLine(settings),
  );
}

/** Add or edit a manual section (teachers). @param {any} ctx */
export async function manualSectionFormView(ctx) {
  const { app, params, navigate } = ctx;
  const isNew = !params.id;
  const existing = isNew ? null : await app.repo.getManualSection(params.id);
  if (!isNew && !existing) return missing('Section not found', 'This part of the manual no longer exists.', '#/library/manual', 'Back to the Handler Manual');

  const title = textInput({ value: existing?.title || '', maxlength: 120 });
  const body = textArea({ value: existing?.body || '', rows: 18, maxlength: 60000 });
  const save = h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add section' : 'Save changes');
  let saving = false;
  const form = h('form', {
    class: 'card form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      if (saving) return;
      saving = true; save.disabled = true;
      try {
        const rec = await app.repo.saveManualSection({ id: existing?.id, title: title.value, body: body.value });
        toast(isNew ? 'Section added' : 'Changes saved');
        navigate(`/library/manual/${encodeURIComponent(rec.id)}`, { replace: true });
      } catch (err) {
        saving = false; save.disabled = false;
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    field({ name: 'title', label: 'Section title', control: title }),
    field({ name: 'body', label: 'Text', control: body, hint: 'Leave a blank line between paragraphs. Start a line with "## " for a sub-heading or "• " for a bullet.' }),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    h('div', { class: 'button-row' }, save, h('a', { class: 'btn btn-secondary', href: existing ? `#/library/manual/${encodeURIComponent(existing.id)}` : '#/library/manual' }, 'Cancel')),
  );
  const del = existing
    ? h('section', { class: 'card danger-zone' },
        h('h2', null, 'Delete this section'),
        h('button', {
          type: 'button', class: 'btn btn-danger',
          onClick: async () => {
            const ok = await confirmDialog({ title: `Delete "${existing.title}"?`, message: 'It is removed from the manual on this device. Loading the manual file again brings back the original.', confirmLabel: 'Delete section', danger: true });
            if (!ok) return;
            try { await app.repo.deleteManualSection(existing.id); toast('Section deleted'); navigate('/library/manual', { replace: true }); } catch (err) { toastError(err); }
          },
        }, icon('trash'), 'Delete section'),
      )
    : null;
  const heading = isNew ? 'Add a manual section' : 'Edit manual section';
  return h('section', { class: 'page', dataset: { title: heading } },
    backLink(existing ? `#/library/manual/${encodeURIComponent(existing.id)}` : '#/library/manual', 'Back'),
    h('h1', null, heading),
    h('div', { class: 'stack' }, form, del),
  );
}
