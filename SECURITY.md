# Security

Blue Star is a website that runs entirely in the browser. It has no server and no database of its own: what people type stays in that device's browser storage, unless a teacher exports a backup file. The code is public. The information people put in the app is not.

## Reporting a problem

Please don't describe a security problem in a public issue. On this repository's GitHub page, open **Security**, then **Report a vulnerability**. That sends a private report that only the maintainers can see. If that button isn't there, open an issue that only says you have a security report and asks for a private way to send it, without any details.

Tell us what you found, how to make it happen, and what someone could do with it. We aim to answer within a week.

## What counts

- Anything that lets someone read or change another person's information in the app on a device they share.
- Anything that makes the website run code or load content from somewhere it shouldn't (see the Content-Security-Policy line in `index.html`).
- Anything in this repository that should not be public, such as a personal phone number, a private document, a backup file, or a key. The publish guard (`tools/build-site.mjs`) tries to stop these. Tell us if one gets through.
- A problem in how the website is tested and published (`.github/workflows`).

## Known limits

- Sign-ins keep each student to their own work on a shared tablet. They cannot stop someone who has full control of that device, for example through the browser's developer tools, because the data lives in the browser. A version that shares information between devices would need a server and its own security review.
- The demo accounts' sign-in details are public. On each device they turn off by themselves once a teacher's own account signs in with its password.

## Supported versions

Only the newest version on the website gets fixes. Each device picks it up the next time it opens the site.

## How this repository is protected

- Every pull request runs the tests and the publish guard. The website is published only from `main`, only when every test passes.
- Workflows get read-only access by default. Only the publish job can write, and only to GitHub Pages.
- Every action in `.github/workflows` is pinned to an exact version. Dependabot (`.github/dependabot.yml`) proposes updates as pull requests, which run the same tests.
- CodeQL (`.github/workflows/codeql.yml`) checks the code and the workflows for security mistakes on every pull request and once a week.
- The repository owner's settings are listed in `docs/security/OWNER_SETTINGS.md`.
