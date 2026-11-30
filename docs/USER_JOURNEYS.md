# User Journeys

Flowcharts for PRD §3. Each journey ends with visible feedback so the user knows the action took effect.

## 1. Morning check

```mermaid
flowchart TD
    A[Open app] --> B{Dog profile exists?}
    B -- No --> C[Welcome: add your dog or try a sample] --> E
    B -- Yes --> E[Dashboard]
    E --> F{Overdue tasks?}
    F -- Yes --> G[Overdue list shown first]
    F -- No --> H[Today list]
    G --> H
    H --> I[Tap the round check button]
    I --> J[Saved. Message with Undo]
    J --> K{All done?}
    K -- Yes --> L[All done for today]
    K -- No --> H
```

## 1b. Monthly heartworm and flea/tick prevention

1. A teacher opens **Home**. Under **Monthly prevention**, Heartworm prevention says it is not on the calendar yet.
2. The teacher taps **Add to calendar**. The task form opens filled in: "Heartworm prevention", Medication, monthly on today's date, for everyone, and the manual's rule as the description. They tap **Save task**.
3. Home now shows **Due today**. The student who gives the dose taps the name, then **Mark done**.
4. Home shows **Last given today** and **Next due** next month. If a month is missed, Home shows **Overdue since** that day until a dose is marked.
5. The same steps work for Flea/tick prevention.

## 2. Log a training session

```mermaid
flowchart TD
    A[Training] --> B[Search or choose a category]
    B --> C[Open a command]
    C --> D{Video available?}
    D -- No --> E[No video yet panel with Add a video]
    D -- Yes --> F[Play video]
    E --> G
    F --> G[Log practice]
    G --> H[Date, minutes, result, note]
    H --> I[Saved. Practice log and last practiced update]
    I --> J{Change progress?}
    J -- Yes --> K[Choose Learning, Practicing, Mastered, or Needs improvement]
    J -- No --> L[Done]
    K --> L
```

## 3. Schedule an appointment

```mermaid
flowchart TD
    A[Calendar, month view] --> B[Tap a day] --> C[Date menu] --> D[Add task, due date filled in]
    D --> E[Category Appointment, title, time, location]
    E --> F{Valid?}
    F -- No --> G[Error under the field, focus moves there] --> E
    F -- Yes --> H[Saved]
    H --> I[Shown in day, week, month, and Home]
```

## 4. Repeating task and one-day reschedule

```mermaid
flowchart TD
    A[Calendar, Add task] --> B[Feed, Feeding, Repeat every day, 07:00]
    B --> C[Saved, appears every day]
    C --> D[Open the occurrence on a holiday]
    D --> E[Reschedule] --> F[Pick new date and time]
    F --> G[Only this day moves. Series continues]
```

## 5. Edit a repeating task from a given day

```mermaid
flowchart TD
    A[Open an occurrence] --> B[Edit]
    B --> C{Which days?}
    C -- This day only --> D[Override saved for that day]
    C -- This and future days --> E[Old series ends the day before. New series starts that day]
    C -- Every day --> F[Series updated in place]
    D --> G[Past completions keep their original titles]
    E --> G
    F --> G
```

## 6. Back up and restore

```mermaid
flowchart TD
    A[Settings] --> B[Export my data] --> C[JSON file saved]
    C --> D[Later: Settings, Import]
    D --> E[Choose file] --> F{Valid backup?}
    F -- No --> G[Explains problem. Nothing changed]
    F -- Yes --> H[Shows counts]
    H --> I{Replace or Merge}
    I --> J[Confirm] --> K[Data restored]
```

## 7. Replace a placeholder video

```mermaid
flowchart TD
    A[Command with Sample label] --> B[Edit]
    B --> C{Video source}
    C -- Link --> D[Check link: https video, YouTube, or Vimeo]
    C -- File --> E[Check type and size, store on device]
    D --> F[Save]
    E --> F
    F --> G[Video plays on the command page]
    G --> H[Tick Content verified] --> I[Sample label removed]
```
