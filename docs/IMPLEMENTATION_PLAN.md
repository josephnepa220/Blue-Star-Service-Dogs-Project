# Implementation Plan and Progress Checklist

Each milestone is small and verifiable. Status is updated as work lands.

| # | Milestone | Requirements | Verified by | Status |
|---|---|---|---|---|
| M0 | Repository, docs, local server, static check | — | `tools/check.ps1`, server responds | Done |
| M1 | Date helpers and repeat engine | FR-5, PRD §9 | Unit tests: month ends, leap years, DST days, intervals, overrides | Done |
| M2 | IndexedDB layer and domain repository | FR-1, 4, 6, 7, 9, 17, 18 | Integration tests on a throwaway database | Done |
| M3 | App shell, navigation, welcome, dashboard | FR-2, 22 | E2E: first run, dashboard tiles, empty states | Done |
| M4 | Task form, task details, actions with scope | FR-4, 6, 7, 9 | E2E: add, complete, skip, reschedule, edit future, delete | Done |
| M5 | Calendar day, week, month | FR-10, 11, 12 | E2E: same task on all three views, navigation | Done |
| M6 | Care Tracker | FR-8, 13, 14 | E2E: overdue, today groups, next 7 days | Done |
| M7 | Training Library, command details, practice log | FR-15–18 | E2E: search, favorites, progress, notes, sessions persist | Done |
| M8 | Video sources, fallback, command editor | FR-19, 20 | E2E: stored file plays, broken link shows fallback | Done |
| M9 | Progress & History | FR-23 | E2E: history shows snapshots after rename | Done |
| M10 | Settings, dogs, export, import, delete all | FR-1, 3, 24–27 | Integration: export → import round trip; E2E: export file is valid | Done |
| M11 | PWA manifest, icons, service worker | NFR offline | Manual: server stopped, page reloaded from the service worker cache | Done |
| M12 | Responsive and accessibility pass | NFR | E2E layout checks at 375, 768, 1024, 1280 px; labeled-control audit | Done |
| M13 | README and non-technical setup guide | — | Read-through | Done |

## Assumptions made during the build

- Repeat intervals are capped at 99 to keep the form simple.
- Overdue looks back 7 days so a long absence does not bury the screen.
- Weekly "every N weeks" counts from the start date's week, with weeks starting Sunday for that calculation regardless of the display setting.
- A completed one-off task must be marked not done before it can be rescheduled. This keeps history unambiguous.
- The welcome screen also offers "Restore from a backup file", so a new device can be set up from a backup without creating a dog first. This was found while writing the restore test.
- Video links must have a real host name and no spaces. The browser otherwise accepts free text as a link; a unit test caught this.

## Not done in this build

- Public hosting (needed for offline use and "Add to Home Screen" on a tablet). Needs the owner's permission. See DECISIONS.md, D1.
- The `-Lan` tablet mode was not run here, because it triggers a Windows Firewall prompt on this computer.
