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
| FR-24 settings | E2E "text size setting applies and persists" |
| FR-25/26 export and import | Integration "export → import round trip (replace and merge)", "invalid import changes nothing"; E2E "export downloads a valid file" |
| FR-27 delete all | Integration "delete all clears stores" |
| Validation | E2E "invalid task form shows errors"; unit validation tests |
| Responsive | E2E "no horizontal overflow at 375/768/1024/1280 px" on every main screen |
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
- Lint and type checking. No Node.js tooling is installed. JSDoc types support editors that read them.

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
| 4.1 Blue theme, AA contrast, dark mode, all widths | Contrast of every blue token pair computed against WCAG AA (light and dark, all pass: lowest 4.04:1 for borders against the 3:1 rule, lowest text pair 5.45:1); E2E "no horizontal scrolling" at 360, 375, 768, 1024, 1280 px for teacher, student, and sign-in screens; screenshots in light and dark |
| 4.2 Star replaces the paw brand icon | Static: `index.html`, manifest, icons, header brand; old accent color `#0f6b5c` no longer appears anywhere |
| 4.3 Library sections | E2E "the Library has four sections, and a standard task can be added to the calendar"; "a teacher loads the handler manual from a file and the text stays plain text"; "a student fills in weekly homework and the total adds up"; "a teacher reviews a student's homework" |
| 4.4 Student Login and Teacher Login, role enforcement | Unit "wrong PIN, wrong role, and unknown names all get the same message", "choosing Teacher Login never grants teacher access", "5 wrong PINs lock that name", "sessions end after inactivity, after 12 hours, and on sign-out", "turning an account off ends its session", "a teacher recovery code resets the PIN once", and the seven "guarded data layer: cross-role denial" tests; E2E "teachers add students, and each login checks the account type", "a student cannot use data or account tools, even by calling them directly", "an idle session ends and asks the person to sign in again" |
| 4.5 Care tab removed; calendar date menu and Add Task | E2E "clicking a date opens a menu, and Add task starts on that date" (prefilled due date, assignment, validation, double submit makes one task, focus returns on Escape); "Cancel leaves the calendar unchanged, and week view has an Add button per day"; "a teacher can assign a task to one student only"; `/tracker` redirect checked in first-run test |
| 4.6 Feedback per task and student | Unit "completion and feedback are independent and private"; E2E "a teacher leaves feedback on a task without completing it", "a student sees only their tasks and feedback, and cannot change teacher tasks" |
| Backups with accounts | Unit "backups carry accounts but never sessions"; E2E "export downloads a complete, valid backup file", "the exported file restores on a fresh device, with its accounts" |

The tests were checked against a deliberately broken rule: making every task visible to every student made two tests fail (one unit, one integration), as they should.

## Results (2026-11-23, headless Chromium through Playwright, Linux)

| Suite | Result |
|---|---|
| Static check (imports, service-worker precache list, JSON) | Pass. Run with a Python port of `tools/check.ps1`, since PowerShell was not available |
| Unit and integration, `tests/index.html` | 76 passed, 0 failed |
| End-to-end, `tests/e2e.html` | 33 passed, 0 failed |
| Visual review at 375, 768, and 1280 px, light and dark | Pass, 55 screenshots of teacher and student screens |

Defects found and fixed during this round:

- The Weekly Homework page was too wide on phones (360 and 375 px) once a row was added: the "Task to add" list did not shrink.
- The homework table header wrapped one letter per line, and a hidden caption pushed the page sideways.
- The week title in the calendar read "Nov 22 – 2026 (day: 28)" in some browsers. It now reads "Nov 22 – 28, 2026".
- A tap after the 30-minute idle limit could keep a session alive. It now ends on the next check.
- On phones the account bar took two lines. Sign out is now an icon button there, with its label kept for screen readers.

Not run: Safari on a real iPad, Firefox, `tools/check.ps1` itself under PowerShell, and the `-Lan` tablet mode.
