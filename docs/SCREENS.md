# Screen Inventory and Wireframes

**Layout rules**
- Base text 18 px. Large text ×1.15, Extra large ×1.3. All sizes in `rem`.
- Touch targets at least 44×44 px with 8 px spacing.
- Under 900 px wide: bottom navigation bar with icon and text label. 900 px and up: left rail.
- Content max width 1100 px, 16 px side gutters, no horizontal scrolling.
- One accent color for actions. A distinct overdue color. Category colors are always paired with a text label.

---

## S1 Welcome (first run)
```
+--------------------------------------------+
|  Service Dog Companion                      |
|  Let's start with your dog.                |
|  Dog's name [________________]             |
|  [x] Add a starter routine (feeding, walks)|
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
| [ Open Care Tracker ]                      |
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
|           2 Learning · 11 Not started      |
|--------------------------------------------|
| Backup reminder (if no export in 30 days)  |
+--------------------------------------------+
| Dashboard Calendar Care Training Progress Settings |
+--------------------------------------------+
```

## S3 Calendar
- Header: `‹ Previous` · title (e.g. "November 2026") · `Next ›` · `Today`. Segmented control: Day · Week · Month.
- **Month:** 7-column grid. Each day shows up to 3 task names (dots and a count on phones). Today is outlined. Tap a day to open Day view.
- **Week:** 7 day sections. Columns on wide screens, a list on phones.
- **Day:** "Any time" group, then tasks by time. Each row has a check button, title, time, category, status label.
- "Add task" button pre-fills the selected date.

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
|                                            |
| Completion note [__________] [Save note]   |
| HISTORY                                    |
|  Nov 1  Completed 07:04                    |
+--------------------------------------------+
```
Edit and Delete on repeating tasks ask: This day only · This and future days · Every day.

## S5 Task form (add and edit)
Title · Category (large chips) · Date · Time with "Any time" checkbox · Repeat (Does not repeat, Daily, Weekly, Monthly) · Every N · Weekdays (weekly) · Day of month (monthly) · Ends on (optional) · plain-language summary ("Repeats every Mon, Wed, Fri") · Duration · Location · Notes. Save and Cancel. Errors appear under fields and focus moves to the first error.

## S6 Care Tracker
```
+--------------------------------------------+
| Care Tracker · Sunday, Nov 2   4 of 5 done |
| [ + Add task ]                             |
|--------------------------------------------|
| OVERDUE                                    |
|  ( ) Brush coat · Yesterday                |
| TODAY                                      |
|  Feeding   (✓) Feed 07:00   ( ) Feed 18:00 |
|  Walk      (✓) Morning walk                |
| NEXT 7 DAYS                                |
|  Tue · Vet appointment 10:00               |
+--------------------------------------------+
```
Landscape tablets show the three sections as columns.

## S7 Training Library
- Search box with clear button.
- Show filter chips: All · Favorites · Not started · Learning · Practicing · Mastered.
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
| Last practiced: Today   [ Log practice ]   |
| NOTES [textarea]  [Save notes]             |
| PRACTICE LOG                               |
|  Nov 2 · Good · 10 min · "held 30 s" [Delete] |
+--------------------------------------------+
```
Wide screens: lesson on the left, progress and log on the right.

## S9 Command form
Name · Category (or new category) · Short description · Steps (one per line) · Success criteria (one per line) · Troubleshooting rows (problem and fix, add and remove) · Safety note · Video: No video / Link / File from this device, with validation and preview · "Content verified" checkbox · Save · Delete (edit only, states what will be removed).

## S10 Progress & History
Range chips: 7 days · 30 days · 90 days · All. Type chips: Everything · Care · Training. Summary: care completion rate per category, sessions logged, commands by state. Chronological list grouped by date.

## S11 Settings
- **Dogs:** list, add, edit, archive, restore.
- **Display:** text size, theme, first day of week, 12 or 24-hour clock.
- **Training content:** show sample content, import content pack, restore sample commands.
- **Backup:** last export date, storage used, Export my data, Import a backup.
- **Danger zone:** Delete all data (type DELETE).
- **About:** version and privacy statement.

## S12 Dog form
Name · Photo · Birth date · Breed · Notes · Save · Archive.
