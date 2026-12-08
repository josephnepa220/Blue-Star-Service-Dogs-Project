# Test Plan

Tests run in the browser with no installed tooling. Each test uses a throwaway IndexedDB database, so real data is never touched.

## Levels

| Level | Where | What |
|---|---|---|
| Static check | `tools/check.ps1` | Every relative import resolves. Every service-worker precache entry exists. JSON files parse. Every HTML script reference exists. |
| Unit | `tests/index.html` | Date math, repeat engine, validation, video link parsing, PBKDF2 and SHA-256 test vectors, role rules |
| Integration | `tests/index.html` | Repository against real IndexedDB: tasks, overrides, completions, training, export and import; accounts, sessions, lockout, recovery; guarded data layer with cross-role denial (`tests/auth.test.js`) |
| End-to-end | `tests/e2e.html` | Drives the real app in an iframe: clicks, typing, reloads, layout at several widths, accessibility audit |
| Manual visual | Browser at phone and tablet sizes | Screens render, nothing overlaps, focus is visible |

## Traceability

| Requirement | Test(s) |
|---|---|
| FR-1 dog profile | E2E "first run creates a dog"; integration "dogs: save and archive" |
| FR-2 welcome and starter routine | E2E "first run creates a dog" |
| FR-4 add task | E2E "recurring task completes and persists"; integration "tasks: create validates" |
| FR-5 repeat rules | Unit "recurrence: daily / weekly / monthly / end date / leap year / DST" |
| FR-6 actions and scope | Integration "occurrence actions", "edit this and future", "delete scopes"; E2E "edit future keeps history" |
| FR-7 completion record | Integration "complete stores snapshot"; E2E reload check |
| FR-8 overdue | Integration "overdue window" |
| FR-9 delete keeps history | Integration "delete scopes keep completions" |
| FR-10/11 calendar | E2E "appointment reschedule shows on new date in day, week, month" |
| FR-13/14 today list (now the calendar day view) | E2E "adding a dog shows helpful empty states, and the Care tab is gone", "recurring task completes" |
| FR-15 search, favorites | E2E "training search and favorite" |
| FR-16/17/18 command detail, progress, sessions | E2E "training progress, note, and session persist"; integration "logging practice never changes state" |
| FR-19 video fallback | E2E "stored video plays", "broken video shows fallback"; unit "video link parsing" |
| FR-20 command editing | E2E "stored video plays" (uses editor) |
| FR-22 dashboard | E2E "first run creates a dog" checks tiles |
| FR-23 history snapshots | E2E "edit future keeps history" |
| FR-24 settings | E2E "text size setting applies immediately and persists" (all five sizes, Extra small to Extra large, typing fields stay 16px or more); "military time: the 24-hour setting changes the clock panel and every time shown" |
| FR-24a app-drawn drop-downs, date and time pickers | E2E "pickers" (16 tests: keyboard, touch, phone placement above the bottom bar, dialogs, month and year views, latest-day limits, labels read once, accessibility audit with each panel open) |
| FR-25/26 export and import | Integration "export → import round trip (replace and merge)", "invalid import changes nothing"; E2E "export downloads a valid file" |
| FR-27 delete all | Integration "delete all clears stores" |
| Validation | E2E "invalid task form shows errors"; unit validation tests |
| Responsive | E2E "no horizontal overflow at 375, 768, 1024, and 1280 px" on every main screen |
| Accessibility | E2E "every control has an accessible name, one h1 per screen" |

## Required scenarios from the build brief

1. Add a recurring daily task, complete it, refresh, confirm the record is correct.
2. Create and reschedule an appointment, confirm the calendar shows the new date.
3. Switch calendar views, confirm events stay consistent.
4. Open a command, play its video, save a note, update progress, confirm persistence.
5. Open a broken video, confirm the fallback.
6. Edit a task and confirm history and schedule stay consistent.
7. Export data and confirm the file is usable.
8. Main workflows at phone and tablet sizes.
9. Empty data, invalid input, refreshes, recoverable errors.
10. App starts and the static check passes.

## Not covered by automation

- Real iPad Safari and Android tablet hardware. Verified only through responsive emulation.
- YouTube and Vimeo embeds. They depend on third-party sites and are verified by link parsing only.
- Lint. Type checking runs by hand with `tsc --noEmit --allowJs --checkJs` (no build step); JSDoc types support editors that read them.

## Results (2026-11-30, version 1.4.0: the Blue Star notes, Needs improvement, pickers, military time, 1:30 videos, text sizes, Progress per student)

Headless Chromium through Playwright, Linux.

| Suite | Result |
|---|---|
| Unit and integration, `tests/index.html` | 171 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 79 passed, 0 failed |
| Upgrade check after combining with the notes work, one browser profile, the real `sdc` database and service worker (a Playwright script, not part of the repository) | 43 checks pass. Notes build to 1.4.0: Joe's password, the passwords Jessia and a new student chose, and an unused one-time PIN all work; a used PIN does not; levels, notes, text size and clock kept; no record lost; starts and signs in offline. Back to the notes build: everyone signs in, the newer note shows. `main` to 1.4.0: the teacher and student made on `main` sign in with the same PINs, no demo accounts added, no record lost; back to `main` they still sign in; a new PIN given there works when the device comes back to 1.4.0 and the PIN it replaced is refused; only the new offline copy is left |
| Type check (`tsc --checkJs`) | The same warnings as the notes build, none new |
| Upgrade from `main` and back before combining, one browser profile, the real `sdc` database (a Playwright script, not part of the repository) | Pass: every record and setting kept, all three accounts sign in, the stored video plays, offline start works; `main` opened again keeps the new values (Needs improvement, Extra small, video length) and 1.4.0 shows them again |
| New tests against the code before their fix | Every new test failed before its fix and passes after it |

| Requirement | Test(s) |
|---|---|
| Needs improvement level | Unit "Needs improvement is a level of its own, between Practicing and Mastered", "summaries list every level once", "badge colors: Needs improvement uses the danger color", "countProgress counts Needs improvement..."; integration "Needs improvement is saved like any level, and unknown levels are still refused"; E2E "a command marked Needs improvement shows on its card, in the Library filter, on Home and in Progress, and persists" |
| Military (24-hour) time everywhere | Unit "military time (24-hour) formatting keeps two-digit hours and no AM or PM"; E2E "military time: the 24-hour setting changes the clock panel and every time shown" (calendar, date menu, task details, Done at, Progress, the clock panel) |
| Videos up to 1:30 | `tests/video.test.js` (88-second and 95-second files, the exact message, saving refuses a longer file and keeps the old one, videos from before the limit keep working); E2E "a stored video can be up to 1:30 long, and a longer one is refused with a clear message" (also: a second tap saves once, a cancelled file dialog clears the message) |
| Progress for each student | Integration "the date next to a training note moves only when the note text changes"; E2E "progress for each student" (4 tests: a student's own commands by level, notes and what they logged; another student's page stays closed; a teacher opens one student from the list and sees only that student; phone width in light and dark) and "Progress: student list, then student, then commands, then progress, with a suggested level" |

Fixes from the final review of the whole branch (four reviewers: upgrade safety, progress and privacy, pickers on phones, code and content; each finding checked by a second reviewer):

- A second tap on Save while a video's length was being read saved the command twice (E2E video test).
- The date next to a training note moved on a star or a level change; it now moves only when the note changes, and notes from before 1.4.0 show no date (integration test).
- "Everyone" on a student's Progress also changed the Training totals; now it changes only the history (E2E).
- Arrow keys in the 24-hour clock moved four hours instead of one row of six; Up and Down now stay put on the top and bottom rows (E2E).
- Shift+Tab out of a date or time panel left it open (E2E).
- At Large and Extra large text on a 320 to 414 px phone, the Next month arrow could be pushed out of the calendar; the month and year now wrap instead (E2E at 320 px, Extra large).
- A calendar opened from a button in the middle of a phone screen covered its own button; the page now scrolls just enough (E2E at 375 px).
- "Needs improvement" broke mid-word on narrow phones; it now hyphenates (screenshots).
- Smaller: a cancelled file dialog left the old message, a dialog check threw on browsers without popovers, two type-check warnings, an unused icon, and these docs.

While combining with the notes work: an account from before one-time PINs lost its PIN fields at its first sign-in, so it could no longer sign in if the device went back to `main`. The PIN fields now stay until a new password or PIN replaces them (unit "accounts made before one-time PINs keep their PIN, which becomes their password", and the upgrade check). And on the command page, "Needs improvement" split inside the word on phones and, at Extra large text, on tablets too; the level buttons now stack into one column when the word would not fit (E2E "on a narrow phone or at large text the level buttons stack", which fails on the old styles).

The upgrade reviewer found nothing to fix. The privacy reviewer found no leaks: a student sees only their own notes, homework and totals, and a teacher sees one student at a time.

Fixes from a second review of the combined branch (five confirmed findings; every new test fails on the code before its fix):

- Going back to `main`, getting a new PIN there, then coming back to 1.4.0 refused the new PIN and still took the old one. A PIN set by the older version now wins over the copied password (3 unit tests in "going back to the version before one-time PINs", and the upgrade check).
- A dialog could be closed with Escape or a tap outside it while it was still saving, so the screen did not show the result. It now stays open until the save finishes (unit "a dialog that is still saving stays open...").
- Marking a Training task done added "From the calendar: " followed by the task title to the dog's practice log, which every student of the dog can read, so a task meant for one student showed its title to the others. New entries say "From the calendar" only, and entries an older build saved keep their stored note but show without the title to anyone who can't see that task, in the practice log and in Progress (unit "a task for one student keeps its title out of the practice log" and "practice entries an older build saved with an assigned task title show it only to that student and teachers").
- Words split inside on phones: "improvement" on the Home tiles, "Skipped" in a Training task's week, and at Extra large text the Needs improvement headings. Tiles now size with the text, headings wrap between words with the warning icon kept next to "Needs", and a Training task's week now shows one row per day, with "Goal met" written out, so it fits any width and text size without scrolling. E2E "on phones, tablets and at Extra large text, words wrap whole and no page scrolls sideways" checks Home, Progress, a student, a command and a task at 320, 375 and 768 px, Normal and Extra large. A single word wider than the whole line, such as "Troubleshooting" at Extra large on a 320 px phone, still breaks.
- The E2E video test waits for the file's length check before saving, and uses the 2-second sample video in `tests/fixtures` instead of recording one: on one Windows PC the recording sometimes held so few frames that Chrome could not play it, and the test failed about half the time on every build tried there, the notes build included.
- The unit test for a dialog that is still saving waited a fixed 30 ms for the dialog's close event, which Chrome on that PC sometimes fires up to about 90 ms later, so it failed in about half the runs there. It now waits for the event itself: 15 of 15 runs pass in the cloud, 12 of 12 on the PC, and it still fails every time on a copy where a dialog closes while saving.

A third look, at those fixes themselves, found the older practice entries above, the week scrolling sideways on tablets, and the warning icon left alone on its own line; all three are part of the list above.

## Results (2026-11-24, version 1.3: Year view, welcome screen, plain-http network address)

| Suite | localhost | Plain-http network address (as a tablet on Wi-Fi sees it: no secure context, built-in PIN hashing) |
|---|---|---|
| Unit and integration, `tests/index.html` | 114 passed, 0 failed | 114 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 43 passed, 0 failed | 43 passed, 0 failed |

New end-to-end checks: the year view (twelve months, days with tasks marked, a day opens its date menu, a month name opens that month, previous and next year) and the welcome screen (Teacher and Student buttons, each opening its own login, the signed-out note kept). The broken-video test now uses a local address that serves nothing, because a plain-http network address only accepts https or localhost video links.

## Results (2026-11-23, version 1.2: this update combined with the training-program update, headless Chromium through Playwright, Linux)

| Suite | Result |
|---|---|
| Static check (imports, service-worker precache list, JSON) | Pass |
| Unit and integration, `tests/index.html` | 114 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 42 passed, 0 failed |

The training-program update was merged into `main` first (merge `c47d26f`), so this branch merges `main` in. Where both updates built the same thing, this update's version stayed (DECISIONS D14). The training-program tests were kept where their feature was kept, rewritten where the feature now works through accounts, and removed only where the feature itself was replaced:

| Training-program test | Now |
|---|---|
| Repetitions are validated; the sample pack has 32 commands; deleted samples stay deleted until restored; backups need names on people and behaviors | Kept |
| Version 1 database upgrades and keeps its data | Kept, now for version 3 and every store. New: a device on either version 2 upgrades and keeps that version's records |
| Medication presets repeat monthly (short months) | Rewritten for Monthly prevention: the same dates, plus the prevention item and the manual's rule |
| Handlers and trainers recorded on practice; trainer sign-off | Rewritten: practice records repetitions and the signed-in account; a sign-off records the teacher and never changes progress; only teachers sign off (unit and end-to-end), and a progress update cannot set or clear one |
| Behavior ticks go with the dog; program data survives export and import | Rewritten against records the training-program release saved: deleting a dog removes its ticks, and its people, behaviors, and ticks survive export and import; replacing from an older backup clears them like everything else, and merging leaves them |
| Weekly homework sums and "day meets homework" (unit); homework grid and behavior checklist (end-to-end) | Removed with the per-command homework targets and the made-up checklist. The Library's Weekly Homework has its own tests above. Its old address now opens the Library's (end-to-end) |
| Handlers and trainers added and assigned to a dog; a removed handler kept on dog save | Removed with that list. New: saving a dog keeps the handler and trainer it already had (unit) |
| Medication preset on Add task (end-to-end) | Removed with the presets. New: first-run setup can add both prevention tasks (end-to-end), and the tasks the presets made count under Monthly prevention, the all-in-one one for both (unit and end-to-end) |

An independent check of the combined version found that the training-program release's medication reminders did not count under Monthly prevention (so Home invited a second task for the same medication), and five smaller things: samples deleted before deletions were tracked came back with the new pack, Replace kept the training-program records although its confirmation says everything is replaced, Progress did not name who logged new practice, the Remove sign-off button could break mid-word on a phone, and an old Weekly Homework link to one week lost the week. All six are fixed and tested. A second independent check of those fixes found that a Merge restore did not link the old reminders until the app was next opened (and saving one in that window unlinked it for good), plus three doc sentences that said more or less than the code does; the link now runs after every restore, and the docs match.

Each new rule was broken on purpose, one at a time, and its test failed: progress updates passing a sign-off through, students allowed to sign off, students shown the sign-off or Remove buttons, the all-in-one reminder counting for one item only, old reminders never linked (in the data layer, at start-up, and after a restore), reminders every 3 months or with typed titles handled wrongly, a task marked Nothing being linked, samples deleted before tracking coming back, Replace keeping training-program records, the sign-off banner not wrapping (its button broke onto 3 lines), an old homework link dropping its week, Progress showing no name, the database staying at version 2 (3 tests fail), deleting a dog leaving its ticks, repetitions dropped, the first-run prevention box doing nothing, and the old Weekly Homework address not redirecting. Comparing the new deleted-samples setting by reference made a fresh device ignore a backup's settings; 2 tests fail, so the check now compares values.

Not run: Safari on a real iPad, Firefox, and printing on paper.

## Results (2026-11-23, v1.1 training program, before it was combined, Chromium-based browser pane, Windows 11)

| Suite | Result |
|---|---|
| Static check (same six checks as `tools/check.ps1`, run as a Python port because the PowerShell script was blocked on this machine) | Pass, 285 checks, 0 failures |
| Unit and integration, `tests/index.html` | 65 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 23 passed, 0 failed |

New coverage: deleted samples stay deleted across pack updates, removed handlers kept on dog save, removed trainers refused for sign-off, backup name checks, weekly homework math, homework/person/behavior validation, medication presets (short months), version 1 → 2 database upgrade, people and sign-off rules, behavior ticks and future-day lock, export/import of program data and old backups, and three end-to-end flows (medication preset, people and sign-off, homework grid and checklist with refresh). `/homework` and `/person/new` joined the layout and accessibility sweeps.

Not run: printing on paper (the print layout was not checked on a printer), Safari on a real iPad.

## Results (2026-11-02, Chromium-based browser pane in the Claude desktop app, Windows 11)

| Suite | Result |
|---|---|
| Static check, `tools/check.ps1` | Pass, 0 failures |
| Unit and integration, `tests/index.html` | 53 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 19 passed, 0 failed |
| Offline reload with the server stopped | Pass: app loaded from the service worker cache |
| Visual review at 375×812, 768×1024, 1024×768, light and dark | Pass, using `tests/preview.html` |

Defects found and fixed during testing:

- Free text such as "not a link at all" was accepted as a video link (unit test).
- A new device could not restore a backup without first creating a dog (found while writing the restore test).

Not run: Safari on a real iPad, Firefox, the `-Lan` tablet mode, and YouTube or Vimeo playback.

## Blue Star upgrade (November 2026)

All test people are made up (Test Teacher, Student Alpha, Student Bravo). No real student data is used.

| Requirement | Test(s) |
|---|---|
| 4.1 Blue theme, AA contrast, dark mode, all widths | Contrast of every blue token pair computed against WCAG AA (light and dark, all pass: lowest 4.04:1 for borders against the 3:1 rule, lowest text pair 5.45:1); E2E "no horizontal scrolling": teacher screens at 320, 360, 375, 768, 1024, 1280 px with a long student name; student screens at 320, 360, 768, 1280 px; sign-in screens at 360, 768, 1280 px; "a long name at Extra large text keeps the account bar on screen" at 320 and 375 px; the error message colour is checked for 4.5:1 in light and dark; screenshots in light and dark |
| 4.2 Star replaces the paw brand icon | Static: `index.html`, manifest, icons, header brand; old accent color `#0f6b5c` no longer appears anywhere |
| 4.3 Library sections | E2E "the Library has four sections, and a standard task can be added to the calendar"; "a teacher loads the handler manual from a file and the text stays plain text"; "a student fills in weekly homework and the total adds up"; "a teacher reviews a student's homework" |
| 4.4 Student Login and Teacher Login, role enforcement | Unit "wrong PIN, wrong role, and unknown names all get the same message", "choosing Teacher Login never grants teacher access", "5 wrong PINs lock that name", "sessions end after inactivity, after 12 hours, and on sign-out", "turning an account off ends its session", "a teacher recovery code resets the PIN once", and the seven "guarded data layer: cross-role denial" tests; E2E "teachers add students, and each login checks the account type", "a student cannot use data or account tools, even by calling them directly", "an idle session ends and asks the person to sign in again" |
| 4.5 Care tab removed; calendar date menu and Add Task | E2E "clicking a date opens a menu, and Add task starts on that date" (prefilled due date, assignment, validation, double submit makes one task, focus returns on Escape); "Cancel leaves the calendar unchanged, and week view has an Add button per day"; "a teacher can assign a task to one student only"; `/tracker` redirect checked in first-run test |
| 4.6 Feedback per task and student | Unit "completion and feedback are independent and private"; E2E "a teacher leaves feedback on a task without completing it", "a student sees only their tasks and feedback, and cannot change teacher tasks" |
| Heartworm and flea/tick prevention tracked on their own (review note 3) | Unit "a task keeps a known prevention item and drops anything else", the five "status: ..." tests in "monthly prevention", "a monthly prevention task keeps its prevention item through every kind of edit", "a backup's prevention items are kept, and unknown ones are cleared", and "only teachers choose what a task counts as on Home's Monthly prevention"; E2E "heartworm and flea/tick prevention are tracked on Home from the calendar" (teacher adds it from Home, the form is filled in, Due today, Mark done, Last given today; the student sees the status without the Add button; the card passes the label and touch-target audit) |
| Backups with accounts | Unit "backups carry accounts but never sessions"; E2E "export downloads a complete, valid backup file", "the exported file restores on a fresh device, with its accounts" |

The tests were checked against a deliberately broken rule: making every task visible to every student made two tests fail (one unit, one integration), as they should.

### Fixes from the second review, and the tests that guard them

Five independent reviewers (security, data safety, calendar and dates, design and accessibility, match with the PDFs) checked the work. Every finding a second reviewer confirmed was fixed and has a test:

| Fix | Test |
|---|---|
| A tap racing Sign out could bring the session back | Unit "a tap that races Sign out never brings the session back" |
| Students could read the full list of accounts | Unit "students get names only for themselves, teachers, and people on tasks they can see" |
| Changing your own PIN had no limit on wrong tries | Unit "changing your own PIN locks after 5 wrong current PINs" |
| Recovery reset answered faster for unknown names | Unit "a recovery attempt hashes the code even for unknown and student names" |
| Merging a backup undid a teacher's edits to standard tasks and manual sections | Unit "merging another device's backup keeps a teacher's edits..." |
| Moving a one-off task left its feedback on the old day | Unit "moving a one-off task moves its feedback..." |
| The manual's disclaimer and copyright line was not shown | Unit "loading the manual file keeps its disclaimer..."; E2E manual test checks it on the contents and each section |
| Standard Tasks empty after Delete all data until a reload | E2E "deleting all data requires typing DELETE" checks 21 tasks and 32 commands are back |
| Space did not open the date menu | E2E date-menu test |
| The task form showed only the time error when several fields were wrong | E2E date-menu test (title, category, and time errors together, focus on the first) |
| Student filter moved focus to the heading | E2E "a teacher can assign a task to one student only" |
| Task details from a calendar row lost the calendar view | E2E reschedule test checks the Back link |
| Home's "Students today" left out tasks for everyone | E2E "Home's Students today counts tasks for everyone too" |
| Long student names widened the calendar on phones; long names at Extra large text widened every screen | E2E width tests with a long name, at 320 px |
| Error messages were hard to read in dark mode | E2E "an invalid backup file is rejected..." measures the contrast |
| Recovery code dialog closed on Escape or a tap outside | E2E first-run test |
| Enter did nothing in dialogs with several fields | E2E "teachers add students..." adds Student Alpha with Enter |
| List links were smaller than 44 px | E2E audit now measures links in lists; date-menu link checked |
| Focus jumped to the top after saving homework, a review, or moving a section | E2E homework, review, and manual tests |
| Homework printout spilled off the page and printed buttons | Print check at A4 width: the grid is 699 px inside a 718 px page, no Remove buttons, no review form, full comment and task names print, and ticked behaviour and health boxes print as real checkboxes with their tick, not as a background colour |

Each new test was run against the code before its fix and failed, then passed after it (10 end-to-end checks were checked one fix at a time). Also fixed, without a dedicated test: the turned-off student's homework no longer sticks in "Homework to review", and the sign-out message names both limits (30 minutes idle or 12 hours).

### Fixes from the third check

A separate check of the fixes above confirmed 10 smaller follow-ups. All were fixed, each with a test:

| Fix | Test |
|---|---|
| A teacher's edit made before a second device was set up did not reach that device in a merge, because the second device's untouched copy looked newer | Unit "an edit made before another device was set up still reaches that device in a merge" |
| A merge never brought settings over, so a new device lost the manual's notice | Unit "merging settings: a new or wiped device takes the backup's settings; a set-up device keeps its own" and "a merge into a new device brings over the backup's settings, such as the manual's notice" |
| A student saw "Former account" as the person who added a task they can see | Unit "students get names only for themselves, teachers, and people on tasks they can see" |
| Turning a one-off task into a repeating one left its feedback on a day no longer on the schedule | Unit "moving a one-off task moves its feedback, so feedback links still open it" |
| Moving a one-off task that was marked done left the done mark on the old day | Unit "a one-off task marked done keeps its date until it is unmarked" |
| Enter in a dialog showed the browser's message instead of the app's | E2E reschedule test (Enter on an empty date) |
| Moving a standard task whose name contains "up" or "down" lost focus | E2E manual test |
| An unsaved homework comment or review did not print | Print check types a comment and review without saving |

Each of these was checked by breaking its fix again: the five unit tests and the print check fail on the broken code, and the new end-to-end checks fail on the code before this round. Also fixed, without a dedicated test: task links on Home's "Coming up" and on Progress now lead back to where they started.

### Monthly prevention checks

Each rule was broken on purpose, one at a time, and its test failed: dropping the prevention item (2 unit tests fail), letting an older open day stay overdue after a later dose, counting a skipped day as a dose, counting a dose marked ahead of time before its day (1 unit test each), the form not saving the item, and students getting the Add button (the end-to-end test fails for both).

An independent check of this feature confirmed two problems, both now fixed with tests: an edit to the whole series (another day of the month, or a later start) hid a dose already given, and a dose more than 62 days old showed as "Not given yet" with a later "Overdue since" date. Home now reads every dose on record. Also fixed: students could set what a task counts as by calling the data layer directly; imported backups kept unknown values; "Given" stayed green with nothing scheduled; a skipped month left no trace; a dose marked ahead of time could make Home offer to add the item again; tasks made another way could not be linked. Each fix was broken on purpose and its test failed: Home ignoring the dose history and the form not sending "Counts as" (end-to-end), and students setting it, imports keeping unknown values, ignoring the doses, hiding skipped months, and counting an early dose on its scheduled day (unit).

## Results (2026-11-23, headless Chromium through Playwright, Linux)

| Suite | Result |
|---|---|
| Static check (imports, service-worker precache list, JSON) | Pass. Run with a Python port of `tools/check.ps1`, since PowerShell was not available |
| Unit and integration, `tests/index.html` | 98 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 37 passed, 0 failed |
| Homework print check at A4 width (a Playwright script, not part of the repository) | Pass |
| Visual review at 375, 768, and 1280 px, light and dark | Pass, 55 screenshots of teacher and student screens |

Defects found and fixed during this round:

- The Weekly Homework page was too wide on phones (360 and 375 px) once a row was added: the "Task to add" list did not shrink.
- The homework table header wrapped one letter per line, and a hidden caption pushed the page sideways.
- The week title in the calendar read "Nov 22 – 2026 (day: 28)" in some browsers. It now reads "Nov 22 – 28, 2026".
- A tap after the 30-minute idle limit could keep a session alive. It now ends on the next check.
- On phones the account bar took two lines. Sign out is now an icon button there, with its label kept for screen readers.

Not run: Safari on a real iPad, Firefox, `tools/check.ps1` itself under PowerShell, and the `-Lan` tablet mode.
