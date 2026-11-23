// @ts-check
// Weekly homework: practice per command per day against the assigned
// homework, the behavior checklist, and a printable sheet for the trainer.
import { h } from '../../lib/dom.js';
import { today, addDays, compare, dateRange, startOfWeek, isValidDate, formatDate, weekdayName, weekday } from '../../lib/dates.js';
import { RESULTS } from '../../lib/validate.js';
import { summarizeWeek, weekTargets, dayMeetsHomework } from '../../lib/homework.js';
import { icon } from '../icons.js';
import { openDialog, confirmDialog } from '../dialog.js';
import { field, chipGroup, textArea, textInput, selectInput, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, progressBar } from '../common.js';

/** @param {{repsPerDay?:number|null, minutesPerDay?:number|null}|null|undefined} hw */
export function describeHomework(hw) {
  if (!hw) return '';
  const parts = [];
  if (hw.repsPerDay) parts.push(`${hw.repsPerDay} rep${hw.repsPerDay === 1 ? '' : 's'}`);
  if (hw.minutesPerDay) parts.push(`${hw.minutesPerDay} min`);
  return `${parts.join(' and ')} a day`;
}

/** @param {{reps:number, minutes:number}|undefined} d */
function cellText(d) {
  if (!d) return '–';
  const parts = [];
  if (d.reps) parts.push(`${d.reps} reps`);
  if (d.minutes) parts.push(`${d.minutes} min`);
  return parts.length ? parts.join(' · ') : 'Done';
}

/** @param {any} ctx */
export async function homeworkView(ctx) {
  const { app, query } = ctx;
  const { repo, dog, settings } = app;
  const t = today();
  const weekStart = startOfWeek(isValidDate(query.week) ? query.week : t, settings.firstDayOfWeek);
  const days = dateRange(weekStart, addDays(weekStart, 6));
  const weekEnd = days[6];

  const [commands, progress, sessions, behaviors, checks, people, personId] = await Promise.all([
    repo.listCommands(), repo.progressMap(dog.id), repo.listSessions(dog.id),
    repo.listBehaviors(), repo.listBehaviorChecks(dog.id, weekStart, weekEnd),
    repo.listPeople({ includeArchived: true }), repo.currentPersonId(dog),
  ]);
  const personName = (/** @type {string|null|undefined} */ id) => people.find((/** @type {any} */ p) => p.id === id)?.name || '';
  const cmdById = new Map(commands.map((/** @type {any} */ c) => [c.id, c]));
  const week = summarizeWeek(sessions, days);
  const assigned = commands.filter((/** @type {any} */ c) => progress.get(c.id)?.homework);
  const extra = [...week.keys()].filter((id) => !progress.get(id)?.homework && cmdById.has(id)).map((id) => cmdById.get(id));
  const rows = [...assigned, ...extra];
  const checked = new Set(checks.map((/** @type {any} */ c) => `${c.behaviorId}|${c.date}`));
  const weekLabel = `${formatDate(weekStart, { month: 'short', day: 'numeric' })} to ${formatDate(weekEnd, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  /** @param {string} d */
  const dayHead = (d) => h('th', { scope: 'col', class: d === t ? 'is-today' : null },
    h('span', null, weekdayName(weekday(d), 'short')), h('span', { class: 'muted small' }, formatDate(d, { month: 'numeric', day: 'numeric' })));

  // --- Logging practice from a cell
  /** @param {any} cmd @param {string} date */
  async function quickLog(cmd, date) {
    const reps = h('input', { type: 'number', class: 'input', min: 1, max: 500, step: 1, inputmode: 'numeric' });
    const minutes = h('input', { type: 'number', class: 'input', min: 1, max: 240, step: 1, inputmode: 'numeric' });
    let result = 'okay';
    const resultGroup = chipGroup({ name: 'result', legend: 'How did it go?', value: result, options: RESULTS.map((r) => ({ value: r.id, label: r.label })), onChange: (v) => { result = v; } });
    const note = textArea({ rows: 2, maxlength: 2000 });
    const hw = progress.get(cmd.id)?.homework;
    const body = h('div', null,
      hw ? h('p', { class: 'muted' }, `Homework: ${describeHomework(hw)}.`) : null,
      field({ name: 'reps', label: 'Repetitions', control: reps, optional: true }),
      field({ name: 'durationMinutes', label: 'Minutes practiced', control: minutes, optional: true }),
      resultGroup,
      field({ name: 'note', label: 'Note', control: note, optional: true }),
      personId ? h('p', { class: 'muted small' }, `Recorded for ${personName(personId)}.`) : null,
    );
    let saved = false;
    await openDialog({
      title: `${cmd.name}: ${formatDate(date, { weekday: 'long', month: 'short', day: 'numeric' })}`,
      body,
      actions: [{ label: 'Cancel', value: null }, { label: 'Save practice', value: 'save', variant: 'primary', submit: true }],
      onAction: async (value) => {
        if (value !== 'save') return true;
        try {
          await repo.logSession(dog.id, cmd.id, { practicedOn: date, reps: reps.value, durationMinutes: minutes.value, result, note: note.value, handlerId: personId });
          saved = true;
          return true;
        } catch (err) {
          if (err && err.errors) { showErrors(body, err.errors); return false; }
          toastError(err);
          return false;
        }
      },
    });
    if (saved) { toast('Practice logged'); ctx.refresh(); }
  }

  // --- Assigning homework
  /** @param {any} [preset] */
  async function assignHomework(preset) {
    const visible = commands.filter((/** @type {any} */ c) => settings.showSampleContent || !c.isSample || c.id === preset?.id);
    const cmdSelect = selectInput(visible.map((/** @type {any} */ c) => ({ value: c.id, label: c.name })));
    if (preset) cmdSelect.value = preset.id;
    const current = () => progress.get(cmdSelect.value)?.homework || null;
    const reps = h('input', { type: 'number', class: 'input', min: 1, max: 200, step: 1, inputmode: 'numeric' });
    const minutes = h('input', { type: 'number', class: 'input', min: 1, max: 240, step: 1, inputmode: 'numeric' });
    const fill = () => {
      const hw = current();
      reps.value = hw?.repsPerDay ? String(hw.repsPerDay) : '';
      minutes.value = hw?.minutesPerDay ? String(hw.minutesPerDay) : '';
    };
    cmdSelect.addEventListener('change', fill);
    fill();
    const body = h('div', null,
      field({ name: 'commandId', label: 'Command', control: cmdSelect }),
      field({ name: 'repsPerDay', label: 'Repetitions a day', control: reps, optional: true }),
      field({ name: 'minutesPerDay', label: 'Minutes a day', control: minutes, optional: true }),
      h('p', { class: 'muted small' }, 'Fill in one or both. Homework is kept for this dog only.'),
    );
    let changed = '';
    const actions = [{ label: 'Cancel', value: null }];
    if (preset && progress.get(preset.id)?.homework) actions.push({ label: 'Remove homework', value: 'remove', variant: 'danger' });
    actions.push({ label: 'Save homework', value: 'save', variant: 'primary', submit: true });
    await openDialog({
      title: preset ? `Homework: ${preset.name}` : 'Assign homework',
      body,
      actions,
      onAction: async (value) => {
        if (!value) return true;
        try {
          await repo.setHomework(dog.id, cmdSelect.value, value === 'remove' ? null : { repsPerDay: reps.value, minutesPerDay: minutes.value });
          changed = value;
          return true;
        } catch (err) {
          if (err && err.errors) { showErrors(body, err.errors); return false; }
          toastError(err);
          return false;
        }
      },
    });
    if (changed) { toast(changed === 'remove' ? 'Homework removed' : 'Homework saved'); ctx.refresh(); }
  }

  const homeworkTable = rows.length
    ? h('div', { class: 'sheet-scroll' },
        h('table', { class: 'sheet' },
          h('caption', { class: 'sr-only' }, `Practice for each command, ${weekLabel}`),
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Command'), days.map(dayHead), h('th', { scope: 'col' }, 'Week'))),
          h('tbody', null, rows.map((/** @type {any} */ c) => {
            const hw = progress.get(c.id)?.homework || null;
            const row = week.get(c.id);
            const target = weekTargets(hw);
            const metDays = days.filter((d) => dayMeetsHomework(row?.days[d], hw)).length;
            return h('tr', { 'data-command': c.id },
              h('th', { scope: 'row' },
                h('a', { href: `#/training/${encodeURIComponent(c.id)}` }, c.name),
                h('span', { class: 'muted small' }, hw ? describeHomework(hw) : 'No homework set'),
                h('button', { type: 'button', class: 'btn btn-ghost btn-small no-print', 'aria-label': `Change homework for ${c.name}`, onClick: () => assignHomework(c) }, icon('edit'), 'Change'),
              ),
              days.map((d) => {
                const day = row?.days[d];
                const met = dayMeetsHomework(day, hw);
                const label = `${c.name}, ${formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${day ? cellText(day) : 'nothing logged'}${met ? ', homework done' : ''}`;
                return h('td', { class: [met ? 'met' : null, d === t ? 'is-today' : null] },
                  compare(d, t) > 0
                    ? h('span', { class: 'hw-value muted', 'aria-label': `${label}. This day has not happened yet.` }, '–')
                    : h('button', { type: 'button', class: 'cell-btn', 'aria-label': `${label}. Log practice.`, onClick: () => quickLog(c, d) },
                        met ? icon('check') : null, h('span', { class: 'hw-value' }, cellText(day))));
              }),
              h('td', { class: 'week-total' },
                h('span', { class: 'hw-value' }, cellText(row)),
                hw ? h('span', { class: 'muted small hw-value' }, `${metDays} of 7 days`) : null,
                target.reps ? progressBar(Math.min(row?.reps || 0, target.reps), target.reps, `${c.name} repetitions this week`) : null,
                !target.reps && target.minutes ? progressBar(Math.min(row?.minutes || 0, target.minutes), target.minutes, `${c.name} minutes this week`) : null,
              ),
            );
          })),
        ))
    : h('div', { class: 'empty' },
        h('p', null, 'No homework yet. Assign daily repetitions or minutes for a command, then log practice right here.'));

  const homeworkCard = h('section', { class: 'card', 'aria-labelledby': 'hw-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'hw-h' }, 'Training homework'),
      h('button', { type: 'button', class: 'btn btn-secondary btn-small no-print', onClick: () => assignHomework() }, icon('plus'), 'Assign homework'),
    ),
    homeworkTable,
    rows.length ? h('p', { class: 'muted small no-print' }, 'Tap a day to log practice. A check mark means that day met the homework.') : null,
  );

  // --- Behavior checklist
  /** @param {any} b @param {string} d */
  const box = (b, d) => {
    const on = checked.has(`${b.id}|${d}`);
    const future = compare(d, t) > 0;
    return h('td', { class: d === t ? 'is-today' : null },
      h('label', { class: 'bx' },
        h('input', {
          type: 'checkbox', checked: on, disabled: future,
          'aria-label': `${b.name}, ${formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}`,
          onChange: async (/** @type {Event} */ e) => {
            const input = /** @type {HTMLInputElement} */ (e.target);
            try {
              await repo.setBehaviorCheck(dog.id, b.id, d, input.checked, personId);
              if (input.checked) checked.add(`${b.id}|${d}`); else checked.delete(`${b.id}|${d}`);
              const count = days.filter((x) => checked.has(`${b.id}|${x}`)).length;
              const cell = input.closest('tr')?.querySelector('.bx-count');
              if (cell) cell.textContent = `${count} of 7`;
            } catch (err) {
              input.checked = !input.checked;
              toastError(err);
            }
          },
        })));
  };

  async function editBehaviors() {
    const nameInput = textInput({ maxlength: 80, autocomplete: 'off' });
    const list = h('ul', { class: 'simple-list' }, behaviors.map((/** @type {any} */ b) =>
      h('li', null, h('span', null, b.name),
        h('button', {
          type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': `Remove ${b.name}`,
          onClick: async (/** @type {Event} */ e) => {
            const ok = await confirmDialog({ title: `Remove "${b.name}"?`, message: 'It leaves the checklist. Past ticks are kept.', confirmLabel: 'Remove' });
            if (!ok) return;
            try {
              await repo.archiveBehavior(b.id);
              /** @type {HTMLElement} */ (e.target).closest('li')?.remove();
              changed = true;
            } catch (err) { toastError(err); }
          },
        }, icon('trash'), 'Remove'))));
    const body = h('div', null,
      field({ name: 'name', label: 'Add a behavior', control: nameInput, hint: 'For example: Settles on a mat during meals.' }),
      h('h3', { class: 'section-title' }, 'On the checklist'),
      list,
    );
    let changed = false;
    await openDialog({
      title: 'Edit behavior checklist',
      body,
      actions: [{ label: 'Done', value: null }, { label: 'Add', value: 'add', variant: 'primary', submit: true }],
      onAction: async (value) => {
        if (value !== 'add') return true;
        try {
          const b = await repo.saveBehavior({ name: nameInput.value });
          list.appendChild(h('li', null, h('span', null, b.name)));
          nameInput.value = '';
          showErrors(body, {});
          nameInput.focus();
          changed = true;
        } catch (err) {
          if (err && err.errors) showErrors(body, err.errors);
          else toastError(err);
        }
        return false;
      },
    });
    if (changed) ctx.refresh();
  }

  const behaviorCard = h('section', { class: 'card', 'aria-labelledby': 'bx-h' },
    h('div', { class: 'card-header' },
      h('h2', { id: 'bx-h' }, 'Behavior checklist'),
      h('button', { type: 'button', class: 'btn btn-secondary btn-small no-print', onClick: editBehaviors }, icon('edit'), 'Edit list'),
    ),
    behaviors.length
      ? h('div', { class: 'sheet-scroll' },
          h('table', { class: 'sheet' },
            h('caption', { class: 'sr-only' }, `Behaviors seen each day, ${weekLabel}`),
            h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Behavior'), days.map(dayHead), h('th', { scope: 'col' }, 'Week'))),
            h('tbody', null, behaviors.map((/** @type {any} */ b) =>
              h('tr', { 'data-behavior': b.id },
                h('th', { scope: 'row' }, b.name),
                days.map((d) => box(b, d)),
                h('td', { class: 'week-total' }, h('span', { class: 'bx-count hw-value' }, `${days.filter((d) => checked.has(`${b.id}|${d}`)).length} of 7`)),
              ))),
          ))
      : h('div', { class: 'empty' }, h('p', null, 'The checklist is empty. Use Edit list to add behaviors to watch for.')),
    behaviors.some((/** @type {any} */ b) => b.isSample) ? h('p', { class: 'muted small no-print' }, 'Sample list. Change it to match your trainer\'s checklist.') : null,
  );

  function printSheet(/** @type {boolean} */ blank) {
    document.body.classList.toggle('print-blank', blank);
    const done = () => { document.body.classList.remove('print-blank'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  const link = (/** @type {string} */ d) => `#/homework?week=${d}`;
  const handler = personName(dog.handlerId);
  const trainer = personName(dog.trainerId);

  return h('section', { class: 'page homework-page', dataset: { title: 'Weekly homework' } },
    pageHeader({
      title: 'Weekly homework',
      eyebrow: `${dog.name} · ${weekLabel}`,
      actions: [
        h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => printSheet(false) }, 'Print this week'),
        h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => printSheet(true) }, 'Print blank sheet'),
      ],
    }),
    h('p', { class: 'program-line' },
      h('span', null, h('strong', null, 'Handler: '), handler || 'Not assigned'),
      h('span', null, h('strong', null, 'Trainer: '), trainer || 'Not assigned'),
      personId && personId !== dog.handlerId ? h('span', { class: 'no-print' }, h('strong', null, 'Recording for: '), personName(personId)) : null,
    ),
    h('nav', { class: 'cal-nav no-print', 'aria-label': 'Choose a week' },
      h('a', { class: 'btn btn-secondary', href: link(addDays(weekStart, -7)) }, icon('back'), 'Previous week'),
      weekStart !== startOfWeek(t, settings.firstDayOfWeek) ? h('a', { class: 'btn btn-secondary', href: link(t) }, 'This week') : null,
      h('a', { class: 'btn btn-secondary', href: link(addDays(weekStart, 7)) }, 'Next week', icon('next')),
    ),
    homeworkCard,
    behaviorCard,
    h('div', { class: 'print-only signatures' },
      h('p', null, 'Handler signature: ______________________   Date: __________'),
      h('p', null, 'Trainer signature: ______________________   Date: __________'),
    ),
  );
}
