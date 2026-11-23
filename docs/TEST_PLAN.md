# Test Plan

Tests run in the browser with no installed tooling. Each test uses a throwaway IndexedDB database, so real data is never touched.

## Levels

| Level | Where | What |
|---|---|---|
| Static check | `tools/check.ps1` | Every relative import resolves. Every service-worker precache entry exists. JSON files parse. Every HTML script reference exists. |
| Unit | `tests/index.html` | Date math, repeat engine, validation, video link parsing |
| Integration | `tests/index.html` | Repository against real IndexedDB: tasks, overrides, completions, training, export and import |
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
| FR-13/14 tracker | E2E "empty state", "recurring task completes" |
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

## Results (2026-11-23, v1.1 training program, Chromium-based browser pane, Windows 11)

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
