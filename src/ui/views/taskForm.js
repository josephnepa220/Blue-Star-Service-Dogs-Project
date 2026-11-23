// @ts-check
// Add or edit a care task. For repeating tasks the scope (one day, this and
// future, or all) comes from the details screen.
import { h, uid } from '../../lib/dom.js';
import { today, isValidDate, weekday, parts, formatDateLong, weekdayName } from '../../lib/dates.js';
import { describeRecurrence } from '../../lib/recurrence.js';
import { CATEGORIES } from '../../lib/validate.js';
import { field, chipGroup, textInput, textArea, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing } from '../common.js';
import { MED_PRESETS, medPresetTask } from '../../data/seed.js';

/** @param {any} ctx */
export async function taskFormView(ctx) {
  const { app, params, query, navigate } = ctx;
  const { repo, dog } = app;
  const isNew = !params.id;
  /** @type {any} */
  let task = null;
  /** @type {any} */
  let occ = null;
  let scope = ['one', 'future', 'all'].includes(query.scope) ? query.scope : 'all';
  const back = query.back && query.back.startsWith('/') ? query.back : '/tracker';

  if (!isNew) {
    task = await repo.getTask(params.id);
    if (!task || task.archivedAt) return missing('Task not found', 'This task no longer exists.', '#/tracker', 'Go to Care Tracker');
    if (isValidDate(query.d)) occ = await repo.getOccurrence(task.id, query.d);
    if (!task.recurrence) scope = 'all';
    if (scope !== 'all' && !occ) scope = 'all';
  }
  const single = scope === 'one';

  // Initial values
  const init = isNew
    ? { title: '', category: CATEGORIES.some((c) => c.id === query.category) ? query.category : '', startDate: isValidDate(query.date) ? query.date : today(), time: null, durationMinutes: null, location: '', notes: '', recurrence: null }
    : single
      ? { ...task, title: occ.title, notes: occ.notes, location: occ.location, durationMinutes: occ.durationMinutes, startDate: occ.date, time: occ.time, recurrence: null }
      : scope === 'future'
        ? { ...task, startDate: occ.originalDate }
        : { ...task };

  const r = init.recurrence || null;

  // --- Controls
  const titleInput = textInput({ value: init.title, maxlength: 80, autocomplete: 'off' });
  let category = init.category;
  const categoryField = chipGroup({
    name: 'category', legend: 'Category', value: category,
    options: CATEGORIES.map((c) => ({ value: c.id, label: c.label })),
    onChange: (v) => { category = v; },
  });
  const dateInput = h('input', { type: 'date', class: 'input', value: init.startDate, required: true });
  const timeInput = h('input', { type: 'time', class: 'input', value: init.time || '', disabled: !init.time });
  const anyTime = h('input', {
    type: 'checkbox', checked: !init.time,
    onChange: () => {
      timeInput.disabled = anyTime.checked;
      if (!anyTime.checked && !timeInput.value) timeInput.value = '08:00';
      if (!anyTime.checked) timeInput.focus();
    },
  });

  const freqSelect = h('select', { class: 'input', name: 'frequency', value: r ? r.frequency : '' },
    h('option', { value: '' }, 'Does not repeat'),
    h('option', { value: 'daily' }, 'Daily'),
    h('option', { value: 'weekly' }, 'Weekly'),
    h('option', { value: 'monthly' }, 'Monthly'),
  );
  const intervalInput = h('input', { type: 'number', class: 'input', min: 1, max: 99, step: 1, inputmode: 'numeric', value: String(r?.interval || 1) });
  const intervalUnit = h('span', { class: 'muted' });
  const startWd = isValidDate(init.startDate) ? weekday(init.startDate) : 0;
  const weekdayBoxes = Array.from({ length: 7 }, (_, d) =>
    h('label', { class: 'chip' },
      h('input', { type: 'checkbox', name: 'weekdays', value: String(d), checked: r?.weekdays ? r.weekdays.includes(d) : d === startWd }),
      h('span', null, weekdayName(d, 'short')),
    ));
  const domInput = h('input', { type: 'number', class: 'input', min: 1, max: 31, step: 1, inputmode: 'numeric', value: String(r?.dayOfMonth || (isValidDate(init.startDate) ? parts(init.startDate).d : 1)) });
  const endInput = h('input', { type: 'date', class: 'input', value: r?.endDate || '' });
  const summary = h('p', { class: 'badge badge-accent', 'aria-live': 'polite', style: { display: 'inline-block', fontSize: '0.95rem' } });

  const weekdayField = h('fieldset', { class: 'field', 'data-field': 'weekdays' },
    h('legend', { class: 'field-label' }, 'On these days'),
    h('div', { class: 'chips weekday-picks' }, weekdayBoxes),
    h('p', { class: 'field-error', 'data-error-for': 'weekdays' }),
  );
  const intervalId = uid('interval');
  intervalInput.id = intervalId;
  const intervalField = h('div', { class: 'field', 'data-field': 'interval' },
    h('label', { class: 'field-label', for: intervalId }, 'Every'),
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, intervalInput, intervalUnit),
    h('p', { class: 'field-error', 'data-error-for': 'interval' }),
  );
  intervalInput.setAttribute('name', 'interval');
  const domField = field({ name: 'dayOfMonth', label: 'Day of the month', control: domInput, hint: 'Days 29 to 31 fall on the last day in shorter months.' });
  const endField = field({ name: 'endDate', label: 'Ends on', control: endInput, optional: true, hint: 'Leave blank to repeat with no end date.' });

  const repeatDetails = h('div', { class: 'repeat-details' }, intervalField, weekdayField, domField, endField);

  function readRecurrence() {
    const f = freqSelect.value;
    if (!f) return null;
    return {
      frequency: f,
      interval: intervalInput.value,
      weekdays: weekdayBoxes.map((l) => /** @type {HTMLInputElement} */ (l.querySelector('input'))).filter((i) => i.checked).map((i) => Number(i.value)),
      dayOfMonth: domInput.value,
      endDate: endInput.value || null,
    };
  }

  function syncRepeat() {
    const f = freqSelect.value;
    repeatDetails.hidden = !f;
    weekdayField.hidden = f !== 'weekly';
    domField.hidden = f !== 'monthly';
    const n = Number(intervalInput.value) || 1;
    intervalUnit.textContent = f === 'daily' ? (n === 1 ? 'day' : 'days') : f === 'weekly' ? (n === 1 ? 'week' : 'weeks') : (n === 1 ? 'month' : 'months');
    const rec = readRecurrence();
    summary.textContent = rec
      ? describeRecurrence({ ...rec, interval: Number(rec.interval) || 1, dayOfMonth: Number(rec.dayOfMonth) || 1 })
      : 'Does not repeat';
  }
  for (const el of [freqSelect, intervalInput, domInput, endInput]) el.addEventListener('input', syncRepeat);
  freqSelect.addEventListener('change', syncRepeat);
  weekdayField.addEventListener('change', syncRepeat);

  const durationInput = h('input', { type: 'number', class: 'input', min: 1, max: 1440, step: 1, inputmode: 'numeric', value: init.durationMinutes ? String(init.durationMinutes) : '' });
  const locationInput = textInput({ value: init.location || '', maxlength: 120 });
  const notesInput = textArea({ value: init.notes || '', maxlength: 2000 });
  const locationField = field({ name: 'location', label: 'Location', control: locationInput, optional: true, hint: 'Useful for appointments.' });

  const repeatSection = single ? null : h('section', { class: 'card' },
    h('h2', null, 'Repeat'),
    field({ name: 'frequency', label: 'How often', control: freqSelect }),
    h('p', { class: 'field-error', 'data-error-for': 'recurrence' }),
    repeatDetails,
    summary,
  );

  const scopeBanner = !isNew && task.recurrence
    ? h('div', { class: 'banner banner-info', role: 'note' },
        h('p', null,
          scope === 'one' ? `You are changing only ${formatDateLong(occ.originalDate)}. Other days stay the same.`
            : scope === 'future' ? `You are changing ${formatDateLong(occ.originalDate)} and every later day. Earlier days keep their current details.`
              : 'You are changing every day in this series. Past completions keep the details they had.'))
    : null;

  const form = h('form', {
    class: 'form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      const input = {
        title: titleInput.value,
        category,
        startDate: dateInput.value,
        time: anyTime.checked ? null : timeInput.value || null,
        durationMinutes: durationInput.value,
        location: locationInput.value,
        notes: notesInput.value,
        recurrence: single ? null : readRecurrence(),
      };
      if (!input.time && !anyTime.checked) {
        showErrors(form, { time: 'Enter a time, or tick "Any time of day".' });
        return;
      }
      try {
        if (isNew) {
          await repo.createTask(dog.id, input);
          toast(`"${input.title.trim()}" added`);
          navigate(back, { replace: true });
        } else {
          const res = await repo.editOccurrence(task.id, occ ? occ.originalDate : task.startDate, /** @type {any} */ (scope), input);
          toast('Changes saved');
          navigate(`/task/${encodeURIComponent(res.taskId)}?d=${res.originalDate}`, { replace: true });
        }
      } catch (err) {
        if (err && err.errors) {
          const mapped = { ...err.errors };
          if (mapped.startDate) { mapped.date = mapped.startDate; delete mapped.startDate; }
          showErrors(form, mapped);
        } else {
          toastError(err);
        }
      }
    },
  },
    scopeBanner,
    h('section', { class: 'card' },
      field({ name: 'title', label: 'Task name', control: titleInput, hint: 'For example: Breakfast, Evening walk, Vet checkup.' }),
      categoryField,
      h('div', { class: 'inline-fields' },
        field({ name: 'date', label: single || !freqSelect.value ? 'Date' : 'Starts on', control: dateInput }),
        h('div', { class: 'field', 'data-field': 'time' },
          h('label', { class: 'field-label', for: (timeInput.id = uid('time')) }, 'Time'),
          timeInput,
          h('label', { class: 'checkbox' }, anyTime, h('span', null, 'Any time of day')),
          h('p', { class: 'field-error', 'data-error-for': 'time' }),
        ),
      ),
    ),
    repeatSection,
    h('section', { class: 'card' },
      h('h2', null, 'More details'),
      field({ name: 'durationMinutes', label: 'Duration in minutes', control: durationInput, optional: true }),
      locationField,
      field({ name: 'notes', label: 'Notes', control: notesInput, optional: true }),
    ),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    h('div', { class: 'button-row' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add task' : 'Save changes'),
      h('a', { class: 'btn btn-secondary', href: isNew ? `#${back}` : `#/task/${encodeURIComponent(task.id)}?d=${occ ? occ.originalDate : task.startDate}` }, 'Cancel'),
    ),
  );
  timeInput.setAttribute('name', 'time');
  dateInput.setAttribute('name', 'date');
  syncRepeat();

  /** Fills the form with a monthly preventive-medication preset. @param {string} id */
  function applyPreset(id) {
    const p = medPresetTask(id, isValidDate(dateInput.value) ? dateInput.value : today());
    titleInput.value = p.title;
    category = 'medication';
    const radio = /** @type {HTMLInputElement|null} */ (categoryField.querySelector('input[value="medication"]'));
    if (radio) radio.checked = true;
    freqSelect.value = 'monthly';
    intervalInput.value = '1';
    domInput.value = String(p.recurrence.dayOfMonth);
    if (!notesInput.value.trim()) notesInput.value = p.notes;
    syncRepeat();
    toast(`${p.title} filled in. Check the date, then press Add task.`, { type: 'info' });
    titleInput.focus();
  }
  const presetCard = isNew
    ? h('section', { class: 'card', 'aria-labelledby': 'preset-h' },
        h('h2', { id: 'preset-h' }, 'Quick add: preventive medication'),
        h('p', { class: 'muted small' }, 'Fills in a monthly reminder. Ask your veterinarian which product and dose to use.'),
        h('div', { class: 'chips' }, MED_PRESETS.map((p) =>
          h('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-preset': p.id, onClick: () => applyPreset(p.id) }, p.label))),
      )
    : null;

  const title = isNew ? 'Add a care task' : 'Edit task';
  return h('section', { class: 'page', dataset: { title } },
    isNew ? backLink(`#${back}`, 'Back') : backLink(`#/task/${encodeURIComponent(task.id)}?d=${occ ? occ.originalDate : task.startDate}`, 'Back to task'),
    h('h1', null, title),
    presetCard,
    form,
  );
}
