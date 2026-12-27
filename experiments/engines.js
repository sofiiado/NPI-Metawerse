import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { getQuickJS } from 'quickjs-emscripten';
import { chromium } from 'playwright';
import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { toBase64 } from '../sim/recording.js';
import { serve, spread, saveCsv, saveJson, wilson } from './common.js';

const names = Object.keys(PROFILES);
const CHROMIUM_RUNS = Number(process.env.RUNS ?? 60);
const QUICKJS_RUNS = Number(process.env.QUICKJS_RUNS ?? 9);
const SHELLS = [{ engine: 'SpiderMonkey', command: 'js115' }, { engine: 'JavaScriptCore', command: 'jsc' }];
const TICKS = { chromium: 10800, quickjs: 3600 };

const bundle = async () => {
  const out = await build({
    stdin: {
      contents: `import { createSimulation } from './sim/simulation.js'; import { decodeRecording } from './sim/recording.js';
        globalThis.digestOf = (seed, bytes) => { const r = decodeRecording(bytes, 10800); const s = createSimulation(seed);
          for (let i = 0; i < r.ticks; i++) s.step(r.turn[i], r.tilt[i], r.keys[i]); return s.digest() + ':' + s.state.score; };`,
      resolveDir: new URL('..', import.meta.url).pathname
    },
    bundle: true, write: false, format: 'iife', target: 'es2020'
  });
  return out.outputFiles[0].text;
};

const record = (index, ticks) => playRun(PROFILES[names[index % names.length]], 300000 + index, 310000 + index, ticks);

const inWorker = await serve(async ({ index, shell }) => {
  if (shell) {
    const run = record(index, TICKS.chromium);
    const file = join(mkdtempSync(join(tmpdir(), 'silnik-')), 'przebieg.js');
    writeFileSync(file, `${await bundle()}\nprint(digestOf(${run.seed}, Uint8Array.from([${run.log.join(',')}])));`);
    const start = performance.now();
    const other = execFileSync(shell.command, [file], { encoding: 'utf8' }).trim();
    return { engine: shell.engine, index, seed: run.seed, ticks: TICKS.chromium, node: `${run.claim.digest}:${run.claim.score}`, other, ms: (performance.now() - start).toFixed(0) };
  }
  const run = record(index, TICKS.quickjs);
  const vm = (await getQuickJS()).newContext();
  vm.unwrapResult(vm.evalCode(await bundle())).dispose();
  const start = performance.now();
  const handle = vm.unwrapResult(vm.evalCode(`digestOf(${run.seed}, Uint8Array.from([${run.log.join(',')}]))`));
  const other = vm.getString(handle);
  handle.dispose();
  return { engine: 'QuickJS', index, seed: run.seed, ticks: TICKS.quickjs, node: `${run.claim.digest}:${run.claim.score}`, other, ms: (performance.now() - start).toFixed(0) };
});

if (!inWorker) {
  const rows = await spread(import.meta.url, Array.from({ length: QUICKJS_RUNS }, (_, index) => ({ index })), 3);
  const present = SHELLS.filter(({ command }) => {
    try {
      execFileSync('which', [command]);
      return true;
    } catch {
      return false;
    }
  });
  rows.push(...await spread(import.meta.url, present.flatMap((shell) => Array.from({ length: CHROMIUM_RUNS }, (_, index) => ({ index, shell }))), 3));
  const { version } = JSON.parse(readFileSync(new URL('../node_modules/quickjs-emscripten/package.json', import.meta.url), 'utf8'));
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage();
  await page.evaluate(await bundle());
  for (let index = 0; index < CHROMIUM_RUNS; index++) {
    const run = record(index, TICKS.chromium);
    const [other, ms] = await page.evaluate(([seed, log]) => {
      const start = performance.now();
      return [globalThis.digestOf(seed, Uint8Array.from(atob(log), (c) => c.charCodeAt(0))), performance.now() - start];
    }, [run.seed, toBase64(run.log)]);
    rows.push({ engine: 'Chromium', index, seed: run.seed, ticks: TICKS.chromium, node: `${run.claim.digest}:${run.claim.score}`, other, ms: ms.toFixed(0) });
  }
  const chromiumVersion = browser.version();
  await browser.close();
  for (const r of rows) r.match = Number(r.node === r.other);
  saveCsv('engines.csv', rows);
  const summary = ['Chromium', ...present.map((s) => s.engine), 'QuickJS'].map((engine) => {
    const own = rows.filter((r) => r.engine === engine);
    const matches = own.filter((r) => r.match).length;
    return { engine, runs: own.length, matches, interval: wilson(matches, own.length) };
  });
  saveJson('engines.json', { chromium: chromiumVersion, quickjsPackage: version, summary });
  console.table(summary);
}
