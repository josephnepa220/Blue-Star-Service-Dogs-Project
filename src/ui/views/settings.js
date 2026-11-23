// @ts-check
// Settings: dogs, display, training content, backup, and data deletion.
import { h } from '../../lib/dom.js';
import { today, nowIso, isoToLocalDate, relativeDay } from '../../lib/dates.js';
import { formatBytes } from '../../lib/video.js';
import { icon } from '../icons.js';
import { chipGroup, field } from '../forms.js';
import { roleLabel } from '../../lib/validate.js';
import { confirmDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader } from '../common.js';
import { buildExport, backupFileName } from '../../data/backup.js';
import { restoreBackupFile, readJsonFile } from '../importFlow.js';
import { applyContentPack, fetchSeedPack } from '../../data/seed.js';

/** Saves a Blob as a file download. @param {Blob} blob @param {string} name */
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, style: { display: 'none' } });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** @param {any} ctx */
export async function settingsView(ctx) {
  const { app, navigate } = ctx;
  const { repo, settings } = app;
  const allDogs = await repo.listDogs({ includeArchived: true });
  const active = allDogs.filter((/** @type {any} */ d) => !d.archivedAt);
  const archived = allDogs.filter((/** @type {any} */ d) => d.archivedAt);

  /** @param {any} patch @param {string} message */
  async function save(patch, message) {
    try {
      await repo.updateSettings(patch);
      await app.reload();
      toast(message, { type: 'info' });
    } catch (err) { toastError(err); }
  }

  // --- Dogs
  const dogsCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'dogs-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'dogs-h' }, 'Dogs'),
      h('a', { class: 'btn btn-secondary btn-small', href: '#/dog/new' }, icon('plus'), 'Add a dog'),
    ),
    h('ul', { class: 'dog-list' }, active.map((/** @type {any} */ d) =>
      h('li', null,
        h('span', null, h('strong', null, d.name), ' ',
          d.id === app.dog?.id && active.length > 1 ? h('span', { class: 'badge badge-accent' }, 'Showing') : null, ' ',
          d.isSample ? h('span', { class: 'badge badge-warn' }, 'Sample') : null),
        h('span', { class: 'button-row' },
          d.id !== app.dog?.id
            ? h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => save({ activeDogId: d.id }, `Now showing ${d.name}`).then(() => ctx.refresh()) }, `Show ${d.name}`)
            : null,
          h('a', { class: 'btn btn-secondary btn-small', href: `#/dog/${encodeURIComponent(d.id)}` }, icon('edit'), 'Edit'),
        ),
      ))),
    archived.length
      ? h('details', { style: { marginTop: '12px' } },
          h('summary', { class: 'btn btn-ghost btn-small' }, `Archived dogs (${archived.length})`),
          h('ul', { class: 'dog-list' }, archived.map((/** @type {any} */ d) =>
            h('li', null,
              h('strong', null, d.name),
              h('span', { class: 'button-row' },
                h('button', {
                  type: 'button', class: 'btn btn-secondary btn-small',
                  onClick: async () => {
                    try { await repo.archiveDog(d.id, false); await app.reload(); toast(`${d.name} restored`); ctx.refresh(); } catch (err) { toastError(err); }
                  },
                }, 'Restore'),
                h('button', {
                  type: 'button', class: 'btn btn-danger btn-small',
                  onClick: async () => {
                    const ok = await confirmDialog({
                      title: `Delete ${d.name} permanently?`,
                      message: `This deletes ${d.name}'s profile, care tasks, history, training progress, and practice log. This cannot be undone.`,
                      confirmLabel: 'Delete permanently', danger: true, requireText: 'DELETE',
                    });
                    if (!ok) return;
                    try { await repo.deleteDogPermanently(d.id); await app.reload(); toast(`${d.name} deleted`); ctx.refresh(); } catch (err) { toastError(err); }
                  },
                }, 'Delete permanently'),
              ),
            ))),
        )
      : null,
  );

  // --- Training program: handlers and trainers
  const people = await repo.listPeople({ includeArchived: true });
  const activePeople = people.filter((/** @type {any} */ p) => !p.archivedAt);
  const archivedPeople = people.filter((/** @type {any} */ p) => p.archivedAt);
  const recorder = h('select', {
    class: 'input', id: 'active-person',
    value: activePeople.some((/** @type {any} */ p) => p.id === settings.activePersonId) ? settings.activePersonId : '',
    onChange: (/** @type {Event} */ e) => {
      const v = /** @type {HTMLSelectElement} */ (e.target).value;
      save({ activePersonId: v || null }, v ? `Entries are now recorded for ${activePeople.find((/** @type {any} */ p) => p.id === v)?.name}` : "Entries are recorded for the dog's handler");
    },
  },
    h('option', { value: '' }, "The dog's assigned handler"),
    activePeople.map((/** @type {any} */ p) => h('option', { value: p.id }, `${p.name} (${roleLabel(p.role)})`)),
  );
  const programCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'program-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'program-h' }, 'Handlers and trainers'),
      h('a', { class: 'btn btn-secondary btn-small', href: '#/person/new' }, icon('plus'), 'Add a person'),
    ),
    h('p', { class: 'muted small' }, 'For training programs: add each handler and trainer, then assign them to a dog with Edit. Practice and checklist entries record who did them.'),
    activePeople.length
      ? h('ul', { class: 'dog-list' }, activePeople.map((/** @type {any} */ p) =>
          h('li', null,
            h('span', null, h('strong', null, p.name), ' ', h('span', { class: p.role === 'trainer' ? 'badge badge-info' : 'badge' }, roleLabel(p.role))),
            h('a', { class: 'btn btn-secondary btn-small', href: `#/person/${encodeURIComponent(p.id)}`, 'aria-label': `Edit ${p.name}` }, icon('edit'), 'Edit'),
          )))
      : h('p', { class: 'muted' }, 'No handlers or trainers yet.'),
    activePeople.length ? field({ name: 'activePerson', label: 'Record new entries for', control: recorder, hint: 'Choose who is using this device right now.' }) : null,
    archivedPeople.length
      ? h('details', { style: { marginTop: '12px' } },
          h('summary', { class: 'btn btn-ghost btn-small' }, `Removed people (${archivedPeople.length})`),
          h('ul', { class: 'dog-list' }, archivedPeople.map((/** @type {any} */ p) =>
            h('li', null,
              h('strong', null, p.name),
              h('button', {
                type: 'button', class: 'btn btn-secondary btn-small', 'aria-label': `Restore ${p.name}`,
                onClick: async () => {
                  try { await repo.archivePerson(p.id, false); toast(`${p.name} restored`); ctx.refresh(); } catch (err) { toastError(err); }
                },
              }, 'Restore'),
            ))),
        )
      : null,
  );

  // --- Display
  const displayCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'display-h' },
    h('h2', { id: 'display-h' }, 'Display'),
    chipGroup({
      name: 'textSize', legend: 'Text size', value: settings.textSize,
      options: [{ value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }, { value: 'xlarge', label: 'Extra large' }],
      onChange: (v) => save({ textSize: v }, 'Text size updated'),
    }),
    chipGroup({
      name: 'theme', legend: 'Colors', value: settings.theme,
      options: [{ value: 'system', label: 'Match this device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }],
      onChange: (v) => save({ theme: v }, 'Colors updated'),
    }),
    chipGroup({
      name: 'firstDayOfWeek', legend: 'Weeks start on', value: String(settings.firstDayOfWeek),
      options: [{ value: '0', label: 'Sunday' }, { value: '1', label: 'Monday' }],
      onChange: (v) => save({ firstDayOfWeek: Number(v) }, 'Week start updated'),
    }),
    chipGroup({
      name: 'hour12', legend: 'Clock', value: settings.hour12 ? '12' : '24',
      options: [{ value: '12', label: '12-hour (2:30 PM)' }, { value: '24', label: '24-hour (14:30)' }],
      onChange: (v) => save({ hour12: v === '12' }, 'Clock format updated'),
    }),
  );

  // --- Training content
  const sampleToggle = h('input', {
    type: 'checkbox', checked: settings.showSampleContent,
    onChange: () => save({ showSampleContent: sampleToggle.checked }, sampleToggle.checked ? 'Sample commands shown' : 'Sample commands hidden'),
  });
  const packInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'pack-file' });
  packInput.addEventListener('change', async () => {
    const f = packInput.files && packInput.files[0];
    packInput.value = '';
    if (!f) return;
    try {
      const pack = await readJsonFile(f);
      const res = await applyContentPack(repo, pack, { markSample: pack.sample === true });
      toast(`Content pack loaded: ${res.commandsAdded} new command${res.commandsAdded === 1 ? '' : 's'}${res.skipped.length ? `, ${res.skipped.length} skipped` : ''}.`);
    } catch (err) { toastError(err); }
  });
  const contentCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'content-h' },
    h('h2', { id: 'content-h' }, 'Training content'),
    h('label', { class: 'checkbox' }, sampleToggle, h('span', null, 'Show sample commands')),
    h('p', { class: 'muted small' }, 'Sample commands contain general example guidance and no videos. Hiding them keeps your progress.'),
    h('div', { class: 'button-row' },
      h('button', {
        type: 'button', class: 'btn btn-secondary',
        onClick: async () => {
          try {
            const res = await applyContentPack(repo, await fetchSeedPack(), { markSample: true });
            await repo.updateSettings({ deletedSampleIds: [] });
            toast(res.commandsAdded ? `Restored ${res.commandsAdded} sample command${res.commandsAdded === 1 ? '' : 's'}.` : 'All sample commands are already here.', { type: 'info' });
          } catch (err) { toastError(err); }
        },
      }, 'Restore sample commands'),
      packInput,
      h('label', { class: 'btn btn-secondary file-label', for: 'pack-file' }, icon('upload'), 'Import a content pack'),
    ),
  );

  // --- Backup
  const lastExport = settings.lastExportAt ? relativeDay(isoToLocalDate(settings.lastExportAt), today()) : 'Never';
  const storageLine = h('p', { class: 'muted' }, 'Checking storage…');
  (async () => {
    try {
      const media = await repo.storedMediaBytes();
      const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
      const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
      storageLine.textContent = [
        est && est.usage !== undefined ? `Using ${formatBytes(est.usage)} of storage` : null,
        `stored videos and photos: ${formatBytes(media)}`,
        persisted ? 'protected from automatic clearing' : 'the browser may clear it if the device runs low on space',
      ].filter(Boolean).join('; ') + '.';
    } catch {
      storageLine.textContent = 'Storage details are not available in this browser.';
    }
  })();

  const importInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'backup-file' });
  importInput.addEventListener('change', async () => {
    const f = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!f) return;
    await restoreBackupFile(app, f, navigate);
  });

  const exportButton = h('button', {
    type: 'button', class: 'btn btn-primary',
    onClick: async () => {
      exportButton.disabled = true;
      try {
        const data = await buildExport(app.db);
        const name = backupFileName(today());
        downloadBlob(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), name);
        await repo.updateSettings({ lastExportAt: nowIso() });
        await app.reload();
        toast(`Backup saved as ${name}.${data.omittedVideoAssets.length ? ` ${data.omittedVideoAssets.length} large video(s) were too big to include.` : ''}`, { timeout: 8000 });
        ctx.refresh();
      } catch (err) {
        toastError(err, 'The backup could not be created.');
      } finally {
        exportButton.disabled = false;
      }
    },
  }, icon('download'), 'Export my data');

  const backupCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'backup-h' },
    h('h2', { id: 'backup-h' }, 'Backup and storage'),
    h('p', null, 'Your information is stored only in this browser on this device. Save a backup file regularly and keep it somewhere safe, such as cloud storage or email to yourself.'),
    h('p', null, h('strong', null, 'Last backup: '), lastExport),
    storageLine,
    h('div', { class: 'button-row' },
      exportButton,
      importInput,
      h('label', { class: 'btn btn-secondary file-label', for: 'backup-file' }, icon('upload'), 'Import a backup'),
    ),
  );

  // --- Danger zone
  const dangerCard = h('section', { class: 'card settings-section danger-zone', 'aria-labelledby': 'danger-h' },
    h('h2', { id: 'danger-h' }, 'Delete all data'),
    h('p', null, 'Removes every dog, task, note, video, and setting from this device. Export a backup first if you might want it later.'),
    h('button', {
      type: 'button', class: 'btn btn-danger',
      onClick: async () => {
        const ok = await confirmDialog({
          title: 'Delete all data?', message: 'Everything in the app on this device will be permanently deleted.',
          confirmLabel: 'Delete everything', danger: true, requireText: 'DELETE',
        });
        if (!ok) return;
        try {
          await repo.deleteAllData();
          await app.reload();
          toast('All data deleted', { type: 'info' });
          navigate('/welcome', { replace: true });
        } catch (err) { toastError(err); }
      },
    }, icon('trash'), 'Delete all data'),
  );

  const aboutCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'about-h' },
    h('h2', { id: 'about-h' }, 'About'),
    h('p', null, `Service Dog Companion, version ${app.version}.`),
    h('p', null, 'Privacy: the app has no account, no tracking, and no server. Nothing leaves this device unless you export it. YouTube or Vimeo videos load from those sites only when you press play.'),
    h('p', { class: 'muted small' }, 'Sample training content is general guidance, not professional advice. Work with a qualified service dog trainer.'),
  );

  return h('section', { class: 'page', dataset: { title: 'Settings' } },
    pageHeader({ title: 'Settings' }),
    h('div', { class: 'grid-2' },
      h('div', { class: 'stack' }, dogsCard, programCard, displayCard, contentCard),
      h('div', { class: 'stack' }, backupCard, dangerCard, aboutCard),
    ),
  );
}
