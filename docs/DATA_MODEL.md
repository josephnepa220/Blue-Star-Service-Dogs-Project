# Data Model

All records live in IndexedDB on the device (database `sdc` by default). IDs are random UUIDs except where a composite key is noted. Scheduled values are local wall-clock strings. Event timestamps are ISO‑8601 with offset. See PRD §9.

## Relationships

```mermaid
erDiagram
    Dog ||--o{ CareTask : has
    CareTask ||--o{ TaskOverride : "per-day changes"
    CareTask ||--o{ TaskCompletion : "completed or skipped days"
    TrainingCategory ||--o{ TrainingCommand : groups
    TrainingCommand ||--o| VideoAsset : "stored video"
    Dog ||--o{ CommandProgress : "per command"
    TrainingCommand ||--o{ CommandProgress : "per dog"
    Dog ||--o{ TrainingSession : "practice log"
    TrainingCommand ||--o{ TrainingSession : "practice log"
```

## Object stores

### `dogs` (key `id`)
| Field | Type | Rules |
|---|---|---|
| id | string | UUID |
| name | string | required, 1–60 chars, trimmed |
| photo | Blob \| null | image, ≤ 5 MB |
| birthDate | `YYYY-MM-DD` \| null | not in the future |
| breed | string | ≤ 60 chars |
| notes | string | ≤ 2000 chars |
| isSample | boolean | true for "Try with a sample dog" |
| archivedAt | ISO \| null | hidden from lists, data kept |
| createdAt, updatedAt | ISO | |

### `careTasks` (key `id`, index `dogId`)
| Field | Type | Rules |
|---|---|---|
| id | string | UUID |
| dogId | string | required |
| title | string | required, 1–80 chars |
| category | enum | `feeding` `walk` `grooming` `medication` `training` `appointment` `other` |
| startDate | `YYYY-MM-DD` | required; the first or only day |
| time | `HH:mm` \| null | null = any time that day |
| durationMinutes | number \| null | 1–1440 |
| location | string | ≤ 120 chars |
| notes | string | ≤ 2000 chars |
| recurrence | Recurrence \| null | null = one-off |
| archivedAt | ISO \| null | deleted series; completions kept |
| assigneeId | string \| null | the student it is for; null = everyone. Students can only set themselves. Added in version 2; older tasks read as null |
| createdBy | string \| null | account that added it; null for tasks from before accounts |
| careItem | `heartworm-prevention` \| `flea-tick-prevention` \| `heartworm-flea-tick-prevention` \| null | marks one of Blue Star's monthly prevention items, shown under "Monthly prevention" on Home; the all-in-one value counts as a dose of both. Tasks the training-program release's medication presets made have no such field; at start-up and after every restore, a Medication task that repeats every month with one of those titles (ignoring capitals and spaces at either end) is given the matching value (DECISIONS D13). Only teachers set or clear it (the data layer keeps the saved value on a student's edit). Any other value, including one in an imported backup, is stored as null. Kept through every kind of edit. Older tasks read as null |
| createdAt, updatedAt | ISO | |

```js
Recurrence = {
  frequency: 'daily' | 'weekly' | 'monthly',
  interval: 1..99,             // every N days / weeks / months
  weekdays: number[],          // weekly only, 0 = Sunday … 6 = Saturday, at least one
  dayOfMonth: 1..31,           // monthly only, clamps to month length
  endDate: 'YYYY-MM-DD' | null // inclusive, must be ≥ startDate
}
```

### `taskOverrides` (key `id` = `taskId|originalDate`, index `taskId`)
One row per day that differs from the repeat rule.
| Field | Type | Meaning |
|---|---|---|
| taskId | string | |
| originalDate | `YYYY-MM-DD` | the day the rule produced |
| newDate | `YYYY-MM-DD` \| undefined | moved to this day |
| newTime | `HH:mm` \| null \| undefined | moved to this time (null = any time; undefined = unchanged) |
| cancelled | boolean | removed from the schedule ("delete this day") |
| changes | `{ title?, notes?, location?, durationMinutes? }` | edited for this day only |
| updatedAt | ISO | |

### `taskCompletions` (key `id` = `taskId|occurrenceDate`, indexes `taskId`, `dogId`)
| Field | Type | Rules |
|---|---|---|
| taskId, dogId | string | |
| occurrenceDate | `YYYY-MM-DD` | the original date of the occurrence |
| status | `completed` \| `skipped` | |
| completedAt | ISO | when the user tapped it |
| note | string | ≤ 1000 chars |
| titleSnapshot | string | task title at that moment |
| categorySnapshot | enum | category at that moment |
| scheduledDateSnapshot | `YYYY-MM-DD` | the effective date (after any move) |
| completedBy | string \| null | account that marked it; only that person or a teacher can undo it |

### `trainingCategories` (key `id`)
| Field | Type | Rules |
|---|---|---|
| id | string | slug for samples, UUID for user-created |
| name | string | required, unique ignoring case |
| sortOrder | number | |
| isSample | boolean | |

### `trainingCommands` (key `id`, index `categoryId`)
| Field | Type | Rules |
|---|---|---|
| id | string | slug for samples, UUID for user-created |
| categoryId | string | required |
| name | string | required, 1–60 chars |
| summary | string | required, ≤ 300 chars |
| steps | string[] | at least 1, each ≤ 500 chars |
| successCriteria | string[] | at least 1 |
| troubleshooting | `{ problem, fix }[]` | may be empty |
| safetyNote | string | optional |
| video | VideoSource | |
| isSample | boolean | true until the user marks it verified |
| sortOrder | number | |
| createdAt, updatedAt | ISO | |

```js
VideoSource =
  | { type: 'none' }
  | { type: 'file', assetId, fileName, mimeType, sizeBytes }
  | { type: 'url', url }                                  // https (http only for localhost)
  | { type: 'embed', provider: 'youtube' | 'vimeo', videoId }
```
The app only stores links the user typed. It never generates one.

### `videoAssets` (key `id`)
`{ id, blob, fileName, mimeType, sizeBytes, createdAt }`. New uploads: up to 1:30 long and 500 MB (1.4.0; earlier videos are untouched). The command's `video` keeps `durationSeconds` when the browser could read it. Replacing or deleting a command's video deletes the old asset.

### `commandProgress` (key `id` = `dogId|commandId`, index `dogId`)
| Field | Type | Rules |
|---|---|---|
| dogId, commandId | string | |
| state | `not_started` `learning` `practicing` `mastered` `needs_improvement` | default `not_started`. `needs_improvement` (added in 1.4.0) marks a skill that slipped or needs more work. Older records need no change. |
| isFavorite | boolean | |
| notes | string | ≤ 4000 chars |
| notesUpdatedAt | ISO, optional | set when the note text changes (added in 1.4.0). Progress shows it as "Updated <date>" next to the note. Notes saved before 1.4.0 have none and show no date. |
| updatedAt | ISO | moves on any change: level, star, notes or sign-off |

Last practiced is computed from sessions.

### `trainingSessions` (key `id`, indexes `dogId`, `commandId`)
| Field | Type | Rules |
|---|---|---|
| dogId, commandId | string | |
| practicedOn | `YYYY-MM-DD` | default today, not in the future |
| loggedAt | ISO | |
| durationMinutes | number \| null | 1–240 |
| result | `struggled` `okay` `good` | |
| note | string | ≤ 2000 chars. An entry added by marking a Training task done says "From the calendar", followed by the task's title only when the task is for everyone. Entries older builds saved with a one-student task's title are shown without it to people who can't see that task; the stored note is not changed |
| commandNameSnapshot | string | |
| loggedBy | string \| null | account that logged it; only that person or a teacher can delete it |
| taskCompletionId | string \| null | the Training task day (`<taskId>\|<date>`) that added this entry; undoing the day removes it |

### `settings` (single row, key `app`)
```js
{
  id: 'app',
  activeDogId: string | null,
  textSize: 'xsmall' | 'small' | 'normal' | 'large' | 'xlarge',
  textScale: number | null,  // 0 to 100 text-size slider (1.4.1), shown as 0% to 100% (1.4.2); 50 is Normal. 0 is 12px, 50 is 18px, 100 is 26px. Used only while it matches textSize; null means textSize alone applies
  theme: 'system' | 'light' | 'dark',
  firstDayOfWeek: 0 | 1,
  hour12: boolean,
  showSampleContent: boolean,
  lastExportAt: ISO | null,
  seedVersionApplied: string | null,
  blueStarContentApplied: string | null,  // version of Blue Star's standard task list added
  manualNotice: string | null             // the handler manual's disclaimer, saved when the manual file is loaded
}
```

### `users` (key `id`, index `username`) — added in version 2
| Field | Type | Rules |
|---|---|---|
| id | string | UUID |
| role | `student` \| `teacher` | decides what the person can do |
| name | string | 1–60 chars |
| username | string | sign-in name, lowercase `a-z 0-9 . _ -`, 3–30 chars, unique |
| pinHash, pinSalt, pinIterations | string, string, number | salted PBKDF2-SHA256; the PIN itself is never stored. Students at least 4 characters, teachers at least 6; easy PINs such as `1111` or `123456` are refused |
| pinOneTime | boolean, optional | added in 1.4.0 (Blue Star notes). `true`: the PIN a teacher handed out works once, to choose a password. Without it the PIN is an older account's everyday PIN |
| passwordHash, passwordSalt, passwordIterations | string, string, number, optional | added in 1.4.0. The password the person chose, hashed like the PIN. An older account's PIN is copied here at its first sign-in and its PIN fields stay, so the device can still go back to the version before 1.4.0. If that version later sets a different PIN, the PIN wins at sign-in and is copied here again. A new password or a new PIN in 1.4.0 replaces both |
| email | string, optional | added in 1.4.0, for "Forgot your password?" codes |
| photo | data: URL \| null, optional | added in 1.4.0, a small square JPEG or PNG |
| dogIds | string[], optional | added in 1.4.0, the dogs on the person's profile. These people are the dog's owners: since 1.4.2 Home, the Showing picker, Settings > Dogs, the dog's page, Students today and the whole-dog Progress name them (active accounts only; a student sees only names the app already shows them) |
| demo | boolean, optional | added in 1.4.0, the demo accounts a new device gets (decision D18) |
| recoveryHash, recoverySalt | string | teachers only; hash of the one-time recovery code |
| active | boolean | turned-off accounts cannot sign in; at least one active teacher is kept |
| createdBy | string \| null | |
| createdAt, updatedAt | ISO | |

### `authState` (key `id`) — added in version 2, never exported
- `{ id: 'session', userId, role, startedAt, lastActiveAt }`: the one signed-in person on this device. Ends after 30 idle minutes or 12 hours.
- `{ id: 'lock:<username>', failures, lockedUntil }`: failed sign-in counter. Five failures lock that name for 60 seconds.

### `taskFeedback` (key `id`, indexes `taskId`, `dogId`, `studentId`) — added in version 2
| Field | Type | Rules |
|---|---|---|
| taskId, dogId | string | |
| occurrenceDate | `YYYY-MM-DD` | the day the feedback is about |
| studentId | string \| null | the student it is for. On an assigned task this is the assignee; a student's own feedback is always about themselves; null = everyone on the task |
| authorId, authorRole | string, role | |
| body | string | 1–1000 chars, shown as plain text |
| taskTitleSnapshot | string | |
| createdAt | ISO | |

Feedback never changes completion, and completion never changes feedback. Editing "this and future days" moves feedback for later days to the new series.

### `standardTasks` (key `id`) — added in version 2
| Field | Type | Rules |
|---|---|---|
| name | string | 1–60 chars |
| description | string | 1–500 chars |
| commandId | string \| null | optional link to a command with training steps |
| sortOrder | number | |
| source | `blue-star` \| `custom` | `blue-star` rows come from `src/content/blue-star.json` (the 21 tasks in Blue Star's Standard Task List) |
| createdAt, updatedAt | ISO | |

### `manualSections` (key `id`) — added in version 2
| Field | Type | Rules |
|---|---|---|
| id | string | `manual-<id from the manual file>` for loaded sections, UUID for sections added by hand |
| title | string | 1–120 chars |
| body | string | 1–60,000 chars. Blank line = new paragraph, `## ` = sub-heading, `• ` or `- ` = bullet (indent two spaces to nest). Never read as HTML |
| sortOrder, source | number, string | |

Manual file format: `{ "format": "sdc-manual-pack", "version": 1, "title": "…", "sections": [{ "id", "title", "body" }] }`. Loading adds sections whose ids are missing and skips the rest.

### `homework` (key `id` = `dogId|studentId|weekStart`, indexes `dogId`, `studentId`) — added in version 2
| Field | Type | Rules |
|---|---|---|
| dogId, studentId | string | one sheet per student, dog, and week |
| weekStart | `YYYY-MM-DD` | the Monday of the week |
| team | string | ≤ 120 chars |
| checks | string[] | ids from the weekly checklist on the paper sheet |
| comments | string | ≤ 4000 chars |
| rows | `{ id, label, standardTaskId, days: { 'YYYY-MM-DD': { times, minutes } } }[]` | up to 30 rows; label ≤ 60 chars; times 0–999 and minutes 0–600, whole numbers |
| review, reviewedBy, reviewedAt | string, string, ISO | teacher's note to the student |
| updatedBy, createdAt, updatedAt | | |

### Training-program stores: `people`, `behaviors`, `behaviorChecks` — version 2 of the training-program release
The training-program release (built at the same time as the accounts above) kept handlers and trainers, a shared behavior checklist, and daily ticks. Their screens were replaced by accounts, the Library's Weekly Homework, and Monthly prevention (DECISIONS D14), but the stores stay so nothing it saved is lost. No screen writes them now.
- `people` (key `id`): `{ id, name (1–60), role: 'handler' | 'trainer', notes, archivedAt, createdAt, updatedAt }`.
- `behaviors` (key `id`): `{ id, name (1–80), sortOrder, isSample, archivedAt, updatedAt }`.
- `behaviorChecks` (key `id` = `dogId|behaviorId|date`, index `dogId`): `{ id, dogId, behaviorId, date, personId, checkedAt, updatedAt }`. Deleting a dog permanently removes its ticks.
- Records it added to other stores are kept as they are: `dogs.handlerId` and `dogs.trainerId` (saving the dog keeps them), `settings.activePersonId`, `trainingSessions.handlerId` and `handlerNameSnapshot` (still shown in the practice log and on Progress), and `commandProgress.homework` (`{ repsPerDay, minutesPerDay }`).

### Additions from the training program that are in use
- `trainingSessions.reps`: whole number 1–500, or null. Shown in the practice log and totaled on Progress.
- `commandProgress.signOff`: `{ trainerId, trainerName, signedOn }` or null. Set only by a teacher (the guarded data layer refuses students, and a progress update can never set or clear it); `trainerId` is the teacher's account id and `trainerName` their name at that time. Sign-offs from the training-program release name a trainer from `people` the same way. Never changes `state`.
- `settings.deletedSampleIds`: sample command and category ids a teacher deleted, so a newer sample pack does not bring them back. **Settings → Restore sample commands** clears it. Versions before it did not keep track, so when a newer pack loads on a device that applied an older one, a sample from that older pack that is no longer on the device is added to the list. The pack marks each sample with `since` (the first pack version that had it; none means the first pack).

### Versions
IndexedDB version 3 has every store of both version 2 releases. Opening it creates whatever a device is missing (from version 1, or from either version 2) and never removes a store or a record. Export `schemaVersion` is 3. Backups from version 1 and from either version 2 still import. Replacing from a backup clears those stores like every other store, so a backup from before the training-program release leaves them empty; merging leaves them as they are.


## Deletion behavior

| Action | Effect |
|---|---|
| Archive dog | Hidden. All its data kept. |
| Delete dog permanently | Teachers only. Removes the dog, its tasks, overrides, completions, feedback, homework, progress, sessions, and old behavior ticks after typed confirmation. |
| Delete one-off task | Archived. Its completion stays in History. |
| Delete "this day only" | Override with `cancelled: true`. |
| Delete "this and future" | `recurrence.endDate` = day before. If that is before the start, the series is archived. |
| Delete "every day" | Series archived. Completions stay. |
| Delete command | Removes command, its stored video, progress rows, and sessions after a confirmation stating the counts. |
| Delete category | Allowed only when empty. |
| Delete all data | Teachers only. Every store cleared, accounts included. The first-teacher setup screen is shown. |

## Content pack and seed format

`src/content/seed.json`:
```json
{
  "format": "sdc-content-pack",
  "version": "2026.11.3",
  "categories": [{ "id": "basic-obedience", "name": "Basic obedience", "sortOrder": 1 }],
  "commands": [{ "id": "sit", "replaces": ["19db8fa66ac06d"], "categoryId": "basic-obedience", "name": "Sit", "summary": "…",
                 "steps": ["…"], "successCriteria": ["…"], "troubleshooting": [{ "problem": "…", "fix": "…" }],
                 "video": { "type": "none" } }]
}
```
Loading a pack inserts categories and commands whose IDs are missing. It never overwrites existing records or progress (the one narrow exception, unedited sample text, is described below). When a new pack version loads at start-up, samples listed in `settings.deletedSampleIds` are skipped. The pack has 8 categories and 32 commands.

`replaces` (optional) lists fingerprints (`sampleFingerprint` in `src/data/seed.js`) of earlier shipped text for that command. When a new pack version loads at start-up, a stored command with the same ID is brought up to the new text only when it is still a sample (`isSample`), nobody has saved it since it was added (`updatedAt === createdAt`), and its name, summary, steps, success criteria, troubleshooting, safety note and video match one of those fingerprints. Only those content fields change; ID, category, order, `isSample` and `createdAt` stay, and `updatedAt` is set back to `createdAt`. Edited samples, teachers' own commands and deleted samples are never touched. When you change a sample's text, add the fingerprint of the old text to its `replaces` list.

## Export file

```json
{
  "app": "service-dog-companion",
  "schemaVersion": 3,
  "exportedAt": "2026-11-02T14:00:00-05:00",
  "stores": {
    "dogs": [], "careTasks": [], "taskOverrides": [], "taskCompletions": [],
    "trainingCategories": [], "trainingCommands": [], "commandProgress": [],
    "trainingSessions": [], "settings": [], "videoAssets": [],
    "users": [], "taskFeedback": [], "standardTasks": [], "manualSections": [], "homework": [],
    "people": [], "behaviors": [], "behaviorChecks": []
  },
  "omittedVideoAssets": [{ "id": "…", "fileName": "sit.mp4", "sizeBytes": 123 }]
}
```
Blobs are written as `{ "__blob": true, "type": "video/mp4", "base64": "…" }`.

Version 1 files (from before accounts) and version 2 files (from the accounts release or the training-program release) still import. `authState` is never exported.

- **Replace** clears the device and writes the backup. A backup with no accounts keeps the device's accounts, so someone can still sign in. Sign-in sessions and lockouts are never part of a backup and are left as they are. Everything else is replaced, as the confirmation says. Afterwards the sample commands and Blue Star's standard tasks are added again if the backup did not have them.
- **Merge** adds records that are missing and keeps the newer copy (by `updatedAt`) of records found on both sides. Settings: on a device whose settings nobody has changed (new or just wiped), the backup's settings are used; otherwise the device's own settings are kept and only empty ones (such as the handler manual's notice) are filled in from the backup. The device's own records of which built-in content it already added are always kept. An incoming account whose sign-in name is already used here is skipped; when it is the same role, the backup's tasks, completions, feedback, homework, and practice records for that person are moved onto the account here so nothing points at a missing account.
- A built-in Library entry nobody changed (a Blue Star standard task, a handler-manual section, or a sample command whose `createdAt` equals its `updatedAt`) never replaces a copy on the device in a merge. Its `updatedAt` only says when that device added it, so it must not undo a teacher's edits here. The other way round, an edited copy in the backup always replaces an untouched built-in copy here, even when the untouched copy was added later.

Moving a one-off task to another day moves its feedback (`occurrenceDate`) with it, so links to that feedback keep working.
