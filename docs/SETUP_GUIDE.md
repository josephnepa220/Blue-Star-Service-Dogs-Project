# Setup Guide (no technical knowledge needed)

## 1. Start the app on this computer

1. Open the project folder.
2. Double-click **Start App.cmd**.
3. A black window appears with the words "Service Dog Companion is running". Your browser opens the app.
4. Leave the black window open while you use the app. Closing it stops the app.

If the browser does not open by itself, type this into the address bar: `http://localhost:5173/`

**If Windows shows "Windows protected your PC":** click **More info**, then **Run anyway**. The file only starts the small web server in `start.ps1`, which you can read in Notepad.

**If the window says the port is already in use:** the app is probably already running. Open `http://localhost:5173/` in your browser.

## 2. First time

1. Type your dog's name and press **Continue**. Leave "Add a starter routine" ticked to get meals, walks, training practice, and weekly brushing to start with. You can change or delete any of them.
2. Or press **Try it with a sample dog** to explore first.

## 3. Everyday use

- **Home** shows today's progress, anything overdue, what is coming up, and recent training.
- **Care** is the daily checklist. Tap the round button next to a task to tick it off. Tap the task name for more options: skip, reschedule, edit, or delete.
- **Calendar** shows a day, a week, or a month. Tap a day to see its tasks.
- **Training** lists every command. Open one to watch its video, read the steps, set your progress, write notes, and log practice.
- **Progress** shows what was done and when.
- **Settings** has larger text, dark colors, extra dogs, backups, and more.

## 4. Open it on a tablet at home

This works when the tablet and the computer are on the same Wi-Fi.

1. On the computer, double-click **Start App for Tablet.cmd**.
2. If Windows Firewall asks, allow access on **private networks** only.
3. The black window shows a line like `On your tablet: http://192.168.1.20:5173/`.
4. Type that exact address into the tablet's browser (Safari or Chrome).

Things to know about this mode:

- The computer must stay on with the black window open.
- Offline mode and "Add to Home Screen" as an app are not available this way. Browsers only allow them on secure `https` sites.
- The tablet keeps its **own** data, separate from the computer. To copy data across, export a backup on one device and import it on the other.

## 5. Use it on a tablet anywhere, with offline support

For a home-screen icon that opens without the computer and works offline, the app needs to live on a secure (`https`) website. Free services such as GitHub Pages or Netlify can host it. Only the app's code is published; your dog's information stays on your tablet.

This step was **not done**, because publishing anything needs your permission. Ask your helper or AI assistant to "deploy the app to GitHub Pages" when you are ready.

Once it is hosted:

- **iPad:** open the address in Safari, tap the Share button, then **Add to Home Screen**.
- **Android tablet:** open it in Chrome, tap the menu, then **Install app** or **Add to Home screen**.

## 6. Add your trainer's videos

1. Go to **Training** and open a command.
2. Press **Add a video** or **Edit**.
3. Under **Video**, choose **Link** and paste a YouTube, Vimeo, or video link, or choose **File from this device**.
4. Tick "This content is checked by me or my trainer" if it is your trainer's material.
5. Press **Save changes**.

You can also add brand-new commands with **Add command**.

## 7. Keep a backup

1. Go to **Settings**.
2. Press **Export my data**. A file named like `service-dog-companion-backup-2026-11-02.json` is saved to your Downloads.
3. Keep it somewhere safe, such as email to yourself or cloud storage.

To restore, go to **Settings → Import a backup**, or on a new device choose **Restore from a backup file** on the first screen.
