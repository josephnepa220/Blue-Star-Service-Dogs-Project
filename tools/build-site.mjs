#!/usr/bin/env node
// Builds the public website for GitHub Pages, after checking it.
//
// Only the app itself is published: index.html, manifest.webmanifest, sw.js,
// css/, assets/, and src/, and in those only web file types (pages, scripts,
// styles, JSON, pictures, fonts). Tests, docs, tools, the Handler Manual file,
// backups, spreadsheets, files without a type, and anything that looks like a
// secret key, an access token, or a phone number are refused, so they can
// never end up on the public site by accident.
//
//   node tools/build-site.mjs --check                     check only
//   node tools/build-site.mjs --out _site --build abc1234  check, then build
//
// Needs only Node 20 or newer, no installs. Exit code 0 = pass, 1 = failures.
import { readFileSync, writeFileSync, readdirSync, lstatSync, statSync, mkdirSync, copyFileSync, rmSync, existsSync, openSync, readSync, closeSync } from 'node:fs';
import { join, dirname, resolve, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
/** @param {string} name */
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const outArg = opt('--out');
const build = opt('--build') || 'dev';

/** What goes on the public site. Everything else stays in the repository only. */
export const PUBLISH = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'assets', 'src'];
const MARKER = '.blue-star-site';

/** @type {string[]} */
const failures = [];
let checks = 0;
/** @param {string} msg */
const fail = (msg) => failures.push(msg);
/** @param {string} p */
const posix = (p) => p.split(sep).join('/');

// Hidden files the computer makes by itself (Finder on a Mac, Windows
// Explorer). They are never published, and never a reason to fail.
const JUNK = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i;

/**
 * Files under a folder, as paths relative to the repository, with /
 * separators. A link to another file is refused: it could point anywhere.
 * @param {string} rel
 */
function walk(rel) {
  const full = join(root, rel);
  const info = lstatSync(full);
  if (info.isSymbolicLink()) { fail(`${posix(rel)}: is a link to another file; publish the file itself`); return []; }
  if (!info.isDirectory()) return [posix(rel)];
  return readdirSync(full).filter((name) => !JUNK.test(name)).sort().flatMap((name) => walk(join(rel, name)));
}

for (const p of PUBLISH) if (!existsSync(join(root, p))) fail(`missing ${p}`);
const files = failures.length ? [] : PUBLISH.flatMap(walk);
/**
 * Reads a file the way a browser would: UTF-8 (a byte-order mark is dropped)
 * or UTF-16. binary is true for pictures, fonts, videos, and other non-text.
 * @param {Buffer} b the file's bytes @returns {{text: string, binary: boolean}}
 */
function decode(b) {
  let enc = 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
  else if (b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
  else {
    const head = b.subarray(0, 8000);
    if (head.includes(0)) {
      // UTF-16 without a byte-order mark has a zero in every other byte.
      let even = 0, odd = 0;
      for (let i = 0; i < head.length; i++) if (head[i] === 0) { if (i % 2) odd++; else even++; }
      if (odd > head.length * 0.3 && even < head.length * 0.05) enc = 'utf-16le';
      else if (even > head.length * 0.3 && odd < head.length * 0.05) enc = 'utf-16be';
      else return { text: '', binary: true };
    }
  }
  return { text: new TextDecoder(enc).decode(b), binary: false };
}
const read = (/** @type {string} */ rel) => decode(readFileSync(join(root, rel))).text;

// --- 1. Nothing private on the public site, or in the repository -----------
// Web file types the site may contain. Anything else (a spreadsheet, a
// document, a key file, a file with no type) is refused, so a stray file can
// never slip past the checks below. Add a type here only if the app needs it.
const TEXT_TYPES = ['html', 'js', 'mjs', 'css', 'json', 'webmanifest', 'svg'];
const BINARY_TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico', 'woff', 'woff2'];
// Code and documentation, whose names may mention the manual or backups
// (say, src/data/backup.js) without being one.
const CODE_TYPES = ['js', 'mjs', 'cjs', 'ts', 'html', 'css', 'svg', 'md', 'ps1', 'cmd', 'bat', 'sh', 'yml', 'yaml', 'gitignore'];
// Documents and archives cannot be read here, so the repository refuses them
// unless someone checked one and listed it in REVIEWED_FILES.
const OPAQUE_TYPES = ['pdf', 'doc', 'docx', 'rtf', 'odt', 'pages', 'xls', 'xlsx', 'ods', 'numbers', 'ppt', 'pptx', 'key', 'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'sqlite', 'db'];
/** Files in the repository that a person has checked and found safe. */
const REVIEWED_FILES = /** @type {string[]} */ ([]);
/** @param {string} rel */
const typeOf = (rel) => (/\.([A-Za-z0-9]+)$/.exec(rel.split('/').pop() || '')?.[1] || '').toLowerCase();
const MANUAL_WHY = 'the Handler Manual file has staff names and phone numbers; teachers load it on each device instead';
const BACKUP_WHY = 'a data backup with accounts';
const SIGN_IN_WHY = 'it holds sign-in data (scrambled passwords or PINs)';
/** Names that are private in themselves. The first two apply to data files, not code. @type {[RegExp, string, boolean][]} */
const BLOCKED_NAMES = [
  [/manual[-_ ]?pack|manual[^/]*\.json$/i, MANUAL_WHY, true],
  [/backup[^/]*\.json$/i, BACKUP_WHY, true],
  // .env.example (and .sample, .template) is meant to be shared; what is
  // inside is still checked for keys.
  [/(^|\/)\.env(?!\.(?:example|sample|template)$)(\.|$)/i, 'an environment file', false],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)/i, 'a private key', false],
  [/\.(pem|p12|pfx|p8|ppk|key|der|jks|keystore|gpg|pgp)$/i, 'a key or certificate', false],
];
// A private key is many lines: its first or last line marks it (PEM,
// OpenSSH, PGP; a PuTTY key has only a first line), and the lines of
// letters and digits next to it are the key itself (see keyBlocks).
const KEY_EDGE = /-----(BEGIN|END) [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|^\s*(PuTTY)-User-Key-File-\d+:|^\s*(Private)-Lines:\s*\d/;
const KEY_EDGES = new RegExp(KEY_EDGE.source, 'g');
/**
 * A line of key text: letters, digits, + and /, also inside quotes, after
 * "> " or a list mark, or between HTML tags. A short one (the last line of
 * a key) has a digit, + / or =, so a plain word is not taken for one.
 * @param {string} line
 */
const isKeyText = (line) => {
  const t = line.replace(/^[\s>]*(?:[-*+][ \t]+)?(?:<[^>]*>)*['"`]?/, '').replace(/(?:<[^>]*>)*(?:\\n)?['"`]?[ \t]*[+,;\\]?\s*$/, '');
  return /^=?[A-Za-z0-9+/]+={0,2}$/.test(t) && (t.length >= 16 || /[0-9+/=]/.test(t));
};
const KEY_HEADER = /^\s*(?:Proc-Type|DEK-Info|Version|Comment|Hash|Charset|Encryption|Public-Lines|Private-Lines|Private-MAC|Private-Hash|Key-Derivation|Argon2-[A-Za-z-]+):/i;
/**
 * The private keys in a file, each from its first line to its last (line
 * numbers from 1). A key missing its first or last line runs over the
 * lines of key text next to the line that is there.
 * @param {string[]} lines @returns {[number, number][]}
 */
function keyBlocks(lines) {
  /** A first or last line (a PuTTY key's private part is inside one). @param {string} l */
  const isEdge = (l) => { const m = KEY_EDGE.exec(l); return !!m && !m[3]; };
  /** @type {[number, number][]} */
  const blocks = [];
  /** From line i, the last line of key text in direction step. @param {number} i @param {number} step */
  const extend = (i, step) => {
    let end = i;
    for (let k = i + step; k >= 0 && k < lines.length && !isEdge(lines[k]); k += step) {
      if (isKeyText(lines[k]) || KEY_HEADER.test(lines[k])) end = k;
      // A blank line comes only after the first line or the headers of a key.
      else if (lines[k].trim() || !(KEY_HEADER.test(lines[k - 1] ?? '') || isEdge(lines[k - 1] ?? ''))) break;
    }
    return end;
  };
  let open = -1;
  lines.forEach((line, i) => {
    // (Both on one line in a string such as "-----BEGIN ...\n...".)
    for (const m of line.matchAll(KEY_EDGES)) {
      // A PuTTY key's private part, after its first line.
      if (m[3] && open >= 0) continue;
      if (m[1] !== 'END') {
        if (open >= 0) blocks.push([open, extend(open, 1)]);
        open = i;
      } else if (open >= 0) {
        blocks.push([open, i]);
        open = -1;
      } else blocks.push([extend(i, -1), i]);
    }
  });
  if (open >= 0) blocks.push([open, extend(open, 1)]);
  return blocks.map(([a, b]) => [a + 1, b + 1]);
}
/** Keys and tokens on one line. @type {[RegExp, string][]} */
const SECRETS = [
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'a GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\bsk-(?:live|proj|ant)?[A-Za-z0-9_-]{24,}/, 'an API secret key'],
];
// Phone numbers: (810) 555-1234, 810-555-1234, 810.555.1234, 810 555 1234,
// 810–555–1234, 810-5551234, +1 810 555 1234, +18105551234, and
// "Cell: 8105551234". (Not with slashes: "375/768/1024" is a list of screen
// widths far more often than a phone number.)
const SEP = '[\\s.\\-\\u2010-\\u2015]';
const PHONES = [
  new RegExp(`(?<![\\w./-])(?:\\+?1${SEP})?(?:\\(\\d{3}\\)\\s?|\\d{3}${SEP})\\d{3}${SEP}\\d{4}(?![\\w/])`),
  new RegExp(`(?<![\\w./-])[2-9]\\d{2}${SEP}[2-9]\\d{6}(?!\\w)`),
  /\+1\d{10}(?!\d)/,
  /\b(?:phone|tel|cell|mobile|fax|call|text)\b[^\n\d]{0,12}\d{10}(?!\d)/i,
];
/** A phone number written as ten digits, such as {"contact": 8105551234}. */
const PHONE_DIGITS = /^\+?1?[2-9]\d{2}[2-9]\d{6}$/;
const PHONE_KEY = /phone|tel|cell|mobile|fax|contact|number/i;
// Made-up numbers that test the guard itself.
const PHONE_EXEMPT = new Set(['tools/build-site.mjs', 'tools/test-guard.mjs']);
// For something found on a line or two: the file itself may belong in the
// project, unless the whole of it is private.
const KEEP = 'keep the file, unless all of it is private, such as a copy of the Handler Manual or a list of accounts';
const HISTORY = "Anything pushed is public at once, and deleting it in a later commit leaves it in the history: treat it as seen, change the affected passwords, revoke any key or token, and see docs/HOSTING.md (in a pull request: start a new branch from main)";

/** @param {string} line @returns {string|null} the phone number found */
function phoneIn(line) {
  // Read escapes as the characters they stand for (\n as two spaces, so
  // positions stay the same), and leave out drawing coordinates in pictures.
  const plain = line
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[nrt]/g, '  ').replace(/\\\//g, '/')
    .replace(/\b(?:d|points|viewBox|transform)="[^"]*"/g, (m) => ' '.repeat(m.length));
  for (const re of PHONES) { const m = plain.match(re); if (m) return m[0]; }
  return null;
}

// The Handler Manual and backups are also recognized by what is inside,
// whatever the file is called. The backup marker comes from the app itself.
const APP_ID = /export const APP_ID = '([^']+)'/.exec(read('src/data/backup.js'))?.[1];
checks++;
if (!APP_ID) fail('src/data/backup.js: APP_ID not found; the backup check needs it');
const SIGN_IN_KEYS = ['pinHash', 'pinSalt', 'passwordHash', 'passwordSalt', 'recoveryHash', 'recoverySalt'];
// A real scrambled password, PIN, or salt: 32 or more hexadecimal digits (the
// app stores 64 for a password or PIN and 32 for a salt) using more than 8
// different digits. Made-up test values (all zeros, "deadbeef" repeated) use
// fewer; a random 32-digit value uses 8 or fewer about once in 200,000.
const HEX = /(?<![0-9A-Za-z])[0-9a-fA-F]{32,}(?![0-9A-Za-z])/g;
const realHash = (/** @type {string} */ v) => new Set(v.toLowerCase()).size > 8;
// In code and documents: a sign-in field with a real value next to it, in
// quotes or not, quoted key or not. Code that only names the fields, and
// tests with short or repeated made-up values, pass.
const SIGN_IN_VALUE = new RegExp(`\\b(?:${SIGN_IN_KEYS.join('|')})['"]?\\s*[:=]\\s*['"\`]?([0-9a-fA-F]{32,})(?![0-9A-Za-z])`, 'g');
/** @param {string} text @returns {number} the line of the first real value, or 0 */
const signInValue = (text) => {
  const m = [...text.matchAll(SIGN_IN_VALUE)].find((v) => realHash(v[1]));
  return m ? text.slice(0, m.index).split('\n').length : 0;
};
/** In notes and spreadsheets: a sign-in field named anywhere, and a real value anywhere. @param {string} text */
const signInTable = (text) => SIGN_IN_KEYS.some((k) => text.includes(k)) && [...text.matchAll(HEX)].some((m) => realHash(m[0]));
/**
 * In documents (Markdown, web pages): a value of the app's length (32 or 64
 * digits, not a 40-digit commit id) on a line that names a sign-in field or
 * in the 30 lines after it, as in a table of accounts.
 * @param {string} text @returns {number} the line of the value, or 0
 */
const signInNear = (text) => {
  const lines = text.split(/\r?\n/);
  const value = (/** @type {string} */ l) => [...l.matchAll(HEX)].some((m) => (m[0].length === 32 || m[0].length === 64) && realHash(m[0]));
  for (let i = 0; i < lines.length; i++) {
    if (!SIGN_IN_KEYS.some((k) => lines[i].includes(k))) continue;
    for (let j = i; j < Math.min(lines.length, i + 31); j++) if (value(lines[j])) return j + 1;
  }
  return 0;
};
// In code and documents: the Handler Manual pasted in as an object, recognized
// by its format name and several sections of real length.
// (Also as YAML, whose values need no quotes.)
const MANUAL_IN_CODE = /\bformat['"]?\s*:\s*['"`]?sdc-manual-pack/;
const LONG_BODY = /\bbody['"]?\s*:\s*(['"`])(?:(?!\1)[^\\]|\\[\s\S]){200,}?\1/g;
// YAML keys: "body:" at the start of a line (or of a list item), or in a
// "{...}" mapping; a manual section has an id or a title beside it.
const BODY_KEY = /^[ \t]*(?:-[ \t]+)?['"]?body['"]?[ \t]*:/;
const BODY_BLOCK = /^[ \t]*(?:-[ \t]+)?['"]?body['"]?[ \t]*:[ \t]*[|>][-+0-9]*[ \t]*(?:#.*)?$/;
const BODY_FLOW = /[{,][ \t]*['"]?body['"]?[ \t]*:/g;
const FLOW_SECTION = /[{,][ \t]*['"]?(?:id|title)['"]?[ \t]*:/;
const KEY_AT = /^([ \t]*(?:-[ \t]+)?['"]?)([A-Za-z_]+)['"]?[ \t]*:/;
/**
 * How many sections of real length the text has: quoted text, and YAML text
 * that goes on over the lines indented deeper than its key ("body: |" or
 * "body: >" in any file; in YAML and Markdown files also plain text, and
 * "{id: a, body: text}", when an id or title is beside it, so prose and
 * other YAML are not counted).
 * @param {string} text @param {string} type
 */
const longBodies = (text, type) => {
  const quoted = (text.match(LONG_BODY) || []).length;
  const yaml = ['yml', 'yaml', 'md'].includes(type);
  let plain = 0;
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const block = BODY_BLOCK.test(line);
    const first = BODY_KEY.exec(line);
    const flow = yaml && FLOW_SECTION.test(line) ? [...line.matchAll(BODY_FLOW)] : [];
    if (!block && !(yaml && first) && !flow.length) return;
    const indent = /^[ \t-]*/.exec(line)[0].length;
    let j = i + 1;
    let below = 0;
    for (; j < lines.length && (!lines[j].trim() || /^[ \t]*/.exec(lines[j])[0].length > indent); j++) below += lines[j].trim().length;
    // An id or title key in the same mapping, above the body or after its text.
    const col = first ? /** @type {RegExpExecArray} */ (KEY_AT.exec(line))[1].length : -1;
    const beside = (/** @type {string|undefined} */ l) => { const m = KEY_AT.exec(l || ''); return !!m && m[1].length === col && /^(?:id|title)$/.test(m[2]); };
    const section = block || [lines[i - 1], lines[i - 2], lines[i - 3], lines[j], lines[j + 1], lines[j + 2]].some(beside);
    const keys = [...(first && section ? [first] : []), ...flow];
    for (const k of keys) if (line.slice(/** @type {number} */ (k.index) + k[0].length).trim().length + below >= 200) plain++;
  });
  return Math.max(quoted, plain);
};
/** The text with one level of escaped quotes undone, for JSON kept inside a string. @param {string} text */
const unescaped = (text) => text.replace(/\\(["'`\\])/g, '$1');

/**
 * Why a JSON value must stay private, or null, and any phone number in it.
 * @param {any} data @returns {{why: string|null, phone: string|null}}
 */
function privateJson(data) {
  let phone = /** @type {string|null} */ (null);
  let signIn = false;
  /** @param {any} v @param {string} key @param {number} depth */
  const visit = (v, key, depth) => {
    if (depth > 60 || v === null || v === undefined) return;
    if (typeof v === 'number' || typeof v === 'string') {
      const s = String(v).trim();
      if (!phone && PHONE_KEY.test(key) && PHONE_DIGITS.test(s.replace(/[\s.()-]/g, ''))) phone = s;
      if (!phone && typeof v === 'string') for (const line of v.split(/\r?\n/)) { const p = phoneIn(line); if (p) { phone = p; break; } }
      return;
    }
    if (typeof v !== 'object') return;
    for (const [k, child] of Object.entries(v)) {
      if (SIGN_IN_KEYS.includes(k)) signIn = true;
      visit(child, Array.isArray(v) ? key : k, depth + 1);
    }
  };
  visit(data, '', 0);
  if (data && typeof data === 'object') {
    if (data.format === 'sdc-manual-pack') return { why: `${MANUAL_WHY}, whatever its name`, phone };
    if ((APP_ID && data.app === APP_ID) || (data.stores && typeof data.stores === 'object' && 'schemaVersion' in data)) return { why: `${BACKUP_WHY}, whatever its name`, phone };
  }
  return { why: signIn ? SIGN_IN_WHY : null, phone };
}

/**
 * Checks what is inside a text file. JSON is read as data (also when it sits
 * in a script as "export default {...}"); a data file that is not valid JSON
 * is searched for the manual's and backups' markers instead, and code and
 * documents for real sign-in data or a pasted-in manual.
 * @param {string} rel @param {string} text
 * @param {(why: string, part?: boolean) => void} refuse part: what was found
 *   is a line in the file (a phone number, a key), not the whole file.
 * @param {{partial?: boolean, routed?: boolean, old?: boolean}} [o] partial:
 *   only the start of a very large file was read. routed: the file is in the
 *   commits being checked, so everything found goes through refuse, which
 *   says so. old: an earlier version of a file, from a commit (no line
 *   numbers, and broken JSON there does not matter).
 */
function checkContent(rel, text, refuse, { partial = false, routed = false, old = false } = {}) {
  const type = typeOf(rel);
  // What is found is given out at the end: once any of it means the whole
  // file goes, all of it is advice about the whole file.
  /** @type {[string, boolean][]} */
  const out = [];
  const outer = refuse;
  refuse = (why, part = false) => { out.push([why, part]); };
  /** A line number in the file, if this is a current file. @param {string} what @param {number} line */
  const at = (what, line) => (line && !old ? `${what}, line ${line}` : what);
  /**
   * Reports a phone number or key found, on its line if there is one.
   * @param {string} what @param {number} [line] @param {boolean} [part] false: the whole file goes
   */
  const found = (what, line = 0, part = true) => {
    if (routed || !part) refuse(at(what, line), part);
    else fail(`${rel}${line ? `:${line}` : ''}: ${what}; personal details and keys stay out of the public site and the repository`);
  };
  const plain = unescaped(text);
  const body = text.replace(/^\s*(?:export\s+default|module\.exports\s*=)\s*/, '').replace(/;\s*$/, '');
  let data;
  let parsed = false;
  if (/^\s*[{[]/.test(body)) { try { data = JSON.parse(body); parsed = true; } catch { /* not JSON */ } }
  checks++;
  if (parsed) {
    const { why, phone } = privateJson(data);
    if (why) refuse(why);
    if (phone && !PHONE_EXEMPT.has(rel)) found(`looks like a phone number (${phone})`);
  } else if (['json', 'webmanifest', 'txt', 'csv', 'tsv', ''].includes(type) || !CODE_TYPES.includes(type)) {
    if (plain.includes('sdc-manual-pack')) refuse(`${MANUAL_WHY}, whatever its name`);
    else if (APP_ID && plain.includes(`"${APP_ID}"`) && plain.includes('"stores"')) refuse(`${BACKUP_WHY}, whatever its name`);
    else if (SIGN_IN_KEYS.some((k) => plain.includes(`"${k}"`)) || signInTable(plain)) refuse(SIGN_IN_WHY);
    if ((type === 'json' || type === 'webmanifest') && !partial && !old) fail(`${rel}: is not valid JSON; save it as plain UTF-8 JSON`);
  } else if (MANUAL_IN_CODE.test(plain) && longBodies(plain, type) >= 3) {
    refuse(`${MANUAL_WHY}, whatever its name`);
  } else {
    // In code and documents the values are usually a few lines in a file
    // that belongs in the project.
    const line = signInValue(plain) || (['md', 'html'].includes(type) ? signInNear(plain) : 0);
    if (line) refuse(at(SIGN_IN_WHY, line), true);
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    checks++;
    for (const [re, what] of SECRETS) if (re.test(line)) found(`looks like ${what}`, i + 1);
    const phone = PHONE_EXEMPT.has(rel) ? null : phoneIn(line);
    if (phone) found(`looks like a phone number (${phone})`, i + 1);
  });
  const keys = keyBlocks(lines);
  if (keys.length) {
    // Each key, all of its lines. Pasted into code or a document, the key
    // comes out of the file; any other file holding one (a key file) goes
    // as a whole.
    const spans = keys.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`));
    const where = spans.length > 1 ? `${spans.slice(0, -1).join(', ')} and ${spans[spans.length - 1]}` : spans[0];
    const what = keys.length > 1 ? 'private keys' : 'a private key';
    found(old ? `looks like ${what}` : `looks like ${what}, line${/^\d+$/.test(where) ? '' : 's'} ${where}`, 0, CODE_TYPES.includes(type));
  }
  const whole = out.some(([, part]) => !part);
  for (const [why, part] of out) outer(why, part && !whole);
}

/** Magic numbers of the picture and font types, so text cannot hide behind a picture's name. */
const MAGIC = {
  png: [[0x89, 0x50, 0x4e, 0x47]], jpg: [[0xff, 0xd8, 0xff]], jpeg: [[0xff, 0xd8, 0xff]],
  gif: [[0x47, 0x49, 0x46, 0x38]], webp: [[0x52, 0x49, 0x46, 0x46]], ico: [[0x00, 0x00, 0x01, 0x00]],
  woff: [[0x77, 0x4f, 0x46, 0x46]], woff2: [[0x77, 0x4f, 0x46, 0x32]],
};
/** True for PDF, zip-based office files, and gzip, whatever the name. @param {string} rel @param {Buffer} h the file's first bytes */
const isOpaque = (rel, h) => {
  return OPAQUE_TYPES.includes(typeOf(rel))
    || (h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46) // %PDF
    || (h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04) // zip, docx, xlsx
    || (h[0] === 0x1f && h[1] === 0x8b); // gzip
};

for (const rel of files) {
  const type = typeOf(rel);
  const refuse = (/** @type {string} */ why) => fail(`${rel}: must not be published (${why})`);
  checks++;
  if (!TEXT_TYPES.includes(type) && !BINARY_TYPES.includes(type)) {
    fail(`${rel}: this type of file (${type ? `.${type}` : 'no file type'}) is not published; only web pages, scripts, styles, JSON, pictures, and fonts are`);
    continue;
  }
  for (const [re, why, dataOnly] of BLOCKED_NAMES) {
    checks++;
    if (re.test(rel) && !(dataOnly && CODE_TYPES.includes(type))) refuse(why);
  }
  if (BINARY_TYPES.includes(type)) {
    checks++;
    const head = readFileSync(join(root, rel)).subarray(0, 4);
    if (!(/** @type {Record<string, number[][]>} */ (MAGIC))[type].some((m) => m.every((b, i) => head[i] === b))) {
      fail(`${rel}: is not really a .${type} file; only real pictures and fonts are published under those names`);
    }
    continue;
  }
  const { text, binary } = decode(readFileSync(join(root, rel)));
  if (binary) { fail(`${rel}: is not text, so it cannot be checked`); continue; }
  checkContent(rel, text, refuse);
}

// The repository is public on GitHub's free plan, so the Handler Manual,
// backups, keys, and phone numbers must stay out of all of it: every committed
// file, every commit about to be pushed or published (a file deleted in a
// later commit is still in the earlier one), and files in the project folder
// that "git add" would pick up.
const IN_REPO = "must not be in the repository, which anyone can read on GitHub's free plan";
const TO_ADD = "must not be added to the repository, which anyone can read on GitHub's free plan";
const OPAQUE_WHY = 'a document or archive cannot be checked for private details here; if it is safe, list it in REVIEWED_FILES in tools/build-site.mjs';
// GitHub takes files up to 100 MB. Bigger files on this computer are checked
// from their start, where a backup or the manual says what it is.
const BIG = 128 * 1024 * 1024;
const START = 4 * 1024 * 1024;
const CI = !!(process.env.CI || process.env.GITHUB_ACTIONS);

/** Runs git in the repository and returns what it printed. @param {string[]} a @param {string} [input] */
const gitRun = (a, input) => execFileSync('git', a, { cwd: root, input, maxBuffer: 2 ** 29, stdio: ['pipe', 'pipe', 'ignore'] });

/**
 * The contents of git objects (files as committed), with each object's type.
 * Objects bigger than BIG are left out of blobs.
 * @param {string[]} ids
 */
function readObjects(ids) {
  /** @type {Map<string, {type: string, size: number}>} */
  const info = new Map();
  /** @type {Map<string, Buffer>} */
  const blobs = new Map();
  if (!ids.length) return { info, blobs };
  for (const line of gitRun(['cat-file', '--batch-check'], `${ids.join('\n')}\n`).toString('utf8').split('\n')) {
    const [id, type, size] = line.split(' ');
    if (id && size !== undefined) info.set(id, { type, size: Number(size) });
  }
  /** @type {string[]} */
  let group = [];
  let total = 0;
  const flush = () => {
    if (!group.length) return;
    const buf = gitRun(['cat-file', '--batch'], `${group.join('\n')}\n`);
    let at = 0;
    while (at < buf.length) {
      const nl = buf.indexOf(10, at);
      if (nl < 0) break;
      const [id, , size] = buf.subarray(at, nl).toString('utf8').split(' ');
      at = nl + 1;
      if (size === undefined) continue; // "<id> missing"
      blobs.set(id, buf.subarray(at, at + Number(size)));
      at += Number(size) + 1;
    }
    group = [];
    total = 0;
  };
  for (const id of new Set(ids)) {
    const i = info.get(id);
    if (!i || i.type !== 'blob' || i.size > BIG) continue;
    if (total + i.size > 2 ** 28) flush();
    group.push(id);
    total += i.size;
  }
  flush();
  return { info, blobs };
}

/** A file in the project folder: all of it, or the start of a very large one. @param {string} rel */
function readStart(rel) {
  const full = join(root, rel);
  if (statSync(full).size <= BIG) return { bytes: readFileSync(full), partial: false };
  const fd = openSync(full, 'r');
  try {
    const b = Buffer.alloc(START);
    return { bytes: b.subarray(0, readSync(fd, b, 0, START, 0)), partial: true };
  } finally {
    closeSync(fd);
  }
}

/**
 * Checks a file of the repository (not of the site) by its name and, when
 * bytes are given, by what is inside.
 * @param {string} rel @param {Buffer|undefined} bytes @param {(why: string, part?: boolean) => void} refuse
 * @param {{partial?: boolean, routed?: boolean, old?: boolean}} [o] as for checkContent
 */
function checkRepoFile(rel, bytes, refuse, o = {}) {
  const type = typeOf(rel);
  let named = false;
  for (const [re, why, dataOnly] of BLOCKED_NAMES) {
    checks++;
    if (re.test(rel) && !(dataOnly && CODE_TYPES.includes(type))) { refuse(why); named = true; }
  }
  if (!bytes) return;
  checks++;
  if (isOpaque(rel, bytes)) { refuse(OPAQUE_WHY); return; }
  const { text, binary } = decode(bytes);
  // A file refused by its name: what is inside is advice about the whole file.
  if (!binary) checkContent(rel, text, named ? (why) => refuse(why) : refuse, o);
}

/** @type {{mode: string, id: string, rel: string}[]} */
let tracked = [];
/** @type {string[]} */
let untracked = [];
/** Website files that .gitignore hides. @type {string[]} */
let hidden = [];
let gitWorks = true;
try {
  tracked = gitRun(['ls-files', '-z', '--stage']).toString('utf8').split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, id] = line.slice(0, tab).split(' ');
    return { mode, id, rel: line.slice(tab + 1) };
  });
  untracked = gitRun(['ls-files', '-z', '--others', '--exclude-standard']).toString('utf8').split('\0').filter(Boolean);
  // A website file that .gitignore hides is never committed, so the site
  // GitHub publishes would lack it while this check, reading the folder,
  // passes.
  const site = new Set(files);
  hidden = gitRun(['ls-files', '-z', '--others', '--ignored', '--exclude-standard']).toString('utf8').split('\0').filter((rel) => site.has(rel));
} catch (e) {
  gitWorks = false;
  const err = /** @type {any} */ (e);
  const reason = err.code === 'ENOENT' ? 'the git command line is not installed; GitHub Desktop keeps its own copy, which other programs cannot use'
    : err.status ? 'git did not run: on a Mac the Command Line Tools may be missing, or git does not trust this folder'
      : String(err.code || err.message).split('\n')[0];
  const why = `git could not list the repository files (${reason}), so files outside the published folders and the commits not pushed yet were NOT checked`;
  // In a repository this is the only check before a push, so it must not
  // pass quietly. (A copy downloaded as a ZIP file has no .git folder.)
  if (CI || existsSync(join(root, '.git'))) fail(`${why}. Install Git from https://git-scm.com (on a Mac: run xcode-select --install), then check again`);
  else console.warn(`WARNING: ${why}.`);
}

/**
 * Which commits to check besides the current files. On GitHub, GUARD_SINCE
 * names the commit before the ones this run publishes or tests (see
 * .github/workflows/pages.yml). On a computer: the commits not pushed yet.
 * @returns {{args: string[], refuse: (rel: string) => (why: string, part?: boolean) => void}|null}
 */
function historyToCheck() {
  const since = (process.env.GUARD_SINCE || '').trim();
  // part: a line in the file (keep the file); otherwise the whole file.
  const pushed = (/** @type {string} */ rel) => (/** @type {string} */ why, part = false) => fail(`${rel}: is in the commits being checked, so in the repository's history, which anyone can read on GitHub's free plan (${why}). ${part ? `Take that out of the file (${KEEP}: then remove the file)` : 'Remove the file if it is still there'}. ${HISTORY}`);
  if (since) {
    if (!/^[0-9a-f]{7,64}$/i.test(since)) { fail(`GUARD_SINCE must be a commit id, not "${since}"`); return null; }
    // All zeros: a new branch. A commit that is gone: history was rewritten.
    // Either way, check every commit.
    if (/^0+$/.test(since)) return { args: ['HEAD'], refuse: pushed };
    try { gitRun(['cat-file', '-e', `${since}^{commit}`]); } catch { return { args: ['HEAD'], refuse: pushed }; }
    return { args: [`${since}..HEAD`], refuse: pushed };
  }
  if (CI) return null;
  const local = (/** @type {string} */ rel) => (/** @type {string} */ why, part = false) => fail(`${rel}: is in a commit not pushed yet (${why}). ${part ? 'Removing it in a later commit' : 'Deleting the file in a later commit'} is not enough, because the earlier commit would be pushed too: undo the commits back to the one that added it, then ${part ? `take that out of the file (${KEEP}: then move the file out of the project folder)` : 'move the file out of the project folder'} and commit again (see docs/HOSTING.md)`);
  try { gitRun(['rev-parse', '--verify', '-q', 'HEAD']); } catch { return null; } // no commits yet
  try { gitRun(['rev-parse', '--verify', '-q', '@{upstream}']); } catch { return { args: ['HEAD', '--not', '--remotes'], refuse: local }; }
  return { args: ['@{upstream}..HEAD'], refuse: local };
}

const history = gitWorks ? historyToCheck() : null;
/** Every file version in the commits being checked, once each. @type {{id: string, rel: string}[]} */
const listed = [];
if (history) {
  try {
    const seen = new Set();
    for (const line of gitRun(['rev-list', '--objects', ...history.args]).toString('utf8').split('\n')) {
      const space = line.indexOf(' ');
      if (space < 0) continue; // a commit
      const id = line.slice(0, space);
      const rel = line.slice(space + 1);
      if (seen.has(id) || REVIEWED_FILES.includes(rel)) continue;
      seen.add(id);
      listed.push({ id, rel });
    }
  } catch {
    fail(`git could not list the commits to check (${history.args.join(' ')})`);
  }
}
const inCommits = new Set(listed.map((t) => t.id));
const trackedIds = new Set(tracked.map((t) => t.id));

const publishedSet = new Set(files);
// Committed files, as they will be committed (the staged copy) and as they
// are on disk now. 160000 is another repository linked in (a submodule), and
// 120000 a link to another file: neither carries content of its own.
const committed = tracked.filter((t) => t.mode !== '160000' && t.mode !== '120000' && !REVIEWED_FILES.includes(t.rel));
const staged = gitWorks ? readObjects(committed.map((t) => t.id)).blobs : new Map();
// On a computer, a file added but not committed yet is not public.
/** The files in the latest commit. @type {Set<string>|null} */
let headIds = null;
if (gitWorks && !CI) {
  headIds = new Set();
  try {
    for (const entry of gitRun(['ls-tree', '-r', '-z', 'HEAD']).toString('utf8').split('\0')) {
      const m = /^\d+ blob ([0-9a-f]+)\t/.exec(entry);
      if (m) headIds.add(m[1]);
    }
  } catch { /* no commits yet */ }
}
/** Advice for a version of a file not committed yet. @param {string} rel */
const notCommitted = (rel) => (/** @type {string} */ why, part = false) => fail(`${rel}: has a change that must not be committed (${why}). ${part ? `Take that out of the file before you commit (${KEEP})` : 'Do not commit it: if you need what you added, copy it to a file outside the project folder, then in GitHub Desktop right-click the file and choose Discard changes'}`);
/** The same text whatever the line endings (Git for Windows may change them on disk). @param {Buffer} b */
const lf = (b) => b.toString('latin1').replace(/\r\n/g, '\n');
for (const { id, rel } of committed) {
  const inRepo = (/** @type {string} */ why, part = false) => fail(`${rel}: ${IN_REPO} (${why}). ${part ? `Take that out of the file (${KEEP}: then remove the file). ` : ''}${HISTORY}`);
  // A file in the commits being checked gets the advice for them (on a
  // computer: undo the commit, as it is not pushed yet).
  const fresh = !!history && inCommits.has(id);
  const unsaved = !!headIds && !headIds.has(id) && !fresh;
  const refuse = unsaved ? notCommitted(rel) : history && fresh ? history.refuse(rel) : inRepo;
  const inIndex = staged.get(id);
  /** @type {{bytes: Buffer, partial: boolean}|undefined} */
  let disk;
  try { if (lstatSync(join(root, rel)).isFile()) disk = readStart(rel); } catch { /* deleted, or a name this computer cannot spell */ }
  const same = !!(disk && inIndex && !disk.partial && (disk.bytes.equals(inIndex) || lf(disk.bytes) === lf(inIndex)));
  if (publishedSet.has(rel)) {
    // The site check above read the file on disk; check the staged copy too
    // when it differs, or is in the commits being checked.
    if (!same || fresh) checkRepoFile(rel, inIndex, refuse, { routed: fresh });
    continue;
  }
  const before = failures.length;
  checkRepoFile(rel, inIndex, refuse, { routed: fresh });
  // A change on disk not committed yet (once the committed copy is fine).
  if (disk && !same && failures.length === before) checkRepoFile(rel, disk.bytes, notCommitted(rel), { partial: disk.partial });
}

// Files in the project folder that are not in git yet.
for (const rel of untracked) {
  // A folder listed with a / is another repository inside this one; "git
  // add" would add only a link to it, not its files.
  if (rel.endsWith('/') || publishedSet.has(rel) || REVIEWED_FILES.includes(rel)) continue;
  let isFile = false;
  try { isFile = lstatSync(join(root, rel)).isFile(); } catch { /* gone already */ }
  if (!isFile) continue;
  const { bytes, partial } = readStart(rel);
  checkRepoFile(rel, bytes, (why, part = false) => fail(`${rel}: ${TO_ADD} (${why}). ${part ? `Take that out of the file (${KEEP}: then move the file out of the project folder)` : 'Move it out of the project folder'}`), { partial });
}

// Website files .gitignore hides never reach GitHub, while this check, which
// reads the folder, would pass.
if (hidden.length) {
  /** The .gitignore rule that hides each file. @type {Map<string, string>} */
  const rules = new Map();
  try {
    const v = gitRun(['check-ignore', '-z', '-v', '--no-index', '--stdin'], `${hidden.join('\0')}\0`).toString('utf8').split('\0');
    for (let i = 0; i + 3 < v.length; i += 4) rules.set(v[i + 3], `"${v[i + 2]}", line ${v[i + 1]} of ${v[i]}`);
  } catch { /* the advice below is general then */ }
  for (const rel of hidden) {
    checks++;
    const rule = rules.get(rel);
    fail(`${rel}: is a website file, but .gitignore hides it${rule ? ` (rule ${rule})` : ''}, so it is never committed and the website on GitHub would not have it. If it is private (the Handler Manual or a copy of it, a backup or export, a list of people), move it out of the project folder; if it is part of the app, rename the file or its folder so that ${rule ? 'rule no longer matches' : '.gitignore no longer hides it'}. Do not change .gitignore, which hides some names for privacy`);
  }
}

// The commits being checked: what they added that is no longer a current
// file. (Current files in them are checked above, with the same advice.)
const { info: oldInfo, blobs: oldBlobs } = readObjects(listed.filter((t) => !trackedIds.has(t.id)).map((t) => t.id));
for (const { id, rel } of listed) {
  if (!history || trackedIds.has(id) || oldInfo.get(id)?.type !== 'blob') continue;
  checkRepoFile(rel, oldBlobs.get(id), history.refuse(rel), { routed: true, old: true });
}

// --- 2. Every file the app needs is there and works offline ----------------
const importRe = /(?:import|export)\s[^;]*?from\s+['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url/g;
const published = new Set(files);
for (const rel of files.filter((f) => f.endsWith('.js'))) {
  for (const m of read(rel).matchAll(importRe)) {
    const spec = m[1] || m[2] || m[3];
    const target = posix(relative(root, resolve(root, dirname(rel), spec)));
    checks++;
    if (!published.has(target)) fail(`${rel}: imports ${spec}, which is not in the published files`);
  }
}

for (const j of ['manifest.webmanifest', ...files.filter((f) => /\.json$/i.test(f))]) {
  checks++;
  try { JSON.parse(read(j)); } catch (e) { fail(`${j}: invalid JSON (${/** @type {Error} */ (e).message})`); }
}

let manifest = /** @type {any} */ ({});
try { manifest = JSON.parse(read('manifest.webmanifest')); } catch { /* reported above */ }
const manifestFiles = [
  ...(manifest.icons || []).map((/** @type {any} */ i) => i.src),
  ...(manifest.screenshots || []).map((/** @type {any} */ s) => s.src),
  ...(manifest.shortcuts || []).flatMap((/** @type {any} */ s) => (s.icons || []).map((/** @type {any} */ i) => i.src)),
];
for (const src of manifestFiles) {
  checks++;
  if (!published.has(src)) fail(`manifest.webmanifest: ${src} is not in the published files`);
}
for (const key of ['name', 'short_name', 'start_url', 'scope', 'display']) {
  checks++;
  if (!manifest[key]) fail(`manifest.webmanifest: "${key}" is missing`);
}
checks++;
if (manifest.start_url && /^(\/|https?:)/.test(manifest.start_url)) fail('manifest.webmanifest: start_url must be relative (./) so the app works at any web address');
checks++;
const sizes = new Set((manifest.icons || []).filter((/** @type {any} */ i) => /png/.test(i.type || '')).map((/** @type {any} */ i) => i.sizes));
if (!sizes.has('192x192') || !sizes.has('512x512')) fail('manifest.webmanifest: needs 192x192 and 512x512 PNG icons to install');

const html = read('index.html');
for (const m of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
  checks++;
  if (!published.has(posix(m[1].replace(/^\.\//, '')))) fail(`index.html: ${m[1]} is not in the published files`);
}
checks++;
if (/(?:src|href)="\//.test(html)) fail('index.html: links must be relative (no leading /) so the app works at any web address');
checks++;
if (!/http-equiv="Content-Security-Policy"/.test(html)) fail('index.html: the Content-Security-Policy line is missing');

const sw = read('sw.js');
const shell = [...(sw.match(/const SHELL = \[([\s\S]*?)\];/)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
checks++;
if (!shell.length) fail('sw.js: SHELL list not found');
for (const entry of shell) {
  checks++;
  if (entry !== './' && !published.has(entry)) fail(`sw.js: SHELL lists ${entry}, which is not in the published files`);
}
for (const rel of files.filter((f) => f.startsWith('src/'))) {
  checks++;
  if (!shell.includes(rel)) fail(`sw.js: ${rel} is missing from SHELL, so it would not work offline`);
}
const BUILD_LINE = "const BUILD = 'dev';";
checks++;
if (sw.split(BUILD_LINE).length !== 2) fail(`sw.js: needs exactly one line ${BUILD_LINE} for the update notice`);
const FILES_LINE = 'const FILES = {};';
checks++;
if (sw.split(FILES_LINE).length !== 2) fail(`sw.js: needs exactly one line ${FILES_LINE} for whole-version updates`);
const BUILD_META = '<meta name="blue-star-build" content="dev">';
checks++;
if (html.split(BUILD_META).length !== 2) fail(`index.html: needs exactly one ${BUILD_META} for the update notice`);

// --- 3. Build ---------------------------------------------------------------
if (failures.length) {
  const problems = [...new Set(failures)];
  console.error(`Site check FAILED: ${problems.length} problem(s) in ${checks} checks:`);
  for (const f of problems) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`Site check passed: ${checks} checks on ${files.length} files.`);

if (outArg) {
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(build)) { console.error('--build must be letters, digits, dot, dash, or underscore'); process.exit(1); }
  const out = isAbsolute(outArg) ? outArg : resolve(process.cwd(), outArg);
  if (out === root || root.startsWith(out + sep)) { console.error('--out must be a new folder, not the repository'); process.exit(1); }
  if (existsSync(out) && readdirSync(out).length) {
    if (!existsSync(join(out, MARKER))) { console.error(`${out} is not empty and was not made by this script; choose another --out folder`); process.exit(1); }
    rmSync(out, { recursive: true, force: true });
  }
  for (const rel of files) {
    const dest = join(out, ...rel.split('/'));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(root, rel), dest);
  }
  // The same version goes into the page and its offline copy, so an open app
  // can tell whether the copy that just took over is newer than itself.
  writeFileSync(join(out, 'index.html'), html.replace(BUILD_META, `<meta name="blue-star-build" content="${build}">`));
  // And the fingerprint of every file the offline copy saves, so a device
  // only ever saves whole versions: a file from another version (say, a
  // publish that lands while this one downloads) stops the download, and the
  // browser tries again at its next check.
  const fingerprints = Object.fromEntries(shell.map((entry) => [entry,
    `sha256-${createHash('sha256').update(readFileSync(join(out, entry === './' ? 'index.html' : entry))).digest('base64')}`]));
  writeFileSync(join(out, 'sw.js'), sw.replace(BUILD_LINE, `const BUILD = '${build}';`).replace(FILES_LINE, `const FILES = ${JSON.stringify(fingerprints)};`));
  writeFileSync(join(out, '.nojekyll'), '');
  writeFileSync(join(out, MARKER), `Built by tools/build-site.mjs, version ${build}. Safe to delete.\n`);
  console.log(`Built ${files.length} files into ${out} (version ${build}).`);
}
