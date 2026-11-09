# Architecture

## Stack decision

The development machine has PowerShell and git, but no Node.js and no Python. Installing global developer tools was avoided. The app therefore uses **only what every modern browser already has**:

| Concern | Choice | Why |
|---|---|---|
| Language | Plain JavaScript ES modules with JSDoc comments | Runs directly in the browser. No compile step to break. |
| UI | Small hand-written DOM helper (`h()`), one module per screen | No framework to learn or upgrade. Text is inserted with `textContent`, so user input cannot inject HTML. |
| Storage | IndexedDB through a ~150-line wrapper | Built into every browser, stores large video files, transactional. |
| Offline / install | Service worker and web manifest (PWA) | Works offline, can be added to the tablet home screen. |
| Local web server | `start.ps1` (PowerShell, built into Windows) | Browsers block modules and service workers on `file://`, so a tiny server is required. |
| Tests | In-browser test runner (`tests/`) plus an end-to-end runner that drives the real app in an iframe | No npm packages needed. Runs in any browser. |
| Static checks | `tools/check.ps1` | Verifies every import, precache entry, and JSON file resolves. Stands in for a build step. |

There are **no runtime dependencies** and no `package.json`. If the project later moves to a framework, the domain modules (`dates`, `recurrence`, `repo`, `backup`) port unchanged.

## Project structure

```
index.html               App entry
manifest.webmanifest     PWA manifest
sw.js                    Service worker (network-first, offline fallback)
start.ps1                Local web server
Start App.cmd            Double-click launcher for Windows
css/app.css              All styles, theme tokens, responsive layout
assets/                  Icons
src/
  main.js                Boot: open database, seed content, start router
  lib/                   Pure helpers: dom, dates, recurrence, validation, video, ids
  data/                  db.js (IndexedDB), repo.js (domain operations), backup.js, seed.js
  content/seed.json      Sample training content pack
  ui/                    shell (navigation), router, dialogs, toasts, task row
  ui/views/              One module per screen
tests/
  index.html             Unit and integration tests
  e2e.html               End-to-end tests driving the real app
tools/
  check.ps1              Static project check
  make-icons.ps1         Regenerates PNG icons
docs/                    PRD, architecture, data model, plans
```

## Layers

```mermaid
flowchart LR
    V[ui/views] --> R[data/repo.js]
    V --> L[lib: dates, video, dom]
    R --> REC[lib/recurrence.js]
    R --> D[data/db.js]
    B[data/backup.js] --> D
    S[data/seed.js] --> D
    D --> IDB[(IndexedDB)]
```

- **Views** never touch IndexedDB directly. They call `repo` functions.
- **repo** validates input, keeps snapshots for history, and runs multi-store changes in one transaction.
- **recurrence** is pure: given tasks, overrides, and completions, it returns occurrences for a date range.

## Routing

Hash routes, so the app works from any folder or static host:

| Route | Screen |
|---|---|
| `#/` | Dashboard |
| `#/welcome` | First run |
| `#/calendar?view=month&date=YYYY-MM-DD` | Calendar |
| `#/tracker` | Care Tracker |
| `#/task/new?date=…` | Add task |
| `#/task/:id?d=YYYY-MM-DD` | Task details for one occurrence |
| `#/task/:id/edit?d=…&scope=one\|future\|all` | Edit task |
| `#/training?cat=…&show=…&q=…` | Training Library |
| `#/training/new` | Add command |
| `#/training/:id` | Command details |
| `#/training/:id/edit` | Edit command |
| `#/progress?range=7&type=all` | Progress & History |
| `#/settings` | Settings |
| `#/dog/new`, `#/dog/:id` | Dog form |

## Persistence

- Database name defaults to `sdc`. Adding `?db=<name>` to the URL uses a separate database. Tests rely on this, so they never touch real data.
- On start the app calls `navigator.storage.persist()` to ask the browser not to evict data.
- Data survives refresh, browser restart, and computer restart. It does not survive clearing site data or uninstalling the browser, which is why export exists.

## Video strategy

See PRD §10. Stored files are Blobs in the `videoAssets` store and played through object URLs that are released when the screen closes. Linked and embedded videos stream from their host and need internet.

## Offline

`sw.js` precaches the app shell and sample content. Requests are network-first so updates appear immediately when online, with the cached copy used offline. Service workers only run on `https://` or `localhost`, so offline mode is unavailable when the app is opened over plain `http://` on a local network.

## Running

| Task | Command |
|---|---|
| Start the app | Double-click `Start App.cmd`, or `powershell -ExecutionPolicy Bypass -File start.ps1` |
| Start on the local network (tablet) | Double-click `Start App for Tablet.cmd`, or `powershell -ExecutionPolicy Bypass -File start.ps1 -Lan` |
| Preview at a device size | `http://localhost:5173/tests/preview.html?w=375&h=812#/tracker` |
| Unit and integration tests | Start the app, open `http://localhost:5173/tests/` |
| End-to-end tests | Start the app, open `http://localhost:5173/tests/e2e.html` |
| Static check ("build") | `powershell -ExecutionPolicy Bypass -File tools/check.ps1` |
| Production deploy | Copy the folder (minus `tests/`, `tools/`, `docs/`) to any static https host. Not done without the owner's permission. |

No services, keys, or environment variables are required.
