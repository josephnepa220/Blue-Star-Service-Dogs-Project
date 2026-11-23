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
`{ id, blob, fileName, mimeType, sizeBytes, createdAt }`. Max 200 MB. Replacing or deleting a command's video deletes the old asset.

### `commandProgress` (key `id` = `dogId|commandId`, index `dogId`)
| Field | Type | Rules |
|---|---|---|
| dogId, commandId | string | |
| state | `not_started` `learning` `practicing` `mastered` | default `not_started` |
| isFavorite | boolean | |
| notes | string | ≤ 4000 chars |
| updatedAt | ISO | |

Last practiced is computed from sessions.

### `trainingSessions` (key `id`, indexes `dogId`, `commandId`)
| Field | Type | Rules |
|---|---|---|
| dogId, commandId | string | |
| practicedOn | `YYYY-MM-DD` | default today, not in the future |
| loggedAt | ISO | |
| durationMinutes | number \| null | 1–240 |
| result | `struggled` `okay` `good` | |
| note | string | ≤ 2000 chars |
| commandNameSnapshot | string | |

### `settings` (single row, key `app`)
```js
{
  id: 'app',
  activeDogId: string | null,
  textSize: 'normal' | 'large' | 'xlarge',
  theme: 'system' | 'light' | 'dark',
  firstDayOfWeek: 0 | 1,
  hour12: boolean,
  showSampleContent: boolean,
  lastExportAt: ISO | null,
  seedVersionApplied: string | null
}
```

### `people` (key `id`) — v2
| Field | Type | Rules |
|---|---|---|
| id | string | UUID |
| name | string | required, 1–60 chars |
| role | `handler` \| `trainer` | |
| notes | string | ≤ 2000 chars |
| archivedAt | ISO \| null | removed from lists; names stay on past records |
| createdAt, updatedAt | ISO | |

`dogs` gains `handlerId` and `trainerId` (person ID or null). `settings` gains `activePersonId` (who new entries are recorded for; null = the dog's handler).

### `behaviors` (key `id`) — v2
`{ id, name (1–80, unique ignoring case among active items), sortOrder, isSample, archivedAt, updatedAt }`. Shared by all dogs. Removing archives it.

### `behaviorChecks` (key `id` = `dogId|behaviorId|date`, index `dogId`) — v2
`{ id, dogId, behaviorId, date, personId, checkedAt }`. Exists only while ticked; dates after today are refused.

### Additions to existing records — v2
- `trainingSessions`: `reps` (1–500 or null), `handlerId`, `handlerNameSnapshot`.
- `commandProgress`: `homework` `{ repsPerDay, minutesPerDay }` or null; `signOff` `{ trainerId, trainerName, signedOn }` or null.

### Versions
IndexedDB version 2 adds the three stores; existing data is kept. Export `schemaVersion` is 2. Version 1 backups still import; a version 1 app refuses a version 2 backup instead of silently dropping the new data.

## Deletion behavior

| Action | Effect |
|---|---|
| Archive dog | Hidden. All its data kept. |
| Delete dog permanently | Removes the dog, its tasks, overrides, completions, progress, sessions, and behavior ticks after typed confirmation. |
| Delete one-off task | Archived. Its completion stays in History. |
| Delete "this day only" | Override with `cancelled: true`. |
| Delete "this and future" | `recurrence.endDate` = day before. If that is before the start, the series is archived. |
| Delete "every day" | Series archived. Completions stay. |
| Delete command | Removes command, its stored video, progress rows, and sessions after a confirmation stating the counts. |
| Delete category | Allowed only when empty. |
| Delete all data | Every store cleared. Welcome screen shown. |

## Content pack and seed format

`src/content/seed.json`:
```json
{
  "format": "sdc-content-pack",
  "version": "2026.11.1",
  "categories": [{ "id": "basic-obedience", "name": "Basic obedience", "sortOrder": 1 }],
  "commands": [{ "id": "sit", "categoryId": "basic-obedience", "name": "Sit", "summary": "…",
                 "steps": ["…"], "successCriteria": ["…"], "troubleshooting": [{ "problem": "…", "fix": "…" }],
                 "video": { "type": "none" } }]
}
```
Loading a pack inserts categories and commands whose IDs are missing. It never overwrites existing records or progress.

## Export file

```json
{
  "app": "service-dog-companion",
  "schemaVersion": 1,
  "exportedAt": "2026-11-02T14:00:00-05:00",
  "stores": {
    "dogs": [], "careTasks": [], "taskOverrides": [], "taskCompletions": [],
    "trainingCategories": [], "trainingCommands": [], "commandProgress": [],
    "trainingSessions": [], "settings": [], "videoAssets": []
  },
  "omittedVideoAssets": [{ "id": "…", "fileName": "sit.mp4", "sizeBytes": 123 }]
}
```
Blobs are written as `{ "__blob": true, "type": "video/mp4", "base64": "…" }`.
