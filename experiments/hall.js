import http from 'node:http';
import { Contract, Wallet, hexlify, parseEther, randomBytes } from 'ethers';
import { WebSocket } from 'ws';
import { encodePlant, SINK, SLOTS } from '../hall/offer.js';
import { entryText } from '../hall/entry.js';
import { attachPresence, createLedger } from '../verifier/hall.js';
import { createVoucher, domainOf, signVoucher } from '../verifier/voucher.js';
import { startChain, testWallet } from '../scripts/chain.js';
import { artifact, deployMine } from '../scripts/deployment.js';
import { createRandom } from '../sim/math.js';
import { describe, saveCsv, saveJson, wilson } from './common.js';

const GROUPS = [2, 8, 16, 32, 64];
const SECONDS = Number(process.env.SECONDS ?? 10);
const TRIES = Number(process.env.TRIES ?? 30);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function room() {
  const server = http.createServer();
  const presence = attachPresence(server, { world: () => ({ plants: [], burned: 0 }) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host = `127.0.0.1:${server.address().port}`;
  const join = () => new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://${host}/api/hall/live`);
    const client = { socket, bytes: 0, listen: () => {}, send: (m) => socket.send(JSON.stringify(m)) };
    socket.on('error', reject);
    socket.on('message', (data) => {
      client.bytes += data.length;
      const message = JSON.parse(data);
      if (message.type === 'hello') {
        client.hello = message;
        resolve(client);
      }
      client.listen(message);
    });
  });
  return { host, join, stop: () => { presence.close(); server.close(); } };
}

async function crowd(people) {
  const { join, stop } = await room();
  const clients = [];
  for (let i = 0; i < people; i++) clients.push(await join());
  const sent = new Map();
  const delays = [];
  clients.forEach((c) => {
    c.bytes = 0;
    c.listen = (m) => {
      if (m.type !== 'moves') return;
      const now = performance.now();
      for (const [id, , , , step] of m.moved) {
        const at = sent.get(`${id}:${step}`);
        if (id !== c.hello.id && at) delays.push(now - at);
      }
    };
  });
  const cpu = process.cpuUsage();
  const start = performance.now();
  for (let step = 1; performance.now() - start < SECONDS * 1000; step++) {
    clients.forEach((c, i) => {
      sent.set(`${c.hello.id}:${step}`, performance.now());
      c.send({ type: 'move', at: [10 + i * 0.1, 6, 10 + Math.sin(step / 10), step, 0] });
    });
    await wait(1000 / 12);
  }
  const seconds = (performance.now() - start) / 1000;
  const used = process.cpuUsage(cpu);
  const kbps = clients.reduce((a, c) => a + c.bytes, 0) / people / seconds / 1024;
  stop();
  const d = describe(delays);
  return { people, samples: d.n, meanMs: d.mean, margin95: d.margin95, medianMs: d.median, p95Ms: d.p95, maxMs: d.max, kilobytesPerSecond: kbps, cpuShare: (used.user + used.system) / 1e6 / seconds };
}

const load = [];
for (const people of GROUPS) load.push(await crowd(people));
saveCsv('hall-load.csv', load);
console.table(load);

const chain = await startChain(8634);
const signer = testWallet(1, chain.provider);
const bank = testWallet(2, chain.provider);
const deployment = await deployMine(testWallet(0, chain.provider), signer.address);
const mine = new Contract(deployment.mine, artifact('Kopalnia').abi, bank);
const token = (runner, address = deployment.token) => new Contract(address, artifact('Okruch').abi, runner);
const domain = domainOf(deployment.chainId, deployment.mine);
const random = createRandom(20261227);
const buyers = [];
for (let i = 0; i < 8; i++) {
  const buyer = new Wallet(Wallet.createRandom().privateKey, chain.provider);
  await (await bank.sendTransaction({ to: buyer.address, value: parseEther('1') })).wait();
  for (let k = 0; k < 4; k++) {
    const { timestamp } = await chain.provider.getBlock('latest');
    const voucher = createVoucher({ player: buyer.address, runId: hexlify(randomBytes(32)), log: randomBytes(32), seed: i, score: 3000, now: timestamp * 1000 });
    await (await mine.claim(voucher, await signVoucher(signer, domain, voucher))).wait();
  }
  buyers.push(buyer);
}
const ledger = await createLedger({ provider: chain.provider, token: deployment.token, start: deployment.block, file: null });
const purchases = [];
for (let i = 0; i < SLOTS; i++) {
  const plant = { slot: random.int(SLOTS), size: random.int(3), tint: random.int(6) };
  const receipt = await (await token(buyers[i % 8]).transfer(SINK, encodePlant(plant))).wait();
  purchases.push({ purchase: i, wanted: plant.slot, hash: receipt.hash, gas: Number(receipt.gasUsed) });
}
const shuffled = purchases.map((p) => [random(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
for (const p of shuffled) await ledger.register(p.hash);
for (const p of purchases) p.received = ledger.world.plants.find((w) => w.hash === p.hash)?.slot ?? '';
const rebuilt = await createLedger({ provider: chain.provider, token: deployment.token, start: deployment.block, file: null });
const scanStart = performance.now();
await rebuilt.scan();
const scanMs = performance.now() - scanStart;
const same = purchases.filter((p) => JSON.stringify(rebuilt.world.plants.find((w) => w.hash === p.hash)) === JSON.stringify(ledger.world.plants.find((w) => w.hash === p.hash))).length;
saveCsv('hall-purchases.csv', purchases);

const other = await deployMine(testWallet(0, chain.provider), signer.address);
const otherMine = new Contract(other.mine, artifact('Kopalnia').abi, bank);
const { timestamp } = await chain.provider.getBlock('latest');
for (let k = 0; k < 4; k++) {
  const voucher = createVoucher({ player: buyers[0].address, runId: hexlify(randomBytes(32)), log: randomBytes(32), seed: k, score: 3000, now: (timestamp + 100) * 1000 });
  await (await otherMine.claim(voucher, await signVoucher(signer, domainOf(other.chainId, other.mine), voucher))).wait();
}
const { host, join, stop } = await room();
const refusedPayment = async (tx) => {
  const { hash } = await (await tx).wait();
  const before = JSON.stringify(ledger.world);
  const refused = await ledger.register(hash).then(() => false, (e) => e.status === 422);
  return refused && JSON.stringify(ledger.world) === before;
};
const refusedSignature = async (sign) => {
  const client = await join();
  const answer = new Promise((resolve) => { client.listen = (m) => (m.type === 'refused' ? resolve(true) : m.type === 'peer' && m.peer.address && resolve(false)); });
  client.send(await sign(client));
  const result = await answer;
  client.socket.close();
  return result;
};
const small = encodePlant({ slot: 1, size: 0, tint: 0 });
const ATTACKS = {
  'przelew do innego adresu': () => refusedPayment(token(buyers[0]).transfer(buyers[1].address, small)),
  'token innego kontraktu': () => refusedPayment(token(buyers[0], other.token).transfer(SINK, small)),
  'za niska kwota': () => refusedPayment(token(buyers[1]).transfer(SINK, small - parseEther('49'))),
  'ponowne zgłoszenie przelewu': async (i) => {
    const before = JSON.stringify(ledger.world);
    await ledger.register(purchases[i].hash);
    return JSON.stringify(ledger.world) === before;
  },
  'cudzy adres w podpisie': () => refusedSignature(async (c) => ({ type: 'sign', address: buyers[0].address, signature: await buyers[1].signMessage(entryText(host, c.hello.nonce)) })),
  'podpis z innej wizyty': () => refusedSignature(async () => ({ type: 'sign', address: buyers[0].address, signature: await buyers[0].signMessage(entryText(host, 'dawny-kod')) }))
};
const attempts = [];
for (const [attack, run] of Object.entries(ATTACKS)) for (let i = 0; i < TRIES; i++) attempts.push({ attack, attempt: i, blocked: Number(await run(i)) });
let honest = 0;
for (let i = 0; i < TRIES; i++) {
  const client = await join();
  const buyer = buyers[i % 8];
  const done = new Promise((resolve) => { client.listen = (m) => (m.type === 'peer' && m.peer.address === buyer.address ? resolve(1) : m.type === 'refused' && resolve(0)); });
  client.send({ type: 'sign', address: buyer.address, signature: await buyer.signMessage(entryText(host, client.hello.nonce)) });
  honest += await done;
  client.socket.close();
}
stop();
chain.stop();
saveCsv('hall-attacks.csv', attempts);
const attacks = Object.keys(ATTACKS).map((attack) => {
  const own = attempts.filter((a) => a.attack === attack);
  const blocked = own.filter((a) => a.blocked).length;
  return { attack, tries: own.length, blocked, interval: wilson(blocked, own.length) };
});
const summary = {
  load, attacks, honestSignatures: { tries: TRIES, accepted: honest, interval: wilson(honest, TRIES) },
  rebuild: { purchases: purchases.length, identical: same, interval: wilson(same, purchases.length), burnedEqual: rebuilt.world.burned === ledger.world.burned, moved: purchases.filter((p) => p.wanted !== p.received).length, scanMs },
  purchaseGas: describe(purchases.map((p) => p.gas))
};
saveJson('hall.json', summary);
console.table(attacks);
console.log(JSON.stringify({ ...summary, load: undefined, attacks: undefined }, null, 1));
process.exit(0);
