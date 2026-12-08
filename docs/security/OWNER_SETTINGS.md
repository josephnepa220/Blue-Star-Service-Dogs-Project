# Security settings for the repository owner

These settings can only be changed by the repository's owner (an admin). They take about ten minutes, once. Open the repository on GitHub, then **Settings**.

## 1. Protect `main`

**Rules → Rulesets → New ruleset → Import a ruleset**, choose [`protect-main.json`](protect-main.json) from this folder (download it first), then **Create**.

Or by hand, with **New ruleset → New branch ruleset**:

- Ruleset name: `Protect main`. Enforcement status: **Active**.
- Bypass list: **Repository admin** (so the owner can still fix an emergency).
- Target branches: **Include default branch**.
- Tick **Restrict deletions** and **Block force pushes**.
- Tick **Require a pull request before merging**, with **Required approvals: 0**. Every change then goes through a pull request, and collaborators with Write access can still merge their own once the tests pass. (Set approvals to 1 only if the owner will review every pull request.)
- Tick **Require status checks to pass**, then **Add checks** and choose **Test** (GitHub Actions). Leave "Require branches to be up to date" off.

## 2. Security alerts and private reports

**Advanced Security** (on some accounts: **Code security**):

- **Private vulnerability reporting: Enable.** This is the "Report a vulnerability" button that `SECURITY.md` points to.
- **Dependency graph:** on. **Dependabot alerts: Enable.** **Dependabot security updates: Enable.**
- **Secret Protection** (secret scanning): **Enable**, and **Push protection: Enable.** GitHub turns these on for new public repositories, but not always for one that was private first.
- **Code scanning → CodeQL analysis:** leave **Default setup off**. The repository has its own CodeQL workflow (`.github/workflows/codeql.yml`), and GitHub refuses its results while the default setup is on.

## 3. Actions

**Actions → General**:

- **Actions permissions:** "Allow *owner*, and select non-*owner*, actions and reusable workflows", then tick **Allow actions created by GitHub**. The workflows use only GitHub's own actions. If the page offers **Require actions to be pinned to a full-length commit SHA**, tick it too; every action here is already pinned.
- **Approval for running fork pull request workflows from contributors:** **Require approval for all external contributors.**
- **Workflow permissions:** **Read repository contents and packages permissions**, and untick **Allow GitHub Actions to create and approve pull requests.** The publish job asks for the extra Pages access it needs by itself.

## 4. Publishing

**Environments → github-pages → Deployment branches and tags:** only `main`. (GitHub usually sets this when Pages uses GitHub Actions. Check that it says `main`.)

## 5. People

- **Collaborators:** only people who work on the app. Write access is enough to open and merge pull requests; keep Admin to the owner.
- Turn on **two-factor authentication** for every account with access (your own GitHub **Settings → Password and authentication**).
