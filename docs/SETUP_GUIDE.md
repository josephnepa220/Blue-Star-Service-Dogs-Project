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

A new device already has two **demo accounts** so you can try the app straight away: teacher **joe blue** (password `124356`) and student **jessia blue** (one-time PIN `8569`).

1. Choose **Teacher**, sign in as `joe blue` with `124356`.
2. Add your dog. Type the dog's name and press **Continue**. Leave "Add a starter routine" ticked to get hand-fed meals, walks, training practice, and daily brushing to start with. Tick "Add heartworm and flea/tick prevention" to put both on the calendar, monthly from today (you can also do this later from Home). Or press **Try it with a sample dog** to explore first.
3. Go to **Students** and press **Add a person**: your own teacher account first, then each student. For each person enter their name, tick the dogs they work with, a sign-in name (for example `jsmith`), a **one-time PIN** (numbers only, at least 4 digits for a student or 6 for a teacher), and their email address if they have one. Give them the sign-in name and PIN privately.
4. Sign out, then sign in with your own teacher account and choose your password. Joe Blue and Jessia Blue then turn off by themselves, because their passwords are public. (A teacher can turn them back on under **Students**.)

## 3. Signing in

- Students use **Student Login**. Teachers use **Teacher Login**.
- **The first time**, a person signs in with the one-time PIN from their teacher. The app then asks them to choose their own password (at least 6 characters) and, if they like, an email address. After that they always use the password; the PIN stops working.
- Five wrong tries lock that sign-in name for one minute.
- The app signs people out after 30 minutes without use, or after 12 hours. Press **Sign out** at the top when you hand the tablet to someone else.
- **Forgot your password?** If email is set up (section 9) and the person has an email address saved, the login screen's **Forgot your password? Get a code by email** sends a 6-digit code. Otherwise a teacher opens **Students**, presses **Reset password** next to the person; the app fills in a one-time PIN and shows it to hand over. A teacher can also use their recovery code.

## 4. Everyday use

- **Home** shows today's progress, anything overdue, what is coming up, feedback, and homework. Teachers also see each student's tasks for today.
- **Monthly prevention** on Home shows when heartworm and flea/tick prevention were last given and when they are due next. The first time, a teacher taps **Add to calendar** next to each one and saves. Each month, whoever gives the dose opens it from Home and taps **Mark done**.
- **Calendar** shows a day, a week, or a month. Tap a date to open its menu, then **Add task** to add a task on that date, or **Open this day** to see its tasks. Tap the round button next to a task to tick it off. Tap the task name to skip it, reschedule it, edit it, delete it, or leave feedback. Teachers can show one student's tasks with **Show tasks for**.
- **Library** has four parts: **Commands** (videos, steps, progress, practice with repetitions and minutes, and a teacher's **Trainer sign-off** once the dog meets the success criteria), **Standard Tasks** (Blue Star's standard task list), **Handler Manual** (a teacher loads the manual file once on each device), and **Weekly Homework** (the weekly sheet, with a Print button).
- **Training tasks**: when adding a task, choose **Training**, pick the command from the list, and set how many times and/or minutes each day. When the student marks the day done, the app asks how many times and how it went, and adds it to that command's practice log.
- **Progress**: teachers see the list of students. Tap a student to see their commands grouped by level, then tap a command to see its progress and practice log. **What the levels mean** explains each level. A suggested level appears after a few practices; a teacher confirms it with one tap.
- **Students** (teachers only) is where you add people, reset passwords, and make accounts inactive. **Active / Inactive / All** switches which accounts are listed. Tap a name to open their profile: picture, dogs, and email.
- **Settings** has larger text, dark colors, the 12-hour or 24-hour clock (every time in the app follows it), extra dogs, your profile picture and password, password reset emails, backups, and more.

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

## 6. Use it on a tablet anywhere, installed like an app

Blue Star is published as a secure (`https`) website on GitHub Pages, for free. Only the app is published; your dog's and students' information stays on each tablet. Setting it up once, and who needs a GitHub account (only the people who look after it, not teachers or students), is in [HOSTING.md](HOSTING.md).

Once it is published, open its address on the tablet. The first screen shows **Add Blue Star to this device**, and **Settings → Install the app** always has the steps:

- **iPad:** in Safari, tap **Share** (in iOS 26, tap **•••** first), then **Add to Home Screen**, leave **Open as Web App** on, and tap **Add**. Then open Blue Star from its new star icon and sign in there. Use the icon, not a Safari tab: Safari can clear a website's information after about a week of not opening it.
- **Android tablet or Chromebook:** tap **Install Blue Star**, or open Chrome's menu and tap **Install app**.
- **Windows or Mac computer:** in Chrome or Edge, click **Install Blue Star**. In Safari on a Mac, choose **File → Add to Dock**.

From then on it opens from the icon, full screen, even without internet. When a new version has been published, Blue Star says **A new version of Blue Star is ready**; tap **Reload** when you are not in the middle of something.

Data you entered at another address (on the computer at `localhost`, or the Wi-Fi test address) does not move by itself: export a backup there and import it in the installed app.

## 7. Add your trainer's videos

1. Go to **Library**, then **Commands**, and open a command.
2. Press **Add video** (under the video) to add one quickly, or **Edit** for the whole command.
3. Choose where the video comes from:
   - **A link**: paste a YouTube, Vimeo, or direct `.mp4`/`.webm` link. It plays from that website, so it needs internet.
   - **A file on this device**: pick a video from the tablet or computer (Photos, Camera, Downloads). Its size shows before you save. It is copied into the app (up to 200 MB) and plays offline. Big files use a lot of space; a YouTube link avoids that.
4. Press **Save video**. The command's page then says **Video source: …**, and the Library card shows it too.
5. To remove the "Sample" label, open **Edit**, tick "This content is checked by me or my trainer", and save.

You can also add brand-new commands with **Add command**.

## 8. Keep a backup

Only teachers can export or restore backups. A backup holds student names, pictures, and accounts (never PINs or passwords), so keep it private.

1. Go to **Settings**.
2. Press **Export my data**. A file named like `blue-star-backup-2026-11-02.json` is saved to your Downloads.
3. Keep it somewhere safe, such as email to yourself or cloud storage.

To restore, go to **Settings → Import a backup**, or on a new device choose **Restore from a backup file** on the first screen.

## 9. Password reset emails

"Forgot your password?" emails a code using **EmailJS**, a free service (about 200 emails a month) that sends email from the app without a server of our own. Only the person's name, email address, and the code are sent. Set it up once:

1. Go to [emailjs.com](https://www.emailjs.com) and create a free account.
2. **Email Services → Add New Service**: choose Gmail (or your email provider) and connect the address the emails should come from. Note the **Service ID** (like `service_abc123`).
3. **Email Templates → Create New Template**:
   - **To Email**: `{{to_email}}`
   - **Subject**: `Your Blue Star code`
   - **Content**: `Hi {{to_name}}, your code is {{code}}. It works for {{minutes}} minutes. If you did not ask for it, ignore this email.`
   - Save, and note the **Template ID** (like `template_abc123`).
4. **Account → General**: copy the **Public Key**.
5. In the app, sign in as a teacher, open **Settings → Password reset emails**, paste the three values, and press **Save email details**. The status changes to **Set up**.
6. Each person adds their email address when they choose their password, or later on **My profile**. A teacher can add it on the person's profile.

The three IDs are public by design (EmailJS's security comes from limits you set on its dashboard, for example allowing only your app's web address). To stop sending email, clear all three fields and save.

