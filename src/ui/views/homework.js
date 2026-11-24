// @ts-check
// Library, Weekly Homework section: Blue Star's Weekly Homework sheet as a
// form. Each week (Monday to Sunday) a student records, for each task, how
// many times (X) and how many minutes (M) they practiced each day, ticks the
// behaviors and health items they saw, and writes comments or concerns.
// Teachers pick a student, can fill it in with them, and add a review note.
import { h, uid } from '../../lib/dom.js';
import { today, isValidDate, addDays, startOfWeek, formatDate, formatDateLong, isoToLocalDate } from '../../lib/dates.js';
import { HOMEWORK_CHECKS, HOMEWORK_MAX_ROWS, homeworkTotalMinutes } from '../../lib/validate.js';
import { icon } from '../icons.js';
import { field, textInput, textArea, showErrors } from '../forms.js';
import { toast, toastError } from '../toast.js';
import { pageHeader, emptyState, backLink } from '../common.js';
import { librarySubnav } from '../library.js';

/** @param {any} ctx */
export async function homeworkView(ctx) {
  const { app, query } = ctx;
  const { repo, dog, user } = app;
  const teacher = user.role === 'teacher';
  const t = today();
  const weekStart = startOfWeek(isValidDate(query.week) ? query.week : t, 1);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const students = await repo.listStudents();
  const studentId = teacher
    ? (students.some((/** @type {any} */ s) => s.id === query.student) ? query.student : null)
    : user.id;

  /** @param {string} w @param {string|null} s */
  const weekHref = (w, s = studentId) => `#/library/homework?week=${w}${teacher && s ? `&student=${encodeURIComponent(s)}` : ''}`;
  const weekTitle = `${formatDate(weekStart, { month: 'short', day: 'numeric' })} – ${formatDate(days[6], { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const header = pageHeader({
    title: 'Weekly Homework',
    eyebrow: 'Library',
    actions: studentId ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => window.print() }, icon('print'), 'Print') : null,
  });
  const weekNav = h('div', { class: 'cal-toolbar' },
    h('div', { class: 'cal-nav' },
      h('a', { class: 'btn btn-secondary btn-small', href: weekHref(addDays(weekStart, -7)), 'aria-label': 'Previous week' }, icon('back'), h('span', null, 'Previous')),
      h('a', { class: 'btn btn-secondary btn-small', href: weekHref(startOfWeek(t, 1)) }, 'This week'),
      h('a', { class: 'btn btn-secondary btn-small', href: weekHref(addDays(weekStart, 7)), 'aria-label': 'Next week' }, h('span', null, 'Next'), icon('next')),
    ),
    h('p', { class: 'hw-week', 'aria-live': 'polite' }, h('strong', null, `Week of ${weekTitle}`)),
  );

  // Teachers choose whose sheet to open.
  if (teacher && !studentId) {
    const sheets = await repo.listHomework(dog.id);
    const thisWeek = new Map(sheets.filter((/** @type {any} */ hw) => hw.weekStart === weekStart).map((/** @type {any} */ hw) => [hw.studentId, hw]));
    return h('section', { class: 'page', dataset: { title: 'Weekly Homework' } },
      header,
      librarySubnav('homework'),
      weekNav,
      students.length
        ? h('section', { class: 'card', 'aria-labelledby': 'hw-students-h' },
            h('h2', { id: 'hw-students-h' }, 'Choose a student'),
            h('ul', { class: 'simple-list' }, students.map((/** @type {any} */ s) => {
              const hw = thisWeek.get(s.id);
              return h('li', null,
                h('a', { href: weekHref(weekStart, s.id), 'data-student': s.username }, s.name),
                h('span', { class: 'muted' }, hw
                  ? `${homeworkTotalMinutes(hw)} minutes recorded${hw.reviewedAt ? ' · reviewed' : ' · waiting for review'}`
                  : 'Not started'),
              );
            })),
          )
        : emptyState('Add students on the Students page, then each one can fill in a weekly homework sheet.', h('a', { class: 'btn btn-primary', href: '#/people' }, icon('users'), 'Students')),
    );
  }
  const student = teacher ? students.find((/** @type {any} */ s) => s.id === studentId) : user;
  const [existing, standard] = await Promise.all([
    repo.getHomework(dog.id, /** @type {string} */ (studentId), weekStart),
    repo.listStandardTasks(),
  ]);
  /** @type {any} */
  const hw = existing || { team: '', comments: '', checks: [], rows: [], review: '' };

  // --- Team, checks, comments
  const team = textInput({ value: hw.team || '', maxlength: 120, placeholder: `${student.name} and ${dog.name}` });
  const checkBoxes = new Map();
  /** @param {string} group @param {string} legend */
  const checkGroup = (group, legend) => h('fieldset', { class: 'field hw-checks' },
    h('legend', { class: 'field-label' }, legend),
    h('div', { class: 'chips' }, HOMEWORK_CHECKS.filter((c) => c.group === group).map((c) => {
      const box = h('input', { type: 'checkbox', name: 'checks', value: c.id, checked: (hw.checks || []).includes(c.id) });
      checkBoxes.set(c.id, box);
      return h('label', { class: 'chip' }, box, h('span', null, c.label));
    })),
  );
  const comments = textArea({ value: hw.comments || '', rows: 4, maxlength: 4000 });
  const commentsPrint = h('p', { class: 'pre print-only hw-comments-print' }, hw.comments || '');
  comments.addEventListener('input', () => { commentsPrint.textContent = comments.value; });

  // --- Practice grid: one row per task, X times and M minutes per day.
  /** @type {{id:string, label:string, standardTaskId:string|null, days:Record<string,{times:number, minutes:number}>}[]} */
  const rows = (hw.rows || []).map((/** @type {any} */ r) => ({ ...r, days: { ...(r.days || {}) } }));
  const tbody = h('tbody');
  const total = h('strong', { 'data-total-minutes': '' });
  const errorSummary = h('p', { class: 'field-error form-error-summary', role: 'alert' });

  function readGrid() {
    for (const [i, r] of rows.entries()) {
      const tr = tbody.children[i];
      if (!tr) continue;
      const labelInput = /** @type {HTMLInputElement} */ (tr.querySelector('[data-role="label"]'));
      r.label = labelInput.value;
      for (const d of days) {
        const x = /** @type {HTMLInputElement} */ (tr.querySelector(`[data-day="${d}"][data-kind="times"]`)).value;
        const m = /** @type {HTMLInputElement} */ (tr.querySelector(`[data-day="${d}"][data-kind="minutes"]`)).value;
        if (x === '' && m === '') delete r.days[d];
        else r.days[d] = { times: /** @type {any} */ (x), minutes: /** @type {any} */ (m) };
      }
    }
  }
  function updateTotals() {
    let sum = 0;
    for (const tr of tbody.children) {
      let rowSum = 0;
      for (const inp of tr.querySelectorAll('[data-kind="minutes"]')) {
        const n = Number(/** @type {HTMLInputElement} */ (inp).value);
        if (Number.isInteger(n) && n > 0) rowSum += n;
      }
      const cell = tr.querySelector('[data-row-total]');
      if (cell) cell.textContent = String(rowSum);
      sum += rowSum;
    }
    total.textContent = String(sum);
  }
  function drawGrid() {
    tbody.replaceChildren(...rows.map((r, i) => {
      const labelId = uid('hw-row');
      // On paper the whole task name prints as text; a text box would cut it off.
      const printed = h('span', { class: 'print-only hw-task-print', 'aria-hidden': 'true' }, r.label);
      return h('tr', { 'data-row': String(i) },
        h('th', { scope: 'row', class: 'hw-task' },
          h('label', { class: 'sr-only', for: labelId }, `Task ${i + 1} name`),
          h('input', {
            id: labelId, type: 'text', class: 'input input-compact', 'data-role': 'label', name: `row-${i}`, value: r.label, maxlength: 60,
            onInput: (/** @type {Event} */ e) => { printed.textContent = /** @type {HTMLInputElement} */ (e.target).value; },
          }),
          printed,
        ),
        days.map((d) => {
          const c = r.days[d] || {};
          const dayName = formatDate(d, { weekday: 'long' });
          return h('td', { class: ['hw-cell', d === t && 'is-today'] },
            h('span', { class: 'hw-pair' },
              h('input', { type: 'number', class: 'input hw-num', inputmode: 'numeric', min: 0, max: 999, step: 1, 'data-day': d, 'data-kind': 'times', name: `cell-${i}-${d}-times`, value: c.times ? String(c.times) : '', 'aria-label': `${r.label || `Task ${i + 1}`}, ${dayName}: times`, placeholder: 'X' }),
              h('span', { class: 'hw-slash', 'aria-hidden': 'true' }, '/'),
              h('input', { type: 'number', class: 'input hw-num', inputmode: 'numeric', min: 0, max: 600, step: 1, 'data-day': d, 'data-kind': 'minutes', name: `cell-${i}-${d}-minutes`, value: c.minutes ? String(c.minutes) : '', 'aria-label': `${r.label || `Task ${i + 1}`}, ${dayName}: minutes`, placeholder: 'M' }),
            ),
          );
        }),
        h('td', { class: 'hw-row-total', 'data-row-total': '' }, '0'),
        h('td', { class: 'hw-remove' },
          h('button', {
            type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': `Remove ${r.label || `task ${i + 1}`}`,
            onClick: () => { readGrid(); rows.splice(i, 1); drawGrid(); /** @type {HTMLElement|null} */ (addSelect).focus(); },
          }, icon('close')),
        ),
      );
    }));
    updateTotals();
  }
  tbody.addEventListener('input', updateTotals);

  const addSelect = h('select', { class: 'input input-compact', 'aria-label': 'Task to add' },
    h('option', { value: '' }, 'Choose a standard task…'),
    standard.map((/** @type {any} */ s) => h('option', { value: s.id }, s.name)),
    h('option', { value: '__custom' }, 'Other task (type its name)'),
  );
  const addRow = h('button', {
    type: 'button', class: 'btn btn-secondary btn-small',
    onClick: () => {
      readGrid();
      if (rows.length >= HOMEWORK_MAX_ROWS) { toast(`Up to ${HOMEWORK_MAX_ROWS} tasks per week.`, { type: 'info' }); return; }
      const st = standard.find((/** @type {any} */ s) => s.id === addSelect.value);
      rows.push({ id: `row-${Date.now().toString(36)}-${rows.length}`, label: st ? st.name : '', standardTaskId: st ? st.id : null, days: {} });
      drawGrid();
      const last = /** @type {HTMLElement|null} */ (tbody.lastElementChild?.querySelector(st ? `[data-day="${days[0]}"]` : '[data-role="label"]') || null);
      last?.focus();
      addSelect.value = '';
    },
  }, icon('plus'), 'Add task row');

  const grid = h('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Practice by day' },
    h('table', { class: 'hw-table', 'aria-describedby': 'hw-xm-hint' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, 'Task'),
        days.map((d) => h('th', { scope: 'col', class: d === t ? 'is-today' : null }, formatDate(d, { weekday: 'short' }), h('span', { class: 'hw-date' }, formatDate(d, { month: 'numeric', day: 'numeric' })))),
        h('th', { scope: 'col' }, 'Minutes'),
        h('th', { scope: 'col', class: 'hw-remove' }, h('span', { class: 'sr-only' }, 'Remove')),
      )),
      tbody,
    ),
  );
  drawGrid();

  const save = h('button', { type: 'submit', class: 'btn btn-primary', 'data-action': 'save-homework' }, 'Save homework');
  let saving = false;
  const form = h('form', {
    class: 'form hw-form',
    novalidate: true,
    onSubmit: async (/** @type {Event} */ e) => {
      e.preventDefault();
      if (saving) return;
      readGrid();
      saving = true; save.disabled = true; save.setAttribute('aria-busy', 'true');
      try {
        await repo.saveHomework({
          dogId: dog.id, studentId, weekStart,
          team: team.value, comments: comments.value,
          checks: [...checkBoxes.entries()].filter(([, b]) => b.checked).map(([id]) => id),
          rows,
        });
        toast('Homework saved');
        ctx.refresh({ focusSelector: '[data-action="save-homework"]' });
      } catch (err) {
        saving = false; save.disabled = false; save.removeAttribute('aria-busy');
        if (err && err.errors) showErrors(form, err.errors);
        else toastError(err);
      }
    },
  },
    h('section', { class: 'card', 'aria-labelledby': 'hw-sheet-h' },
      h('h2', { id: 'hw-sheet-h' }, teacher ? `${student.name}'s homework` : 'Your homework'),
      field({ name: 'team', label: 'Team', control: team, optional: true, hint: 'The handler and dog working together this week.' }),
      checkGroup('behavior', 'What you saw this week'),
      checkGroup('health', 'Health'),
      field({ name: 'comments', label: 'Comments and concerns', control: comments, optional: true }),
      // A textarea prints only its first lines, so the whole comment prints as
      // text, kept up to date as the person types.
      commentsPrint,
    ),
    h('section', { class: 'card', 'aria-labelledby': 'hw-grid-h' },
      h('div', { class: 'card-header' },
        h('h2', { id: 'hw-grid-h' }, 'Daily practice'),
        h('p', { class: 'muted small', id: 'hw-xm-hint' }, 'X = how many times a day. M = how many minutes a day.'),
      ),
      rows.length ? null : h('p', { class: 'muted' }, 'Add a row for each task you practiced, for example Back or Rise & Steady.'),
      grid,
      h('div', { class: 'button-row hw-add' }, addSelect, addRow),
      h('p', { class: 'hw-total' }, 'Total number of minutes: ', total),
    ),
    errorSummary,
    h('div', { class: 'button-row' }, save),
  );

  // --- Teacher review
  let reviewCard = null;
  if (teacher) {
    const review = textArea({ value: hw.review || '', rows: 3, maxlength: 2000 });
    const reviewPrint = h('p', { class: 'pre print-only' }, hw.review || '');
    const saveReview = h('button', { type: 'submit', class: 'btn btn-secondary', 'data-action': 'save-review' }, 'Save review');
    const reviewForm = h('form', {
      class: 'form no-print',
      novalidate: true,
      onSubmit: async (/** @type {Event} */ e) => {
        e.preventDefault();
        if (!existing) { showErrors(reviewForm, { review: 'Save the homework first, then add your review.' }); return; }
        saveReview.disabled = true;
        try { await repo.reviewHomework(existing.id, review.value); toast('Review saved'); ctx.refresh({ focusSelector: '[data-action="save-review"]' }); } catch (err) {
          if (err && err.errors) showErrors(reviewForm, err.errors); else toastError(err);
        } finally { saveReview.disabled = false; }
      },
    },
      field({ name: 'review', label: 'Your review for the student', control: review, optional: true }),
      saveReview,
    );
    // With no review there is nothing to print, so the card is screen-only.
    reviewCard = h('section', { class: ['card', !hw.review && 'no-print'], 'aria-labelledby': 'hw-review-h' },
      h('h2', { id: 'hw-review-h' }, 'Teacher review'),
      existing?.reviewedAt ? h('p', { class: 'muted small' }, `Last reviewed ${formatDateLong(isoToLocalDate(existing.reviewedAt))}.`) : null,
      reviewForm,
      // On paper, the review prints as text instead of the form.
      reviewPrint,
    );
    review.addEventListener('input', () => {
      reviewPrint.textContent = review.value;
      reviewCard?.classList.toggle('no-print', !review.value.trim());
    });
  } else if (hw.review) {
    reviewCard = h('section', { class: 'card banner-info', 'aria-labelledby': 'hw-review-h' },
      h('h2', { id: 'hw-review-h' }, 'From your teacher'),
      h('p', { class: 'pre' }, hw.review),
    );
  }

  return h('section', { class: 'page', dataset: { title: 'Weekly Homework' } },
    header,
    librarySubnav('homework'),
    teacher ? backLink(`#/library/homework?week=${weekStart}`, 'All students') : null,
    weekNav,
    h('p', { class: 'print-only' }, `Blue Star Service Dogs · Weekly Homework · ${student.name} · ${dog.name} · Week of ${weekTitle}`),
    reviewCard,
    form,
    existing ? h('p', { class: 'muted small' }, `Last saved ${formatDateLong(isoToLocalDate(existing.updatedAt))}${existing.updatedBy && existing.updatedBy !== user.id ? ` by ${app.people.get(existing.updatedBy)?.name || 'someone else'}` : ''}.`) : null,
  );
}
