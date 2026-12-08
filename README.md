# Blue Star

A tablet-friendly app for Blue Star Service Dogs handlers and their teachers (formerly called Service Dog Companion):

- **Calendar:** day, week, month, and year views for feeding, walks, grooming, medication, training, and appointments. Tap a date to see what is planned or add a task for that day. Tasks can repeat, can be assigned to one student or everyone, and are ticked off from the calendar. A **Training** task names the command to practice (a list from the Library) and a daily goal in times and/or minutes, like the weekly homework sheet. Marking the day done asks how many times and how it went, adds it to the command's practice log, and the task's page shows the week at a glance. Times follow the 12-hour or 24-hour clock chosen in Settings, including the time picker.
- **Library:** four sections.
  - **Commands:** one page per command with a video, steps, what success looks like, troubleshooting, notes, a practice log (with repetitions and minutes), a progress level (Not started, Learning, Practicing, **Needs improvement**, Mastered, each explained on screen), a suggested level from recent practice, and a teacher's sign-off. Each page says where its video comes from (YouTube, a website, or a file stored on this device, with its size and length), and teachers can add or change the video in one step with **Add video**. A stored video can be up to 1:30 long.
  - **Standard Tasks:** Blue Star's Standard Task List. Any task can be added to the calendar as practice.
  - **Handler Manual:** the program manual with a contents list and search. A teacher loads it from the manual file.
  - **Weekly Homework:** the weekly practice sheet (times and minutes per day, checklist, comments) that students fill in and teachers review.
- **Monthly prevention:** Home shows when heartworm and flea/tick prevention were last given and when they are due, from the handler manual's rule that both are given monthly.
- **Feedback:** teachers and students leave notes on a task for a specific student. Feedback is separate from marking a task done.
- **Progress:** teachers pick a student, see that student's commands grouped by level (Needs improvement first), the notes about them (training notes and their homework comments and reviews), and what they marked done or logged in the last 30 days, then open a command for its progress. Students go straight to their own page. **Whole-dog overview** keeps completion rates, training totals, and the dated history.
- **Students and profiles:** each person has a profile with their picture, their name, then the dogs they work with. The Students page has an **Active / Inactive** switch.
- **Text size and time format:** Settings > Display has a Text size slider from 0% to 100% (50% is Normal; A− and A+ step 5% at a time), quick sizes (Extra small, Small, Normal, Large, Extra large) and Time format, which switches every time in the app between 12-hour and military (24-hour) time. Drop-downs, dates and times open the app's own pickers, sized for touch and kept above the bottom bar.
- **Student Login and Teacher Login:** the first screen welcomes you to Blue Star Service Dogs and asks Teacher or Student, then opens that login. Teachers add students, assign tasks, manage the Library, and handle backups. Students see their own tasks, homework, and feedback.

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
- **Everyday use, installed like an app:** Blue Star is published as a free website on GitHub Pages (see [docs/HOSTING.md](docs/HOSTING.md)). Open its address once, tap **Install Blue Star** (or **Share → Add to Home Screen** on an iPad), and it opens from its own star icon, full screen, works offline, and updates itself. The first screen and **Settings → Install the app** show the steps for each device. Publishing needs a one-time setting by the repository owner, and the app should belong to a Blue Star GitHub organization: see [Who needs a GitHub account](docs/HOSTING.md#who-needs-a-github-account).

Each device keeps its own data. A teacher can use **Settings → Export my data** and **Import a backup** to move it, accounts included.

## Training videos

The 32 sample commands have **no videos** and are labeled **Sample**. Their text is general positive-reinforcement guidance, not professional advice. To add your trainer's material, open a command, press **Edit**, and choose one of these:

- **Link:** a YouTube or Vimeo link, or a direct `https://` link to an `.mp4` or `.webm` file.
- **File from this device:** a video clip up to 1 minute 30 seconds long (and 500 MB). It is stored on the device and plays offline. Longer clips are refused with a message to trim them.

Tick "This content is checked by me or my trainer" to remove the Sample label.

## First run and accounts

**Demo accounts.** A device with no accounts gets two demo accounts the first time the app opens:

| Who | Sign-in name | Signs in with |
|---|---|---|
| Teacher: Joe Blue | `joe blue` (or `joeblue`) | password `124356` |
| Student: Jessia Blue | `jessia blue` (or `jessiablue`) | one-time PIN `8569` |

Jessia's PIN works once: the first sign-in asks her to choose a password. Joe can reset her password on the **Students** page. Both are marked **Demo**. Because their passwords are public, they turn off by themselves the first time your own teacher account signs in with its password (or chooses its password after its one-time PIN). Until then, Home reminds whoever uses Joe Blue to add their own teacher account. A teacher can turn the demo accounts back on under **Students**.

**How signing in works**

1. A teacher adds each person on **Students → Add a person**: name, the dogs they work with, a sign-in name, a **one-time PIN** (numbers only; 4 to 8 digits for students, 6 to 8 for teachers), and optionally an email address. Spaces in sign-in names are ignored.
2. The person signs in once with that PIN. The app then asks them to **choose their own password** (at least 6 characters, not the PIN and not their sign-in name) and, optionally, an email address. Nothing else opens until they do. From then on the PIN no longer works; they use the password.
3. **Forgot your password?** on the login screen emails a 6-digit code (valid for 15 minutes, five tries) to the address on the account, then lets the person choose a new password. This needs a free EmailJS account; a teacher fills in three IDs in **Settings → Password reset emails** (see [the setup guide](docs/SETUP_GUIDE.md#9-password-reset-emails)). Without it, a teacher presses **Reset password** on the **Students** page, which gives the person a new one-time PIN and stops their old password.
4. A teacher who forgets their password can also use their **recovery code** (shown once when the first teacher account is made on a device).
5. Students choose **Student Login**; teachers choose **Teacher Login**. Picking the wrong one just shows "doesn't match", and choosing Teacher Login never gives a student teacher access.
6. People are signed out after 30 minutes without use, and after 12 hours at most. Sign out when you finish on a shared tablet.

Accounts made before this version keep their PIN or password; it simply becomes their password the next time they sign in.

### Accounts and security

PINs and passwords are never stored, only salted PBKDF2-SHA256 hashes (100,000 rounds). Emailed codes are stored only as hashes too. Five wrong tries lock that sign-in name for a minute. Every screen asks the data layer, which checks the signed-in role before reading or changing anything.

These accounts keep students in their own lane on a shared device. They are not a defense against someone with developer tools on that device, because all data lives in that browser's storage. A version that syncs between devices would need a server that checks roles itself. See [docs/DECISIONS.md](docs/DECISIONS.md) D7 and D16 to D20.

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

Browsers can clear stored data, for example when a device runs low on space. A teacher should use **Settings → Export my data** regularly and keep the file somewhere safe. The Home screen reminds teachers once a month. The backup contains accounts with their PIN and password hashes (never the PINs or passwords themselves) and profile pictures, and does not contain anyone's sign-in session.

## Possible future features

From Blue Star's notes, not built yet:

- **Connect to Google Calendar**, so tasks show in a person's own calendar.
- **Current homework**, a single view of the homework due now.

## For developers

| Task | How |
|---|---|
| Start | `powershell -ExecutionPolicy Bypass -File start.ps1` (options: `-Port 8080`, `-Lan`, `-NoBrowser`) |
| Unit and integration tests | Start the app, open `http://localhost:5173/tests/` |
| End-to-end tests | Start the app, open `http://localhost:5173/tests/e2e.html` |
| Screen-size preview | `http://localhost:5173/tests/preview.html?w=375&h=812#/calendar` |
| Static check (stands in for a build) | `powershell -ExecutionPolicy Bypass -File tools/check.ps1` |
| Regenerate icons | `powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1` |
| Publish guard and file check (any computer with Node and the Git command line) | `node tools/build-site.mjs --check` |
| All tests plus the install checks, headless (as GitHub runs them) | `node tools/test-browser.mjs` (needs Playwright, see [docs/HOSTING.md](docs/HOSTING.md#for-developers)) |

Plain JavaScript modules, IndexedDB, and a service worker. No build step and no dependencies. Tests use temporary databases and made-up accounts, and never touch real data. Add `?db=<name>` to the app URL to use a separate database.

Project documents:

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Screens](docs/SCREENS.md) and [user journeys](docs/USER_JOURNEYS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md) and [test plan and results](docs/TEST_PLAN.md)
- [Decisions for the owner](docs/DECISIONS.md)
- [Hosting and long-term support](docs/HOSTING.md)
- [Implementation progress for the Blue Star upgrade](IMPLEMENTATION_PROGRESS.md)
