import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keccak256 } from 'ethers';
import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { cidOf } from '../market/cid.js';
import { decodeRecording } from '../sim/recording.js';
import { RUN_TICKS } from '../sim/simulation.js';
import { replay } from '../verifier/verify.js';
import { createStorage } from '../verifier/storage.js';
import { describe, saveCsv, saveJson, wilson } from './common.js';

const RUNS = Number(process.env.RUNS ?? 60);
const ipfs = process.env.IPFS ?? 'ipfs';
const work = mkdtempSync(join(tmpdir(), 'ipfs-'));

function command(repo, ...args) {
  const { status, stdout, stderr } = spawnSync(ipfs, args, { env: { ...process.env, IPFS_PATH: join(work, repo) }, encoding: 'utf8' });
  if (status !== 0) throw new Error(stderr || `Brak programu ${ipfs}`);
  return stdout.trim();
}

async function node(repo, port) {
  command(repo, 'init', '--profile=test');
  command(repo, 'config', 'Addresses.API', `/ip4/127.0.0.1/tcp/${port}`);
  command(repo, 'config', '--json', 'Addresses.Gateway', '[]');
  const child = spawn(ipfs, ['daemon'], { env: { ...process.env, IPFS_PATH: join(work, repo) } });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => String(d).includes('Daemon is ready') && resolve());
    child.once('exit', () => reject(new Error('Węzeł IPFS nie wystartował')));
  });
  child.removeAllListeners('exit');
  return { api: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

const first = await node('a', 5101);
const second = await node('b', 5102);
const peer = JSON.parse(command('a', 'id')).Addresses.find((a) => a.startsWith('/ip4/127.0.0.1/tcp'));
command('b', 'swarm', 'connect', peer);

const server = createStorage({ folder: join(work, 'serwer'), api: first.api });
const reader = createStorage({ folder: join(work, 'gracz'), api: second.api, wait: 15000 });
const rows = [];
for (let i = 0; i < RUNS; i++) {
  const seed = 910000 + i;
  const run = playRun(PROFILES.nasladowca, seed, 911000 + i);
  const { cid, pinned } = await server.put(run.log);
  const start = performance.now();
  const bytes = await reader.get(cid);
  const fetchMs = performance.now() - start;
  const intact = Boolean(bytes) && keccak256(bytes) === keccak256(run.log);
  const again = intact ? replay(seed, decodeRecording(bytes, RUN_TICKS)) : null;
  const broken = Uint8Array.from(run.log);
  broken[(i * 7919) % broken.length] ^= 1;
  writeFileSync(join(work, 'serwer', cid), broken);
  const lone = createStorage({ folder: join(work, 'serwer') });
  rows.push({
    run: i, seed, bytes: run.log.length, cid, sameCid: Number(pinned), fetched: Number(intact), fetchMs,
    sameScore: Number(again?.score === run.claim.score && again?.digest === run.claim.digest), tamperedRejected: Number(cidOf(broken) !== cid && await lone.get(cid) === null)
  });
}
first.stop();
await new Promise((resolve) => setTimeout(resolve, 1500));
let survived = 0;
for (const r of rows) {
  const bytes = await reader.get(r.cid);
  survived += Number(Boolean(bytes) && cidOf(bytes) === r.cid);
}
second.stop();
saveCsv('storage.csv', rows);
const share = (key) => {
  const passed = rows.filter((r) => r[key]).length;
  return { passed, tries: RUNS, interval: wilson(passed, RUNS) };
};
const summary = {
  node: command('a', 'version'), sameCid: share('sameCid'), fetched: share('fetched'), sameScore: share('sameScore'), tamperedRejected: share('tamperedRejected'),
  afterFirstNodeStopped: { passed: survived, tries: RUNS, interval: wilson(survived, RUNS) }, bytes: describe(rows.map((r) => r.bytes)), fetchMs: describe(rows.map((r) => r.fetchMs))
};
saveJson('storage.json', summary);
console.log(JSON.stringify(summary, null, 1));
process.exit(0);
