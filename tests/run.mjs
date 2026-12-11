/* Test runner:  node tests/run.mjs [--quick] [--only=<suite>] [--no-build]
   Suites live in tests/suites/*.mjs and export `tests = [{ name, slow?, browser?, run(ctx) }]`.
   A test passes when run() resolves and the page logged no errors. */
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ROOT, launch, close } from './harness.mjs';

const argv = process.argv.slice(2);
const quick = argv.includes('--quick');
const onlyArgs = argv.filter(arg => arg === '--only' || arg.startsWith('--only='));
const only = onlyArgs[0]?.slice(7).trim();
if (onlyArgs.length > 1 || (onlyArgs.length && !only)) {
  console.error('Usage: node tests/run.mjs [--quick] [--only=<suite-prefix>] [--no-build]');
  process.exit(2);
}

const dir = path.join(ROOT, 'tests', 'suites');
const available = fs.readdirSync(dir).filter(file => file.endsWith('.mjs')).sort();
const files = available.filter(file => !only || file.startsWith(only));
if (files.length === 0) {
  console.error(only ? `No test suites match --only=${only}.` : 'No test suites found.');
  console.error('Available suites: ' + available.map(file => path.basename(file, '.mjs')).join(', '));
  process.exit(2);
}

const results = [];
const suites = [];
for (const file of files) {
  const { tests } = await import(pathToFileURL(path.join(dir, file)).href);
  suites.push([path.basename(file, '.mjs'), tests]);
}
const selected = suites.flatMap(([, tests]) => tests).filter(test => !quick || !test.slow);
if (selected.length === 0) {
  console.error('No tests selected. Remove --quick or choose another suite.');
  process.exit(2);
}

if (!argv.includes('--no-build')) execSync('npx vite build --mode single --logLevel warn', { cwd: ROOT, stdio: 'inherit' });
const needBrowser = selected.some(test => test.browser !== false);
if (needBrowser) await launch();

for (const [suite, tests] of suites) for (const t of tests) {
  if (quick && t.slow) { results.push({ suite, name: t.name, status: 'skip' }); continue; }
  const t0 = Date.now(); const ctx = { log: [], clients: [] };
  try {
    await Promise.race([t.run(ctx), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + (t.timeout || 180) + ' s')), (t.timeout || 180) * 1000))]);
    const errs = ctx.clients.flatMap(c => c.errors.map(e => `[${c.name}] ${e}`));
    if (errs.length) throw new Error('page errors:\n    ' + errs.slice(0, 6).join('\n    '));
    results.push({ suite, name: t.name, status: 'pass', ms: Date.now() - t0 });
  } catch (e) {
    for (const c of ctx.clients) await c.shot(`FAIL-${suite}-${t.name.replace(/\W+/g, '_')}`).catch(() => {});
    results.push({ suite, name: t.name, status: 'FAIL', ms: Date.now() - t0, err: e.message });
  } finally { for (const c of ctx.clients) await c.close().catch(() => {}); }
  const r = results.at(-1); console.log(`${r.status === 'pass' ? '✓' : r.status === 'skip' ? '·' : '✗'} ${suite} › ${t.name}${r.ms ? ` (${(r.ms / 1000).toFixed(1)} s)` : ''}${r.err ? '\n    ' + r.err : ''}`);
}
await close();
const fail = results.filter(r => r.status === 'FAIL').length, pass = results.filter(r => r.status === 'pass').length;
console.log(`\n${pass} passed, ${fail} failed, ${results.length - pass - fail} skipped`);
fs.writeFileSync(path.join(ROOT, 'test-results', 'summary.json'), JSON.stringify(results, null, 1));
process.exit(fail ? 1 : 0);
