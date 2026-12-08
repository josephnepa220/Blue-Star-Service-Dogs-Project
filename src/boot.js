// Start-up safety net. It runs before the app and is kept small and plain, so
// it still works when a version of the app cannot start (say, a publish that
// an older iPad cannot run, before it is fixed or reverted).
//
// While the page still says "Loading…", or says "The app could not start",
// the app is not running. If a newer saved version takes over then, open it
// at once: a version that cannot start is replaced as soon as its fix
// arrives. If the app has still not started after a while, offer a Reload
// button that first asks the web host for a newer version (without waiting
// long for a slow one), and on a first visit start saving the app on the
// device, so a fix can be opened from there.
(function () {
  'use strict';
  var WAIT_MS = 15000;
  // How long Reload waits for the web host before reloading anyway.
  var ASK_MS = 4000;
  /** @param {string} selector @returns {Element|null} */
  function inMain(selector) {
    var main = document.getElementById('main');
    return main && main.querySelector(selector);
  }
  // A box on another site with sandbox="allow-scripts" (no allow-same-origin)
  // refuses even to look at offline support.
  var sw = null;
  try { sw = navigator.serviceWorker; } catch (e) { /* not allowed here */ }
  // As in src/main.js: browsers allow offline support on https and on this
  // computer, and the tests (?db=...) run without it.
  var secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) >= 0;
  var testing = /[?&]db(?:[=&]|$)/.test(location.search);
  if (sw && sw.controller) {
    sw.addEventListener('controllerchange', function () {
      if (inMain('.boot, .fatal')) location.reload();
    });
  }
  setTimeout(function () {
    var line = inMain('.boot');
    if (!line) return;
    // A first visit has nothing saved yet: Reload would get the browser's own
    // copy of the scripts again (kept for ten minutes), not a fix.
    if (sw && secure && !testing && !sw.controller) {
      try { sw.register('sw.js').catch(function () {}); } catch (e) { /* not allowed here */ }
    }
    line.textContent = 'Blue Star is taking longer than usual to open. ';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary';
    button.setAttribute('data-action', 'reload-start');
    button.textContent = 'Reload';
    button.addEventListener('click', function () {
      var done = false;
      var reload = function () {
        if (!done) { done = true; location.reload(); }
      };
      setTimeout(reload, ASK_MS);
      try {
        sw.getRegistration().then(function (r) { return r && r.update(); }).then(reload, reload);
      } catch (e) {
        reload();
      }
    });
    line.appendChild(button);
  }, WAIT_MS);
}());
