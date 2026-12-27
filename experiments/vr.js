import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { WebSocket } from 'ws';
import { startChain, testWallet } from '../scripts/chain.js';
import { deployMarket, deployMine } from '../scripts/deployment.js';
import { startServer } from '../verifier/server.js';
import { saveJson } from './common.js';

const TRIES = Number(process.env.TRIES ?? 10);
const emulator = readFileSync(new URL('../node_modules/iwer/build/iwer.min.js', import.meta.url), 'utf8');
const chain = await startChain(8651);
const owner = testWallet(0, chain.provider);
const mined = await deployMine(owner, testWallet(1, chain.provider).address);
const deployment = { ...mined, ...await deployMarket(owner, mined.mine) };
const server = await startServer({ rpc: chain.rpc, deployment, verifierKey: testWallet(1, chain.provider).privateKey, relayerKey: testWallet(2, chain.provider).privateKey, port: 0, records: mkdtempSync(join(tmpdir(), 'vr-')) });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.setDefaultTimeout(90000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route(/fonts\./, (r) => r.abort());
await page.addInitScript(emulator);
await page.addInitScript(() => {
  localStorage.setItem('glebia-grafika', 'low');
  window.gogle = new window.IWER.XRDevice(window.IWER.metaQuest3);
  window.gogle.stereoEnabled = true;
  window.gogle.installRuntime({ forceInstall: true });
});
let waves = 0;
const guest = new WebSocket(`ws://127.0.0.1:${server.port}/api/hall/live`);
guest.on('message', (data) => { if (JSON.parse(data).type === 'wave') waves += 1; });

await page.goto(`http://localhost:${server.port}/?test`);
await page.click('#visit');
await page.waitForSelector('#hall-hud:not([hidden])');
await page.keyboard.press('KeyP');
await page.click('#hall-vr');
await page.waitForFunction(() => window.glebia.stage.immersed);
const frames = (n) => page.evaluate((n) => new Promise((done) => {
  const start = window.glebia.stage.renderer.info.render.frame;
  const look = () => (window.glebia.stage.renderer.info.render.frame - start >= n ? done() : setTimeout(look, 20));
  look();
}), n);
await frames(3);

const read = () => page.evaluate(() => {
  const { stage, sim } = window.glebia;
  const { eye, forward } = stage.sight();
  return { x: sim.player.x, y: sim.player.y, z: sim.player.z, eye: { ...eye }, forward: { ...forward }, heading: stage.heading, views: stage.renderer.xr.getCamera().cameras.length };
});
const stick = (hand, x, y) => page.evaluate(([hand, x, y]) => window.gogle.controllers[hand].updateAxes('thumbstick', x, y), [hand, x, y]);
const angle = (v) => Math.atan2(-v.x, -v.z);
const turnOf = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

const walks = [];
const first = await read();
const results = { 'obraz dla dwojga oczu': [first.views === 2], 'wysokość oczu z gogli': [Math.abs(first.eye.y - first.y - 1.6) < 0.35], 'obrót o 30 stopni': [], 'chodzenie w kierunku patrzenia': [], 'powitanie spustem': [] };
for (let i = 0; i < TRIES; i++) {
  await page.evaluate(() => Object.assign(window.glebia.sim.player, window.glebia.sim.world.spawn, { vx: 0, vy: 0, vz: 0, yaw: window.glebia.sim.player.yaw }));
  await frames(4);
  const before = await read();
  await stick('right', 1, 0);
  await frames(3);
  await stick('right', 0, 0);
  await frames(3);
  const turned = await read();
  results['obrót o 30 stopni'].push(Math.abs(turnOf(angle(before.forward), angle(turned.forward)) + Math.PI / 6) < 0.02);

  await stick('left', 0, -1);
  await frames(4);
  await stick('left', 0, 0);
  await frames(2);
  const moved = await read();
  const step = { x: moved.x - turned.x, z: moved.z - turned.z };
  const length = Math.hypot(step.x, step.z);
  walks.push({ attempt: i, metres: length, degreesOff: (turnOf(angle(turned.forward), angle(step)) * 180) / Math.PI, x: turned.x, y: turned.y, z: turned.z });
  results['chodzenie w kierunku patrzenia'].push(length > 0.05 && Math.abs(turnOf(angle(turned.forward), angle(step))) < 0.1);

  const seen = waves;
  await page.waitForTimeout(1100);
  await page.evaluate(() => window.gogle.controllers.right.updateButtonValue('trigger', 1));
  await frames(3);
  await page.evaluate(() => window.gogle.controllers.right.updateButtonValue('trigger', 0));
  await frames(3);
  results['powitanie spustem'].push(waves === seen + 1);
}
await page.evaluate(() => window.glebia.headset.end());
await page.waitForSelector('#hall-menu:not([hidden])');
await page.evaluate(() => document.getElementById('hall-back').click());
const after = await page.evaluate(() => ({ immersed: window.glebia.stage.immersed, rig: window.glebia.stage.rig.position.length() }));
results['powrót do ekranu'] = [!after.immersed && after.rig === 0];

const checks = Object.entries(results).map(([check, list]) => ({ check, tries: list.length, passed: list.filter(Boolean).length }));
saveJson('vr.json', { headset: 'Meta Quest 3, emulator IWER', checks, walks, errors });
console.table(checks);
console.table(walks);
if (errors.length) console.log(errors);
guest.close();
await browser.close();
await server.close();
chain.stop();
process.exit(0);
