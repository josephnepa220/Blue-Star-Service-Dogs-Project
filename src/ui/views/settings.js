// @ts-check
// Settings: dogs, display, account, training content, backup, and data
// deletion. Students see only display options and their own account.
import { h } from '../../lib/dom.js';
import { today, nowIso, isoToLocalDate, relativeDay } from '../../lib/dates.js';
import { formatBytes } from '../../lib/video.js';
import { icon } from '../icons.js';
import { chipGroup, field, showErrors, textInput } from '../forms.js';
import { confirmDialog, openDialog } from '../dialog.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, avatar, ownerText } from '../common.js';
import { backupFileName } from '../../data/backup.js';
import { restoreBackupFile, readJsonFile } from '../importFlow.js';
import { fetchSeedPack } from '../../data/seed.js';
import { roleLabel } from '../../lib/validate.js';
import { showRecoveryCode } from './login.js';
import { changePasswordDialog } from './profile.js';
import { emailReady } from '../../lib/email.js';
import { activeTextScale, applyDisplaySettings, nearestTextSize, TEXT_SCALE_PRESETS } from '../display.js';
import { installCard, pageBuild } from '../install.js';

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
        h('span', { class: 'dog-list-name' },
          h('span', null, h('strong', null, d.name), ' ',
            d.id === app.dog?.id && active.length > 1 ? h('span', { class: 'badge badge-accent' }, 'Showing') : null, ' ',
            d.isSample ? h('span', { class: 'badge badge-warn' }, 'Sample') : null),
          // Whose dog it is, from the dogs on each person's profile.
          h('span', { class: 'muted small', 'data-dog-owner': '' }, ownerText(app, d.id) || 'No owner chosen yet')),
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
  // Text size: a 0% to 100% slider (50% is Normal), with Smaller and Bigger
  // buttons for 5% steps and the named sizes as quick picks. How a slider
  // position maps to a size is in display.js (0% is 12px, 100% is 26px).
  const presets = /** @type {Record<string, number>} */ (TEXT_SCALE_PRESETS);
  const presetLabels = /** @type {Record<string, string>} */ ({ xsmall: 'Extra small', small: 'Small', normal: 'Normal', large: 'Large', xlarge: 'Extra large' });
  const activeScale = activeTextScale(settings);
  const scaleNow = activeScale ?? (presets[settings.textSize] ?? 50);
  // A named size is ticked only when the text really is that size. Between two
  // sizes no chip is ticked, so tapping any of them applies it.
  const chipFor = (/** @type {number} */ v) => Object.keys(presets).find((k) => presets[k] === v) || '';
  /** "50%", or "50% (Normal)" on a named size. @param {number} v */
  const spoken = (v) => `${v}%${chipFor(v) ? ` (${presetLabels[chipFor(v)]})` : ''}`;
  const scaleValue = h('output', { for: 'text-scale', class: 'text-scale-value', 'data-text-scale-value': '' }, `${scaleNow}%`);
  /** @type {any} */ let scaleTimer = null;
  const sizeChips = chipGroup({
    name: 'textSize', legend: 'Quick sizes', value: activeScale === null ? settings.textSize : chipFor(activeScale),
    options: Object.keys(presets).map((k) => ({ value: k, label: presetLabels[k] })),
    onChange: (v) => {
      clearTimeout(scaleTimer);
      showScale(presets[v]);
      save({ textSize: v, textScale: null }, 'Text size updated');
    },
  });
  /** Moves the slider, its number and the buttons to a position. @param {number} v */
  const showScale = (v) => {
    scaleInput.value = String(v);
    scaleValue.textContent = `${v}%`;
    scaleInput.setAttribute('aria-valuetext', spoken(v));
    // aria-disabled rather than disabled, so a button pressed to the end of
    // the range keeps the keyboard focus.
    smallerBtn.setAttribute('aria-disabled', String(v <= 0));
    biggerBtn.setAttribute('aria-disabled', String(v >= 100));
  };
  /**
   * Shows a slider position at once and saves it once the slider stops
   * moving, without a message: each arrow-key step would otherwise save,
   * redraw the page and announce a message.
   * @param {number} v
   */
  const useScale = (v) => {
    v = Math.min(100, Math.max(0, Math.round(v)));
    showScale(v);
    applyDisplaySettings({ ...app.settings, textScale: v, textSize: nearestTextSize(v) });
    for (const r of sizeChips.querySelectorAll('input')) /** @type {HTMLInputElement} */ (r).checked = r.getAttribute('value') === chipFor(v);
    clearTimeout(scaleTimer);
    scaleTimer = setTimeout(async () => {
      try {
        await repo.updateSettings({ textScale: v, textSize: nearestTextSize(v) });
        app.settings = await repo.getSettings();
        applyDisplaySettings(app.settings);
      } catch (err) { toastError(err); }
    }, 500);
  };
  const scaleInput = h('input', {
    type: 'range', id: 'text-scale', name: 'textScale', min: '0', max: '100', step: '1', value: String(scaleNow),
    class: 'text-scale-range', list: 'text-scale-marks', 'aria-valuetext': spoken(scaleNow),
    // Live preview while dragging; saved when let go.
    onInput: () => {
      const v = Number(scaleInput.value);
      scaleValue.textContent = `${v}%`;
      scaleInput.setAttribute('aria-valuetext', spoken(v));
      applyDisplaySettings({ ...app.settings, textScale: v, textSize: nearestTextSize(v) });
    },
    onChange: () => useScale(Number(scaleInput.value)),
  });
  // Tick marks at the named sizes, where the browser draws them.
  const scaleMarks = h('datalist', { id: 'text-scale-marks' }, Object.keys(presets).map((k) => h('option', { value: String(presets[k]) })));
  const stepBtn = (/** @type {number} */ step, /** @type {string} */ label, /** @type {string} */ glyph) => h('button', {
    type: 'button', class: 'btn btn-secondary btn-small text-scale-step', 'aria-label': label, title: label,
    'data-text-scale-step': String(step),
    onClick: () => {
      const now = Number(scaleInput.value);
      if ((step < 0 && now <= 0) || (step > 0 && now >= 100)) return;
      useScale(Math.round((now + step) / 5) * 5);
    },
  }, glyph);
  const smallerBtn = stepBtn(-5, 'Smaller text, 5% down', 'A−');
  const biggerBtn = stepBtn(5, 'Bigger text, 5% up', 'A+');
  smallerBtn.setAttribute('aria-disabled', String(scaleNow <= 0));
  biggerBtn.setAttribute('aria-disabled', String(scaleNow >= 100));
  const scaleField = h('div', { class: 'field', 'data-field': 'textScale' },
    h('div', { class: 'text-scale-head' },
      h('label', { class: 'field-label', for: 'text-scale' }, 'Text size (0% to 100%)'),
      scaleValue),
    h('div', { class: 'text-scale-row' }, smallerBtn, scaleInput, biggerBtn),
    scaleMarks,
    h('div', { class: 'text-scale-ends', 'aria-hidden': 'true' }, h('span', null, '0%'), h('span', null, '50% Normal'), h('span', null, '100%')),
    h('p', { class: 'field-hint' }, 'Drag the slider, or tap A− or A+ to go 5% at a time. 0% is the smallest text, 100% the biggest.'),
  );
  const displayCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'display-h' },
    h('h2', { id: 'display-h' }, 'Display'),
    scaleField,
    sizeChips,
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
    h('p', { class: 'muted small' }, 'Backups include student and teacher accounts (never their PINs or passwords in readable form), feedback, and homework. Keep backup files private.'),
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
    h('p', null, `Blue Star, version ${app.version}${pageBuild() === 'dev' ? '' : ` (build ${pageBuild()})`}.`),
    h('p', null, 'Privacy: accounts live only on this device. The app has no tracking and no server of its own: its web address only delivers the app, and nothing you enter is sent there. Nothing leaves this device unless a teacher exports it. YouTube or Vimeo videos load from those sites only when you press play.'),
    h('p', { class: 'muted small' }, 'Sample training content is general guidance, not professional advice. Work with a qualified service dog trainer.'),
  );

  const accountCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'account-h' },
    h('h2', { id: 'account-h' }, 'Your account'),
    h('div', { class: 'person-main', style: { marginBottom: '8px' } }, avatar(user, { size: 48 }),
      h('p', { style: { margin: 0 } }, h('strong', null, user.name), ' ', h('span', { class: ['role-pill', `role-${user.role}`] }, roleLabel(user.role)))),
    h('p', { class: 'muted' }, `Sign-in name: ${user.username}`),
    h('div', { class: 'button-row' },
      h('a', { class: 'btn btn-secondary', href: '#/profile', 'data-action': 'my-profile' }, icon('user'), 'My profile and picture'),
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => changePasswordDialog(app) }, icon('lock'), 'Change my password'),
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
    teacher ? h('p', { class: 'muted small' }, h('a', { href: '#/people' }, "Add students and teachers, or reset someone's password")) : h('p', { class: 'muted small' }, 'Other settings are managed by your teacher.'),
  );

  // --- Email for "Forgot your password?" (teachers)
  const emailFields = {
    emailServiceId: textInput({ value: settings.emailServiceId || '', maxlength: 100, autocomplete: 'off', spellcheck: 'false' }),
    emailTemplateId: textInput({ value: settings.emailTemplateId || '', maxlength: 100, autocomplete: 'off', spellcheck: 'false' }),
    emailPublicKey: textInput({ value: settings.emailPublicKey || '', maxlength: 100, autocomplete: 'off', spellcheck: 'false' }),
  };
  const emailForm = h('form', {
    class: 'form', novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      const patch = Object.fromEntries(Object.entries(emailFields).map(([k, el]) => [k, el.value.trim()]));
      const filled = Object.values(patch).filter(Boolean).length;
      if (filled > 0 && filled < 3) {
        showErrors(emailForm, Object.fromEntries(Object.entries(patch).filter(([, v]) => !v).map(([k]) => [k, 'Fill in all three, or leave all three blank.'])));
        return;
      }
      showErrors(emailForm, {});
      await save(patch, filled ? 'Email details saved. "Forgot your password?" can now send codes.' : 'Email details cleared');
      ctx.refresh();
    },
  },
    h('p', { class: 'muted small' }, 'Lets people who forget their password get a code by email. Uses a free EmailJS account (emailjs.com); see the setup guide. Leave blank to have people ask a teacher to reset their password instead.'),
    h('p', { 'data-email-status': emailReady(settings) ? 'on' : 'off' }, h('strong', null, 'Status: '), emailReady(settings) ? 'Set up' : 'Not set up'),
    field({ name: 'emailServiceId', label: 'EmailJS Service ID', control: emailFields.emailServiceId, hint: 'Looks like service_abc123.' }),
    field({ name: 'emailTemplateId', label: 'EmailJS Template ID', control: emailFields.emailTemplateId, hint: 'Looks like template_abc123.' }),
    field({ name: 'emailPublicKey', label: 'EmailJS Public Key', control: emailFields.emailPublicKey, hint: 'From Account, General. It is meant to be public.' }),
    h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Save email details'),
  );
  const emailCard = h('section', { class: 'card settings-section', 'aria-labelledby': 'email-h' },
    h('h2', { id: 'email-h' }, 'Password reset emails'),
    emailForm,
  );

  if (!teacher) {
    return h('section', { class: 'page', dataset: { title: 'Settings' } },
      pageHeader({ title: 'Settings' }),
      h('div', { class: 'grid-2' },
        h('div', { class: 'stack' }, displayCard),
        h('div', { class: 'stack' }, accountCard, installCard(), aboutCard),
      ),
    );
  }
  return h('section', { class: 'page', dataset: { title: 'Settings' } },
    pageHeader({ title: 'Settings' }),
    h('div', { class: 'grid-2' },
      h('div', { class: 'stack' }, dogsCard, displayCard, contentCard),
      h('div', { class: 'stack' }, accountCard, installCard(), emailCard, backupCard, dangerCard, aboutCard),
    ),
  );
}
