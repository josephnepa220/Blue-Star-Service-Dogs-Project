# Service Dog Companion

A tablet-friendly app for Blue Star Service Dogs handlers and their teachers:

- **Calendar:** day, week, month, and year views for feeding, walks, grooming, medication, training, and appointments. Tap a date to see what is planned or add a task for that day. Tasks can repeat, can be assigned to one student or everyone, and are ticked off from the calendar.
- **Library:** four sections.
  - **Commands:** one page per command with a video, steps, what success looks like, troubleshooting, notes, a practice log (with repetitions and minutes), a progress level (Not started, Learning, Practicing, Mastered or Needs improvement), and a teacher's sign-off.
  - **Standard Tasks:** Blue Star's Standard Task List. Any task can be added to the calendar as practice.
  - **Handler Manual:** the program manual with a contents list and search. A teacher loads it from the manual file.
  - **Weekly Homework:** the weekly practice sheet (times and minutes per day, checklist, comments) that students fill in and teachers review.
- **Monthly prevention:** Home shows when heartworm and flea/tick prevention were last given and when they are due, from the handler manual's rule that both are given monthly.
- **Feedback:** teachers and students leave notes on a task for a specific student. Feedback is separate from marking a task done.
- **Progress & History:** a teacher picks a student to see the commands they're working on, their notes and homework comments, and everything they logged. Students see their own.
- **Time format:** Settings > Display > Time format switches every time in the app between 12-hour and military (24-hour) time. Drop-downs, dates and times open the app's own pickers, sized for touch and kept above the bottom bar.
- **Student Login and Teacher Login:** the first screen welcomes you to Blue Star Service Dogs and asks Teacher or Student, then opens that login. teachers add students, assign tasks, manage the Library, and handle backups. Students see their own tasks, homework, and feedback.

Everything is stored on the device you use. There is no server and no tracking. Accounts are local to the device: see [the security note](#accounts-and-security).

## Start the app

Double-click **`Start App.cmd`**. A window opens and your browser shows the app at:

```
http://localhost:5173/
```

Keep the black window open while you use the app. Close it, or press Ctrl+C in it, to stop.

If double-clicking does not work, open PowerShell in this folder and run:

```bash
powershell -ExecutionPolicy Bypass -File start.ps1
```

Nothing needs to be installed. The app uses only PowerShell, which comes with Windows, and your web browser.

## Use it on a tablet

See [docs/SETUP_GUIDE.md](docs/SETUP_GUIDE.md) for step-by-step instructions. In short:

- **Same Wi-Fi, quick test:** double-click **`Start App for Tablet.cmd`**. The window shows an address such as `http://192.168.1.20:5173/`. Type it into the tablet's browser. The computer must stay on.
- **Everyday use with offline support and a home-screen icon:** the app must be served over `https`. A free static host such as GitHub Pages or Netlify can do that. This has not been set up, because publishing needs your permission.

Each device keeps its own data. A teacher can use **Settings → Export my data** and **Import a backup** to move it, accounts included.

## Training videos

The 32 sample commands have **no videos** and are labeled **Sample**. Their text is general positive-reinforcement guidance, not professional advice. To add your trainer's material, open a command, press **Edit**, and choose one of these:

- **Link:** a YouTube or Vimeo link, or a direct `https://` link to an `.mp4` or `.webm` file.
- **File from this device:** a video clip up to 1 minute 30 seconds long (and 500 MB). It is stored on the device and plays offline. Longer clips are refused with a message to trim them.

Tick "This content is checked by me or my trainer" to remove the Sample label.

## First run and accounts

1. The first time the app opens on a device it asks for a **teacher account** (name, sign-in name, and a PIN or password of at least 6 characters). It then shows a **recovery code** once. Write it down: it is the only way to reset a forgotten teacher PIN.
2. The teacher adds the dog, then adds students on the **Students** page. Give each student their sign-in name and starting PIN privately.
3. Students choose **Student Login**; teachers choose **Teacher Login**. Picking the wrong one just shows "doesn't match", and choosing Teacher Login never gives a student teacher access.
4. People are signed out after 30 minutes without use, and after 12 hours at most. Sign out when you finish on a shared tablet.

Students who forget their PIN ask a teacher to reset it. A teacher who forgets their PIN uses **Teacher Login → Forgot your PIN?** with the recovery code.

### Accounts and security

PINs are never stored, only salted PBKDF2-SHA256 hashes (100,000 rounds). Five wrong tries lock that sign-in name for a minute. Every screen asks the data layer, which checks the signed-in role before reading or changing anything.

These accounts keep students in their own lane on a shared device. They are not a defense against someone with developer tools on that device, because all data lives in that browser's storage. A version that syncs between devices would need a server that checks roles itself. See [docs/DECISIONS.md](docs/DECISIONS.md) D7.

## Handler Manual

The manual is not stored in this repository. A teacher opens **Library → Handler Manual → Load manual file** and picks the manual file (`manual-pack.json`) they were given. Loading it again later adds only new sections and never overwrites edits.

## Training program features

These came from a second update (the training program) and were combined with the accounts above:

- **32 sample commands**, including standard service-dog tasks (wait, block, cover, retrieve a named item, lights, alert to a sound, get help, deep pressure therapy, find the exit, load into a vehicle). All are labeled **Sample** for a trainer to review. A sample you delete stays deleted when the sample pack is updated; **Settings → Restore sample commands** brings them back.
- **Repetitions:** Log practice records repetitions as well as minutes. Each practice entry, on the command and in Progress, shows who logged it to anyone allowed to see that name (teachers see everyone; students see themselves, teachers, and classmates on a task they share). Progress totals the repetitions.
- **Trainer sign-off:** on a command, a teacher presses **Trainer sign-off**. It records the teacher's name and the date and never changes the progress level. Students see it but cannot sign off.
- **First run:** the welcome screen can add heartworm and flea/tick prevention to the calendar, monthly from that day.

Its handlers-and-trainers list, its behavior checklist, its Homework tab, and its medication presets were replaced by the accounts, the Library's Weekly Homework (from Blue Star's sheet), and Monthly prevention on Home. Anything it saved stays on the device and in backups, and the medication reminders its presets made (including the all-in-one flea, tick, and heartworm one) count under Monthly prevention. See [docs/DECISIONS.md](docs/DECISIONS.md) D13 and D14.

## Back up your data

Browsers can clear stored data, for example when a device runs low on space. A teacher should use **Settings → Export my data** regularly and keep the file somewhere safe. The Home screen reminds teachers once a month. The backup contains accounts with their PIN hashes (never the PINs) and does not contain anyone's sign-in session.

## For developers

| Task | How |
|---|---|
| Start | `powershell -ExecutionPolicy Bypass -File start.ps1` (options: `-Port 8080`, `-Lan`, `-NoBrowser`) |
| Unit and integration tests | Start the app, open `http://localhost:5173/tests/` |
| End-to-end tests | Start the app, open `http://localhost:5173/tests/e2e.html` |
| Screen-size preview | `http://localhost:5173/tests/preview.html?w=375&h=812#/calendar` |
| Static check (stands in for a build) | `powershell -ExecutionPolicy Bypass -File tools/check.ps1` |
| Regenerate icons | `powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1` |

Plain JavaScript modules, IndexedDB, and a service worker. No build step and no dependencies. Tests use temporary databases and made-up accounts, and never touch real data. Add `?db=<name>` to the app URL to use a separate database.

Project documents:

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Screens](docs/SCREENS.md) and [user journeys](docs/USER_JOURNEYS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md) and [test plan and results](docs/TEST_PLAN.md)
- [Decisions for the owner](docs/DECISIONS.md)
- [Implementation progress for the Blue Star upgrade](IMPLEMENTATION_PROGRESS.md)
