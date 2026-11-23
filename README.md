# Service Dog Companion

A tablet-friendly app for service dog handlers with two main parts:

- **Care:** a calendar (day, week, month) and a daily tracker for feeding, walks, grooming, medication, training, and appointments. Tasks can repeat. Tap to tick them off.
- **Training Library:** one page per command with a video, a short description, step-by-step instructions, what success looks like, troubleshooting tips, your notes, a practice log, and your own progress level.
- **Weekly homework:** a trainer assigns daily repetitions or minutes per command. The handler logs each day from a week grid, ticks a behavior checklist, and prints the week (or a blank sheet) for the trainer.
- **Training programs:** add handlers and trainers, assign them to a dog, record who logged each practice, and let a trainer sign off a command.

Everything is stored on the device you use. There is no account, no server, and no tracking.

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

Each device keeps its own data. Use **Settings → Export my data** and **Import a backup** to move it.

## Training videos

The 32 sample commands have **no videos** and are labeled **Sample**. Their text is general positive-reinforcement guidance, not professional advice. To add your trainer's material, open a command, press **Edit**, and choose one of these:

- **Link:** a YouTube or Vimeo link, or a direct `https://` link to an `.mp4` or `.webm` file.
- **File from this device:** a video file up to 200 MB. It is stored on the device and plays offline.

Tick "This content is checked by me or my trainer" to remove the Sample label.

## Training programs and weekly homework

- **Handlers and trainers:** Settings → Handlers and trainers → Add a person. Then edit the dog to assign its handler and trainer. "Record new entries for" picks who is using this device; otherwise entries go to the dog's handler.
- **Homework:** open **Homework**, press **Assign homework**, choose a command and set repetitions and/or minutes a day. Tap a day in the grid to log practice. A check mark means that day met the homework.
- **Behavior checklist:** tick each behavior you saw that day. Edit the list to match your trainer's checklist. Days that have not happened yet are locked.
- **Paper sheets:** **Print this week** prints the filled-in week with signature lines. **Print blank sheet** prints the same grid empty, for handlers who log on paper.
- **Trainer sign-off:** on a command, press **Trainer sign-off**. It records the trainer and date and never changes the progress level.
- **Flea, tick, and heartworm:** Add task offers monthly presets. The welcome screen can add one for a new dog. Your veterinarian sets the product and dose.
- **Sharing between devices:** each device keeps its own data. A handler can export a backup and the trainer can **Import a backup → Merge** to see it.

The library now has 32 sample commands, including standard service-dog tasks (wait, block, cover, retrieve a named item, lights, alert to a sound, get help, deep pressure therapy, find the exit, load into a vehicle). All are labeled **Sample** for a trainer to review.

## Back up your data

Browsers can clear stored data, for example when a device runs low on space. Use **Settings → Export my data** regularly and keep the file somewhere safe. The Home screen reminds you once a month.

## For developers

| Task | How |
|---|---|
| Start | `powershell -ExecutionPolicy Bypass -File start.ps1` (options: `-Port 8080`, `-Lan`, `-NoBrowser`) |
| Unit and integration tests | Start the app, open `http://localhost:5173/tests/` |
| End-to-end tests | Start the app, open `http://localhost:5173/tests/e2e.html` |
| Screen-size preview | `http://localhost:5173/tests/preview.html?w=375&h=812#/tracker` |
| Static check (stands in for a build) | `powershell -ExecutionPolicy Bypass -File tools/check.ps1` |
| Regenerate icons | `powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1` |

Plain JavaScript modules, IndexedDB, and a service worker. No build step and no dependencies. Tests use temporary databases and never touch real data. Add `?db=<name>` to the app URL to use a separate database.

Project documents:

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Screens](docs/SCREENS.md) and [user journeys](docs/USER_JOURNEYS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md) and [test plan and results](docs/TEST_PLAN.md)
- [Decisions for the owner](docs/DECISIONS.md)
