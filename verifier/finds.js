import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createVoucher, signVoucher } from './voucher.js';
import { Refusal } from './service.js';

const NAME = /^0x[0-9a-f]{64}$/;

export function createFinds({ folder, signer, domain, storage, market, mine, now = Date.now }) {
  const runs = new Map();
  const add = (r) => {
    if (r?.result?.status === 'accepted' && NAME.test(r.runId)) runs.set(r.runId, { runId: r.runId, player: r.player, score: r.result.score });
  };

  return {
    add,
    async load() {
      const names = await readdir(folder).catch(() => []);
      for (const name of names.filter((n) => NAME.test(n.slice(0, -5)) && n.endsWith('.json'))) {
        add(await readFile(join(folder, name), 'utf8').then(JSON.parse).catch(() => null));
      }
    },
    async waiting(player) {
      const own = [...runs.values()].filter((r) => r.player === player && !r.kept).slice(-20);
      const states = await Promise.all(own.map(async (r) => ({ ...r, claimed: await mine.claimed(r.runId), kept: await market.kept(r.runId) })));
      for (const s of states) if (s.kept) runs.get(s.runId).kept = true;
      return states.filter((s) => s.claimed && !s.kept).map(({ runId, score }) => ({ runId, score }));
    },
    async prepare(runId) {
      if (typeof runId !== 'string' || !runs.has(runId)) throw new Refusal(404, 'Nie ma takiego potwierdzonego przebiegu');
      if (!await mine.claimed(runId)) throw new Refusal(409, 'Najpierw odbierz tokeny za ten przebieg');
      if (await market.kept(runId)) throw new Refusal(409, 'Okaz z tego przebiegu już istnieje');
      const record = JSON.parse(await readFile(join(folder, `${runId}.json`), 'utf8'));
      const log = new Uint8Array(Buffer.from(record.log, 'base64'));
      const { cid, digest, pinned } = await storage.put(log);
      const voucher = createVoucher({ player: record.player, runId, log, seed: record.seed, score: record.result.score, now: now() });
      return { voucher, signature: await signVoucher(signer, domain, voucher), record: digest, cid, pinned };
    }
  };
}
