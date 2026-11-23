# Decisions for the Owner

These choices were made with reasonable, reversible defaults so the build could proceed. Change any of them by asking.

| # | Decision | Default chosen | Why it matters |
|---|---|---|---|
| D1 | How to use the app on a tablet away from this computer | Not deployed. Local-network mode is available. | Real offline install on an iPad needs an `https` address, which means a hosting service such as GitHub Pages or Netlify (both free). That publishes the app's code, not your data. Needs your permission. |
| D2 | Real training videos | All sample commands ship with **no video** | Videos should come from your trainer or a program you trust. Add them in the app with Edit. |
| D3 | Training content accuracy | Sample text is general positive-reinforcement guidance, labeled "Sample content" | Service dog tasks are individual. A qualified trainer should review every command before you rely on it. |
| D4 | Multiple dogs | Supported; switcher appears only with two or more dogs | Remove if it ever feels confusing. |
| D5 | Notifications | In-app overdue and late labels only | Browser notifications on iPad are limited. A native app or hosted push service would be needed. |
| D6 | Stack | Plain JavaScript, no install required | Node.js was not installed on this computer. If a developer later prefers React or similar, the data and scheduling modules carry over. |
| D7 | Student and teacher accounts | Local accounts on each device. PINs are stored as salted PBKDF2-SHA256 hashes, five wrong tries lock a name for a minute, sessions end after 30 idle minutes or 12 hours. Every screen goes through a guarded data layer that checks the signed-in role. | This keeps students to their own tasks, homework, and feedback on a shared tablet. It cannot stop someone who opens developer tools on that device, because the data lives in the browser. Syncing between devices, or strict separation, needs a server that enforces the same rules (for example a small API with a database). |
| D8 | Handler Manual content | Delivered as a separate manual file that a teacher loads in the app. Not committed to this repository. | The manual names staff and contact details. Keeping it out of the code repository avoids publishing it with the code. Images from the PDF were not extracted; the text is complete. |
| D9 | Paw icon | Replaced with a star everywhere it stood for the app (logo, header, app icons, favicon). The paw stays only as the placeholder picture for a dog with no photo. | The placeholder is about the dog, not the brand. Swap it for the star if you prefer. |
| D10 | Backups and accounts | Only teachers can export or restore. Backups include accounts with PIN hashes, never PINs or sign-in sessions. Restoring merges new accounts and skips any whose sign-in name already exists. | Keep backup files private, like any file with student names. |
| D11 | Care tab | Removed from the menu. Old `#/tracker` links open the calendar's day view, which now shows today's tasks, overdue tasks, and progress. No task data was changed or removed. | Bring back a separate list view on request. |
