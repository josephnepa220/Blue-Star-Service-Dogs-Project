#!/usr/bin/env node
// Makes the two pictures that Chrome, Edge, and Android show in their
// "Install Blue Star" window (assets/screenshot-wide.jpg and
// assets/screenshot-narrow.jpg). Uses the demo teacher and the sample dog in a
// separate test database, so no real information can appear in them.
// Run it again after a visible design change:
//
//   npm install --no-save playwright@1.63.0
//   npx playwright install chromium
//   node tools/make-screenshots.mjs
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = resolve(root, `.${p}`);
  try {
    if (!file.startsWith(root + sep) || !statSync(file).isFile()) throw new Error();
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/index.html?db=screenshots-${Date.now()}&demo=1`;

const browser = await chromium.launch();
/** @param {{width:number,height:number,scale:number,hash:string,file:string}} o */
async function shot({ width, height, scale, hash, file }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: 'light' });
  const page = await context.newPage();
  await page.goto(`${base}#/login?as=teacher`);
  await page.getByLabel('Sign-in name').fill('joe blue');
  await page.getByLabel('PIN or password').fill('124356');
  await page.getByRole('button', { name: /sign in/i }).click();
  const sample = page.getByRole('button', { name: 'Try it with a sample dog' });
  if (await sample.waitFor({ timeout: 5000 }).then(() => true, () => false)) await sample.click();
  await page.waitForFunction(() => document.querySelector('main')?.dataset.path === '/');
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(800);
  // Leave out the sign-in messages.
  await page.evaluate(() => { for (const id of ['toasts', 'toast-alerts']) document.getElementById(id)?.replaceChildren(); });
  await page.screenshot({ path: join(root, 'assets', file), type: 'jpeg', quality: 82 });
  await context.close();
  console.log(`Saved assets/${file}`);
}
try {
  await shot({ width: 1280, height: 800, scale: 1, hash: '#/', file: 'screenshot-wide.jpg' });
  await shot({ width: 375, height: 667, scale: 2, hash: '#/calendar', file: 'screenshot-narrow.jpg' });
} finally {
  await browser.close();
  server.close();
}
