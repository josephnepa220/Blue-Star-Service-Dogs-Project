#!/usr/bin/env node
// Tests the publish guard in tools/build-site.mjs: puts one private file at a
// time into a copy of the app (a git repository, like the real one) and checks
// that the guard refuses it, and that ordinary app content still passes. Uses
// made-up names and numbers only. GitHub runs this before every publish.
//
//   node tools/test-guard.mjs        exit code 0 = every case behaved
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync, mkdirSync, unlinkSync, openSync, writeSync, closeSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COPY = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'assets', 'src', 'tools/build-site.mjs'];

const MANUAL = { format: 'sdc-manual-pack', version: 1, title: 'Handler Manual', sections: [{ id: 'contacts', title: 'Contacts', body: 'Staff to call:\n\nJane Example, Program Director' }] };
const BACKUP = { app: 'service-dog-companion', schemaVersion: 3, exportedAt: '2026-11-30T12:00:00Z', stores: { accounts: [{ name: 'Maria Example', email: 'maria@example.org', pinHash: 'ab12', pinSalt: 'cd34' }] } };
const BOM = '﻿';
/** Text as UTF-16 with a byte-order mark, as Windows PowerShell 5 writes it. @param {string} s */
const utf16 = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
// Built from parts so this file holds no real-looking secret.
const fake = (/** @type {string} */ a, /** @type {string} */ b) => `${a}${b}`;
// A scrambled password or PIN and its salt, made up and built when the test
// runs (so this file holds none), with as many different digits as real ones.
const HASH = createHash('sha256').update('made-up password').digest('hex');
const SALT = createHash('md5').update('made-up salt').digest('hex');
/** The backup with real-looking scrambled values, as the app exports it. */
const BACKUP_HASHED = { ...BACKUP, stores: { users: [{ name: 'Maria Example', role: 'teacher', passwordHash: HASH, passwordSalt: SALT }, { name: 'Sam Example', role: 'student', pinHash: HASH, pinSalt: SALT }] } };
/** The same backup written as a script would hold it: unquoted keys, single quotes. */
const asCode = (/** @type {any} */ v) => JSON.stringify(v, null, 2).replace(/"([A-Za-z_]\w*)":/g, '$1:').replace(/"/g, "'");
/** Three sections of a made-up manual with real-length text and no phone numbers. */
const LONG_MANUAL = { format: 'sdc-manual-pack', version: 1, title: 'Handler Manual', sections: ['intro', 'safety', 'staff'].map((id) => ({ id, title: id, body: `Jane Example and Sam Example lead this part. ${'Walk the dog on a loose lead and reward calm behavior. '.repeat(6)}` })) };
// Made-up key text: four lines of letters and digits, as in a real key.
const KEY_TEXT = ['MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun', 'VTLw7onLRnrq0/IzW7yWR7QkrmBL7jTKEn5u+qKhbwKfBstIs+bMY2Zkp18gnTxK', 'LxoS2tFczGkPLPgizskuemMghRniWaoLcyehkd3qqGElvW/VDL5AaWTg0nLVkjRo', '9z+4o1hrBy6x5YbWcZG2A1BDQ5D2QfT+9IUv9o+cyzXmE6GcUkHkzkFVM4V9FQ=='].join('\n');
/** Commits everything staged. @param {(...a: string[]) => any} g @param {string} message */
const commit = (g, message) => g('-c', 'user.name=Guard Test', '-c', 'user.email=guard@example.invalid', 'commit', '-q', '--no-verify', '-m', message);
/** Writes a file of about size bytes: the text, then spaces. @param {string} file @param {string} text @param {number} size */
function bigFile(file, text, size) {
  mkdirSync(dirname(file), { recursive: true });
  const fd = openSync(file, 'w');
  try {
    writeSync(fd, text);
    const spaces = Buffer.alloc(1024 * 1024, 0x20);
    for (let n = text.length; n < size; n += spaces.length) writeSync(fd, spaces);
  } finally {
    closeSync(fd);
  }
}

/**
 * pass: the guard should accept it. add: false leaves the file out of git
 * (as a file sitting in the project folder). nogit: run where git is missing.
 * local: run as on a computer, not as on GitHub. setup: more steps after the
 * files are added (commits, say); what it returns is added to the guard's
 * environment. not: what the guard must not say.
 * @typedef {{name: string, files: Record<string, string|Buffer|{link: string}>, expect?: RegExp, not?: RegExp, pass?: boolean, add?: boolean, nogit?: boolean, local?: boolean, rawName?: boolean,
 *   setup?: (dir: string, g: (...a: string[]) => any) => (Record<string, string>|void)}} Case
 * @type {Case[]}
 */
const CASES = [
  // The Handler Manual and backups, by name, by content, in any form.
  { name: 'the Handler Manual by its usual name alone', files: { 'assets/manual-pack.json': '{}' }, expect: /manual-pack\.json: must not be published \(the Handler Manual/ },
  { name: 'the Handler Manual renamed', files: { 'assets/handbook.json': JSON.stringify(MANUAL) }, expect: /handbook\.json: must not be published \(the Handler Manual file .*whatever its name/ },
  { name: 'the Handler Manual inside a script', files: { 'tests/fixtures/real-manual.js': `export default ${JSON.stringify(MANUAL, null, 2)};\n` }, expect: /real-manual\.js: must not be in the repository.*Handler Manual/ },
  { name: 'the Handler Manual as YAML', files: { 'docs/handbook.yaml': `format: sdc-manual-pack\nversion: 1\nsections:\n${LONG_MANUAL.sections.map((x) => `  - id: ${x.id}\n    body: |\n      ${x.body}\n`).join('')}` }, expect: /handbook\.yaml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML with Windows line endings', files: { 'docs/handbook.yaml': `format: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `  - id: ${x.id}\n    body: >-\n      ${x.body}\n`).join('')}`.replace(/\n/g, '\r\n') }, expect: /handbook\.yaml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML written by a converter (plain text over several lines)', files: { 'docs/handbook.yaml': `format: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `- id: ${x.id}\n  body: ${x.body.match(/.{1,70}(\s|$)/g).join('\n    ')}\n`).join('')}` }, expect: /handbook\.yaml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML in flow style', files: { 'docs/handbook.yaml': `format: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `- {id: ${x.id}, body: ${x.body}}\n`).join('')}` }, expect: /handbook\.yaml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML with quoted keys and a comment', files: { 'docs/handbook.yaml': `"format": "sdc-manual-pack"\n"sections":\n${LONG_MANUAL.sections.map((x) => `  - "id": ${x.id}\n    "body": |  # section text\n      ${x.body}\n`).join('')}` }, expect: /handbook\.yaml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML with keys in order (body first)', files: { 'docs/handbook.yaml': `format: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `- body: ${x.body.match(/.{1,70}(\s|$)/g).join('\n    ')}\n  id: ${x.id}\n  title: ${x.title}\n`).join('')}` }, expect: /handbook\.yaml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML in a web page', files: { 'docs/handbook.html': `<pre>\nformat: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `  - id: ${x.id}\n    body: |\n      ${x.body}\n`).join('')}</pre>\n` }, expect: /handbook\.html: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual as YAML in a shell script', files: { 'tools/load-manual.sh': `#!/bin/sh\ncat > /tmp/m.yaml <<'EOF'\nformat: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `  - id: ${x.id}\n    body: >\n      ${x.body}\n`).join('')}EOF\n` }, expect: /load-manual\.sh: must not be in the repository.*\(the Handler Manual/ },
  // What a document or workflow that only mentions the format says is not
  // the manual.
  { name: 'a project document describing the manual format at length', files: { 'docs/FORMAT_NOTES.md': `# Manual file\n\nThe file starts with "format": "sdc-manual-pack".\n\n${['Each section has a title and a body: ', 'The welcome page shows the notice and a body: ', 'Search reads every title and body: '].map((p) => `${p}${'plain text that the app shows as written, with blank lines kept, so teachers can read it on a tablet without scrolling sideways. '.repeat(2)}`).join('\n\n')}\n` }, pass: true },
  { name: 'a workflow with long comment texts in flow style that mentions the manual format', files: { '.github/workflows/warn.yml': `on: pull_request\njobs:\n  warn:\n    runs-on: ubuntu-latest\n    steps:\n      - run: grep -rlq 'format: sdc-manual-pack' . || true\n${[1, 2, 3].map((n) => `      - uses: peter-evans/create-or-update-comment@v4\n        with: {body: ${`Reminder ${n} - the Handler Manual file must never be committed to this repository because it lists staff names and phone numbers and teachers load it on each device instead. `.repeat(2)}}\n`).join('')}` }, pass: true },
  { name: 'a workflow with long comment texts that mentions the manual format', files: { '.github/workflows/warn.yml': `on: pull_request\njobs:\n  warn:\n    runs-on: ubuntu-latest\n    steps:\n      - id: find\n        run: grep -rlq 'format: sdc-manual-pack' . || true\n${[1, 2, 3].map((n) => `      - uses: peter-evans/create-or-update-comment@v4\n        with:\n          body: ${`Reminder ${n}: the Handler Manual file must never be committed to this repository, because it lists staff names and phone numbers; teachers load it on each device instead. `.repeat(2)}\n`).join('')}` }, pass: true },
  { name: 'the Handler Manual as YAML with quoted text', files: { 'docs/handbook.yml': `format: sdc-manual-pack\nsections:\n${LONG_MANUAL.sections.map((x) => `- id: ${x.id}\n  body: ${JSON.stringify(x.body)}\n`).join('')}` }, expect: /handbook\.yml: must not be in the repository.*\(the Handler Manual/ },
  { name: 'the Handler Manual saved as text', files: { 'docs/Handler Manual.txt': JSON.stringify(MANUAL) }, expect: /Handler Manual\.txt: must not be in the repository.*Handler Manual/ },
  { name: 'a backup by its usual name alone', files: { 'assets/old-backup.json': '{}' }, expect: /old-backup\.json: must not be published \(a data backup/ },
  { name: 'a backup renamed', files: { 'assets/class-2026.json': JSON.stringify(BACKUP) }, expect: /class-2026\.json: must not be published \(a data backup with accounts, whatever its name/ },
  { name: 'a backup committed in another folder', files: { 'records/period3.json': JSON.stringify(BACKUP, null, 2) }, expect: /period3\.json: must not be in the repository.*data backup.*history/ },
  { name: 'a backup with a byte-order mark', files: { 'records/period3.json': BOM + JSON.stringify(BACKUP) }, expect: /period3\.json: must not be in the repository.*data backup/ },
  { name: 'a backup saved as UTF-16', files: { 'records/period3.json': utf16(JSON.stringify(BACKUP)) }, expect: /period3\.json: must not be in the repository.*data backup/ },
  { name: 'a backup saved as UTF-16 without a byte-order mark', files: { 'records/period3.json': Buffer.from(JSON.stringify(BACKUP), 'utf16le') }, expect: /period3\.json: must not be in the repository.*data backup/ },
  { name: 'the Handler Manual that is not valid JSON', files: { 'docs/manual.txt': `${JSON.stringify(MANUAL).slice(0, -1)},}` }, expect: /manual\.txt: must not be in the repository.*Handler Manual/ },
  { name: 'a backup saved as text', files: { 'records/class.txt': JSON.stringify(BACKUP) }, expect: /class\.txt: must not be in the repository.*data backup/ },
  { name: 'a backup with no file type', files: { 'records/class': JSON.stringify(BACKUP) }, expect: /records\/class: must not be in the repository.*data backup/ },
  { name: 'a backup that is not valid JSON', files: { 'records/class.json': `${JSON.stringify(BACKUP).slice(0, -1)},}` }, expect: /class\.json: must not be in the repository.*data backup/ },
  { name: 'a backup sitting in the project folder, not yet added to git', files: { 'records/period3.json': JSON.stringify(BACKUP) }, add: false, expect: /period3\.json: must not be added to the repository/ },
  { name: 'sign-in data in any JSON', files: { 'src/content/people.json': JSON.stringify({ people: [{ name: 'X', passwordHash: 'ab' }] }) }, expect: /sign-in data/ },
  // The same, pasted into a script or a document in any form.
  { name: 'a backup with accounts in a script, as a named export', files: { 'src/data/demo-class.js': `export const DEMO_CLASS = ${asCode(BACKUP_HASHED)};\n` }, expect: /demo-class\.js: must not be published \(it holds sign-in data/ },
  { name: 'a backup with accounts in a script, exported later', files: { 'tests/fixtures/class.js': `const backup = ${JSON.stringify(BACKUP_HASHED, null, 2)};\nexport default backup;\n` }, expect: /class\.js: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'a backup with accounts in a script, as an escaped string', files: { 'tests/fixtures/enc.js': `export default JSON.parse(${JSON.stringify(JSON.stringify(BACKUP_HASHED))});\n` }, expect: /enc\.js: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'accounts copied from the browser console into notes', files: { 'notes/accounts.txt': `[{id: 'u1', name: 'Maria Example', passwordHash: '${HASH}', passwordSalt: '${SALT}'}]\n` }, expect: /accounts\.txt: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'accounts in a spreadsheet', files: { 'records/users.csv': `name,role,passwordHash,passwordSalt\nMaria Example,teacher,${HASH},${SALT}\n` }, expect: /users\.csv: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'a backup with accounts in a script, with a comment after it', files: { 'tests/fixtures/class.js': `export default ${JSON.stringify(BACKUP_HASHED)}; // from Ms. Example\n` }, expect: /class\.js: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'account details pasted into a document', files: { 'docs/accounts.md': `Maria: passwordHash: ${HASH}\n` }, expect: /accounts\.md: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'a table of accounts in a document', files: { 'docs/accounts.md': `| Name | passwordHash | passwordSalt |\n|---|---|---|\n| Maria Example | ${HASH} | ${SALT} |\n` }, expect: /accounts\.md: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'a row of accounts in a document not added yet', files: { 'docs/TEST_NOTES.md': `| Name | pinHash |\n|---|---|\n| Sam Example | ${HASH} |\n` }, add: false,
    expect: /docs\/TEST_NOTES\.md: must not be added to the repository.*\(it holds sign-in data \(scrambled passwords or PINs\), line 3\)\. Take that out of the file \(keep the file, unless all of it is private/ },
  { name: 'a table of accounts in a web page', files: { 'docs/accounts.html': `<table><tr><th>Name</th><th>pinHash</th></tr>\n<tr><td>Sam Example</td>\n<td>${HASH}</td></tr></table>\n` }, expect: /accounts\.html: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'the Handler Manual in a script, without phone numbers', files: { 'src/content/manual.js': `export const MANUAL = ${asCode(LONG_MANUAL)};\n` }, expect: /manual\.js: must not be published \(the Handler Manual/ },
  { name: 'sign-in data in a text file that is not JSON', files: { 'notes/accounts.txt': 'Maria Example\n"pinHash": "ab"\n' }, expect: /accounts\.txt: must not be in the repository.*\(it holds sign-in data/ },
  { name: 'a backup without its app name', files: { 'records/old.json': JSON.stringify({ schemaVersion: 2, stores: { dogs: [] } }) }, expect: /old\.json: must not be in the repository.*\(a data backup/ },
  { name: 'a backup saved as UTF-16 big-endian without a byte-order mark', files: { 'records/period3.json': Buffer.from(JSON.stringify(BACKUP), 'utf16le').swap16() }, expect: /period3\.json: must not be in the repository.*data backup/ },
  { name: 'a very large backup', files: {}, setup: (dir) => { bigFile(join(dir, 'records', 'all.txt'), JSON.stringify(BACKUP), 140 * 1024 * 1024); }, add: false, expect: /all\.txt: must not be added to the repository.*\(a data backup/ },
  // Commits: a file deleted in a later commit is still in the earlier one.
  { name: 'a backup committed, then deleted before pushing', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    writeFileSync(join(dir, 'class-2026.json'), JSON.stringify(BACKUP));
    g('add', 'class-2026.json'); commit(g, 'add the class');
    g('rm', '-q', 'class-2026.json'); commit(g, 'remove it again');
  }, expect: /class-2026\.json: is in a commit not pushed yet \(a data backup/ },
  { name: 'a backup in the commits GitHub checks, deleted again', files: {}, setup: (dir, g) => {
    commit(g, 'app');
    const since = String(g('rev-parse', 'HEAD').stdout).trim();
    writeFileSync(join(dir, 'class-2026.json'), JSON.stringify(BACKUP));
    g('add', 'class-2026.json'); commit(g, 'add the class');
    g('rm', '-q', 'class-2026.json'); commit(g, 'remove it again');
    return { GUARD_SINCE: since };
  }, expect: /class-2026\.json: is in the commits being checked.*data backup.*history/ },
  { name: 'a backup committed, then deleted, after an earlier push (GitHub Desktop sets the upstream)', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    g('remote', 'add', 'origin', 'https://example.invalid/blue-star.git');
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    g('branch', '--set-upstream-to=origin/main');
    writeFileSync(join(dir, 'class-2026.json'), JSON.stringify(BACKUP));
    g('add', 'class-2026.json'); commit(g, 'add the class');
    g('rm', '-q', 'class-2026.json'); commit(g, 'remove it again');
  }, expect: /class-2026\.json: is in a commit not pushed yet \(a data backup/ },
  { name: 'a backup committed and still there, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    writeFileSync(join(dir, 'class-2026.json'), JSON.stringify(BACKUP));
    g('add', 'class-2026.json'); commit(g, 'add the class');
  }, expect: /class-2026\.json: is in a commit not pushed yet \(a data backup.*undo the commits.*move the file out of the project folder/ },
  { name: 'a phone number committed, then removed, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'notes.md'), 'Call Jane at (810) 555-0142.\n');
    g('add', 'docs/notes.md'); commit(g, 'add notes');
    writeFileSync(join(dir, 'docs', 'notes.md'), 'Call Jane.\n');
    g('add', 'docs/notes.md'); commit(g, 'remove the number');
  }, expect: /docs\/notes\.md: is in a commit not pushed yet \(looks like a phone number.*take that out of the file \(keep the file, unless all of it is private/ },
  // A phone number added to a file that belongs in the app: take the line
  // out, keep the file (moving an app file out would break the app).
  { name: 'a phone number added to an app file, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    writeFileSync(join(dir, 'src', 'ui', 'toast.js'), `${readFileSync(join(dir, 'src', 'ui', 'toast.js'), 'utf8')}// Help: call the office at (810) 555-0142.\n`);
    g('add', 'src/ui/toast.js'); commit(g, 'add the office number');
  }, expect: /src\/ui\/toast\.js: is in a commit not pushed yet \(looks like a phone number \(\(810\) 555-0142\), line \d+\)\. Removing it in a later commit is not enough.*take that out of the file \(keep the file, unless all of it is private, such as a copy of the Handler Manual.*: then move the file out of the project folder\) and commit again/ },
  { name: 'a phone number in a file in the commits GitHub checks', files: {}, setup: (dir, g) => {
    commit(g, 'app');
    const since = String(g('rev-parse', 'HEAD').stdout).trim();
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'contacts.md'), '# Contacts\n\nOffice: 810-555-0134\n');
    g('add', 'docs/contacts.md'); commit(g, 'add contacts');
    return { GUARD_SINCE: since };
  }, expect: /docs\/contacts\.md: is in the commits being checked.*\(looks like a phone number \(810-555-0134\), line 3\)\. Take that out of the file \(keep the file, unless all of it is private.*: then remove the file\)\./ },
  // A private key spans the whole file: move it out, do not just delete the
  // line the check names.
  { name: 'a private key file with no key name, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'deploy'));
    writeFileSync(join(dir, 'deploy', 'deploy_key'), `${fake('-----BEGIN OPENSSH ', 'PRIVATE KEY-----')}\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\n${fake('-----END OPENSSH ', 'PRIVATE KEY-----')}\n`);
    g('add', 'deploy/deploy_key'); commit(g, 'add the deploy key');
  }, expect: /deploy\/deploy_key: is in a commit not pushed yet \(looks like a private key, lines 1 to 3\)\. Deleting the file in a later commit is not enough.*move the file out of the project folder/, not: /take that out of the file/ },
  { name: 'a private key file with no key name, not added yet', files: { 'deploy/deploy_key': `${fake('-----BEGIN OPENSSH ', 'PRIVATE KEY-----')}\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\n${fake('-----END OPENSSH ', 'PRIVATE KEY-----')}\n` }, add: false,
    expect: /deploy\/deploy_key: must not be added to the repository.*\(looks like a private key, lines 1 to 3\)\. Move it out of the project folder/ },
  { name: 'a private key file with its first line taken out', files: { 'deploy/deploy_key': `b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\n${fake('-----END OPENSSH ', 'PRIVATE KEY-----')}\n` }, add: false,
    expect: /deploy\/deploy_key: must not be added to the repository.*\(looks like a private key, lines 1 to 2\)\. Move it out of the project folder/ },
  // A key pasted into a document that belongs in the project: take the key
  // out, keep the document.
  { name: 'a key pasted into a project document, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'SERVER.md'), `# Server\n\nOffice: 810-555-0134\n\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\nMIIEowIBAAKCAQEA\n${fake('-----END RSA ', 'PRIVATE KEY-----')}\n`);
    g('add', 'docs/SERVER.md'); commit(g, 'add server notes');
  }, expect: /docs\/SERVER\.md: is in a commit not pushed yet \(looks like a private key, lines 5 to 7\)\. Removing it in a later commit is not enough.*take that out of the file \(keep the file/, not: /Deleting the file in a later commit/ },
  // A key with its first or last line taken out: the key text next to the
  // line that is left is part of it.
  { name: 'a key in a document with its last line taken out', files: { 'docs/SERVER.md': `# Server\n\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\n${KEY_TEXT}\n\nAsk the office for access.\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 3 to 7;/ },
  { name: 'a key in a document with its first line taken out', files: { 'docs/SERVER.md': `# Server\n\n${KEY_TEXT}\n${fake('-----END RSA ', 'PRIVATE KEY-----')}\nAsk the office for access.\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 3 to 7;/ },
  { name: 'two keys in one document', files: { 'docs/SERVER.md': `# Server\n\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\n${KEY_TEXT}\n${fake('-----END RSA ', 'PRIVATE KEY-----')}\n\nThe backup server:\n\n${fake('-----BEGIN EC ', 'PRIVATE KEY-----')}\n${KEY_TEXT}\n${fake('-----END EC ', 'PRIVATE KEY-----')}\n` },
    expect: /docs\/SERVER\.md: looks like private keys, lines 3 to 8 and 12 to 17;/ },
  { name: 'a whole key on one line of a script, then more code', files: { 'src/content/deploy.js': `export const keys = ["${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\\nMIIEowIBAAKCAQEA\\n${fake('-----END RSA ', 'PRIVATE KEY-----')}",\n  "AAAAB3NzaC1yc2EAAAADAQABAAABAQC7",\n];\n` },
    expect: /src\/content\/deploy\.js.*looks like a private key, line 1[;)]/ },
  { name: 'a key cut off after its first line, with a word right after it', files: { 'docs/SERVER.md': `# Server\n\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\n${KEY_TEXT}\nThanks\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 3 to 7;/ },
  { name: 'two keys in one document, the first missing its last line', files: { 'docs/SERVER.md': `# Server\n\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\n${KEY_TEXT}\n\nThe backup server:\n\n${fake('-----BEGIN EC ', 'PRIVATE KEY-----')}\n${KEY_TEXT}\n${fake('-----END EC ', 'PRIVATE KEY-----')}\n` },
    expect: /docs\/SERVER\.md: looks like private keys, lines 3 to 7 and 11 to 16;/ },
  { name: 'an encrypted key in a document', files: { 'docs/SERVER.md': `${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0B7A0D1A2B3C4D5E6F708192A3B4C5D6\n\n${KEY_TEXT}\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 1 to 8;/ },
  { name: 'a PGP private key in a web page', files: { 'src/content/keys.html': `<pre>${fake('-----BEGIN PGP ', 'PRIVATE KEY BLOCK-----')}\nVersion: GnuPG v2\n\n${KEY_TEXT}\n=nQzT\n${fake('-----END PGP ', 'PRIVATE KEY BLOCK-----')}</pre>\n` },
    expect: /src\/content\/keys\.html.*looks like a private key, lines 1 to 9/ },
  { name: 'a PuTTY key file', files: { 'deploy/server.ppk': `${fake('PuTTY-User-Key-File-3', ': ssh-ed25519')}\nEncryption: none\nComment: server\nPublic-Lines: 2\n${KEY_TEXT}\nPrivate-Lines: 1\nAAAAIGNvbXBsZXRlbHkgbWFkZS11cCBrZXkgdGV4dCBmb3IgdGVzdHM=\nPrivate-MAC: 0b7a0d1a2b3c4d5e6f708192a3b4c5d6\n` },
    expect: /deploy\/server\.ppk: must not be in the repository.*\(a key or certificate\).*deploy\/server\.ppk: must not be in the repository.*\(looks like a private key, lines 1 to 11\)/s },
  { name: 'a PuTTY key pasted into a text file', files: { 'notes/putty.txt': `${fake('PuTTY-User-Key-File-3', ': ssh-ed25519')}\nEncryption: none\nPrivate-Lines: 1\nAAAAIGNvbXBsZXRlbHkgbWFkZS11cCBrZXkgdGV4dCBmb3IgdGVzdHM=\n` }, add: false,
    expect: /notes\/putty\.txt: must not be added to the repository.*\(looks like a private key, lines 1 to 4\)\. Move it out of the project folder/ },
  // GnuPG writes a blank line after the first line of a key, and no headers.
  { name: 'a GnuPG key in a document, cut off before its last line, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'SIGNING.md'), `# Signing\n\nOur release signing key:\n\n${fake('-----BEGIN PGP ', 'PRIVATE KEY BLOCK-----')}\n\n${KEY_TEXT}\n=Ay/V\n\nAsk the office for the passphrase.\n`);
    g('add', 'docs/SIGNING.md'); commit(g, 'add signing notes');
  }, expect: /docs\/SIGNING\.md: is in a commit not pushed yet \(looks like a private key, lines 5 to 11\)\. Removing it in a later commit is not enough.*take that out of the file/ },
  // Key text inside quotes, or quoted in a Markdown note.
  { name: 'a key in a script as joined strings, missing its last line', files: { 'src/content/deploy.js': `export const key =\n  "${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\\n" +\n${KEY_TEXT.split('\n').map((l) => `  "${l}\\n" +`).join('\n')}\n  "";\n` },
    expect: /src\/content\/deploy\.js.*looks like a private key, lines 2 to 6/ },
  { name: 'a key quoted in a Markdown note, missing its first line', files: { 'docs/SERVER.md': `# Server\n\n${KEY_TEXT.split('\n').map((l) => `> ${l}`).join('\n')}\n> ${fake('-----END RSA ', 'PRIVATE KEY-----')}\n\nAsk the office.\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 3 to 7;/ },
  { name: 'the private part of a PuTTY key, without its first lines', files: { 'notes/putty.txt': 'Private-Lines: 1\nAAAAIGNvbXBsZXRlbHkgbWFkZS11cCBrZXkgdGV4dCBmb3IgdGVzdHM=\nPrivate-MAC: 0b7a0d1a2b3c4d5e6f708192a3b4c5d6\n' }, add: false,
    expect: /notes\/putty\.txt: must not be added to the repository.*\(looks like a private key, lines 1 to 3\)\. Move it out of the project folder/ },
  // The same with Windows line endings (Notepad, and Git for Windows).
  { name: 'a key cut off after its first line, with Windows line endings', files: { 'docs/SERVER.md': `# Server\r\n\r\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\r\n${KEY_TEXT.replace(/\n/g, '\r\n')}\r\n\r\nAsk the office.\r\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 3 to 7;/ },
  { name: 'a key missing its first line, with Windows line endings', files: { 'docs/SERVER.md': `# Server\r\n\r\n${KEY_TEXT.replace(/\n/g, '\r\n')}\r\n${fake('-----END RSA ', 'PRIVATE KEY-----')}\r\n` },
    expect: /docs\/SERVER\.md: looks like a private key, lines 3 to 7;/ },
  { name: 'a GnuPG key cut off after its first line, with Windows line endings', files: { 'docs/SIGNING.md': `${fake('-----BEGIN PGP ', 'PRIVATE KEY BLOCK-----')}\r\n\r\n${KEY_TEXT.replace(/\n/g, '\r\n')}\r\n=Ay/V\r\n` },
    expect: /docs\/SIGNING\.md: looks like a private key, lines 1 to 7;/ },
  { name: 'a PuTTY key in a document, with Windows line endings', files: { 'docs/PUTTY.md': `${fake('PuTTY-User-Key-File-3', ': ssh-ed25519')}\r\nEncryption: none\r\nPublic-Lines: 2\r\n${KEY_TEXT.split('\n').slice(0, 2).join('\r\n')}\r\nPrivate-Lines: 2\r\n${KEY_TEXT.split('\n').slice(2).join('\r\n')}\r\nPrivate-MAC: 0b7a0d1a2b3c4d5e6f708192a3b4c5d6\r\n` },
    expect: /docs\/PUTTY\.md: looks like a private key, lines 1 to 9;/ },
  // Anything found in a file that goes as a whole is advice about the whole
  // file, also what was found before it.
  { name: 'a phone number above a key in a notes file, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'notes'));
    writeFileSync(join(dir, 'notes', 'server.txt'), `Office: 810-555-0134\n${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}\nMIIEowIBAAKCAQEA\n${fake('-----END RSA ', 'PRIVATE KEY-----')}\n`);
    g('add', 'notes/server.txt'); commit(g, 'add server notes');
  }, expect: /notes\/server\.txt: is in a commit not pushed yet \(looks like a phone number \(810-555-0134\), line 1\)\. Deleting the file in a later commit is not enough.*move the file out of the project folder/, not: /take that out of the file/ },
  // The manual under another name, with a phone number in it: every message
  // about it says to move the whole file out.
  { name: 'the Handler Manual renamed, with a phone number, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'records'));
    writeFileSync(join(dir, 'records', 'handbook.json'), JSON.stringify({ ...MANUAL, sections: [{ id: 'c', title: 'Contacts', body: 'Office: (810) 555-0142' }] }, null, 2));
    g('add', 'records/handbook.json'); commit(g, 'add the handbook');
  }, expect: /records\/handbook\.json: is in a commit not pushed yet \(the Handler Manual.*move the file out of the project folder/, not: /take that out of the file/ },
  // A file refused by its name: a phone number in it is advice about the
  // whole file too.
  { name: 'a file named like the manual, with a phone number, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'notes'));
    writeFileSync(join(dir, 'notes', 'manual-pack.txt'), 'Office: (810) 555-0142\n');
    g('add', '-f', 'notes/manual-pack.txt'); commit(g, 'add notes');
  }, expect: /notes\/manual-pack\.txt: is in a commit not pushed yet \(looks like a phone number.*move the file out of the project folder/, not: /take that out of the file/ },
  // Accounts pasted into a document that belongs in the project: take those
  // lines out (the document stays).
  { name: 'accounts pasted into a project document, not pushed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'TEST_NOTES.md'), `# Test notes\n\n| Name | passwordHash |\n|---|---|\n| Maria Example | ${HASH} |\n`);
    g('add', 'docs/TEST_NOTES.md'); commit(g, 'add notes');
  }, expect: /docs\/TEST_NOTES\.md: is in a commit not pushed yet \(it holds sign-in data \(scrambled passwords or PINs\), line 5\).*take that out of the file \(keep the file, unless all of it is private/ },
  ...[['a new branch', '0'.repeat(40)], ['history rewritten', 'deadbeef'.repeat(5)]].map(([why, since]) => (/** @type {Case} */ ({ name: `a backup in the commits GitHub checks (${why})`, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    writeFileSync(join(dir, 'class-2026.json'), JSON.stringify(BACKUP));
    g('add', 'class-2026.json'); commit(g, 'add the class');
    g('rm', '-q', 'class-2026.json'); commit(g, 'remove it again');
    return { GUARD_SINCE: since };
  }, expect: /class-2026\.json: is in the commits being checked.*data backup.*Remove the file if it is still there/ }))),
  { name: 'a token in the commits GitHub checks, removed again', files: {}, setup: (dir, g) => {
    commit(g, 'app');
    const since = String(g('rev-parse', 'HEAD').stdout).trim();
    mkdirSync(join(dir, 'scripts'));
    writeFileSync(join(dir, 'scripts', 'deploy.sh'), `TOKEN=${fake('ghp_', 'c'.repeat(36))}\n`);
    g('add', 'scripts/deploy.sh'); commit(g, 'add deploy');
    writeFileSync(join(dir, 'scripts', 'deploy.sh'), 'TOKEN=$1\n');
    g('add', 'scripts/deploy.sh'); commit(g, 'take the token out');
    return { GUARD_SINCE: since };
  }, expect: /deploy\.sh: is in the commits being checked.*looks like a GitHub token.*revoke any key or token/ },
  { name: 'a committed file changed on disk into a backup', files: { 'records/class.json': '{"dogs": []}' }, setup: (dir) => {
    writeFileSync(join(dir, 'records', 'class.json'), JSON.stringify(BACKUP));
  }, expect: /records\/class\.json: has a change that must not be committed \(a data backup.*Do not commit it: .*Discard changes/, not: /treat it as seen/ },
  { name: 'a backup added but not committed yet', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'records'));
    writeFileSync(join(dir, 'records', 'class.json'), JSON.stringify(BACKUP));
    g('add', 'records/class.json');
  }, expect: /records\/class\.json: has a change that must not be committed \(a data backup.*Do not commit it/, not: /treat it as seen|must not be in the repository/ },
  { name: 'a committed backup with Windows line endings on disk', local: true, files: {}, setup: (dir, g) => {
    mkdirSync(join(dir, 'records'));
    writeFileSync(join(dir, 'records', 'class.json'), JSON.stringify(BACKUP, null, 1));
    g('add', 'records/class.json'); commit(g, 'app');
    writeFileSync(join(dir, 'records', 'class.json'), JSON.stringify(BACKUP, null, 1).replace(/\n/g, '\r\n'));
  }, expect: /records\/class\.json: is in a commit not pushed yet \(a data backup/, not: /has a change that must not be committed/ },
  { name: 'a committed backup saved over with a newer backup', local: true, files: {}, setup: (dir, g) => {
    mkdirSync(join(dir, 'records'));
    writeFileSync(join(dir, 'records', 'class.json'), JSON.stringify(BACKUP));
    g('add', 'records/class.json'); commit(g, 'app');
    writeFileSync(join(dir, 'records', 'class.json'), JSON.stringify({ ...BACKUP, exportedAt: '2026-12-01' }));
  }, expect: /records\/class\.json: is in a commit not pushed yet \(a data backup/, not: /has a change that must not be committed/ },
  { name: 'a committed document changed on disk to hold accounts', files: { 'docs/NOTES.md': '# Notes\n' }, setup: (dir) => {
    writeFileSync(join(dir, 'docs', 'NOTES.md'), `# Notes\n\n| Name | pinHash |\n|---|---|\n| Sam Example | ${HASH} |\n`);
  }, expect: /docs\/NOTES\.md: has a change that must not be committed \(it holds sign-in data \(scrambled passwords or PINs\), line 5\)\. Take that out of the file before you commit/, not: /treat it as seen/ },
  { name: 'a site file whose staged copy is a backup', files: {}, setup: (dir, g) => {
    const file = join(dir, 'src', 'content', 'extra.json');
    writeFileSync(file, JSON.stringify(BACKUP));
    g('add', 'src/content/extra.json');
    writeFileSync(file, '{"a": 1}');
  }, expect: /src\/content\/extra\.json: must not be in the repository.*data backup/ },
  { name: 'a backup added to git, then deleted from the folder only', files: {}, setup: (dir, g) => {
    writeFileSync(join(dir, 'class.json'), JSON.stringify(BACKUP));
    g('add', 'class.json');
    unlinkSync(join(dir, 'class.json'));
  }, expect: /class\.json: must not be in the repository.*\(a data backup/ },
  { name: 'a backup whose name is not valid UTF-8', rawName: true, files: {}, setup: (dir, g) => {
    mkdirSync(join(dir, 'records'));
    writeFileSync(Buffer.concat([Buffer.from(join(dir, 'records', 'clase-se')), Buffer.from([0xf1]), Buffer.from('or.json')]), JSON.stringify(BACKUP));
    g('add', '-A');
  }, expect: /records\/clase-se.*or\.json: must not be in the repository.*\(a data backup/ },
  // Files that cannot be checked, or are not what they say.
  { name: 'a spreadsheet on the site', files: { 'assets/staff.csv': 'name,role\nJane,trainer\n' }, expect: /\.csv\) is not published/ },
  { name: 'a file with no type on the site', files: { 'assets/NOTES': 'notes' }, expect: /no file type/ },
  { name: 'a PDF in the repository', files: { 'docs/manual.pdf': '%PDF-1.7\n' }, expect: /manual\.pdf: must not be in the repository.*document or archive/ },
  { name: 'a zipped file in the repository', files: { 'docs/data.dat': Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00]) }, expect: /data\.dat: must not be in the repository.*document or archive/ },
  { name: 'a Word document in the repository', files: { 'docs/notes.doc': 'notes' }, expect: /notes\.doc: must not be in the repository.*document or archive/ },
  { name: 'a PDF with no file type', files: { 'docs/scan': '%PDF-1.4\n' }, expect: /docs\/scan: must not be in the repository.*document or archive/ },
  { name: 'an Office file with no file type', files: { 'docs/bundle': Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]) }, expect: /docs\/bundle: must not be in the repository.*document or archive/ },
  { name: 'a file on the site that is not text', files: { 'assets/data.json': Buffer.from(Array.from({ length: 300 }, (_, i) => (i % 3 ? 65 : 0))) }, expect: /assets\/data\.json: is not text/ },
  { name: 'text pretending to be a picture', files: { 'assets/logo.png': '{"not": "a picture"}' }, expect: /not really a \.png/ },
  { name: 'a link to a file elsewhere', files: { 'assets/readme.js': { link: '../tools/build-site.mjs' } }, expect: /link to another file/ },
  // Keys and tokens.
  { name: 'an environment file', files: { 'assets/.env.json': '{}' }, expect: /environment file/ },
  { name: 'a private key file', files: { 'assets/id_rsa.json': '{}' }, expect: /private key/ },
  { name: 'an environment file outside the site', files: { 'scripts/.env': 'MODE=test\n' }, expect: /scripts\/\.env: must not be in the repository.*\(an environment file/ },
  { name: 'a local environment file', files: { '.env.local': 'MODE=test\n' }, expect: /\.env\.local: must not be in the repository.*\(an environment file/ },
  { name: 'a key in the shared example environment file', files: { '.env.example': `TOKEN=${fake('ghp_', 'c'.repeat(36))}\n` }, expect: /\.env\.example:1: looks like a GitHub token/ },
  { name: 'a private key file outside the site', files: { 'keys/id_ed25519': 'not a real key\n' }, expect: /id_ed25519: must not be in the repository.*\(a private key/ },
  { name: 'a certificate file', files: { 'certs/site.pem': 'not a real certificate\n' }, expect: /site\.pem: must not be in the repository.*\(a key or certificate/ },
  { name: 'a private key inside a script', files: { 'src/content/k.js': `export const k = '${fake('-----BEGIN RSA ', 'PRIVATE KEY-----')}';\n` }, expect: /looks like a private key/ },
  ...[
    ['a GitHub token', fake('ghp_', 'a'.repeat(36)), /GitHub token/],
    ['a GitHub fine-grained token', fake('github_pat_', 'a'.repeat(40)), /GitHub token/],
    ['an AWS key', fake('AKIA', 'A'.repeat(16)), /AWS key/],
    ['a Google API key', fake('AIza', 'a'.repeat(35)), /Google API key/],
    ['a Slack token', fake('xoxb-', '1'.repeat(12)), /Slack token/],
    ['an API secret key', fake('sk-', 'a'.repeat(32)), /API secret key/],
  ].map(([what, value, expect]) => ({ name: what, files: { 'src/content/s.js': `export const s = '${value}';\n` }, expect: /** @type {RegExp} */ (expect) })),
  { name: 'a token in a script outside the site', files: { 'scripts/deploy.sh': `TOKEN=${fake('ghp_', 'b'.repeat(36))}\n` }, expect: /deploy\.sh:1: looks like a GitHub token/ },
  // Phone numbers in every common form.
  ...[
    '(810) 555-0142', '810-555-0142', '810.555.0142', '810 555 0142', '810–555–0142',
    '810-5550142', '+1 810 555 0142', '+18105550142', 'Cell: 8105550142', 'tel:810-555-0142',
  ].map((p) => ({ name: `the phone number ${p}`, files: { 'src/content/p.js': `export const p = ${JSON.stringify(`Call ${p} today`)};\n` }, expect: /phone number/ })),
  { name: 'a row of accounts in a document in the repository', files: { 'docs/TEST_NOTES.md': `| Name | pinHash |\n|---|---|\n| Sam Example | ${HASH} |\n` },
    expect: /docs\/TEST_NOTES\.md: must not be in the repository.*\(it holds sign-in data \(scrambled passwords or PINs\), line 3\)\. Take that out of the file \(keep the file, unless all of it is private.*: then remove the file\)\./ },
  { name: 'a phone number that starts a line in a script', files: { 'src/content/p.js': 'export const p = "Contacts:\\n810-555-0142";\n' }, expect: /phone number/ },
  { name: 'a phone number that starts a paragraph in JSON', files: { 'src/content/p.json': JSON.stringify({ text: 'Contacts:\n810-555-0142' }) }, expect: /phone number/ },
  { name: 'a phone number with written-out dashes in JSON', files: { 'src/content/p.json': '{"text": "Call 810\\u2013555\\u20130142"}' }, expect: /phone number/ },
  { name: 'a phone number with written-out dashes in a script', files: { 'src/content/p.js': 'export const p = "Call 810\\u2013555\\u20130142";\n' }, expect: /p\.js:1: looks like a phone number/ },
  { name: 'a phone number stored as a number', files: { 'src/content/p.json': JSON.stringify({ contact: 8105550142 }) }, expect: /phone number \(8105550142\)/ },
  { name: 'a phone number in the documentation', files: { 'docs/contacts.md': 'Call the clinic at (810) 555-0142.\n' }, expect: /contacts\.md:1: looks like a phone number/ },
  // Git must be able to list the files when GitHub runs the checks.
  { name: 'a check where git cannot list the files', files: {}, nogit: true, expect: /git could not list the repository files/ },
  { name: 'a check on a computer where git cannot run (GitHub Desktop only)', files: {}, nogit: true, local: true, expect: /git could not list the repository files.*commits not pushed yet were NOT checked.*Install Git/ },
  // Ordinary content that must still pass.
  { name: 'drawing coordinates in a picture', files: { 'assets/shape.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><path d="M10 10 L1024 512 768 1024 Z"/></svg>\n' }, pass: true },
  { name: 'large numbers in data', files: { 'tests/fixtures/limits.json': JSON.stringify({ maxBytes: 2147483648, updated: 1700000000 }) }, pass: true },
  { name: 'code about backups and the manual', files: { 'tools/manual-pack-format.js': "export const FORMAT = 'sdc-manual-pack';\n" }, pass: true },
  { name: 'screen sizes in the documentation', files: { 'docs/sizes.md': 'Checked at 375/768/1024/1280 px.\nChecked at 375/768/1024 px.\nPhones, tablets, laptops (320/768/1280).\n' }, pass: true },
  { name: 'tests with a fixed salt or a made-up hash', files: { 'tests/crypto.test.js': `export const fixed = { pinSalt: '${'0'.repeat(32)}', pinHash: 'not-a-real-hash-value', passwordSalt: '${'ab'.repeat(16)}', recoverySalt: '${'deadbeef'.repeat(4)}' };\n` }, pass: true },
  { name: 'the shared example environment file', files: { '.env.example': 'EMAILJS_SERVICE_ID=your-service-id\n' }, pass: true },
  { name: 'a commit link next to the table of account fields', files: { 'docs/DATA_MODEL.md': `| Field | Meaning |\n|---|---|\n| passwordHash | the scrambled password |\n\nAdded in https://github.com/example/app/commit/${createHash('sha1').update('a commit').digest('hex')} and commit ${createHash('sha1').update('another').digest('hex')}.\n` }, pass: true },
  { name: 'a document about the backup format, with a commit id further on', files: { 'docs/backup-format.md': `Each account has passwordHash and passwordSalt (hexadecimal).\n${'\n'.repeat(40)}Fixed in commit ${createHash('sha1').update('a commit').digest('hex')}.\n` }, pass: true },
  { name: 'code and tests that only name sign-in fields and the manual format', files: {
    'tests/fixtures/users.js': "export const users = [{ name: 'Teacher', pinHash: 'x', pinSalt: 'y', passwordHash: hash }];\nexport const pack = { format: 'sdc-manual-pack', sections: [{ id: 'a', title: 'A', body: 'Short.' }] };\n",
  }, pass: true },
  { name: 'a private website file that .gitignore hides', files: { 'src/content/manual-pack.json': JSON.stringify(MANUAL) }, add: false, setup: (dir) => { cpSync(join(root, '.gitignore'), join(dir, '.gitignore')); },
    expect: /src\/content\/manual-pack\.json: must not be published.*src\/content\/manual-pack\.json: is a website file, but \.gitignore hides it.*If it is private \(the Handler Manual or a copy of it, a backup or export, a list of people\), move it out of the project folder/s },
  { name: 'a website file in a folder that .gitignore hides', files: { 'src/exports/list.js': 'export const list = [];\n' }, add: false, setup: (dir) => { cpSync(join(root, '.gitignore'), join(dir, '.gitignore')); },
    expect: /src\/exports\/list\.js: is a website file, but \.gitignore hides it \(rule "exports\/", line \d+ of \.gitignore\)/ },
  { name: 'a website file that .gitignore hides', files: { 'assets/manual-pack-help.html': '<p>How to load the manual file.</p>\n' }, add: false, setup: (dir) => { cpSync(join(root, '.gitignore'), join(dir, '.gitignore')); },
    expect: /assets\/manual-pack-help\.html: is a website file, but \.gitignore hides it \(rule "\*\[Mm\]\[Aa\]\[Nn\]\[Uu\]\[Aa\]\[Ll\]\[-_ \]\[Pp\]\[Aa\]\[Cc\]\[Kk\]\*", line \d+ of \.gitignore\), so it is never committed.*If it is private .*move it out of the project folder; if it is part of the app, rename the file or its folder so that rule no longer matches\. Do not change \.gitignore/ },
  { name: "the hidden files a Mac's Finder makes", files: { 'src/.DS_Store': Buffer.from([0, 0, 0, 1, 0x42, 0x75, 0x64, 0x31]), 'css/._app.css': Buffer.from([0, 5, 22, 7]) }, add: false, pass: true },
  { name: 'a second copy of the project inside the folder', files: {}, setup: (dir) => {
    mkdirSync(join(dir, 'copy'));
    spawnSync('git', ['init', '-q'], { cwd: join(dir, 'copy') });
    writeFileSync(join(dir, 'copy', 'notes.txt'), 'notes');
  }, pass: true },
  { name: 'a linked repository (a submodule)', files: {}, setup: (dir, g) => {
    mkdirSync(join(dir, 'vendor', 'lib'), { recursive: true });
    g('update-index', '--add', '--cacheinfo', `160000,${'1234567890'.repeat(4)},vendor/lib`);
  }, pass: true },
  { name: 'a very large data file', files: {}, setup: (dir) => { bigFile(join(dir, 'tests', 'fixtures', 'big.json'), '{"items": [', 140 * 1024 * 1024); }, add: false, pass: true },
  // An earlier commit cannot be changed, so a mistake that is not private
  // (a broken data file, fixed later) must not block publishing for ever.
  { name: 'a data file broken in an earlier commit and fixed in a later one', local: true, files: {}, setup: (dir, g) => {
    commit(g, 'app');
    mkdirSync(join(dir, 'tests', 'fixtures'), { recursive: true });
    writeFileSync(join(dir, 'tests', 'fixtures', 'limits.json'), '{"maxBytes": 1024,}\n');
    g('add', 'tests/fixtures/limits.json'); commit(g, 'add limits');
    writeFileSync(join(dir, 'tests', 'fixtures', 'limits.json'), '{"maxBytes": 1024}\n');
    g('add', 'tests/fixtures/limits.json'); commit(g, 'fix limits');
  }, pass: true },
];

/** Runs the guard on a fresh copy with extra files. */
function run(/** @type {Case} */ c) {
  const dir = mkdtempSync(join(tmpdir(), 'blue-star-guard-'));
  try {
    for (const p of COPY) cpSync(join(root, p), join(dir, p), { recursive: true });
    const g = (/** @type {string[]} */ ...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
    g('init', '-q');
    g('add', '-A');
    for (const [rel, content] of Object.entries(c.files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      if (typeof content === 'string' || Buffer.isBuffer(content)) writeFileSync(join(dir, rel), content);
      else symlinkSync(content.link, join(dir, rel));
      if (c.add !== false) g('add', '-f', '--', rel);
    }
    const extra = c.setup?.(dir, g) || {};
    // As on GitHub, unless the case says otherwise; never the settings of
    // the run that started this test.
    const env = { ...process.env, CI: 'true', ...extra };
    delete env.GITHUB_ACTIONS;
    if (!extra.GUARD_SINCE) delete env.GUARD_SINCE;
    if (c.local) delete env.CI;
    if (c.nogit) env.PATH = dirname(process.execPath);
    const r = spawnSync(process.execPath, [join(dir, 'tools', 'build-site.mjs'), '--check'], { cwd: dir, encoding: 'utf8', env });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

let failed = 0;
/** @param {boolean} ok @param {string} msg */
function check(ok, msg) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failed++;
}

const clean = run({ name: 'clean', files: {} });
check(clean.status === 0, 'the app itself passes the guard');
if (clean.status !== 0) console.log(clean.out);
// Windows cannot store a file name that is not valid UTF-8, and makes links
// only in Developer Mode, so the cases that need those run only where the
// computer can make them (GitHub's always can).
const can = (/** @type {(dir: string) => void} */ make) => {
  const dir = mkdtempSync(join(tmpdir(), 'blue-star-can-'));
  try { make(dir); return true; } catch { return false; } finally { rmSync(dir, { recursive: true, force: true }); }
};
const rawNames = can((d) => writeFileSync(Buffer.concat([Buffer.from(join(d, 'a')), Buffer.from([0xf1])]), ''));
const links = can((d) => symlinkSync('a', join(d, 'b')));
for (const c of CASES) {
  const link = Object.values(c.files).some((v) => typeof v === 'object' && !Buffer.isBuffer(v));
  if ((c.rawName && !rawNames) || (link && !links)) { console.log(`SKIP  ${c.pass ? 'accepts' : 'refuses'} ${c.name} (this computer cannot make such a file)`); continue; }
  const r = run(c);
  const ok = (c.pass ? r.status === 0 : r.status === 1 && /** @type {RegExp} */ (c.expect).test(r.out)) && !c.not?.test(r.out);
  check(ok, `${c.pass ? 'accepts' : 'refuses'} ${c.name}`);
  if (!ok) console.log(r.out.split('\n').map((l) => `      ${l}`).join('\n'));
}
// .gitignore keeps the names the guard refuses out of GitHub Desktop's list of
// changes (case-insensitive there, as on Windows and Mac), and does not hide
// the app's own code and documents named after them.
{
  const dir = mkdtempSync(join(tmpdir(), 'blue-star-ignore-'));
  try {
    cpSync(join(root, '.gitignore'), join(dir, '.gitignore'));
    spawnSync('git', ['init', '-q'], { cwd: dir });
    const ignored = (/** @type {string} */ name) => spawnSync('git', ['-c', 'core.ignorecase=true', 'check-ignore', '-q', '--no-index', '--', name], { cwd: dir }).status === 0;
    for (const name of ['manual-pack.json', 'docs/Manual Pack.json', 'notes/manual-pack.TXT', 'manual-pack', 'Handler-Manual.json', 'class-backup.json', 'records/Backup 2026.JSON',
      'docs/manual-pack.md', 'docs/program/Handler-Manual-Pack.md', 'manual-pack.html', 'docs/Manual Pack.yaml', 'manual-pack-report.md', 'docs/manual-pack-format.md',
      'Handler Manual.pdf', 'Handler Manual.docx', 'Handler Manual.key', 'staff.xlsx', 'old.zip', 'server.pem', 'keys/server.ppk', 'keys/signing.gpg', 'keys/release.der', 'keys/id_ed25519', '.env', '.env.local']) {
      check(ignored(name), `.gitignore hides ${name}`);
    }
    for (const name of ['src/data/backup.js', 'src/ui/views/manual.js', 'src/data/manualPack.js', 'tests/manualPack.test.js', 'tools/manual-pack-format.js', 'tools/manual-pack-check.ps1', 'css/manual-pack.css', 'assets/manual-pack.svg', '.env.example', 'README.md']) {
      check(!ignored(name), `.gitignore does not hide ${name}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(failed ? `\n${failed} check(s) FAILED.` : '\nAll guard checks passed.');
process.exit(failed ? 1 : 0);
