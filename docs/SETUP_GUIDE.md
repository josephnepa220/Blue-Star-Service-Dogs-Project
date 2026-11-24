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

1. The first screen is **Welcome to Blue Star**. Create the teacher account: your name, a sign-in name (for example `jsmith`), and a PIN of at least 6 characters.
2. The app shows a **recovery code**. Write it down and keep it away from the device. It is the only way to set a new teacher PIN if you forget yours. Tick the box, then press **Done**.
3. Add your dog. Type the dog's name and press **Continue**. Leave "Add a starter routine" ticked to get hand-fed meals, walks, training practice, and daily brushing to start with. Tick "Add heartworm and flea/tick prevention" to put both on the calendar, monthly from today (you can also do this later from Home). Or press **Try it with a sample dog** to explore first.
4. Go to **Students** and press **Add a person** for each student. Give each one a sign-in name and a starting PIN (at least 4 characters).

## 3. Signing in

- Students use **Student Login**. Teachers use **Teacher Login**. Each person signs in with their own sign-in name and PIN.
- Five wrong tries lock that sign-in name for one minute.
- The app signs people out after 30 minutes without use, or after 12 hours. Press **Sign out** at the top when you hand the tablet to someone else.
- A student who forgets their PIN asks a teacher, who resets it on the **Students** page. A teacher who forgets their PIN uses **Forgot your PIN? Use your recovery code** on the Teacher Login screen.

## 4. Everyday use

- **Home** shows today's progress, anything overdue, what is coming up, feedback, and homework. Teachers also see each student's tasks for today.
- **Monthly prevention** on Home shows when heartworm and flea/tick prevention were last given and when they are due next. The first time, a teacher taps **Add to calendar** next to each one and saves. Each month, whoever gives the dose opens it from Home and taps **Mark done**.
- **Calendar** shows a day, a week, or a month. Tap a date to open its menu, then **Add task** to add a task on that date, or **Open this day** to see its tasks. Tap the round button next to a task to tick it off. Tap the task name to skip it, reschedule it, edit it, delete it, or leave feedback. Teachers can show one student's tasks with **Show tasks for**.
- **Library** has four parts: **Commands** (videos, steps, progress, practice with repetitions and minutes, and a teacher's **Trainer sign-off** once the dog meets the success criteria), **Standard Tasks** (Blue Star's standard task list), **Handler Manual** (a teacher loads the manual file once on each device), and **Weekly Homework** (the weekly sheet, with a Print button).
- **Progress** shows what was done and when.
- **Students** (teachers only) is where you add people, reset PINs, and turn accounts off.
- **Settings** has larger text, dark colors, extra dogs, your PIN, backups, and more.

## 5. Open it on a tablet at home

This works when the tablet and the computer are on the same Wi-Fi.

1. On the computer, double-click **Start App for Tablet.cmd**.
2. If Windows Firewall asks, allow access on **private networks** only.
3. The black window shows a line like `On your tablet: http://192.168.1.20:5173/`.
4. Type that exact address into the tablet's browser (Safari or Chrome).

Things to know about this mode:

- The computer must stay on with the black window open.
- Offline mode and "Add to Home Screen" as an app are not available this way. Browsers only allow them on secure `https` sites.
- The tablet keeps its **own** data, separate from the computer. To copy data across, export a backup on one device and import it on the other.

## 6. Use it on a tablet anywhere, with offline support

For a home-screen icon that opens without the computer and works offline, the app needs to live on a secure (`https`) website. Free services such as GitHub Pages or Netlify can host it. Only the app's code is published; your dog's information stays on your tablet.

This step was **not done**, because publishing anything needs your permission. Ask your helper or AI assistant to "deploy the app to GitHub Pages" when you are ready.

Once it is hosted:

- **iPad:** open the address in Safari, tap the Share button, then **Add to Home Screen**.
- **Android tablet:** open it in Chrome, tap the menu, then **Install app** or **Add to Home screen**.

## 7. Add your trainer's videos

1. Go to **Library**, then **Commands**, and open a command.
2. Press **Add a video** or **Edit**.
3. Under **Video**, choose **Link** and paste a YouTube, Vimeo, or video link, or choose **File from this device**.
4. Tick "This content is checked by me or my trainer" if it is your trainer's material.
5. Press **Save changes**.

You can also add brand-new commands with **Add command**.

## 8. Keep a backup

Only teachers can export or restore backups. A backup holds student names and accounts (never PINs), so keep it private.

1. Go to **Settings**.
2. Press **Export my data**. A file named like `service-dog-companion-backup-2026-11-02.json` is saved to your Downloads.
3. Keep it somewhere safe, such as email to yourself or cloud storage.

To restore, go to **Settings → Import a backup**, or on a new device choose **Restore from a backup file** on the first screen.
