import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AbiCoder, Wallet, id, zeroPadValue } from 'ethers';
import { WebSocket } from 'ws';
import { decodePlant, encodePlant, SINK, SIZES, SLOTS, TINTS } from '../hall/offer.js';
import { settle } from '../hall/ledger.js';
import { entryText } from '../hall/entry.js';
import { createHall } from '../hall/layout.js';
import { attachPresence, createLedger } from '../verifier/hall.js';

const owner = Wallet.createRandom().address;
const TOKEN = '0xa16E02E87b7454126E5E10d957A927A7F5B5d2be';
const hash = (n) => `0x${n.toString(16).padStart(64, '0')}`;
const transfer = (n, plant, block = n) => ({ hash: hash(n), index: 0, block, from: owner, amount: String(encodePlant(plant)) });

test('kwota przelewu zapisuje i oddaje każdy rodzaj kryształu', () => {
  for (let slot = 0; slot < SLOTS; slot++) for (let size = 0; size < SIZES.length; size++) for (let tint = 0; tint < TINTS.length; tint++) {
    assert.deepEqual(decodePlant(encodePlant({ slot, size, tint })), { slot, size, tint });
  }
  assert.equal(decodePlant(50n * 10n ** 18n), null);
  assert.equal(decodePlant(encodePlant({ slot: 1, size: 2, tint: 0 }) - 350n * 10n ** 18n), null);
  assert.throws(() => encodePlant({ slot: SLOTS, size: 0, tint: 0 }));
});

test('kolejność odczytu nie zmienia groty, a zajęte miejsce dostaje pierwszy', () => {
  const list = [transfer(1, { slot: 5, size: 0, tint: 0 }), transfer(2, { slot: 5, size: 1, tint: 1 }), transfer(3, { slot: 6, size: 2, tint: 2 })];
  const world = settle(list);
  assert.deepEqual(settle([...list].reverse()), world);
  assert.deepEqual(settle([...list, ...list]), world);
  assert.deepEqual(world.plants.map((p) => [p.slot, p.hash]), [[5, hash(1)], [6, hash(2)], [7, hash(3)]]);
  assert.equal(world.burned, 600);
});

test('grota ma komplet miejsc', () => assert.equal(createHall().slots.length, SLOTS));

const chainLog = (n, plant, address = TOKEN, to = SINK) => ({
  address, transactionHash: hash(n), index: 0, blockNumber: n,
  topics: [id('Transfer(address,address,uint256)'), zeroPadValue(owner, 32), zeroPadValue(to, 32)],
  data: AbiCoder.defaultAbiCoder().encode(['uint256'], [encodePlant(plant)])
});

test('serwer sadzi tylko za prawdziwy przelew i odtwarza grotę z łańcucha', async () => {
  const good = chainLog(3, { slot: 2, size: 1, tint: 4 });
  const receipts = {
    [hash(3)]: { status: 1, hash: hash(3), logs: [good] },
    [hash(4)]: { status: 1, hash: hash(4), logs: [chainLog(4, { slot: 3, size: 1, tint: 4 }, owner)] },
    [hash(5)]: { status: 1, hash: hash(5), logs: [chainLog(5, { slot: 3, size: 1, tint: 4 }, TOKEN, owner)] },
    [hash(6)]: { status: 0, hash: hash(6), logs: [good] }
  };
  const provider = { getTransactionReceipt: async (h) => receipts[h] ?? null, getBlockNumber: async () => 9, getLogs: async ({ fromBlock, toBlock }) => (fromBlock <= 3 && toBlock >= 3 ? [good] : []) };
  const file = join(mkdtempSync(join(tmpdir(), 'grota-')), 'grota.json');
  const ledger = await createLedger({ provider, token: TOKEN, start: 1, file });
  assert.equal((await ledger.register(hash(3))).slot, 2);
  await ledger.register(hash(3));
  assert.equal(ledger.world.plants.length, 1);
  for (const n of [4, 5, 6]) await assert.rejects(ledger.register(hash(n)), { status: 422 });
  await assert.rejects(ledger.register(hash(7)), { status: 404 });
  await assert.rejects(ledger.register('x'), { status: 400 });
  assert.deepEqual((await createLedger({ provider, token: TOKEN, start: 1, file })).world, ledger.world);
  const empty = await createLedger({ provider, token: TOKEN, start: 1, file: null });
  assert.deepEqual(await empty.scan(), ledger.world);
});

async function room() {
  const server = http.createServer();
  const presence = attachPresence(server, { world: () => ({ plants: [], burned: 0 }) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host = `127.0.0.1:${server.address().port}`;
  const join = async (options) => {
    const socket = new WebSocket(`ws://${host}/api/hall/live`, options);
    const seen = [];
    socket.on('message', (d) => seen.push(JSON.parse(d)));
    const until = async (match) => {
      for (let i = 0; i < 150; i++) {
        const found = seen.find(match);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('brak wiadomości');
    };
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    const hello = await until((m) => m.type === 'hello');
    return { socket, seen, until, hello, send: (m) => socket.send(JSON.stringify(m)) };
  };
  return { host, join, stop: () => { presence.close(); server.close(); } };
}

test('gracze widzą ruch, rozmowę i potwierdzony adres', async () => {
  const { host, join, stop } = await room();
  const a = await join();
  const b = await join();
  const wallet = Wallet.createRandom();
  a.send({ type: 'move', at: [10, 6, 10, 100, 0] });
  assert.deepEqual((await b.until((m) => m.type === 'moves')).moved[0], [a.hello.id, 10, 6, 10, 100, 0]);
  a.send({ type: 'sign', address: wallet.address, signature: await wallet.signMessage(entryText(host, a.hello.nonce)) });
  assert.equal((await b.until((m) => m.type === 'peer' && m.peer.address)).peer.address, wallet.address);
  a.send({ type: 'say', text: '  cześć\n<b>  ' });
  assert.equal((await b.until((m) => m.type === 'say')).text, 'cześć <b>');
  a.socket.close();
  await b.until((m) => m.type === 'left' && m.id === a.hello.id);
  stop();
});

test('cudzy adres, teleport i obca strona są odrzucane', async () => {
  const { host, join, stop } = await room();
  const a = await join();
  const b = await join();
  const thief = Wallet.createRandom();
  a.send({ type: 'sign', address: owner, signature: await thief.signMessage(entryText(host, a.hello.nonce)) });
  await a.until((m) => m.type === 'refused');
  b.send({ type: 'sign', address: thief.address, signature: await thief.signMessage(entryText(host, a.hello.nonce)) });
  await b.until((m) => m.type === 'refused');
  a.send({ type: 'move', at: [10, 6, 10, 0, 0] });
  await b.until((m) => m.type === 'moves');
  a.send({ type: 'move', at: [40, 6, 40, 0, 0] });
  a.send({ type: 'move', at: [10, NaN, 10, 0, 0] });
  await new Promise((r) => setTimeout(r, 250));
  assert.ok(b.seen.filter((m) => m.type === 'moves').every((m) => m.moved[0][1] === 10));
  assert.ok(b.seen.every((m) => !m.peer?.address));
  await assert.rejects(join({ origin: 'https://obca.example' }));
  stop();
});
