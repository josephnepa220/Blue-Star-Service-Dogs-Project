# Decisions for the Owner

These choices were made with reasonable, reversible defaults so the build could proceed. Change any of them by asking.

| # | Decision | Default chosen | Why it matters |
|---|---|---|---|
| D1 | How to use the app on a tablet away from this computer | Not deployed. Local-network mode is available. | Real offline install on an iPad needs an `https` address, which means a hosting service such as GitHub Pages or Netlify (both free). That publishes the app's code, not your data. Needs your permission. |
| D2 | Real training videos | All sample commands ship with **no video** | Videos should come from your trainer or a program you trust. Add them in the app with Edit. |
| D3 | Training content accuracy | Sample text is general positive-reinforcement guidance, labeled "Sample content" | Service dog tasks are individual. A qualified trainer should review every command before you rely on it. |
| D4 | Multiple dogs | Supported; switcher appears only with two or more dogs | Remove if it ever feels confusing. |
| D5 | Notifications | In-app overdue and late labels only | Browser notifications on iPad are limited. A native app or hosted push service would be needed. |
| D7 | Training program across devices | Local only. Each device keeps its own data; a trainer gathers handlers' backups with Import → Merge, or uses printed sheets | Real multi-device sharing needs a server, accounts, and data-protection review, especially for a prison program. Ask before adding one. |
| D8 | Medication details | Presets hold a monthly schedule and a notes line for product and dose | The app stays free of medical records; the veterinarian decides the product. |
| D6 | Stack | Plain JavaScript, no install required | Node.js was not installed on this computer. If a developer later prefers React or similar, the data and scheduling modules carry over. |
