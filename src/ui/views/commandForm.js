// @ts-check
// Add or edit a training command, including its video.
import { h, uid } from '../../lib/dom.js';
import { parseVideoInput, videoToInput, formatBytes, formatDuration, WARN_VIDEO_BYTES, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS, describeVideo, readVideoDuration, videoLengthProblem } from '../../lib/video.js';
import { icon } from '../icons.js';
import { confirmDialog, openDialog } from '../dialog.js';
import { field, chipGroup, textInput, textArea, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing } from '../common.js';

/** @param {any} ctx */
export async function commandFormView(ctx) {
  const { app, params, query, navigate } = ctx;
  const { repo } = app;
  const isNew = !params.id;
  const cmd = isNew ? null : await repo.getCommand(params.id);
  if (!isNew && !cmd) return missing('Command not found', 'This command no longer exists.', '#/training', 'Go to Training Library');
  const categories = await repo.listCategories();

  const nameInput = textInput({ value: cmd?.name || '', maxlength: 60, autocomplete: 'off' });
  const catSelect = h('select', { class: 'input', value: cmd?.categoryId || query.cat || categories[0]?.id || '__new__' },
    categories.map((/** @type {any} */ c) => h('option', { value: c.id }, c.name)),
    h('option', { value: '__new__' }, 'New category…'),
  );
  const newCatInput = textInput({ maxlength: 40, autocomplete: 'off' });
  const newCatField = field({ name: 'newCategoryName', label: 'New category name', control: newCatInput });
  const syncCat = () => { newCatField.hidden = catSelect.value !== '__new__'; };
  catSelect.addEventListener('change', syncCat);

  const summaryInput = textArea({ rows: 2, maxlength: 300, value: cmd?.summary || '' });
  const stepsInput = textArea({ rows: 6, value: (cmd?.steps || []).join('\n') });
  const successInput = textArea({ rows: 3, value: (cmd?.successCriteria || []).join('\n') });
  const safetyInput = textArea({ rows: 2, value: cmd?.safetyNote || '' });

  // Troubleshooting rows
  const troubleRows = h('div', { class: 'trouble-rows' });
  /** @param {{problem?:string, fix?:string}} [row] */
  function addTroubleRow(row = {}) {
    const p = textInput({ value: row.problem || '', 'data-role': 'problem' });
    const f = textInput({ value: row.fix || '', 'data-role': 'fix' });
    const rowEl = h('div', { class: 'troubleshoot-row' },
      field({ name: `problem-${uid('p')}`, label: 'Problem', control: p }),
      field({ name: `fix-${uid('f')}`, label: 'Try this', control: f }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: () => rowEl.remove() }, icon('trash'), 'Remove'),
    );
    troubleRows.appendChild(rowEl);
    return p;
  }
  for (const row of cmd?.troubleshooting || []) addTroubleRow(row);
  const troubleField = h('div', { class: 'field', 'data-field': 'troubleshooting' },
    h('p', { class: 'field-label' }, 'Troubleshooting tips', h('span', { class: 'optional' }, ' (optional)')),
    troubleRows,
    h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => addTroubleRow().focus() }, icon('plus'), 'Add a tip'),
    h('p', { class: 'field-error', 'data-error-for': 'troubleshooting' }),
  );

  // Video
  const existing = cmd?.video || { type: 'none' };
  let videoMode = existing.type === 'file' ? 'file' : existing.type === 'none' ? 'none' : 'link';
  const linkInput = textInput({ type: 'url', inputmode: 'url', value: videoToInput(existing), placeholder: 'https://', autocomplete: 'off' });
  const linkStatus = h('p', { class: 'field-hint', 'aria-live': 'polite' });
  linkInput.addEventListener('blur', () => {
    if (!linkInput.value.trim()) { linkStatus.textContent = ''; return; }
    const res = parseVideoInput(linkInput.value);
    linkStatus.textContent = res.ok
      ? res.value.type === 'embed' ? `Recognized as a ${res.value.provider === 'youtube' ? 'YouTube' : 'Vimeo'} video.` : 'Recognized as a direct video link.'
      : res.error;
  });
  const { fileInput, fileStatus, readLength } = videoFilePicker(existing);
  const linkPane = h('div', { class: 'video-pane' },
    field({ name: 'videoLink', label: 'Video link', control: linkInput, hint: 'Paste a YouTube or Vimeo link, or a direct link to an .mp4 or .webm file. The video plays from that website, so it needs internet.' }),
    linkStatus,
  );
  const filePane = h('div', { class: 'video-pane' },
    field({ name: 'videoFile', label: 'Video file', control: fileInput, hint: `Picks a video from this tablet or computer (for example its Photos, Camera, or Downloads). It is copied into the app, stored only on this device, and plays offline. Up to ${formatDuration(MAX_VIDEO_SECONDS)} long (500 MB).` }),
    fileStatus,
  );
  const syncVideo = () => { linkPane.hidden = videoMode !== 'link'; filePane.hidden = videoMode !== 'file'; };
  const videoChoice = chipGroup({
    name: 'videoMode', legend: 'Video', value: videoMode,
    options: [{ value: 'none', label: 'No video' }, { value: 'link', label: 'Link' }, { value: 'file', label: 'File from this device' }],
    onChange: (v) => { videoMode = v; syncVideo(); },
  });
  const videoSection = h('section', { class: 'card', id: 'video-section', tabindex: '-1', 'data-field': 'video' },
    h('h2', null, 'Video'),
    videoChoice,
    linkPane,
    filePane,
    h('p', { class: 'field-error', 'data-error-for': 'video' }),
  );

  const verified = h('input', { type: 'checkbox', name: 'verified', checked: cmd ? !cmd.isSample : true });

  const form = h('form', {
    class: 'form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      // Disable before any wait (reading a video's length can take a moment),
      // so a second tap can't save the command twice.
      const submit = /** @type {HTMLButtonElement} */ (form.querySelector('button[type=submit]'));
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = 'Saving…';
      /** @type {any} */
      let video = { type: 'none' };
      if (videoMode === 'link') video = { type: 'link', raw: linkInput.value };
      if (videoMode === 'file') {
        const f = fileInput.files && fileInput.files[0];
        video = f
          ? { type: 'file', pendingFile: f, durationSeconds: await readLength() }
          : existing.type === 'file' ? existing : { type: 'file' };
      }
      const troubleshooting = [...troubleRows.querySelectorAll('.troubleshoot-row')].map((row) => ({
        problem: /** @type {HTMLInputElement} */ (row.querySelector('[data-role="problem"]')).value,
        fix: /** @type {HTMLInputElement} */ (row.querySelector('[data-role="fix"]')).value,
      }));
      try {
        const saved = await repo.saveCommand({
          id: cmd?.id,
          name: nameInput.value,
          categoryId: catSelect.value,
          newCategoryName: newCatInput.value,
          summary: summaryInput.value,
          steps: stepsInput.value,
          successCriteria: successInput.value,
          troubleshooting,
          safetyNote: safetyInput.value,
          video,
          verified: verified.checked,
        });
        toast(`${saved.name} saved`);
        navigate(`/training/${encodeURIComponent(saved.id)}`, { replace: true });
      } catch (err) {
        submit.disabled = false;
        submit.textContent = isNew ? 'Add command' : 'Save changes';
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    h('section', { class: 'card' },
      field({ name: 'name', label: 'Command name', control: nameInput, hint: 'For example: Sit, Heel, Open door.' }),
      field({ name: 'categoryId', label: 'Category', control: catSelect }),
      newCatField,
      field({ name: 'summary', label: 'Short description', control: summaryInput, hint: 'One or two sentences about what the dog does.' }),
      field({ name: 'steps', label: 'Steps', control: stepsInput, hint: 'One step per line.' }),
      field({ name: 'successCriteria', label: 'What success looks like', control: successInput, hint: 'One point per line.' }),
      troubleField,
      field({ name: 'safetyNote', label: 'Safety note', control: safetyInput, optional: true }),
    ),
    videoSection,
    h('section', { class: 'card' },
      h('label', { class: 'checkbox' }, verified, h('span', null, "This content is checked by me or my trainer. (Unticked shows a \"Sample\" label.)")),
    ),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    h('div', { class: 'button-row' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add command' : 'Save changes'),
      h('a', { class: 'btn btn-secondary', href: isNew ? '#/training' : `#/training/${encodeURIComponent(cmd.id)}` }, 'Cancel'),
    ),
  );
  syncCat();
  syncVideo();

  const deleteSection = isNew ? null : h('section', { class: 'card danger-zone', style: { marginTop: '24px' } },
    h('h2', null, 'Delete this command'),
    h('p', null, 'Removes the command, its stored video, practice log, and notes for every dog.'),
    h('button', {
      type: 'button',
      class: 'btn btn-danger',
      onClick: async () => {
        const counts = await repo.commandDeletionCounts(cmd.id);
        const parts = [
          cmd.video?.type === 'file' ? 'its video stored on this device' : null,
          counts.sessions ? `${counts.sessions} practice ${counts.sessions === 1 ? 'entry' : 'entries'}` : null,
          counts.notes ? 'your training notes' : null,
        ].filter(Boolean);
        const ok = await confirmDialog({
          title: `Delete ${cmd.name}?`,
          message: `${parts.length ? `This also deletes ${parts.join(', ')}. ` : ''}This cannot be undone.`,
          confirmLabel: 'Delete command',
          danger: true,
        });
        if (!ok) return;
        try {
          await repo.deleteCommand(cmd.id);
          toast(`${cmd.name} deleted`);
          navigate('/training', { replace: true });
        } catch (err) { toastError(err); }
      },
    }, icon('trash'), 'Delete command'),
  );

  if (query.focus === 'video') {
    requestAnimationFrame(() => { videoSection.scrollIntoView({ block: 'start' }); videoSection.focus({ preventScroll: true }); });
  }

  const title = isNew ? 'Add a command' : `Edit ${cmd.name}`;
  return h('section', { class: 'page', dataset: { title } },
    backLink(isNew ? '#/training' : `#/training/${encodeURIComponent(cmd.id)}`, 'Back'),
    h('h1', null, title),
    form,
    deleteSection,
  );
}

/**
 * A video file box that checks the chosen file's size and length (up to
 * 1:30) as soon as it is chosen, and says what it found.
 * @param {any} existing the command's current video
 * @returns {{fileInput: HTMLInputElement, fileStatus: HTMLElement, readLength: () => Promise<number|null>}}
 */
function videoFilePicker(existing) {
  const fileInput = /** @type {HTMLInputElement} */ (h('input', { type: 'file', class: 'input', accept: 'video/*' }));
  const fileStatus = h('p', { class: 'field-hint', 'aria-live': 'polite', 'data-video-status': '', 'data-file-size': '' }, existing.type === 'file' ? `Current: ${describeVideo(existing)}` : '');
  /** Length of the chosen file in seconds (null when the browser can't tell). @type {Promise<number|null>|null} */
  let durationRead = null;
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    durationRead = null;
    fileStatus.classList.remove('field-error');
    // No file chosen now (the file dialog was cancelled): describe what will be kept.
    if (!f) { fileStatus.textContent = existing.type === 'file' ? `Current: ${describeVideo(existing)}` : ''; return; }
    if (f.size > MAX_VIDEO_BYTES) {
      fileStatus.textContent = `${f.name} is ${formatBytes(f.size)}. The limit is 500 MB.`;
      fileStatus.classList.add('field-error');
      return;
    }
    fileStatus.textContent = `Checking the length of ${f.name} (${formatBytes(f.size)})…`;
    const read = readVideoDuration(f);
    durationRead = read;
    read.then((secs) => {
      if (durationRead !== read) return; // a newer file was chosen
      const tooLong = videoLengthProblem(secs);
      const len = secs ? `, ${formatDuration(secs)}` : '';
      if (tooLong) {
        fileStatus.textContent = tooLong;
        fileStatus.classList.add('field-error');
      } else if (f.size > WARN_VIDEO_BYTES) {
        fileStatus.textContent = `${f.name} (${formatBytes(f.size)}${len}). Large videos use a lot of storage on this device.`;
      } else {
        fileStatus.textContent = secs === null
          ? `Selected: ${f.name} (${formatBytes(f.size)}). This browser couldn't check its length, so make sure it is ${formatDuration(MAX_VIDEO_SECONDS)} or shorter.`
          : `Selected: ${f.name} (${formatBytes(f.size)}${len})`;
      }
    });
  });
  return { fileInput, fileStatus, readLength: async () => (durationRead ? durationRead : null) };
}

/**
 * Adds or changes a command's video without opening the whole edit form:
 * paste a link, or pick a file from this device (its size shows before it is
 * saved). Returns true when the command was saved.
 * @param {any} app @param {any} cmd
 */
export async function quickVideoDialog(app, cmd) {
  const existing = cmd.video || { type: 'none' };
  let mode = existing.type === 'file' ? 'file' : 'link';
  const linkInput = textInput({ type: 'url', inputmode: 'url', value: videoToInput(existing), placeholder: 'https://', autocomplete: 'off' });
  const linkStatus = h('p', { class: 'field-hint', 'aria-live': 'polite' });
  const checkLink = () => {
    if (!linkInput.value.trim()) { linkStatus.textContent = ''; return; }
    const res = parseVideoInput(linkInput.value);
    linkStatus.textContent = res.ok
      ? res.value.type === 'embed' ? `Recognized: ${res.value.provider === 'youtube' ? 'YouTube' : 'Vimeo'} video. It plays from that website (needs internet).` : 'Recognized: a direct video link (needs internet).'
      : res.error;
  };
  linkInput.addEventListener('input', checkLink);
  const { fileInput, fileStatus, readLength } = videoFilePicker(existing);
  if (existing.type !== 'file') fileStatus.textContent = 'No file chosen yet.';
  const linkPane = h('div', { class: 'video-pane' },
    field({ name: 'videoLink', label: 'Video link', control: linkInput, hint: 'YouTube, Vimeo, or a direct .mp4 or .webm link.' }), linkStatus);
  const filePane = h('div', { class: 'video-pane' },
    field({ name: 'videoFile', label: 'Video file', control: fileInput, hint: `From this device (Photos, Camera, Downloads). Stored in the app and plays offline. Up to ${formatDuration(MAX_VIDEO_SECONDS)} long (500 MB).` }), fileStatus);
  const sync = () => { linkPane.hidden = mode !== 'link'; filePane.hidden = mode !== 'file'; };
  const body = h('div', { class: 'form', 'data-field': 'video' },
    chipGroup({
      name: 'videoMode', legend: 'Where the video comes from', value: mode,
      options: [{ value: 'link', label: 'A link (YouTube or website)' }, { value: 'file', label: 'A file on this device' }],
      onChange: (v) => { mode = v; sync(); },
    }),
    linkPane, filePane,
    h('p', { class: 'field-error', 'data-error-for': 'video' }),
  );
  sync();
  checkLink();
  let saved = false;
  await openDialog({
    title: `${existing.type === 'none' ? 'Add a video' : 'Change the video'}: ${cmd.name}`,
    body,
    actions: [{ label: 'Cancel', value: null }, { label: 'Save video', value: 'save', variant: 'primary', submit: true }],
    onAction: async (value) => {
      if (value !== 'save') return true;
      let video;
      if (mode === 'link') video = { type: 'link', raw: linkInput.value };
      else {
        const f = fileInput.files && fileInput.files[0];
        video = f ? { type: 'file', pendingFile: f, durationSeconds: await readLength() } : existing.type === 'file' ? existing : { type: 'file' };
      }
      try {
        await app.repo.saveCommand({
          id: cmd.id, name: cmd.name, categoryId: cmd.categoryId, summary: cmd.summary, steps: cmd.steps,
          successCriteria: cmd.successCriteria, troubleshooting: cmd.troubleshooting || [], safetyNote: cmd.safetyNote || '', video,
        });
        saved = true;
        return true;
      } catch (err) {
        if (err && err.errors) { showErrors(body, err.errors.video ? { video: err.errors.video } : err.errors); return false; }
        toastError(err);
        return false;
      }
    },
  });
  if (saved) toast('Video saved');
  return saved;
}
