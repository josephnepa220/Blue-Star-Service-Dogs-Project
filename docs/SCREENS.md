# Screen Inventory and Wireframes

**Layout rules**
- Base text 18 px. Extra small 14 px, Small 16 px, Large text ×1.15, Extra large ×1.3. All sizes in `rem`; tap targets stay at least 44 px and typing fields stay 16 px at every size.
- Touch targets at least 44×44 px with 8 px spacing.
- Under 900 px wide: bottom navigation bar with icon and text label. 900 px and up: left rail.
- Content max width 1100 px, 16 px side gutters, no horizontal scrolling.
- One accent color for actions: Blue Star blue (`#1b5cb8` light, `#7ab0ff` dark), with hover, pressed, and focus states. A distinct overdue color. Category colors are always paired with a text label.
- The brand mark is a star (header, app icons, favicon).
- The header shows the signed-in person: a Teacher or Student label, their name, and Sign out (icon only on phones).

---

## S1 Welcome (first run)
```
+--------------------------------------------+
|  ★ Blue Star                                |
|  Let's start with the dog                  |
|  Dog's name [________________]             |
|  [x] Add a starter routine (feeding, walks)|
|  [ ] Add heartworm and flea/tick prevention|
|      to the calendar, monthly from today   |
|  [        Continue        ]                |
|  ------------------ or ------------------  |
|  [ Try it with a sample dog ]              |
+--------------------------------------------+
```

## S2 Dashboard
```
+--------------------------------------------+
| Good morning                    Sun, Nov 2 |
| Luna's day                                 |
|--------------------------------------------|
| TODAY      ████████░░  4 of 5 done         |
| [ Open today ]                             |
|--------------------------------------------|
| OVERDUE (1)                                |
|  (o) Brush coat · Grooming · Yesterday     |
|--------------------------------------------|
| COMING UP                                  |
|  Tue 10:00  Vet appointment                |
|  Wed 07:00  Feed                           |
|--------------------------------------------|
| RECENT TRAINING                            |
|  Sit · Good · Today                        |
|--------------------------------------------|
| COMMANDS  3 Mastered · 4 Practicing ·      |
|           2 Learning · 1 Needs improvement |
|           · 10 Not started (each opens the |
|           Library filtered to that level)  |
| NEEDS IMPROVEMENT (only when used)         |
|  Back · Last practiced yesterday           |
|--------------------------------------------|
| Backup reminder (if no export in 30 days)  |
+--------------------------------------------+
| Home Calendar Library Progress Students Settings |
+--------------------------------------------+
```

## S3 Calendar
- Header: `‹ Previous` · title (e.g. "November 2026") · `Next ›` · `Today` · `+ Add task`. Segmented control: Day · Week · Month. Teachers also get "Show tasks for: All students / one student".
- **Month:** 7-column grid. Each day shows up to 3 task names (dots and a count on phones). Today is outlined. **Tap a day to open the date menu.**
- **Date menu** (a dialog titled with the full date): `+ Add task` (focused first) · `Open this day` · the tasks on that day with time, category, and (for teachers) who each is for. Escape or Close returns focus to the date.
- **Week:** 7 day sections, each with its own `+ Add` button. Columns on wide screens, a list on phones.
- **Day:** for today, an Overdue card and "X of Y done", then "Any time" and tasks by time. Each row has a check button, title, time, category, status, and (for teachers) "For <student>" or "For everyone". This replaces the old Care Tracker.
- Add task from any of these opens the task form with the date filled in and a Back link to the same calendar view.

## S4 Task details
```
+--------------------------------------------+
| ‹ Back                                     |
| Feed                                       |
| Feeding · Repeats every day · 07:00        |
| Sunday, November 2, 2026 · Not done yet    |
| Notes: 1 cup kibble                        |
|                                            |
| [ Mark complete ]  [ Skip this day ]       |
| [ Reschedule ] [ Edit ] [ Delete ]         |
| Assigned to: Student Alpha · Added by: …   |
| Completion note [__________] [Save note]   |
| FEEDBACK (2)                               |
|  Test Teacher (Teacher) · Nov 24 · for you |
|  "Nice tuck on the back…"                  |
|  Feedback for [Everyone ▾]  (Everyone tasks)|
|  [______________] [ Send feedback ]        |
| HISTORY                                    |
|  Nov 1  Completed 07:04                    |
+--------------------------------------------+
```
Edit and Delete on repeating tasks ask: This day only · This and future days · Every day. Students see Reschedule, Edit, and Delete only on tasks they added themselves; on a teacher's task they see "only a teacher can change, move, or delete it". Only the person who marked a day done, or a teacher, can undo it.

## S5 Task form (add and edit)
Heading "Add a task for Tuesday, November 24, 2026" when opened from a date. Title · Description · Category (large chips) · Date · Time with "Any time" checkbox · Repeat (Does not repeat, Daily, Weekly, Monthly) · Every N · Weekdays (weekly) · Day of month (monthly) · Ends on (optional) · plain-language summary ("Repeats every Mon, Wed, Fri") · Duration · Location. Assigned to: teachers pick "Everyone (all students)" or one student; students see "You (name)". The date is labeled "Due date", or "Starts on" for a repeating task. "Save task" and Cancel; Save is disabled while saving so a double tap makes one task. Errors appear under fields and focus moves to the first error.

## S6 Care Tracker (removed)
The Care tab is gone from the menu. Its content lives in the calendar's Day view (S3). Old `#/tracker` links open that view.

## S7 Library: Commands
The Library has four tabs at the top: Commands · Standard Tasks · Handler Manual · Weekly Homework. Students can read everything; only teachers see Add, Edit, and reorder controls.

- Search box with clear button.
- Show filter chips: All · Favorites · Not started · Learning · Practicing · Mastered · Needs improvement.
- Category chips: All categories, each category.
- Cards: name, summary, progress label, favorite star, "Sample" tag, "No video yet" tag.
- "Add command" button.

## S8 Command details
```
+--------------------------------------------+
| ‹ Training                 [☆ Favorite] [Edit] |
| Sit                                        |
| Basic obedience · Practicing               |
| [ Sample content: replace with your        |
|   trainer's video and steps. Edit ]        |
| [          VIDEO 16:9                    ] |
|  or "No video yet. [Add a video]"          |
| WHAT IT IS · STEPS · WHAT SUCCESS LOOKS    |
| LIKE · TROUBLESHOOTING · SAFETY            |
| PROGRESS (Not started)(Learning)           |
|          (Practicing)(Mastered)            |
|          (     Needs improvement      )    |
| Last practiced: Today   [ Log practice ]   |
| Trainer sign-off: Ms. Lee, Nov 2, 2026     |
|   [Remove sign-off]  (teachers only)       |
|  or [ ✓ Trainer sign-off ] (teachers only) |
| NOTES [textarea]  [Save notes]             |
| PRACTICE LOG                               |
|  Nov 2 · Good · 12 reps · 10 min · Sam     |
|    "held 30 s"                    [Delete] |
+--------------------------------------------+
```
Wide screens: lesson on the left, progress and log on the right. Log practice asks for the date, how it went, repetitions, minutes, and a note. Each entry shows who logged it when the viewer may see that name. Trainer sign-off records the teacher and the date and never changes the progress level; students see it but get no buttons.

## S9 Command form
Name · Category (or new category) · Short description · Steps (one per line) · Success criteria (one per line) · Troubleshooting rows (problem and fix, add and remove) · Safety note · Video: No video / Link / File from this device, with validation and preview · "Content verified" checkbox · Save · Delete (edit only, states what will be removed).

## S10 Progress & History
Range chips: 7 days · 30 days · 90 days · All. Type chips: Everything · Care · Training. Summary: care completion rate per category, sessions logged, minutes, repetitions, commands by state. Chronological list grouped by date.

Teachers get a Student drop-down (All students, then each active student; kept in the address as `student`). With All students the page covers the whole dog and adds "Commands in progress": each command at Needs improvement, Learning, or Practicing, with everyone's sessions and minutes in the period, the last practice and its result, and who practiced it. With one student chosen, and always for a signed-in student ("Your training"):
- **Commands … working on:** commands in progress plus any command that student practiced in the period. Each row: name (opens the command), level badge, their sessions and minutes in the period, when they last practiced it, and their last result. Needs improvement first, then Learning, Practicing, Mastered, Not started, then by name.
- **Notes:** the dog's training notes for those commands, and that student's homework comments and teacher reviews for weeks in the period, each linking to the command or the homework week.
- **Training totals and History** count only what that student logged: their practice and the care days they marked. A student can switch the history to Everyone to see everything they may see.

## S11 Settings
- **Dogs:** list (each dog with its owners: the people with it on their profile), add, edit (shows the owners, each linked to their profile), archive, restore.
- **Display:** text size as a 0% to 100% slider with A− and A+ buttons (5% steps; 50% is Normal), then quick sizes (Extra small, Small, Normal, Large, Extra large), theme, first day of week, time format (12-hour, or military 24-hour).
- **Training content:** show sample content, import content pack, restore sample commands (also brings back samples deleted earlier, which otherwise stay deleted when the sample pack is updated).
- **Backup:** last export date, storage used, Export my data, Import a backup.
- **Danger zone:** Delete all data (type DELETE).
- **About:** version and privacy statement.

## S12 Dog form
Name · Photo · Birth date · Breed · Notes · Save · Archive.

## S13 Sign in, set up, and recover
- **Set up** (only on a device with no accounts): "Welcome to Blue Star", form for the first teacher (name, sign-in name, PIN twice), or "Restore from a backup file". Then a dialog shows the recovery code once; it closes only after "I wrote the code down" is ticked.
- **Sign in**: a two-way switch, Student Login · Teacher Login, then sign-in name, PIN, and "Sign in as a student/teacher". Wrong details always show the same message. Teacher Login links to "Forgot your PIN? Use your recovery code". A banner explains when someone was signed out for being idle.
- **Reset a teacher PIN**: sign-in name, recovery code, new PIN twice. Shows the next recovery code afterwards.

## S14 Students and teachers (teachers)
Two lists, Students and Teachers, each row with name, sign-in name, Reset PIN, and Turn off / Turn on. "Add a person" opens a dialog: Student or Teacher, name, sign-in name, starting PIN twice. A teacher cannot turn off their own account or the last teacher.

## S15 Library: Standard Tasks
Blue Star's Standard Task List (21 tasks, word for word from the program's list) with its introduction, customization note, and disclaimer. Search. Each task has "Add to calendar" (opens the task form with "Practice <task>" and its description filled in). Teachers can add, edit, reorder, remove, and link a task to a command.

## S16 Library: Handler Manual
Contents list of sections with search (matching text is shown under each result). A section page shows the text with sub-headings and bullet lists, "Section X of Y", and Previous/Next. Teachers see "Load manual file", "Add a section", Edit, and Move earlier/later. When nothing is loaded, students see "Your teacher has not added the handler manual to this device yet."

## S17 Library: Weekly Homework
One sheet per student per week (weeks start Monday), modeled on the program's paper homework sheet: Team, the weekly checklist, Comments and concerns, and a practice grid with a row per task and, for each day, times (X) and minutes (M). Rows are added from the standard tasks or typed. Totals update as you type. Students fill in their own; teachers pick a student, can fill it in with them, and add a review the student then sees. A Print button prints a clean copy.

## S18 Dashboard by role
- **Teacher:** today's tasks, Monthly prevention, overdue, upcoming, Students today (who has done what), Latest from students (feedback), Homework to review, and the monthly backup reminder.
- **Student:** today's tasks for them, Monthly prevention, This week's homework, Feedback from your teacher.

## S19 Monthly prevention (on Home)
The handler manual says "Heartworm and Flea Prevention must be given monthly." Home shows one line each for **Heartworm prevention** and **Flea/tick prevention**, worked out from the calendar and every dose on record:
- **Overdue since** a date: the first day after the last dose that is still open. Tap the name to open that day and mark it done.
- **Due today**, or **Next due** a date.
- **Nothing scheduled**: doses were given, but nothing is on the calendar ahead. Teachers also get **Add to calendar**.
- **Skipped** a date: a skipped day after the last dose. It never counts as overdue, but stays visible until the next dose.
- **Last given** (today, yesterday, or a date), or **Not given yet**. The last dose is found however long ago it was, and still counts after the task's schedule is edited. A dose marked ahead of time counts on the day it was marked.
- Not on the calendar: teachers get **Add to calendar**, which opens the task form already filled in (the name, Medication, the manual's rule, monthly on that day of the month, for everyone). Students see "Not on your calendar. Your teacher can add it."
In the task form, teachers choose **Counts as** (Nothing, Heartworm prevention, Flea/tick prevention, or the all-in-one, which counts for both), so an existing task can be linked or unlinked. Students cannot change it. The task details page says "Counts as Heartworm prevention" (or Flea/tick).
