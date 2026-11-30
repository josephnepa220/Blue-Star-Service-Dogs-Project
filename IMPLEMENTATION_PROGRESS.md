# Implementation Progress: Blue Star upgrade

Branch: `feat/blue-theme-roles-calendar-tasks`. Started from `main` at commit `98066eb`, then combined with the training-program update that was merged into `main` meanwhile (merge `c47d26f`).
Status: built and tested, combined with `main`, in pull request #1.

## Safety and rollback

- The version before this work is tagged `joseph-original` (commit `98066eb`). A full backup of the repository (a git bundle with every branch and tag) is kept outside the repository.
- To go back: check out `main`. This branch never changed `main`.
- The database upgrade (to version 3, from version 1 or from either version 2) only creates the stores a device is missing. It does not change or delete any existing record, including everything the training-program update saved. Tasks from before the upgrade read as "for everyone". The one later change to old records: at start-up and after a restore, a monthly Medication reminder made by the training-program update's presets gets the matching "Counts as" mark, so it shows under Monthly prevention (decision D13). Its title, dates, and history are untouched.
- To go back to the training-program version: `main` at `c47d26f`.
- No secrets, keys, or real student data are in the code, the tests, or this file. The tests use made-up people.

## Requirements

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 4.1 | Blue primary theme: tokens, hover/pressed/focus states, AA contrast, dark mode, all widths | Done | `css/app.css` tokens; every blue pair passes WCAG AA in light and dark (see `docs/TEST_PLAN.md`); E2E width checks at 360 to 1280 px; light and dark screenshots |
| 4.2 | Star replaces the branded paw (logo, nav, headers, favicon, app icons) | Done | `index.html`, `manifest.webmanifest`, `assets/` icons, header brand. The old green `#0f6b5c` appears nowhere. Since 1.4.0 the star is also the photo placeholder for a dog, and the paw icon is gone (decision D9) |
| 4.3 | Library subsections with real program content | Done | Commands (the original sample commands, labeled Sample), Standard Tasks (Blue Star's 21-task list, `src/content/blue-star.json`), Handler Manual (loaded from the manual file with its disclaimer, decision D8), Weekly Homework (modeled on the paper sheet, prints on A4). E2E tests for each |
| 4.4 | Separate Student Login and Teacher Login, enforced in the data layer | Done | `src/data/accounts.js`, `policy.js`, `guard.js`; `tests/auth.test.js` (39 tests incl. cross-role denial, wrong role, lockout, PIN-change lockout, expiry, sign-out race, logout, recovery); E2E sign-in and direct-call denial tests |
| 4.5 | Care tab removed; calendar date menu, Add Task with prefilled due date, assignment, validation, double-submit guard | Done | `src/ui/views/calendar.js`, `taskForm.js`; `#/tracker` redirects to the day view; E2E "clicking a date opens a menu, and Add task starts on that date" and related tests |
| 4.6 | Feedback per task and student, from task details, independent of completion | Done | `taskFeedback` store, `taskDetail.js`; unit "completion and feedback are independent and private"; E2E feedback tests for both roles |
| Extra | Role dashboards, Students page, teacher PIN recovery, homework print view, compact phone header, session expiry fix | Done | `docs/SCREENS.md` S13 to S18 |
| Combine | The training-program update (PR #2) combined with this one | Done | Kept: 32 sample commands, repetitions, trainer sign-off (teacher-only, in the data layer too), deleted samples staying deleted, first-run prevention option. Replaced where both built the same thing (decision D14). Its data kept: database and backup version 3. Its medication reminders count under Monthly prevention (all-in-one counts for both). An independent check's six findings fixed. Tests: `docs/TEST_PLAN.md`, version 1.2 results |
| Note 3 | Heartworm and flea/tick prevention tracked on their own: Monthly prevention on Home (last given, next due, overdue), filled-in monthly task from the manual's rule | Done | `src/lib/prevention.js`, `careItem` on tasks (`docs/DATA_MODEL.md`), `dashboard.js`, `taskForm.js`; decision D13; unit and E2E tests in "monthly prevention" |

## Version 1.4.0 (2026-11-30)

Branch: `feat/blue-star-1.4.0`, from `main` at `88878db`. It combines the Blue Star notes work (`feat/blue-star-notes`: the name and navy star, one-time PINs and passwords, profiles, demo accounts, the student list in Progress) with Needs improvement, the pickers and the clock (decision D23). No database or backup version change: every change to stored data is an addition (`docs/DATA_MODEL.md`), so a device a friend is testing on keeps its accounts and data, and can go back to `main` or to the notes build.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 5.1 | Needs improvement progress level, everywhere a level shows | Done | `src/lib/validate.js` `PROGRESS_STATES`, between Practicing and Mastered; command page, Library cards and filter, Home and the whole-dog overview counts (red "needs attention" tile), each student's Progress page |
| 5.2 | Modern app-drawn drop-downs, date and time pickers | Done | `src/ui/pickers.js` (Popover API; browsers without it keep the plain controls); month and year views in the calendar; PRD FR-24a |
| 5.3 | Clock fixed everywhere, military time option | Done | Settings, Display, Time format; every time on screen goes through `formatTime` |
| 5.4 | Videos up to 1:30 | Done | `src/lib/video.js`; checked when a file is chosen and again on save |
| 5.5 | Smaller and bigger text sizes | Done | Extra small, Small, Normal, Large, Extra large; typing fields never below 16px so phones don't zoom |
| 5.6 | Progress per student: notes, commands in progress, what they logged | Done | `src/ui/views/progress.js`; a teacher opens a student from the list, a student sees their own: commands by level, a Notes card (training notes with their dates, homework comments and reviews), and the last 30 days with what they wrote |
| 5.7 | Blue Star logo and today's notes | Done | The faceted navy star and the notes work (decisions D16 to D22) |
| 5.8 | Logins made on the working version keep working | Done | Upgrade check on one browser profile: `main` to 1.4.0 and back, and the notes build to 1.4.0 and back (`docs/TEST_PLAN.md`) |

Tests: unit and integration 168 passed, end-to-end 79 passed (headless Chromium), plus a real upgrade check on one browser profile (43 checks). Details and the final review's fixes are in `docs/TEST_PLAN.md`.

## Test results (2026-11-23)

| Suite | Result |
|---|---|
| Unit and integration (`tests/index.html`) | 114 passed, 0 failed |
| End-to-end (`tests/e2e.html`) | 42 passed, 0 failed |
| Homework print check at A4 width (a Playwright script, not part of the repository) | Pass |
| Static check (imports, precache list, JSON) | Pass |
| Mutation check (break the task visibility rule) | 2 tests fail as expected, rule restored |
| New tests against the old code | Every new test failed before its fix and passes after it |

Bugs found by the tests and fixed: homework page too wide on phones, homework header wrapping, calendar week title, a tap reviving an expired session, two-line phone header.

## Independent reviews

Three rounds of independent review. The first found two blockers (an idle device never signed out; a double tap could create two accounts with the same name) and several smaller problems. The second used five reviewers, one each for security, data safety, calendar and dates, design and accessibility, and the match with Blue Star's PDFs. Every finding a second reviewer confirmed (27) was fixed, each with a test. A third, separate check of those fixes confirmed 10 smaller follow-ups (mostly about merging backups between devices, moving one-off tasks, and printing unsaved homework); all were fixed, each with a test. The lists are in `docs/TEST_PLAN.md`. Findings the reviewers rejected were left alone: students can read the shared practice log (decision D12), feedback on an "Everyone" task can be for everyone, and the Commands section keeps the original sample commands.

## Known limits

- Accounts are local to each device. They keep students to their own data in normal use but do not protect against someone using developer tools on that device. Syncing between devices needs a server (decisions D7 and D15).
- Not tested on a real iPad, in Safari, or in Firefox. Tested in Chromium at phone, tablet, and desktop sizes. Where a browser has no Popover API (Safari before 17, Firefox before 125), the drop-downs, date and time boxes stay the browser's own.
- The handler manual's pictures were not extracted. Its text is complete.

## Next

1. Review the draft pull request and try it on a tablet.
2. Load the manual file once on each device (Library, Handler Manual, Load manual file).
3. Merge only after approval.
