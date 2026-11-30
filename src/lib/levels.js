// @ts-check
// What each progress level and practice result means, in plain words, and a
// suggested level from recent practice. The suggestion never changes a level
// by itself: a teacher (or the student) confirms it.

/** Plain-English meaning of each progress level, in the order dogs move through them. */
export const LEVEL_HELP = {
  not_started: 'Not taught yet.',
  learning: 'Being taught. The dog still needs help, such as a lure or a hand signal, to do it.',
  practicing: 'The dog knows it. Keep practicing so it happens every time, in new places and with distractions.',
  needs_improvement: 'The dog could do it before but is slipping or struggling now. Practice more and ask your teacher for help.',
  mastered: 'The dog does it on the first cue almost every time, wherever you are. A teacher can sign it off.',
};

/** What to pick for "How did it go?" when logging practice. */
export const RESULT_HELP = {
  struggled: 'Less than half the time, or only with a lot of help.',
  okay: 'About half the time or more, with some help.',
  good: 'Almost every time, on the first cue.',
};

/** How the suggested level is worked out, for the help text. */
export const SUGGESTION_RULE = 'Suggested from the last 3 practices: 3 "Good" suggests Mastered; 2 or more "Struggled" suggests Needs improvement (or Learning if the dog has not reached Practicing); otherwise mostly "Good" or "Okay" suggests Practicing.';

/** Levels a dog has to have reached for "Struggled" to mean slipping back. */
const REACHED = ['practicing', 'needs_improvement', 'mastered'];

/**
 * A suggested level from the most recent practice results.
 * @param {{result:string, practicedOn:string, loggedAt?:string}[]} sessions any order
 * @param {string} current the level now
 * @returns {{state:string, basis:string[]}|null} null when there is no practice yet
 */
export function suggestLevel(sessions, current) {
  const recent = [...(sessions || [])]
    .filter((s) => s && ['struggled', 'okay', 'good'].includes(s.result))
    .sort((a, b) => (b.practicedOn || '').localeCompare(a.practicedOn || '') || String(b.loggedAt || '').localeCompare(String(a.loggedAt || '')))
    .slice(0, 3);
  if (!recent.length) return null;
  const basis = recent.map((s) => s.result);
  const good = basis.filter((r) => r === 'good').length;
  const struggled = basis.filter((r) => r === 'struggled').length;
  let state;
  if (recent.length === 3 && good === 3) state = 'mastered';
  else if (struggled >= 2) state = REACHED.includes(current) ? 'needs_improvement' : 'learning';
  else if (basis.length - struggled >= 2) state = 'practicing';
  else state = 'learning';
  return { state, basis };
}

/** Badge style for a level. @param {string} state */
export function levelBadgeClass(state) {
  return state === 'mastered' ? 'badge badge-success'
    : state === 'practicing' ? 'badge badge-info'
      : state === 'learning' ? 'badge badge-warn'
        : state === 'needs_improvement' ? 'badge badge-danger'
          : 'badge';
}
