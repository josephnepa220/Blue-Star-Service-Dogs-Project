// Install the app: which help each browser gets.
import { describe, test, assert } from './runner.js';
import { installMode, installSteps } from '../src/ui/install.js';
import { isEmbedded, appAddress, openApp } from '../src/ui/embedded.js';

const UA = {
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 15; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Safari/537.36',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
};

describe('install the app', () => {
  test('an installed app needs no help, wherever it runs', () => {
    assert.equal(installMode({ ua: UA.iphone, standalone: true, secure: true }), 'installed');
    assert.equal(installMode({ ua: UA.macChrome, standalone: true, secure: false, canPrompt: true }), 'installed');
  });

  test('just after installing from this tab, the tab points to the new icon', () => {
    assert.equal(installMode({ ua: UA.macChrome, secure: true, installedHere: true }), 'just-installed');
    assert.equal(installMode({ ua: UA.macChrome, secure: true, installedHere: true, canPrompt: true }), 'just-installed');
    assert.equal(installMode({ ua: UA.macChrome, secure: true, installedHere: true, standalone: true }), 'installed');
  });

  test('a plain http address (the Wi-Fi test link) cannot be installed', () => {
    assert.equal(installMode({ ua: UA.iphone, secure: false }), 'insecure');
    assert.equal(installMode({ ua: UA.macChrome, secure: false, canPrompt: true }), 'insecure');
  });

  test("Chrome, Edge, and Android use the browser's own install window when it is ready", () => {
    assert.equal(installMode({ ua: UA.macChrome, secure: true, canPrompt: true }), 'prompt');
    assert.equal(installMode({ ua: UA.android, secure: true, canPrompt: true }), 'prompt');
  });

  test('iPhone and iPad get the Share steps, including an iPad that says it is a Mac', () => {
    assert.equal(installMode({ ua: UA.iphone, secure: true }), 'ios');
    assert.equal(installMode({ ua: UA.iphoneChrome, secure: true }), 'ios');
    assert.equal(installMode({ ua: UA.ipad, maxTouchPoints: 5, secure: true }), 'ios');
  });

  test('a Mac without a touch screen uses Safari\'s Add to Dock', () => {
    assert.equal(installMode({ ua: UA.macSafari, maxTouchPoints: 0, secure: true }), 'mac-safari');
    assert.equal(installMode({ ua: UA.macChrome, maxTouchPoints: 0, secure: true }), 'other');
  });

  test('Android without the install window yet, and other browsers, get menu steps', () => {
    assert.equal(installMode({ ua: UA.android, secure: true }), 'android');
    assert.equal(installMode({ ua: UA.windowsFirefox, secure: true }), 'other');
    assert.equal(installMode({ secure: true }), 'other');
  });

  test('each kind of help names the menu items people will see', () => {
    const text = (/** @type {any} */ mode) => installSteps(mode).textContent || '';
    assert.match(text('ios'), /Share.*Add to Home Screen.*Open as Web App/);
    assert.match(text('android'), /Install app.*Add to Home screen/);
    assert.match(text('mac-safari'), /File.*Add to Dock/);
    assert.match(text('other'), /Install Blue Star.*Chrome, Edge, or Safari/);
    assert.equal(installSteps('ios').querySelectorAll('ol > li').length, 4);
  });
});

describe("inside another site's page (say, Blue Star's Wix website)", () => {
  const page = (origin) => ({ location: { origin } });
  test('a page in its own window, or shown by Blue Star\'s own pages, starts as usual', () => {
    const w = /** @type {any} */ (page('https://blue-star.example'));
    w.self = w; w.top = w;
    assert.equal(isEmbedded(w), false, 'own window');
    const inner = /** @type {any} */ (page('https://blue-star.example'));
    inner.self = inner; inner.top = page('https://blue-star.example');
    assert.equal(isEmbedded(inner), false, 'the screen-size preview and the tests');
  });
  test("another site's page gets the Open Blue Star card, also when it may not be looked at", () => {
    const inner = /** @type {any} */ (page('https://blue-star.example'));
    inner.self = inner; inner.top = page('https://www.wix-site.example');
    assert.equal(isEmbedded(inner), true, 'different site');
    const locked = /** @type {any} */ (page('https://blue-star.example'));
    locked.self = locked;
    locked.top = { get location() { throw new Error('SecurityError'); } };
    assert.equal(isEmbedded(locked), true, 'a page that may not be looked at');
    const sandboxed = /** @type {any} */ ({ self: {}, get top() { throw new Error('SecurityError'); } });
    assert.equal(isEmbedded(sandboxed), true, 'no access to the top at all');
  });
  test('the button opens the address people install from, without test or screen parts', () => {
    assert.equal(appAddress('https://org.github.io/app/?embedded=1#/calendar'), 'https://org.github.io/app/');
    assert.equal(appAddress('https://org.github.io/app/index.html'), 'https://org.github.io/app/index.html');
  });
  test('it opens a new tab, else the whole window, else says it could not', () => {
    const tab = /** @type {any} */ ({ opener: 'box' });
    const calls = [];
    assert.equal(openApp('https://a.example/', { open: (u, t) => { calls.push([u, t]); return tab; } }), 'tab');
    assert.deepEqual(calls, [['https://a.example/', '_blank']]);
    assert.equal(tab.opener, null, 'the new tab cannot reach back into the box');
    const top = { location: { href: 'https://wix.example/' } };
    assert.equal(openApp('https://a.example/', { open: () => null, top }), 'window', 'pop-ups blocked: the whole window');
    assert.equal(top.location.href, 'https://a.example/');
    const lockedTop = { location: { set href(v) { throw new Error('SecurityError'); } } };
    assert.equal(openApp('https://a.example/', { open: () => { throw new Error('blocked'); }, top: lockedTop }), 'blocked');
  });
});
