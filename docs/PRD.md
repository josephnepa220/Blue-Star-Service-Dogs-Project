# Service Dog Companion App — Product Requirements Document (PRD)

Status: v1.0 — approved for build via `/goal` on 2026-11-02
Related: [ARCHITECTURE.md](ARCHITECTURE.md) · [DATA_MODEL.md](DATA_MODEL.md) · [SCREENS.md](SCREENS.md) · [USER_JOURNEYS.md](USER_JOURNEYS.md) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [TEST_PLAN.md](TEST_PLAN.md) · [DECISIONS.md](DECISIONS.md)

---

## 1. Product vision and goals

**Vision.** A simple, polished, reliable app that helps a service dog handler keep up with daily care and work through training commands. Tablet first, with phones and desktops fully supported.

**Goals**
1. Answer "what do I need to do for my dog today?" in under five seconds.
2. Make every training command a self-contained lesson: video, explanation, steps, success criteria, troubleshooting, and honest progress tracking.
3. Need zero technical knowledge: no accounts, no servers to configure, no paid services.
4. Never lose data silently: everything persists on the device and can be exported and restored.

**Non-goals for the first version (MVP):** cloud sync, multiple caregivers on separate devices, user accounts, push notifications, veterinary integrations, automatic skill assessment, AI features.

---

## 2. Intended users and their needs

| User | Situation | Needs |
|---|---|---|
| Primary handler | Owns or is training a service dog. Limited technical comfort. Uses a tablet at home and a phone on the go. | Daily checklist, clear overdue items, one place to learn and log commands |
| Trainer or helper (future) | Helps with training sessions | Read the same lessons and log a session |
| Family member (future) | Covers feeding or walks occasionally | See today's tasks and tick them off |

Users may have reduced dexterity, low vision, or fatigue. Large targets, high contrast, and few steps are requirements, not polish.

---

## 3. Primary user journeys

1. **Morning check.** Open app → Dashboard shows today's tasks and anything overdue → tap to complete each → "All done" state.
2. **Log a training session.** Training → pick a command → watch video → practice → "Log practice" with a result and note → last-practiced date updates.
3. **Schedule an appointment.** Calendar → tap a day → Add → Appointment with time and location → shows in Calendar, Dashboard, and Care Tracker.
4. **Set up a recurring task.** Care Tracker → Add task → "Feed" every day at 07:00 → each day shows it; completing today does not affect tomorrow.
5. **Reschedule.** Open one occurrence → Reschedule → only that occurrence moves; the series continues.
6. **Review progress.** Progress → completions, skips, training sessions, and command status counts.
7. **Back up.** Settings → Export my data → file saved → later Import restores everything.
8. **Replace a placeholder video.** Command → Edit → paste a link or choose a video file → video plays; Sample label can be cleared.

Flowcharts: [USER_JOURNEYS.md](USER_JOURNEYS.md).

---

## 4. Functional requirements and acceptance criteria

IDs (FR-x) are referenced by the test plan. **MVP** = must ship. **Opt** = ship if time allows, must not block.

### 4.1 Dogs
- **FR-1 (MVP)** Create, edit, and archive a dog profile: name (required), photo, birth date, breed, notes. *Accept:* saved profile shows on Dashboard after refresh.
- **FR-2 (MVP)** First run offers "Add your dog" or "Try with a sample dog". The sample is labeled and can be renamed. An optional starter routine (feeding and walks) can be added. *Accept:* fresh install shows the welcome screen; choices persist.
- **FR-3 (Opt)** Multiple dogs. A dog switcher appears only when more than one active dog exists. *Accept:* switching filters tasks and training progress.

### 4.2 Care tasks
- **FR-4 (MVP)** Add a task: title, category (Feeding, Walk, Grooming, Medication, Training, Appointment, Other), date, optional time, optional duration, optional location, optional notes, repeat rule. *Accept:* task appears in Calendar, Care Tracker, and Dashboard on the right date.
- **FR-5 (MVP)** Repeat options: none, every N days, every N weeks on chosen weekdays, every N months on a day of month, optional end date. *Accept:* correct dates across month ends, leap years, and daylight-saving changes (§9).
- **FR-6 (MVP)** Complete, undo, skip, reschedule, edit, and delete. For repeating tasks, edit and delete ask "This day only", "This and future days", or "Every day in the series". *Accept:* each action is tested and history stays accurate.
- **FR-7 (MVP)** Completing records the time. An optional note can be added afterwards. *Accept:* visible in History after refresh.
- **FR-8 (MVP)** **Overdue** = scheduled on an earlier day in the last 7 days, on or after the day the task was created, and not completed or skipped. Today's timed tasks past their time show a "Late" label. *Accept:* a task from yesterday appears under Overdue.
- **FR-9 (MVP)** Deleting asks for confirmation. Past completions remain in History with the title they had at the time.

### 4.3 Calendar
- **FR-10 (MVP)** Day, week, month, and year views (year: twelve small months, a dot on days with tasks, tap a day for its menu or a month name for that month) with previous, next, and Today. *Accept:* a task appears on the same date in all three views.
- **FR-11 (MVP)** Tap a day in month view to open it. Tap a task to open its details.
- **FR-12 (Opt)** Week starts on Sunday or Monday (setting).

### 4.4 Care Tracker
- **FR-13 (MVP)** Sections for Overdue, Today (grouped by category), and Next 7 days. Large tap-to-complete controls and a progress bar.
- **FR-14 (MVP)** Empty state explains how to add the first task.

### 4.5 Training Library
- **FR-15 (MVP)** Commands grouped by category, with search, a Favorites filter, and a progress filter. *Accept:* search "sit" finds Sit; favorite persists.
- **FR-16 (MVP)** Command detail: video player, name, description, steps, success criteria, troubleshooting, progress control, notes, last-practiced date, practice log.
- **FR-17 (MVP)** Progress states: Not started, Learning, Practicing, Mastered, Needs improvement. Only the user changes the state. Needs improvement shows in red on cards, is a Library filter, is counted on Home and Progress, and Home lists those commands first. *Accept:* logging practice never changes the state.
- **FR-18 (MVP)** Log practice: date, optional minutes, result (Struggled, Okay, Good), note. Sessions can be deleted with confirmation.
- **FR-19 (MVP)** Video sources: a video file from the device (stored in the app), a direct video link, or a YouTube or Vimeo link. Missing or failing videos show a friendly fallback with "Replace video". *Accept:* a broken link shows the fallback and the rest of the page works.
- **FR-20 (MVP)** Add, edit, and delete commands and categories in the app, including videos. Sample content is labeled "Sample content" until the user marks it verified.
- **FR-21 (Opt)** Content packs: a JSON file of categories and commands that can be imported without touching user progress. The built-in samples use the same format.

### 4.6 Dashboard
- **FR-22 (MVP)** Greeting with dog name, today's progress, overdue items, next upcoming items, recent training, command status counts, and a backup reminder.

### 4.7 Progress & History
- **FR-23 (MVP, simple)** Filter by date range and type. Show completions, skips, training sessions, care completion rate per category, and command status counts. Teachers can pick one student to see the commands that student is working on (with levels), their notes and homework comments, and everything they logged. Students see the same for themselves. Renaming a task never rewrites past records.

### 4.8 Settings and data
- **FR-24 (MVP)** Text size (a 0% to 100% slider, 50% Normal, and Extra small, Small, Normal, Large, Extra large; smaller sizes keep tap targets at 44 px and typing fields at 16 px), theme (System, Light, Dark), first day of week, time format (12-hour or military 24-hour, used by every time shown and every time picker), show or hide sample content.
- **FR-24a** Drop-downs, date boxes and time boxes open app-drawn panels (a list, a month calendar, hour and minute grids) that match the theme, work by touch and keyboard, and open above the bottom bar. Browsers without the Popover API keep their own controls.
- **FR-25 (MVP)** Export everything as one JSON file, including stored videos and photos when the total is under 100 MB.
- **FR-26 (MVP)** Import with "Replace everything" or "Merge", after a summary and confirmation. Invalid files change nothing.
- **FR-27 (MVP)** Delete all data after typing DELETE.

### 4.9 Training program (added in v1.1, combined with accounts in v1.2)
- **FR-28** *(replaced)* Handlers and trainers as a separate list. Replaced by student and teacher accounts; the list's records are kept on the device and in backups (DECISIONS D14).
- **FR-29** Practice records repetitions (1–500) and who logged it (the signed-in account). *Accept:* the practice log and Progress show the repetitions and, to anyone allowed to see it (DECISIONS D12), the name; Progress totals the repetitions. Practice logged by the v1.1 release still shows its handler's name.
- **FR-30** *(replaced)* Per-command homework targets and a Homework tab. Replaced by the Library's Weekly Homework, built from Blue Star's sheet; old `#/homework` links open it.
- **FR-31** *(replaced)* A made-up behavior checklist. Replaced by the checklist on Blue Star's Weekly Homework sheet; earlier ticks are kept in storage and backups.
- **FR-32** *(covered)* Printing: Weekly Homework has a Print button.
- **FR-33** Trainer sign-off on a command records the teacher and the date and never changes the progress level. *Accept:* only teachers can sign off or remove a sign-off, in the screens and in the data layer; students see it.
- **FR-34** *(replaced)* Medication presets. Replaced by Monthly prevention (heartworm and flea/tick) on Home and Add task; the welcome screen can add both. Reminders the presets made count under Monthly prevention, and the all-in-one preset counts for both.
- **FR-35** Standard service-dog task library: 32 sample commands in 8 categories. A deleted sample stays deleted when the sample pack is updated, until **Restore sample commands**, including one deleted on an earlier version that did not keep track.

---

## 5. Nonfunctional requirements

| Area | Requirement |
|---|---|
| Accessibility | WCAG 2.1 AA contrast. Every control keyboard reachable with visible focus. Every control labeled. Touch targets at least 44×44 px. Respects reduced-motion. Icons always paired with text. |
| Performance | First load under 2 s on a mid-range tablet. Views render under 100 ms with 1,000 tasks and years of history. |
| Reliability | Writes use IndexedDB transactions. A failed write shows an error and keeps the form. Each screen is wrapped so a crash shows a recoverable message. |
| Offline | Works offline after first load (service worker). Stored videos play offline. Linked videos need internet and say so. |
| Privacy | No data leaves the device unless the user exports it. No analytics or tracking. YouTube or Vimeo loads only after the user taps play. |
| Compatibility | Current Safari (iPadOS 16+), Chrome, Edge, Firefox. Portrait and landscape. 360 px to 1440 px wide. |
| Maintainability | Plain JavaScript modules with no build step and no third-party runtime dependencies. Domain logic covered by unit tests. |

---

## 6. Information architecture

Navigation: bottom bar on phones and portrait tablets, left rail on landscape tablets and desktops.

1. **Dashboard** — today at a glance
2. **Calendar** — day, week, month, year
3. **Care Tracker** — today's planner
4. **Training** — command library
5. **Progress** — history and statistics
6. **Settings** — dogs, display, backup

Each answers a different question. If testing shows Dashboard and Care Tracker overlap too much, they can merge without data changes.

---

## 7. Screens

Full inventory and wireframes: [SCREENS.md](SCREENS.md).

---

## 8. Data model

Full schema: [DATA_MODEL.md](DATA_MODEL.md). Entities: Dog, CareTask, TaskOverride, TaskCompletion, TrainingCategory, TrainingCommand, VideoAsset, CommandProgress, TrainingSession, Settings.

---

## 9. Calendar, repeat, and time-zone behavior

- **Wall-clock schedule.** Dates and times are stored as local calendar values (`YYYY-MM-DD`, `HH:mm`), never as UTC instants. A 07:00 task stays at 07:00 through daylight-saving changes and travel.
- **Event timestamps** (completed at, practiced at) are ISO‑8601 with the local offset, e.g. `2026-11-02T07:04:12-05:00`.
- **Date math** uses whole-day arithmetic on calendar dates, so a DST day never shifts a date.
- **Repeat rules** live on the task. Occurrences are computed for the dates being shown, not stored. Day 31 in a 30-day month falls on the last day. Every-N-days counts from the start date. Every-N-weeks counts weeks from the start date's week.
- **Overrides** store per-day changes keyed by task and original date: moved, cancelled, or edited fields.
- **Completions** are keyed by task and original date, so completing today never marks tomorrow done.
- **Today** is the device's local date.

---

## 10. Video storage and playback

- `file`: stored as a Blob in IndexedDB and played with a native `<video>` element. Up to 1:30 long (checked when chosen and again when saved) and 500 MB per file, with a warning above 150 MB. Videos stored before 1.4.0 are kept as they are.
- `url`: a direct `https` video link played in `<video>`.
- `embed`: YouTube (privacy-enhanced `youtube-nocookie.com`) or Vimeo. The iframe loads only after the user taps play.
- Built-in sample commands ship with **no video**. The player shows "No video yet" with "Add a video". **The app never invents video links.**
- Load failures show the reason and "Replace video" and "Try again".

---

## 11. Training progress and history

- Progress state is always the user's choice.
- Sessions store the command name at the time of logging. Editing a command never changes past sessions.
- Task completions store the task title and category at completion time.

---

## 12. Error handling and empty states

| Situation | Behavior |
|---|---|
| No dog | Welcome screen with one clear action |
| No tasks today | "Nothing scheduled today" with Add task |
| Search finds nothing | "No commands match … Try another word or add a command" |
| Video missing or broken | Fallback panel with reason, Replace, Try again |
| Save fails | Error message, form keeps its contents |
| Storage full | Message pointing to stored videos in Settings |
| Invalid import file | Explains what is wrong; nothing changes |
| Unexpected screen error | "Something went wrong on this screen" with Reload |

Completing or skipping shows a message with Undo.

---

## 13. Security and data ownership

- All data stays on the device and belongs to the user. Exports use a documented JSON format.
- No sign-in, because there is no server. Any future cloud sync needs its own PRD covering accounts, data isolation, and encryption.
- No medical diagnosis fields. Medication tasks hold a name and schedule only. Notes are free text; the app recommends against storing sensitive details.
- The app has no secrets. Any future keys go in git-ignored `.env` files.

---

## 14. Backup, export, and recovery

- **Export:** one versioned JSON file (`schemaVersion`). Videos and photos are embedded as base64 when the total is under 100 MB. Otherwise they are listed under `omittedVideoAssets` so the user knows what to re-add.
- **Import:** validated first. Shows counts. "Replace everything" or "Merge" (adds missing records, keeps the newer version of records that exist in both).
- **Browser storage is not a backup.** Dashboard and Settings remind the user if there has been no export in 30 days. The app requests persistent storage to reduce eviction risk.

---

## 15. Risks, assumptions, decisions

**Risks**
- Browsers can clear site data, especially Safari after weeks without use. Mitigation: persistent-storage request, export reminders.
- The library could look finished with no real videos. Mitigation: loud "Sample content" and "No video yet" labels and an in-app editor.
- Large stored videos can fill storage. Mitigation: size limits and a storage meter.

**Assumptions (reversible)**
- One handler per device. No sign-in.
- English only. Text lives in the view modules and can be extracted later.
- Reminders are in-app (overdue and late labels). OS notifications are future work.

**Owner decisions:** [DECISIONS.md](DECISIONS.md).

---

## 16. Scope

**MVP:** FR-1, 2, 4–11, 13–20, 22–27, nonfunctional table, installable PWA, export and import.
**Optional:** FR-3, FR-12, FR-21, dark theme.
**Future:** OS notifications, cloud sync and caregivers, trainer content packs, printable schedule, vet record attachments, translations.
