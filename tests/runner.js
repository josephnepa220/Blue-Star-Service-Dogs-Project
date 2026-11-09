// Minimal in-browser test runner. No dependencies.
// Results are shown on the page and exposed as window.__TEST_RESULTS__.

const tests = [];
let suite = '';

export function describe(name, fn) {
  const prev = suite;
  suite = prev ? `${prev} › ${name}` : name;
  fn();
  suite = prev;
}

export function test(name, fn) {
  tests.push({ name: suite ? `${suite} › ${name}` : name, fn });
}

const fmt = (v) => {
  try { return JSON.stringify(v); } catch { return String(v); }
};

export const assert = {
  ok(v, msg) {
    if (!v) throw new Error(msg || `Expected a truthy value, got ${fmt(v)}`);
  },
  equal(actual, expected, msg) {
    if (actual !== expected) throw new Error(`${msg ? `${msg}: ` : ''}expected ${fmt(expected)}, got ${fmt(actual)}`);
  },
  deepEqual(actual, expected, msg) {
    if (fmt(actual) !== fmt(expected)) throw new Error(`${msg ? `${msg}: ` : ''}expected ${fmt(expected)}, got ${fmt(actual)}`);
  },
  match(text, re, msg) {
    if (!re.test(String(text))) throw new Error(`${msg ? `${msg}: ` : ''}expected ${fmt(text)} to match ${re}`);
  },
  throws(fn, re, msg) {
    try { fn(); } catch (e) {
      if (re && !re.test(e.message)) throw new Error(`Threw "${e.message}", expected ${re}`);
      return e;
    }
    throw new Error(msg || 'Expected an error to be thrown');
  },
  async rejects(fn, re, msg) {
    try { await fn(); } catch (e) {
      if (re && !re.test(e.message)) throw new Error(`Rejected with "${e.message}", expected ${re}`);
      return e;
    }
    throw new Error(msg || 'Expected the promise to reject');
  },
};

/** Runs every registered test and renders results into `out`. */
export async function run(out, { title = 'Tests', timeoutMs = 20000 } = {}) {
  const results = { title, passed: 0, failed: 0, total: tests.length, failures: [], done: false, ms: 0 };
  window.__TEST_RESULTS__ = results;
  const list = document.createElement('ol');
  list.className = 'results';
  const summary = document.createElement('p');
  summary.className = 'summary';
  summary.textContent = `Running ${tests.length} tests…`;
  out.append(summary, list);
  const started = performance.now();

  for (const t of tests) {
    const li = document.createElement('li');
    const t0 = performance.now();
    try {
      await Promise.race([
        t.fn(),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out after ${timeoutMs} ms`)), timeoutMs)),
      ]);
      results.passed++;
      li.className = 'pass';
      li.textContent = `PASS  ${t.name}  (${Math.round(performance.now() - t0)} ms)`;
    } catch (err) {
      results.failed++;
      results.failures.push({ name: t.name, error: err && err.message ? err.message : String(err) });
      li.className = 'fail';
      li.textContent = `FAIL  ${t.name}\n      ${err && err.stack ? err.stack : err}`;
      console.error(t.name, err);
    }
    list.appendChild(li);
  }

  results.ms = Math.round(performance.now() - started);
  results.done = true;
  summary.textContent = `${results.passed} passed, ${results.failed} failed, ${results.total} total (${results.ms} ms)`;
  summary.className = `summary ${results.failed ? 'has-failures' : 'all-passed'}`;
  document.title = `${results.failed ? 'FAIL' : 'PASS'} ${title}`;
  return results;
}
