// @ts-check
// Settings: dogs, display, account, training content, backup, and data
// deletion. Students see only display options and their own account.
import { h } from '../../lib/dom.js';
import { today, nowIso, isoToLocalDate, relativeDay } from '../../lib/dates.js';
import { formatBytes } from '../../lib/video.js';
import { icon } from '../icons.js';
import { chipGroup, field, showErrors } from '../forms.js';
import { confirmDialog, openDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader } from '../common.js';
import { backupFileName } from '../../data/backup.js';
import { restoreBackupFile, readJsonFile } from '../importFlow.js';
import { fetchSeedPack } from '../../data/seed.js';
import { roleLabel, MIN_PIN } from '../../lib/validate.js';
import { showRecoveryCode } from './login.js';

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
  const { repo, settings, user } = app;
  const teacher = user.role === 'teacher';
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

  // --- Display
  const displayCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'display-h' },
    h('h2', { id: 'display-h' }, 'Display'),
    chipGroup({
      name: 'textSize', legend: 'Text size', value: settings.textSize,
      options: [
        { value: 'xsmall', label: 'Extra small' }, { value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' },
        { value: 'large', label: 'Large' }, { value: 'xlarge', label: 'Extra large' },
      ],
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
      name: 'hour12', legend: 'Time format', value: settings.hour12 ? '12' : '24',
      options: [{ value: '12', label: '12-hour (2:30 PM)' }, { value: '24', label: 'Military time, 24-hour (14:30)' }],
      onChange: (v) => save({ hour12: v === '12' }, v === '12' ? 'Times now show as 12-hour' : 'Times now show as military time'),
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
      if (pack && pack.format === 'sdc-manual-pack') {
        const res = await repo.importManualPack(pack);
        toast(`Handler manual loaded: ${res.added} new section${res.added === 1 ? '' : 's'}${res.skipped ? `, ${res.skipped} already here` : ''}.`);
        return;
      }
      const res = await repo.importContentPack(pack, { markSample: pack.sample === true });
      toast(`Content pack loaded: ${res.commandsAdded} new command${res.commandsAdded === 1 ? '' : 's'}${res.skipped.length ? `, ${res.skipped.length} skipped` : ''}.`);
    } catch (err) { toastError(err); }
  });
  const contentCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'content-h' },
    h('h2', { id: 'content-h' }, 'Training content'),
    h('label', { class: 'checkbox' }, sampleToggle, h('span', null, 'Show sample commands')),
    h('p', { class: 'muted small' }, 'Sample commands contain general example guidance and no videos. Hiding them keeps your progress.'),
    h('p', { class: 'muted small' }, 'Import a content pack to add commands, or a handler manual file to add sections to the Handler Manual.'),
    h('div', { class: 'button-row' },
      h('button', {
        type: 'button', class: 'btn btn-secondary',
        onClick: async () => {
          try {
            const res = await repo.importContentPack(await fetchSeedPack(), { markSample: true });
            // Samples deleted earlier came back, so new sample packs may add them again.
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
  if (teacher) (async () => {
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
        const data = await repo.exportData();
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
    h('p', { class: 'muted small' }, 'Backups include student and teacher accounts (never their PINs in readable form), feedback, and homework. Keep backup files private.'),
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
    h('p', null, 'Removes every dog, task, note, video, account, and setting from this device. Export a backup first if you might want it later.'),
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
          await app.restoreBuiltInContent();
          await app.reload();
          toast('All data deleted', { type: 'info' });
          navigate('/setup', { replace: true });
        } catch (err) { toastError(err); }
      },
    }, icon('trash'), 'Delete all data'),
  );

  const aboutCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'about-h' },
    h('h2', { id: 'about-h' }, 'About'),
    h('p', null, `Service Dog Companion, version ${app.version}.`),
    h('p', null, 'Privacy: accounts live only on this device. The app has no tracking and no server. Nothing leaves this device unless a teacher exports it. YouTube or Vimeo videos load from those sites only when you press play.'),
    h('p', { class: 'muted small' }, 'Sample training content is general guidance, not professional advice. Work with a qualified service dog trainer.'),
  );

  const accountCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'account-h' },
    h('h2', { id: 'account-h' }, 'Your account'),
    h('p', null, h('strong', null, user.name), ' ', h('span', { class: ['role-pill', `role-${user.role}`] }, roleLabel(user.role))),
    h('p', { class: 'muted' }, `Sign-in name: ${user.username}`),
    h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => changePinDialog(app) }, icon('lock'), 'Change my PIN'),
      teacher
        ? h('button', {
            type: 'button', class: 'btn btn-secondary',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Make a new recovery code?', message: 'Your old recovery code will stop working.', confirmLabel: 'Make new code' });
              if (!ok) return;
              try { await showRecoveryCode(await repo.newRecoveryCode()); } catch (err) { toastError(err); }
            },
          }, 'New recovery code')
        : null,
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => app.signOut() }, icon('logout'), 'Sign out'),
    ),
    teacher ? h('p', { class: 'muted small' }, h('a', { href: '#/people' }, 'Add students and teachers, or reset a PIN')) : h('p', { class: 'muted small' }, 'Other settings are managed by your teacher.'),
  );

  if (!teacher) {
    return h('section', { class: 'page', dataset: { title: 'Settings' } },
      pageHeader({ title: 'Settings' }),
      h('div', { class: 'grid-2' },
        h('div', { class: 'stack' }, displayCard),
        h('div', { class: 'stack' }, accountCard, aboutCard),
      ),
    );
  }
  return h('section', { class: 'page', dataset: { title: 'Settings' } },
    pageHeader({ title: 'Settings' }),
    h('div', { class: 'grid-2' },
      h('div', { class: 'stack' }, dogsCard, displayCard, contentCard),
      h('div', { class: 'stack' }, accountCard, backupCard, dangerCard, aboutCard),
    ),
  );
}

/** @param {any} app */
async function changePinDialog(app) {
  const make = (/** @type {string} */ ac) => h('input', { type: 'password', class: 'input', autocomplete: ac, maxlength: 64 });
  const current = make('current-password');
  const next = make('new-password');
  const again = make('new-password');
  const form = h('div', { class: 'form' },
    field({ name: 'currentPin', label: 'Current PIN', control: current }),
    field({ name: 'pin', label: 'New PIN', control: next, hint: `At least ${app.user.role === 'teacher' ? MIN_PIN.teacher : MIN_PIN.student} characters.` }),
    field({ name: 'pinConfirm', label: 'Type the new PIN again', control: again }),
  );
  await openDialog({
    title: 'Change my PIN',
    body: form,
    actions: [{ label: 'Cancel', value: null }, { label: 'Save new PIN', value: true, variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (!value) return true;
      try {
        await app.repo.changeOwnPin(current.value, next.value, again.value);
        toast('PIN changed');
        return true;
      } catch (err) {
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
        return false;
      }
    },
  });
}
