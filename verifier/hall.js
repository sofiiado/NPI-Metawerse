import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { id, getAddress, verifyMessage, zeroPadValue } from 'ethers';
import { WebSocketServer } from 'ws';
import { settle } from '../hall/ledger.js';
import { decodePlant, SINK } from '../hall/offer.js';
import { entryText } from '../hall/entry.js';
import { Refusal } from './service.js';

const TRANSFER = id('Transfer(address,address,uint256)');
const TO_SINK = zeroPadValue(SINK, 32);
const PEERS = 64;
const RATE = 12;
const MAX_SPEED = 9;
const MESSAGES_PER_SECOND = 40;
const SAY_EVERY = 700;
const SAY_LENGTH = 140;

export function readTransfer(log, token) {
  if (log.address.toLowerCase() !== token.toLowerCase() || log.topics[0] !== TRANSFER || log.topics.length !== 3 || log.topics[2].toLowerCase() !== TO_SINK.toLowerCase()) return null;
  const amount = BigInt(log.data);
  if (!decodePlant(amount)) return null;
  return { hash: log.transactionHash, index: log.index, block: log.blockNumber, from: getAddress(`0x${log.topics[1].slice(26)}`), amount: String(amount) };
}

export async function createLedger({ provider, token, start, file }) {
  let transfers = [];
  let scanned = start - 1;
  let writing = Promise.resolve();
  const saved = file ? await readFile(file, 'utf8').then(JSON.parse).catch(() => null) : null;
  if (saved) {
    transfers = saved.transfers;
    scanned = saved.scanned;
  }
  let world = settle(transfers);

  const save = async () => {
    if (!file) return;
    writing = writing.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify({ scanned, transfers }));
      await rename(`${file}.tmp`, file);
    }).catch((error) => console.error(`Nie zapisano groty: ${error.message}`));
    await writing;
  };

  const add = (found) => {
    const known = new Set(transfers.map((t) => `${t.hash}:${t.index}`));
    const fresh = found.filter((t) => !known.has(`${t.hash}:${t.index}`));
    if (fresh.length === 0) return false;
    transfers = [...transfers, ...fresh];
    world = settle(transfers);
    return true;
  };

  return {
    get world() {
      return world;
    },
    async register(hash) {
      if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Refusal(400, 'Nieprawidłowy numer transakcji');
      const receipt = await provider.getTransactionReceipt(hash);
      if (!receipt) throw new Refusal(404, 'Transakcja nie jest jeszcze w łańcuchu');
      const found = receipt.status === 1 ? receipt.logs.map((log) => readTransfer(log, token)).filter(Boolean) : [];
      if (found.length === 0) throw new Refusal(422, 'Ta transakcja nie sadzi kryształu');
      if (add(found)) await save();
      return world.plants.find((p) => p.hash === receipt.hash) ?? null;
    },
    async scan() {
      const latest = await provider.getBlockNumber();
      let from = Math.max(start, scanned - 10);
      let span = 10000;
      while (from <= latest) {
        const to = Math.min(latest, from + span - 1);
        try {
          const logs = await provider.getLogs({ address: token, topics: [TRANSFER, null, TO_SINK], fromBlock: from, toBlock: to });
          add(logs.map((log) => readTransfer(log, token)).filter(Boolean));
          scanned = to;
          from = to + 1;
        } catch (error) {
          if (span <= 500) throw error;
          span = Math.floor(span / 4);
        }
      }
      await save();
      return world;
    }
  };
}

export function attachPresence(server, { world, now = Date.now }) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const peers = new Map();
  let next = 1;

  const card = (p) => ({ id: p.id, address: p.address, at: p.at });
  const send = (p, message) => p.socket.readyState === 1 && p.socket.send(JSON.stringify(message));
  const broadcast = (message) => {
    const text = JSON.stringify(message);
    for (const p of peers.values()) if (p.socket.readyState === 1 && p.socket.bufferedAmount < 262144) p.socket.send(text);
  };

  function move(p, at) {
    if (!Array.isArray(at) || at.length !== 5 || !at.every(Number.isFinite)) return;
    if (at.slice(0, 3).some((v) => v < 0 || v > 48)) return;
    const time = now();
    if (p.at) {
      const gap = Math.hypot(at[0] - p.at[0], at[1] - p.at[1], at[2] - p.at[2]);
      if (gap > (MAX_SPEED * Math.min(3000, time - p.movedAt)) / 1000 + 1.5) return;
    }
    p.at = at.map((v) => Math.round(v * 100) / 100);
    p.movedAt = time;
    p.moved = true;
  }

  function sign(p, message) {
    if (p.address) return;
    try {
      const address = getAddress(message.address);
      if (verifyMessage(entryText(p.host, p.nonce), message.signature) !== address) throw new Error();
      p.address = address;
      broadcast({ type: 'peer', peer: card(p) });
    } catch {
      send(p, { type: 'refused', reason: 'Podpis nie pasuje do adresu' });
    }
  }

  function say(p, text) {
    if (typeof text !== 'string' || now() - p.saidAt < SAY_EVERY) return;
    const clean = [...text.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, SAY_LENGTH).join('');
    if (!clean) return;
    p.saidAt = now();
    broadcast({ type: 'say', id: p.id, text: clean });
  }

  sockets.on('connection', (socket, request) => {
    if (peers.size >= PEERS) {
      socket.close(1013, 'Grota jest pełna');
      return;
    }
    const p = { id: next++, socket, host: request.headers.host, nonce: randomBytes(16).toString('hex'), address: null, at: null, movedAt: now(), moved: false, saidAt: 0, waved: 0, budget: MESSAGES_PER_SECOND, budgetAt: now(), alive: true };
    peers.set(p.id, p);
    send(p, { type: 'hello', id: p.id, nonce: p.nonce, world: world(), peers: [...peers.values()].filter((o) => o !== p).map(card) });
    for (const other of peers.values()) if (other !== p) send(other, { type: 'peer', peer: card(p) });
    socket.on('pong', () => { p.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      peers.delete(p.id);
      broadcast({ type: 'left', id: p.id });
    });
    socket.on('message', (data) => {
      const time = now();
      p.budget = Math.min(MESSAGES_PER_SECOND, p.budget + ((time - p.budgetAt) * MESSAGES_PER_SECOND) / 1000);
      p.budgetAt = time;
      if (p.budget < 1) return;
      p.budget -= 1;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (message?.type === 'move') move(p, message.at);
      else if (message?.type === 'sign') sign(p, message);
      else if (message?.type === 'say') say(p, message.text);
      else if (message?.type === 'wave' && time - p.waved > 1000) {
        p.waved = time;
        broadcast({ type: 'wave', id: p.id });
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const { origin, host } = request.headers;
    let same = true;
    try {
      same = !origin || new URL(origin).host === host;
    } catch {
      same = false;
    }
    if (request.url !== '/api/hall/live' || !same) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, request));
  });

  const ticker = setInterval(() => {
    const moved = [];
    for (const p of peers.values()) {
      if (!p.moved) continue;
      p.moved = false;
      moved.push([p.id, ...p.at]);
    }
    if (moved.length) broadcast({ type: 'moves', moved });
  }, 1000 / RATE);
  const pulse = setInterval(() => {
    for (const p of peers.values()) {
      if (!p.alive) p.socket.terminate();
      p.alive = false;
      p.socket.ping();
    }
  }, 15000);

  return {
    get size() {
      return peers.size;
    },
    refresh: () => broadcast({ type: 'world', world: world() }),
    close() {
      clearInterval(ticker);
      clearInterval(pulse);
      for (const p of peers.values()) p.socket.terminate();
      sockets.close();
    }
  };
}
