// @ts-check
// Add or edit a care task. For repeating tasks the scope (one day, this and
// future, or all) comes from the details screen.
import { h, uid } from '../../lib/dom.js';
import { today, isValidDate, weekday, parts, formatDateLong, weekdayName } from '../../lib/dates.js';
import { describeRecurrence } from '../../lib/recurrence.js';
import { CATEGORIES, categoryLabel, validateTask, CARE_ITEMS, CARE_ITEM_BOTH, CARE_ITEM_IDS, careItemLabel } from '../../lib/validate.js';
import { field, chipGroup, textInput, textArea, showErrors, selectInput } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { backLink, missing } from '../common.js';
import { preventionTask } from '../../data/seed.js';

/** @param {any} ctx */
export async function taskFormView(ctx) {
  const { app, params, query, navigate } = ctx;
  const { repo, dog, user } = app;
  const teacher = user.role === 'teacher';
  const isNew = !params.id;
  /** @type {any} */
  let task = null;
  /** @type {any} */
  let occ = null;
  let scope = ['one', 'future', 'all'].includes(query.scope) ? query.scope : 'all';
  const back = query.back && query.back.startsWith('/') && !query.back.startsWith('//') ? query.back : '/calendar';
  /** Data-layer error names to form field names ("startDate" is the Due date field). @param {Record<string,string>} errors */
  const formErrors = (errors) => Object.fromEntries(Object.entries(errors).map(([k, v]) => [k === 'startDate' ? 'date' : k, v]));
  /** The task's details page, keeping where the person came from. @param {string} id @param {string} d */
  const detailPath = (id, d) => `/task/${encodeURIComponent(id)}?d=${d}&back=${encodeURIComponent(back)}`;

  if (!isNew) {
    task = await repo.getTask(params.id);
    if (!task || task.archivedAt) return missing('Task not found', 'This task no longer exists.', '#/calendar', 'Go to Calendar');
    if (!(await repo.taskAbilities(task)).manage) {
      return missing('Only a teacher can change this task', 'This task was set up by a teacher. You can still tick it off and leave a comment on it.', `#/task/${encodeURIComponent(task.id)}`, 'Back to task');
    }
    if (isValidDate(query.d)) occ = await repo.getOccurrence(task.id, query.d);
    if (!task.recurrence) scope = 'all';
    if (scope !== 'all' && !occ) scope = 'all';
  }
  const single = scope === 'one';

  // Home's "Add to calendar" for a monthly prevention item fills in the whole
  // task: name, Medication, the manual's rule, and monthly on that day.
  const careItem = isNew ? (CARE_ITEM_IDS.includes(query.care) ? query.care : null) : (CARE_ITEM_IDS.includes(task.careItem) ? task.careItem : null);
  const careStart = isValidDate(query.date) ? query.date : today();
  // Initial values
  const init = isNew && careItem
    ? { ...preventionTask(careItem, careStart), durationMinutes: null, location: '' }
    : isNew
    ? {
        // A Standard Task's "Add to calendar" fills in the title and description.
        title: typeof query.title === 'string' ? query.title.slice(0, 80) : '',
        category: CATEGORIES.some((c) => c.id === query.category) ? query.category : '',
        startDate: isValidDate(query.date) ? query.date : today(),
        time: null, durationMinutes: null, location: '',
        notes: typeof query.notes === 'string' ? query.notes.slice(0, 2000) : '',
        recurrence: null,
        // A command's "Add to calendar" makes a Training task for it.
        commandId: typeof query.command === 'string' ? query.command : null,
        targetReps: null, targetMinutes: null,
      }
    : single
      ? { ...task, title: occ.title, notes: occ.notes, location: occ.location, durationMinutes: occ.durationMinutes, startDate: occ.date, time: occ.time, recurrence: null }
      : scope === 'future'
        ? { ...task, startDate: occ.originalDate }
        : { ...task };

  const r = init.recurrence || null;
  const students = teacher ? await repo.listStudents() : [];
  const commands = (await repo.listCommands()).filter((/** @type {any} */ c) => app.settings.showSampleContent || !c.isSample || c.id === init.commandId);
  if (isNew && init.commandId && commands.some((/** @type {any} */ c) => c.id === init.commandId)) {
    init.category = 'training';
    if (!init.title) init.title = `Practice ${commands.find((/** @type {any} */ c) => c.id === init.commandId).name}`.slice(0, 80);
  }
  const presetAssignee = isNew
    ? (students.some((/** @type {any} */ s) => s.id === query.assignee) ? query.assignee : '')
    : (task.assigneeId || '');

  // --- Controls
  const titleInput = textInput({ value: init.title, maxlength: 80, autocomplete: 'off' });
  let category = init.category;
  const categoryField = chipGroup({
    name: 'category', legend: 'Category', value: category,
    options: CATEGORIES.map((c) => ({ value: c.id, label: c.label })),
    onChange: (v) => { category = v; syncTraining(); },
  });

  // Training: which command, and the daily goal (the weekly homework format:
  // how many times and/or minutes each day).
  const commandSelect = selectInput([{ value: '', label: 'Choose a command…' }, ...commands.map((/** @type {any} */ c) => ({ value: c.id, label: c.name }))], { value: init.commandId || '' });
  commandSelect.value = init.commandId && commands.some((/** @type {any} */ c) => c.id === init.commandId) ? init.commandId : '';
  commandSelect.addEventListener('change', () => {
    const c = commands.find((/** @type {any} */ x) => x.id === commandSelect.value);
    // Name an untitled task after the command.
    if (c && !titleInput.value.trim()) titleInput.value = `Practice ${c.name}`.slice(0, 80);
  });
  const repsInput = h('input', { type: 'number', class: 'input', min: 1, max: 999, step: 1, inputmode: 'numeric', value: init.targetReps ? String(init.targetReps) : '' });
  const goalMinutesInput = h('input', { type: 'number', class: 'input', min: 1, max: 600, step: 1, inputmode: 'numeric', value: init.targetMinutes ? String(init.targetMinutes) : '' });
  const trainingFields = single
    ? (task && task.category === 'training'
        ? h('div', { class: 'field' }, h('p', { class: 'field-label' }, 'Command and daily goal'),
            h('p', null, [commands.find((/** @type {any} */ c) => c.id === task.commandId)?.name || 'No command chosen',
              task.targetReps ? `${task.targetReps} times a day` : null, task.targetMinutes ? `${task.targetMinutes} minutes a day` : null].filter(Boolean).join(' · ')))
        : null)
    : h('div', { class: 'training-fields', 'data-training-fields': '' },
        field({ name: 'commandId', label: 'Command to practice', control: commandSelect, hint: 'From the Library. Marking a day done can add it to that command\'s practice log.' }),
        h('div', { class: 'inline-fields' },
          field({ name: 'targetReps', label: 'How many times each day', control: repsInput, optional: true, hint: 'Like the homework sheet: how many times to do it.' }),
          field({ name: 'targetMinutes', label: 'Minutes each day', control: goalMinutesInput, optional: true }),
        ),
      );
  function syncTraining() {
    if (trainingFields && !single) trainingFields.hidden = category !== 'training';
  }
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
  const endInput = h('input', { type: 'date', class: 'input', value: r?.endDate || '', 'data-empty-label': 'No end date' });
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
  freqSelect.addEventListener('change', () => { dateLabel.textContent = freqSelect.value ? 'Starts on' : 'Due date'; });
  weekdayField.addEventListener('change', syncRepeat);

  const durationInput = h('input', { type: 'number', class: 'input', min: 1, max: 1440, step: 1, inputmode: 'numeric', value: init.durationMinutes ? String(init.durationMinutes) : '' });
  const locationInput = textInput({ value: init.location || '', maxlength: 120 });
  const notesInput = textArea({ value: init.notes || '', maxlength: 2000, rows: 4 });
  const locationField = field({ name: 'location', label: 'Location', control: locationInput, optional: true, hint: 'Useful for appointments.' });

  // Who the task is for. Teachers pick a student or everyone; a student's own
  // tasks are always for themselves.
  // Category and who the task is for belong to the whole series, so a
  // "this day only" edit shows them without letting them be changed.
  const assigneeSelect = teacher && !single
    ? selectInput([{ value: '', label: 'Everyone (all students)' }, ...students.map((/** @type {any} */ s) => ({ value: s.id, label: s.name }))], { value: presetAssignee })
    : null;
  if (assigneeSelect && presetAssignee && !students.some((/** @type {any} */ s) => s.id === presetAssignee)) {
    // Assigned to an account that was turned off: keep showing it until changed.
    assigneeSelect.appendChild(h('option', { value: presetAssignee }, `${app.people.get(presetAssignee)?.name || 'Former student'} (turned off)`));
    assigneeSelect.value = presetAssignee;
  }
  // What the task counts as on Home's "Monthly prevention". It belongs to the
  // whole series, like the category.
  const careSelect = teacher && !single
    ? selectInput([{ value: '', label: 'Nothing (an ordinary task)' }, ...[...CARE_ITEMS, CARE_ITEM_BOTH].map((c) => ({ value: c.id, label: c.label }))], { value: careItem || '' })
    : null;
  const careField = careSelect
    ? field({ name: 'careItem', label: 'Counts as', control: careSelect, hint: 'Heartworm and flea/tick prevention show on Home under "Monthly prevention". Marking a day done records a dose. Choose all-in-one for one product that covers both.' })
    : careItem
      ? h('div', { class: 'field' }, h('p', { class: 'field-label' }, 'Counts as'), h('p', null, careItemLabel(careItem)))
      : null;
  const assignedText = !teacher ? `You (${user.name})`
    : task && task.assigneeId ? (app.people.get(task.assigneeId)?.name || 'Former student') : 'Everyone (all students)';
  const assigneeField = assigneeSelect
    ? field({ name: 'assigneeId', label: 'Assigned to', control: assigneeSelect, hint: students.length ? 'The student sees it in their calendar. "Everyone" shows it to all students.' : 'Add students on the Students page to assign tasks to one person.' })
    : h('div', { class: 'field' }, h('p', { class: 'field-label' }, 'Assigned to'), h('p', null, assignedText));
  const seriesNote = single
    ? h('p', { class: 'field-hint' }, 'Category and who it is for apply to every day of this task. To change them, edit "This and future days" or "Every day in the series".')
    : null;
  const categoryShown = single
    ? h('div', { class: 'field' }, h('p', { class: 'field-label' }, 'Category'), h('p', null, h('span', { class: `cat cat-${task.category}` }, categoryLabel(task.category))))
    : categoryField;
  const dateLabel = h('span', null, single || !(init.recurrence) ? 'Due date' : 'Starts on');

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

  const submitButton = h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Save task' : 'Save changes');
  let saving = false;
  const form = h('form', {
    class: 'form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      // One save at a time, so a double tap never makes two tasks.
      if (saving) return;
      const input = {
        title: titleInput.value,
        category,
        startDate: dateInput.value,
        time: anyTime.checked ? null : timeInput.value || null,
        durationMinutes: durationInput.value,
        location: locationInput.value,
        notes: notesInput.value,
        recurrence: single ? null : readRecurrence(),
        ...(assigneeSelect ? { assigneeId: assigneeSelect.value || null } : {}),
        // Teachers choose what the task counts as. Students never change it;
        // the data layer keeps the saved value for them.
        ...(careSelect ? { careItem: careSelect.value || null } : {}),
        ...(single ? {} : category === 'training'
          ? { commandId: commandSelect.value || null, targetReps: repsInput.value, targetMinutes: goalMinutesInput.value }
          : { commandId: null, targetReps: null, targetMinutes: null }),
      };
      if (!single && category === 'training' && !commandSelect.value && commands.length) {
        const { errors } = validateTask(input);
        showErrors(form, formErrors({ ...errors, commandId: 'Choose which command to practice.' }));
        return;
      }
      if (!input.time && !anyTime.checked) {
        // Show every problem at once, not only the missing time.
        const { errors } = validateTask({ ...input, time: null });
        showErrors(form, formErrors({ ...errors, time: 'Enter a time, or tick "Any time of day".' }));
        return;
      }
      saving = true;
      submitButton.disabled = true;
      submitButton.setAttribute('aria-busy', 'true');
      try {
        if (isNew) {
          await repo.createTask(dog.id, input);
          toast(`"${input.title.trim()}" added`);
          navigate(back, { replace: true });
        } else {
          const res = await repo.editOccurrence(task.id, occ ? occ.originalDate : task.startDate, /** @type {any} */ (scope), input);
          toast('Changes saved');
          navigate(detailPath(res.taskId, res.originalDate), { replace: true });
        }
      } catch (err) {
        // Only a failed save unlocks the form. After a successful save the
        // screen is leaving, and a second tap must not save again.
        saving = false;
        submitButton.disabled = false;
        submitButton.removeAttribute('aria-busy');
        if (err && err.errors) {
          showErrors(form, formErrors(err.errors));
        } else {
          toastError(err);
        }
      }
    },
  },
    scopeBanner,
    h('section', { class: 'card' },
      field({ name: 'title', label: 'Title', control: titleInput, hint: 'For example: Practice Rise & Steady, Evening walk, Vet checkup.' }),
      field({ name: 'notes', label: 'Description', control: notesInput, optional: true, hint: 'What to do, and anything the student should know.' }),
      categoryShown,
      trainingFields,
      careField,
      assigneeField,
      seriesNote,
      h('div', { class: 'inline-fields' },
        field({ name: 'date', label: 'Due date', control: dateInput }),
        h('div', { class: 'field', 'data-field': 'time' },
          h('label', { class: 'field-label', for: (timeInput.id = uid('time')) }, 'Time'),
          timeInput,
          h('label', { class: 'checkbox' }, anyTime, h('span', null, 'Any time of day')),
          h('p', { class: 'field-error', 'data-error-for': 'time', id: `${timeInput.id}-err` }),
        ),
      ),
    ),
    repeatSection,
    h('section', { class: 'card' },
      h('h2', null, 'More details'),
      field({ name: 'durationMinutes', label: 'Duration in minutes', control: durationInput, optional: true }),
      locationField,
    ),
    h('p', { class: 'field-error form-error-summary', role: 'alert' }),
    h('div', { class: 'button-row' },
      submitButton,
      h('a', { class: 'btn btn-secondary', href: isNew ? `#${back}` : `#${detailPath(task.id, occ ? occ.originalDate : task.startDate)}` }, 'Cancel'),
    ),
  );
  timeInput.setAttribute('name', 'time');
  timeInput.setAttribute('aria-describedby', `${timeInput.id}-err`);
  dateInput.setAttribute('name', 'date');
  syncTraining();
  // The date field's label follows whether the task repeats.
  const dateLabelEl = form.querySelector('[data-field="date"] .field-label');
  if (dateLabelEl) { dateLabelEl.textContent = ''; dateLabelEl.appendChild(dateLabel); }
  syncRepeat();

  const title = isNew ? (query.date && isValidDate(query.date) ? `Add a task for ${formatDateLong(query.date)}` : 'Add a task') : 'Edit task';
  return h('section', { class: 'page', dataset: { title } },
    isNew ? backLink(`#${back}`, 'Back') : backLink(`#${detailPath(task.id, occ ? occ.originalDate : task.startDate)}`, 'Back to task'),
    h('h1', null, title),
    form,
  );
}
