'use strict';

/**
 * NovaCare Studio — automated API test suite for POST /api/chat.
 * Run with: npm test
 *
 * Starts its own server (TEST_PORT, default 3997), sends >= 10 requests,
 * prints one PASS/FAIL line per case plus a summary, and exits non-zero
 * if any case fails. Zero test dependencies — uses built-in fetch.
 */

const { spawn } = require('child_process');
const path = require('path');

const PORT = Number(process.env.TEST_PORT) || 3997;
const BASE = 'http://127.0.0.1:' + PORT;
const ROOT = path.join(__dirname, '..');

let passed = 0;
let failed = 0;
const failedNames = [];

function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion failed');
}

async function chat(body, opts) {
  opts = opts || {};
  const init = {
    method: 'POST',
    headers: opts.headers || { 'Content-Type': 'application/json' },
    body: opts.raw !== undefined ? opts.raw : JSON.stringify(body),
  };
  const res = await fetch(BASE + '/api/chat', init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    json = null;
  }
  return { status: res.status, json: json, text: text };
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('PASS  | ' + name);
  } catch (err) {
    failed += 1;
    failedNames.push(name);
    console.log('FAIL  | ' + name + '  ->  ' + err.message);
  }
}

function startServer() {
  return new Promise(function (resolve, reject) {
    const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { PORT: String(PORT) }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    child.stdout.on('data', function (d) { log += d; });
    child.stderr.on('data', function (d) { log += d; });
    let settled = false;
    child.on('exit', function (code) {
      if (!settled && code !== null && code !== 0) {
        settled = true;
        reject(new Error('server exited early (code ' + code + ')\n' + log));
      }
    });
    let tries = 0;
    const timer = setInterval(function () {
      tries += 1;
      fetch(BASE + '/api/health')
        .then(function (res) {
          if (!settled && res.ok) {
            settled = true;
            clearInterval(timer);
            resolve(child);
          }
        })
        .catch(function () { /* server not up yet */ });
      if (!settled && tries >= 50) {
        settled = true;
        clearInterval(timer);
        child.kill();
        reject(new Error('server did not become healthy within 10s\n' + log));
      }
    }, 200);
  });
}

async function main() {
  console.log('NovaCare Studio - API tests against ' + BASE + '/api/chat');
  console.log('');

  let server;
  try {
    server = await startServer();
  } catch (err) {
    console.log('FATAL | ' + err.message);
    process.exit(1);
  }

  try {
    // --- valid FAQ matches ---
    await test('valid FAQ match - opening hours', async function () {
      const r = await chat({ message: 'What are your opening hours on weekdays?' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && r.json.source === 'faq', 'expected source=faq, got ' + (r.json && r.json.source));
      assert(r.json.matched_intent === 'hours_weekday', 'expected hours_weekday, got ' + r.json.matched_intent);
      assert(typeof r.json.reply === 'string' && r.json.reply.length > 0, 'reply missing/empty');
      assert(r.json.escalated === false, 'should not escalate');
    });

    await test('valid FAQ match - pricing', async function () {
      const r = await chat({ message: 'How much does a facial cost?' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && r.json.source === 'faq', 'expected source=faq, got ' + (r.json && r.json.source));
      assert(r.json.matched_intent === 'pricing_overview', 'expected pricing_overview, got ' + r.json.matched_intent);
      assert(r.json.reply.indexOf('$89') !== -1, 'reply should mention $89');
    });

    await test('normalization - mixed case and punctuation', async function () {
      const r = await chat({ message: 'REFUNDS!! When??' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && r.json.matched_intent === 'refund_policy', 'expected refund_policy, got ' + (r.json && r.json.matched_intent));
    });

    await test('smalltalk - greeting', async function () {
      const r = await chat({ message: 'hi' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && r.json.matched_intent === 'greeting', 'expected greeting, got ' + (r.json && r.json.matched_intent));
    });

    // --- Bangla-language cases ---
    await test('Bangla FAQ match - opening hours asked in Bangla', async function () {
      const r = await chat({ message: '\u0986\u09aa\u09a8\u09be\u09b0 \u0996\u09cb\u09b2\u09be\u09b0 \u09b8\u09ae\u09df \u0995\u09bf?' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && typeof r.json.reply === 'string', 'reply must be a string');
      assert(r.json.source === 'faq', 'expected source=faq for Bangla hours question, got ' + (r.json && r.json.source));
      assert(r.json.matched_intent === 'hours_weekday', 'expected hours_weekday, got ' + (r.json && r.json.matched_intent));
      assert(r.json.escalated === false, 'Bangla FAQ question should not escalate');
    });

    await test('Bangla unknown query - graceful escalation, never 500', async function () {
      const r = await chat({ message: '\u0986\u09ae\u09be\u09b0 \u09ac\u09bf\u09a1\u09bc\u09be\u09b2\u099f\u09bf \u09b9\u09be\u09b0\u09bf\u09df\u09c7 \u0997\u09c7\u099b\u09c7' });
      assert(r.status === 200, 'expected 200 (graceful), got ' + r.status);
      assert(r.json && typeof r.json.reply === 'string' && r.json.reply.length > 0, 'reply must be a non-empty string');
      assert(r.json.escalated === true, 'unknown Bangla query should escalate');
      assert(Array.isArray(r.json.suggestions) && r.json.suggestions.length >= 3, 'escalation must carry suggestions');
    });

    // --- unknown queries (rule-based fallback, no AI key) ---
    await test('unknown query escalates with human-handoff reply', async function () {
      const r = await chat({ message: 'Why is the moon made of green cheese?' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && r.json.source === 'fallback', 'expected source=fallback, got ' + (r.json && r.json.source));
      assert(r.json.escalated === true, 'expected escalated=true');
      assert(Array.isArray(r.json.suggestions) && r.json.suggestions.length >= 3, 'expected >=3 suggestions');
      assert(/specialist/i.test(r.json.reply), 'reply should mention a human specialist');
    });

    await test('gibberish query escalates', async function () {
      const r = await chat({ message: 'qwertyuiop zxcvbnm 12345' });
      assert(r.status === 200, 'expected 200, got ' + r.status);
      assert(r.json && r.json.escalated === true, 'gibberish should escalate');
    });

    // --- input validation ---
    await test('empty input -> 400 with JSON error', async function () {
      const r = await chat({ message: '' });
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && typeof r.json.error === 'string', 'expected {error: string}');
    });

    await test('whitespace-only input -> 400', async function () {
      const r = await chat({ message: '    ' });
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && typeof r.json.error === 'string', 'expected {error: string}');
    });

    await test('missing message field -> 400', async function () {
      const r = await chat({});
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && typeof r.json.error === 'string', 'expected {error: string}');
    });

    await test('non-string message -> 400', async function () {
      const r = await chat({ message: 123 });
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && typeof r.json.error === 'string', 'expected {error: string}');
    });

    await test('overly long input (501 chars) -> 400 with max', async function () {
      const r = await chat({ message: 'x'.repeat(501) });
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && r.json.max === 500, 'expected max=500, got ' + (r.json && r.json.max));
    });

    await test('500-char boundary accepted', async function () {
      const r = await chat({ message: 'hello ' + 'a'.repeat(494) });
      assert(r.status === 200, 'expected 200 at exact boundary, got ' + r.status);
    });

    await test('malformed JSON body -> 400, no stack trace', async function () {
      const r = await chat(null, { raw: 'not json{' });
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && typeof r.json.error === 'string', 'expected {error: string}');
      assert(r.text.indexOf(' at ') === -1, 'stack trace leaked');
    });

    await test('wrong content-type -> 400', async function () {
      const r = await chat(null, { headers: { 'Content-Type': 'text/plain' }, raw: 'hello' });
      assert(r.status === 400, 'expected 400, got ' + r.status);
      assert(r.json && typeof r.json.error === 'string', 'expected {error: string}');
    });
  } finally {
    server.kill();
  }

  console.log('');
  console.log('----------------------------------------');
  console.log('Result: ' + passed + ' passed, ' + failed + ' failed (' + (passed + failed) + ' total)');
  if (failed > 0) {
    console.log('Failed cases: ' + failedNames.join('; '));
    process.exit(1);
  }
  console.log('ALL_TESTS_PASSED');
}

main().catch(function (err) {
  console.log('FATAL | ' + (err && err.stack ? err.stack : String(err)));
  process.exit(1);
});

