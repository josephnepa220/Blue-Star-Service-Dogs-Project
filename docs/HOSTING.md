# Hosting Blue Star as an app (long-term plan)

Blue Star is a website that installs like an app. Once it is published, anyone
at Blue Star opens one web address, taps **Install** (or **Add to Home Screen**
on an iPad), and from then on Blue Star opens full screen from its own navy
star icon, works without internet, and updates itself. Nobody needs an app
store, and nobody who only *uses* the app needs any account other than their
Blue Star sign-in.

The site is free, on **GitHub Pages**. GitHub runs every test before it
publishes, so a change that breaks something never reaches the tablets.

## Who needs a GitHub account

| Who | GitHub account? | Why |
|---|---|---|
| Teachers and students using the app | **No** | They only open the web address and sign in with their Blue Star sign-in name and password. |
| Blue Star Service Dogs, the organization | **Yes, a free organization** | So the app belongs to Blue Star and keeps working after any one volunteer or student moves on. |
| Two Blue Star staff members who look after it | **Yes, free personal accounts** | They are the organization's owners. Two, so nobody is ever locked out. Turn on two-factor sign-in for both. |
| Whoever makes changes to the app (Joseph, a volunteer, a contractor) | Yes, free | They are invited to the organization and propose changes as pull requests that an owner approves. |

## One-time setup

### 1. Blue Star makes its GitHub organization (about 10 minutes)

1. A staff member signs up for a free personal account at <https://github.com/signup> with their work email, and turns on two-factor sign-in (**Settings → Password and authentication**).
2. They create a free organization at <https://github.com/organizations/plan>, for example named `blue-star-service-dogs`, using a shared Blue Star email address that will outlive any one person.
3. They invite a second staff member as an **Owner** (**People → Invite member → Owner**).

### 2. Choose how the code is kept

GitHub Pages can publish this site from:

- **A public repository**, on the free plan. The app's code becomes readable by anyone. That is safe here: the repository holds no real passwords (only the demo accounts' printed ones), no keys, no student or dog information, and not the Handler Manual. Information people type into the app stays on their own device. Or:
- **A private repository**, which needs a paid plan or GitHub's **free Team plan for verified nonprofits**. Blue Star can apply at <https://nonprofits.github.com> ("Join GitHub for Nonprofits", signed in as an organization owner, with proof of 501(c)(3) status). GitHub says approval can take up to a week.

The published *website* is public either way: anyone with the address can open the app, but each device starts empty and only sees what is entered on it.

### 3. Move the repository to Blue Star

The repository's current owner (Joseph) opens it on GitHub, then **Settings → General → Danger Zone → Transfer ownership**, and transfers it to the Blue Star organization. GitHub keeps the history and redirects the old address. (Alternatively, the owner adds a Blue Star owner as an admin and keeps it where it is. The address of the website then stays under the owner's name; see "The web address" below.)

### 4. Turn on publishing

In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**. That is the only setting. The workflow in `.github/workflows/pages.yml` does the rest:

- every pull request: runs the checks and tests;
- every change to `main`: runs them again, and only if all pass, publishes the site.

To publish the first time without waiting for a change, open **Actions → Test and publish → Run workflow** on `main`. After about five minutes the address appears on the run's **Publish** step and under **Settings → Pages**.

Recommended: **Settings → Branches → Add rule for `main`**: require a pull request with one approval, and require the **Test** check to pass.

### 5. The web address

With the organization above, the address is:

```
https://blue-star-service-dogs.github.io/Blue-Star-Service-Dogs-Project/
```

(the organization's name, then the repository's name). Renaming the repository to something short such as `app` gives `https://blue-star-service-dogs.github.io/app/`.

Keep this organization for the Blue Star app only. Every GitHub Pages site of one account shares the same web origin, so another site published from the same account could read what Blue Star stores in the browser. For the same reason, do not host Blue Star from a personal account that publishes other Pages sites.

**Optional, later:** a Blue Star address such as `app.bluestarservicedogs.org`. Whoever manages Blue Star's domain adds a `CNAME` record pointing to `blue-star-service-dogs.github.io`, then the address goes into **Settings → Pages → Custom domain**, with **Enforce HTTPS** ticked. That also gives the app a web origin of its own. It is a change of address, so read the next paragraph first.

**Changing the address later** (renaming the repository, moving it to another account, or a custom domain) means every device has to install Blue Star again from the new address, and its information may not come along (browsers keep information per site, and on iPad each installed app keeps its own). Before any change, export a backup on every device. Installed apps keep opening their saved copy at the old address (they get no more updates there), so a backup can still be made afterwards. Then install from the new address and import it, as below. Pick the address once and keep it.

### 6. Link it from Blue Star's website (Wix)

Blue Star's Wix website links to the app; it does not run the app inside a Wix page. A browser keeps a separate store for a site shown inside another site's page, so information typed there would not be in the installed app, Safari can clear it after about a week, the app cannot be installed from there, and the page around it may block the camera and downloads.

1. Ask the Wix site's owner to invite you rather than share a password: in the site's dashboard, **Roles & Permissions → Invite Collaborators**, role **Website Manager** (edit and publish, no billing). A free Wix site has one collaborator seat.
2. In the Wix Editor: **Pages & Menu → Add Page**, named **App**. Add a **Button** with the text **Open the Blue Star app**, linked to the web address above, opening in a new tab. Under it: "Open the app, then tap Add Blue Star to this device. Your information stays on your own tablet."
3. Optional: **Add Elements → Embed Code → Popular Embeds → Embed a site** with the same address. Blue Star sees that it is inside another site's page and shows a card with an **Open Blue Star** button instead of starting (`src/ui/embedded.js`). The card opens no storage and starts no offline support in the box. Its button opens a new tab; if the page around it blocks new tabs, it opens the app in the whole window; if that is blocked too, it says so and shows the address to type.
4. **Preview**, then **Publish**, and try the button on a phone and an iPad.

For a Blue Star address such as `app.bluestarservicedogs.org` with a domain managed in Wix, the Wix account owner adds a CNAME record (**Domains → Manage DNS Records → CNAME → Add Record**, host `app`, value `blue-star-service-dogs.github.io`), then follow "Optional, later" above. Decide before devices install the app.

Pages of Blue Star's own site may still show the app in a frame (the screen-size preview, the tests), and `?embedded=1` shows the card anywhere. A copy shown inside another site on purpose (say, a demo inside claude.ai) shows the card too.

## Installing on each device

The first screen offers **Add Blue Star to this device**, and **Settings → Install the app** always has the steps for that device:

- **iPad and iPhone (Safari):** tap **Share** (in iOS 26, tap **•••** first), then **Add to Home Screen**, leave **Open as Web App** on, and tap **Add**. Install first, then set up and sign in from the new icon: the home-screen app can keep its information apart from Safari. Use the installed app rather than a Safari tab: Safari can clear a website's information after about a week of not opening it, and the installed app is exempt.
- **Android tablets and Chromebooks (Chrome):** tap **Install Blue Star** on the first screen, or the browser menu → **Install app**.
- **Windows and Mac (Chrome or Edge):** click **Install Blue Star**, or the install icon at the end of the address bar. **Safari on a Mac:** **File → Add to Dock**.

After installing, Blue Star opens from the star icon, in its own window, without the browser's address bar. On Android, Chromebooks, and Windows or Mac in Chrome or Edge, long-press (or right-click) the icon for shortcuts to Calendar, Library, Weekly Homework, and Progress. (iPad, iPhone, and Safari don't offer icon shortcuts.)

## Moving existing information to the web address

Each address keeps its own information (`http://localhost:5173` on the computer, the Wi-Fi test address, and the new web address are three separate places). To move it:

1. On the old address, sign in as a teacher: **Settings → Export my data**. Save the file somewhere safe.
2. Open the new address on the device and install it from there. On a new device Blue Star starts with the demo accounts: sign in as the demo teacher `joe blue` (`124356`), then choose **Restore from a backup file** on the "Let's start with the dog" screen (or later, **Settings → Import a backup**) and pick the file.

Backups include accounts (with scrambled passwords only), tasks, notes, homework, and videos up to the size limit. Keep backup files private; never put them in the repository or the website. The checks look for a backup or the Handler Manual file in every file in the repository, in every commit being published, and in the project folder, whatever it is called (they recognize what is inside, also when it is saved as text or pasted into a script, and refuse PDFs, Office files, and archives they cannot read), so a mistake usually shows up as a red check. They cannot recognize a few names or lines copied into another document, so never paste staff names, phone numbers, or account details into the repository.

The checks on GitHub run after a push, and on the free plan the repository is public, so if a private file was ever pushed, treat it as seen: deleting it later leaves it in the history. Remove it, change the affected passwords, revoke any key or token, and ask GitHub Support to purge it if needed. In a pull request, the check stays red for as long as the commit that added it is part of the pull request, even after the file is deleted in a later commit: close that pull request, make a new branch from `main` (GitHub Desktop: **Branch → New branch**, based on `main`), copy in only the final versions of the changed files, commit, and open a new pull request. Never merge the old one: that would copy the private file into `main`'s history.

Before a push, `node tools/build-site.mjs --check` on the computer also checks the commits not pushed yet. It needs the Git command line (Git for Windows from https://git-scm.com, or on a Mac the Command Line Tools: `xcode-select --install`); GitHub Desktop's own copy of Git is not enough, and without Git the check fails rather than skip this. If it says a file "is in a commit not pushed yet", fixing it in a new commit is not enough, because the older commit would still be pushed: in GitHub Desktop, press **Undo** (under the Commit button) on the latest commit, and again until the commit that added it is undone. Then do what the check says: when it says to take something out of the file (a phone number or a token in the README or an app screen, say), delete the lines it names and keep the file (for a private key, every line it names, and revoke the key); when it says to move the file out (a backup, a key file, the Handler Manual or any copy of it), move the whole file out of the project folder. Then commit again. Ask for help if the commit is older than a few steps. If what it found is only in a change you have not committed yet, nothing has to be undone: take it out, or discard the change in GitHub Desktop (right-click the file, **Discard changes**), after copying anything you need to a file outside the project folder. The check on the computer also stops when `.gitignore` hides a website file, because that file would never reach GitHub and the website would be missing it: if the file is private, move it out of the project folder; if it is part of the app, rename the file or its folder. Leave `.gitignore` as it is (it hides some names for privacy).

The Handler Manual is never published: a teacher loads `manual-pack.json` once on each device (**Library → Handler Manual → Load manual file**), as before.

## How updates reach the tablets

1. Someone proposes a change as a pull request. The **Test** check runs.
2. An owner reviews and merges it into `main`.
3. GitHub tests again and publishes, usually within ten minutes. Only the newest change on `main` is published, so the website never goes back to an older version when two changes are merged close together.
4. Each device keeps one whole version of Blue Star and opens from it, so it never runs a mix of old and new files, even on weak Wi-Fi. When it is online it checks for a new version (at start, whenever it comes back to the screen, and every hour), downloads it whole in the background, and then shows **A new version of Blue Star is ready** with a **Reload** button. Every file is checked against the fingerprints the publish step recorded, so if another publish lands mid-download, that download is thrown away and the device tries again. Once Blue Star is running, it never reloads by itself, so nothing being typed is lost; if nobody taps Reload, the next start opens the new version.

## If something goes wrong

- **A change broke something:** on GitHub, open the merged pull request and press **Revert**, then merge the revert. The previous version is published within minutes. Devices pick it up the next time they open the app online. A device whose copy cannot start at all (it stays on "Loading…" or says "The app could not start") opens the fixed version by itself as soon as it has downloaded it, and its **Reload** button (on "Loading…", after 15 seconds) asks for the fix first, waiting a few seconds at most. This also works on a device that first opened the app while the broken version was online. On an iPad or iPhone, if the app still shows "Loading…", tap **Reload**, or close the app fully (swipe it away) and open it again.
- **Publishing failed:** open **Actions**, then the failed run. A red **Test** step means a test failed and nothing was published; the website stays on the version it had. A red check named "Check the files…" lists exactly which file it refused and why (for example, a phone number or a backup file). If it says a file "is in the commits being checked", it is in a commit of that push or pull request, and may still be in the file now: take it out of the current files too (for a line, delete the line and keep the file), and see "Moving existing information" above (for a pull request, start a new branch from `main`). A **Check that this is still the newest commit on main** step that says "Not published: main has a newer commit" is not a failure: another change reached `main` before this one's tests finished, and that change's run publishes both once its tests pass. If that run fails, neither is published until it is fixed or reverted. If the newest run's **Publish** shows "cancelled", open that run and choose **Re-run all jobs**.
- **GitHub Pages is down, turned off, or the site moved:** installed devices still open Blue Star from the whole copy saved on them, so their information can be used and exported. They get no updates until the site is back at the same address. Before moving the repository, adding a custom domain, making the repository private, or turning Pages off, export a backup on every device anyway.
- **A device lost its data:** browsers can clear storage when a device runs very low on space, and Safari can clear a website's information after about a week of not opening it in a Safari tab. Installed apps are protected more strongly, which is one more reason to install. Restore the latest backup (**Settings → Import a backup**). Teachers get a monthly backup reminder on Home.
- **Nobody can get into GitHub:** that is what the second owner is for. Keep both owners' two-factor recovery codes in Blue Star's safe place.

## Security and privacy

- **What is public:** the app's code (if the repository is public) and the website. **What is not:** everything people type into the app. It stays in that device's browser storage and goes nowhere unless a teacher exports a backup. GitHub, like any web host, keeps standard visit logs (such as IP addresses) for security; the app itself has no tracking.
- **Font:** the app uses the Geist font from `assets/fonts/`, under the SIL Open Font License. Each font file names its copyright and license; the full license text is in `docs/licenses/Geist-OFL.txt`, outside the website folders, because the publish step only publishes web files.
- **Security policy:** `index.html` has a Content-Security-Policy line. The page can only run its own scripts and talk to its own site, plus EmailJS (password reset codes), the YouTube and Vimeo players, and `https` video links. If a future change needs another outside service (a font, a sign-in provider, an API), add its address to that line, or the browser will block it. The tests fail if anything is blocked.
- **Publish guard:** `tools/build-site.mjs` publishes only `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `assets/`, and `src/`, and in those only web pages, scripts, styles, JSON, real pictures, and fonts (a stray spreadsheet, document, file without a type, or link to another file is refused). Across the website, the repository (each file as committed and as it is on disk), the commits being published (on a computer: the commits not pushed yet), and files waiting in the project folder, it refuses the Handler Manual and backups by name and by what is inside (also when saved as text, without a type, with a byte-order mark, as UTF-16, or pasted into a script or document), real scrambled passwords or PINs, documents and archives it cannot read, anything that looks like a secret key or access token, and anything that looks like a North American phone number. On GitHub it also fails if git cannot list the files. It cannot recognize a few copied lines of private text, which is why the rule above still stands. `tools/test-guard.mjs` tests all of this on made-up files before every publish. It is a safety net, not a promise: keep private files out of the project folder.
- **Workflow:** the publish job can only write to Pages (`pages: write`), cannot push code (`contents: read`), and uses GitHub's own actions, each pinned to an exact version. Dependabot proposes updates to them as pull requests (`.github/dependabot.yml`), and CodeQL checks the code and workflows on every pull request and once a week (`.github/workflows/codeql.yml`).
- **Repository security:** `SECURITY.md` says how to report a problem privately. The settings only the repository owner can change (protecting `main`, secret scanning, alerts, private reports, Actions permissions) are listed in `docs/security/OWNER_SETTINGS.md`.
- **Demo accounts:** every new device gets the demo teacher `joe blue` (`124356`) and student `jessia blue`. Their passwords are printed in the guides, so on each device they turn off by themselves the first time a teacher's own account signs in with its password, and Home warns anyone using Joe Blue until then.
- **Accounts are per device.** Blue Star's sign-ins keep students in their own lane on a shared tablet; they are not a defense against someone with full access to that device. A version that shares information between devices would need a server and a proper security review.

## Long-term checklist (once a year)

- Both GitHub owners can still sign in, with two-factor on, and their recovery codes are where Blue Star keeps them.
- The latest **Test and publish** run on `main` is green, and the address opens.
- Each device: the app opens from its icon, **Settings → About** shows the same build as the newest commit on `main` (its first letters), once that commit's **Test and publish** run is green, and a recent backup exists.
- If a GitHub email says an action in the workflow is out of date, update its version number in `.github/workflows/pages.yml` in a pull request; the tests show whether it still works.

## For developers

| Task | Command (Node 20 or newer, and Git) |
|---|---|
| Check the files and the publish guard | `node tools/build-site.mjs --check` |
| Test the publish guard on made-up private files | `node tools/test-guard.mjs` |
| Build the website into a folder | `node tools/build-site.mjs --out _site` |
| Run every test plus the install checks, headless | `npm install --no-save playwright@1.63.0`, `npx playwright install chromium`, then `node tools/test-browser.mjs` |
| Only the install checks | `node tools/test-browser.mjs --install-only` |
| Remake the install window pictures after a design change | `node tools/make-screenshots.mjs` |

When you add a file under `src/`, list it in `SHELL` in `sw.js` (the checks fail otherwise) and bump `CACHE` so local copies refresh it; the published site gets a new cache with every build anyway. The published site opens from that saved copy and updates as a whole: the build writes each saved file's fingerprint into `FILES` in `sw.js`, and a download that does not match is thrown away. A local copy (`BUILD` `'dev'`, `FILES` empty) asks the network first, so edits show at once. `src/boot.js` is the start-up safety net (Reload while "Loading…" lasts); keep it small and plain, because it must still run when the rest of the app cannot.
