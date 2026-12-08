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
sw.js                    Service worker (published: opens one whole saved version; local: network-first)
start.ps1                Local web server
Start App.cmd            Double-click launcher for Windows
css/app.css              All styles, theme tokens, responsive layout
assets/                  Icons
src/
  boot.js                Start-up safety net: opens a fixed version while the app cannot start
  main.js                Boot: open database, seed content, start router
  lib/                   Pure helpers: dom, dates, recurrence, validation, video, ids
  data/                  db.js (IndexedDB), repo.js (domain operations), guard.js (role checks),
                         policy.js (role rules), accounts.js (sign-in), backup.js, seed.js
  content/seed.json      Sample training content pack
  content/blue-star.json Blue Star Standard Task List
  ui/                    shell (navigation), router, dialogs, toasts, task row
  ui/views/              One module per screen
tests/
  index.html             Unit and integration tests
  e2e.html               End-to-end tests driving the real app
tools/
  check.ps1              Static project check
  make-icons.ps1         Regenerates PNG icons
  build-site.mjs         Publish guard, and builds the public website (GitHub Pages)
  test-guard.mjs         Tests the publish guard on made-up private files
  test-browser.mjs       Runs every test headless, plus the install and update checks
  make-screenshots.mjs   Remakes the install window pictures
docs/                    PRD, architecture, data model, plans
```

## Layers

```mermaid
flowchart LR
    V[ui/views] --> G[data/guard.js]
    G --> P[data/policy.js]
    G --> A[data/accounts.js]
    G --> R[data/repo.js]
    A --> C[lib/crypto.js]
    V --> L[lib: dates, video, dom]
    R --> REC[lib/recurrence.js]
    R --> D[data/db.js]
    A --> D
    B[data/backup.js] --> D
    S[data/seed.js] --> D
    D --> IDB[(IndexedDB)]
```

- **Views** never touch IndexedDB or the raw repository. They get `app.repo`, which is the **guarded repository**.
- **guard.js** reads the current session on every call, ends it if it has expired, and checks the signed-in person's role with **policy.js** before calling the raw repository. Students only ever receive their own and "everyone" tasks, their own feedback, and their own homework. A refused action throws an error with code `forbidden`, `signed_out`, or `expired`, and the router turns these into the "This page is for teachers" screen or the sign-in screen.
- **policy.js** holds the rules as pure functions (`can`, `canSeeTask`, `canManageTask`, `canUndoCompletion`, `canSeeFeedback`, `canEditHomework`), so they are unit tested on their own.
- **accounts.js** creates accounts, checks PINs (salted PBKDF2-SHA256, 100,000 rounds, through Web Crypto with an identical pure-JavaScript fallback), keeps the session record, counts failed sign-ins, and handles teacher recovery codes. It never returns PIN hashes to callers.
- **repo** validates input, keeps snapshots for history, and runs multi-store changes in one transaction.
- **recurrence** is pure: given tasks, overrides, and completions, it returns occurrences for a date range.

Because everything runs in one browser, this protects people from each other in normal use. It is not a security boundary against someone with developer tools on the same device. See `docs/DECISIONS.md` D7.

## Routing

Hash routes, so the app works from any folder or static host:

| Route | Screen | Who |
|---|---|---|
| `#/setup` | Create the first teacher account (only when the device has no accounts) | Signed out |
| `#/login?next=…` | Welcome: choose Teacher or Student. `next` is the page someone opened while signed out; signing in goes straight there (only pages inside the app, never a teachers' page for a student) | Signed out |
| `#/login?as=student\|teacher` | Student Login and Teacher Login | Signed out |
| `#/recover` | Reset a teacher PIN with the recovery code | Signed out |
| `#/` | Dashboard (different for teachers and students) | Everyone |
| `#/welcome` | First run: add the dog | Teachers |
| `#/calendar?view=day\|week\|month\|year&date=YYYY-MM-DD&student=…` | Calendar with the date menu | Everyone (teachers can filter by student) |
| `#/tracker` | Redirects to `#/calendar?view=day` (the Care tab was removed) | Everyone |
| `#/task/new?date=…&assignee=…&title=…&back=…` | Add task | Everyone (students add only for themselves) |
| `#/task/:id?d=YYYY-MM-DD` | Task details and feedback for one occurrence | Everyone, if the task is theirs or for everyone |
| `#/task/:id/edit?d=…&scope=one\|future\|all` | Edit task | Teachers, or the student who created it |
| `#/training?cat=…&show=…&q=…` | Library: Commands | Everyone |
| `#/training/new`, `#/training/:id/edit` | Add or edit a command | Teachers |
| `#/training/:id` | Command details | Everyone |
| `#/library/standard-tasks` | Library: Standard Tasks | Everyone |
| `#/library/standard-tasks/:id` | Opens Standard Tasks searched to that task | Everyone |
| `#/library/standard-tasks/new`, `…/:id/edit` | Add or edit a standard task | Teachers |
| `#/library/manual`, `#/library/manual/:id` | Library: Handler Manual and one section | Everyone |
| `#/library/manual/new`, `…/:id/edit` | Add or edit a manual section | Teachers |
| `#/library/homework?week=…&student=…` | Library: Weekly Homework | Students (own); teachers (any student, with review) |
| `#/people` | Students and teachers | Teachers |
| `#/progress?range=7&type=all` | Progress & History | Everyone (students see their own) |
| `#/settings` | Settings | Everyone (students see display settings and their account only) |
| `#/dog/new`, `#/dog/:id` | Dog form | Teachers |

Short addresses people type are sent to the screen they mean: `#/home`, `#/library` and `#/commands` (Library), `#/manual`, `#/standard-tasks`, `#/tasks` (Calendar), `#/students` (Students, teachers only), and `#/student` or `#/teacher` (that login, or Home when already signed in).

## Persistence

- Database name defaults to `sdc`. Adding `?db=<name>` to the URL uses a separate database. Tests rely on this, so they never touch real data.
- On start the app calls `navigator.storage.persist()` to ask the browser not to evict data.
- Data survives refresh, browser restart, and computer restart. It does not survive clearing site data or uninstalling the browser, which is why export exists.

## Video strategy

See PRD §10. Stored files are Blobs in the `videoAssets` store and played through object URLs that are released when the screen closes. Linked and embedded videos stream from their host and need internet.

## Offline

`sw.js` precaches the app shell and sample content (the `SHELL` list). The published site (`BUILD` set by `tools/build-site.mjs`) opens from that saved copy, one whole version: a publish arrives as a new worker that downloads every file, checked against the fingerprints the build wrote into `FILES`, and open pages then say "A new version of Blue Star is ready" with Reload (`src/ui/install.js`). If the host is down, the site moved, or the device is offline, the saved copy still opens. `src/boot.js` opens a newer version at once while the app has not started ("Loading…", or "The app could not start"), so a fixed or reverted publish reaches a device stuck on a broken one; on a first visit that cannot start, it (or `showFatal` in `src/main.js`) registers the worker anyway, so Reload can open the fix. Both Reload buttons ask the host for a newer version for up to 4 seconds, then reload. `.github/workflows/pages.yml` publishes a commit only while it is still the newest on `main` (checked in its own job before the publish queue, and again in turn), and `src/ui/install.js` also announces a version that took over while the app was still starting. A local copy (`BUILD` `'dev'`, from `start.ps1`) is network-first, so edits show at once, with the cached copy used offline. Service workers only run on `https://` or `localhost`, so offline mode is unavailable when the app is opened over plain `http://` on a local network.

## Running

| Task | Command |
|---|---|
| Start the app | Double-click `Start App.cmd`, or `powershell -ExecutionPolicy Bypass -File start.ps1` |
| Start on the local network (tablet) | Double-click `Start App for Tablet.cmd`, or `powershell -ExecutionPolicy Bypass -File start.ps1 -Lan` |
| Preview at a device size | `http://localhost:5173/tests/preview.html?w=375&h=812#/calendar` |
| Unit and integration tests | Start the app, open `http://localhost:5173/tests/` |
| End-to-end tests | Start the app, open `http://localhost:5173/tests/e2e.html` |
| Static check ("build") | `powershell -ExecutionPolicy Bypass -File tools/check.ps1` |
| Production deploy | GitHub Pages, by `.github/workflows/pages.yml`: tests, then `tools/build-site.mjs --out _site` publishes only the app's files. See HOSTING.md and DECISIONS.md D24. |

No services, keys, or environment variables are required.
