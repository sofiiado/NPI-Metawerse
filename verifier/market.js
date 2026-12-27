import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Contract } from 'ethers';
import { cidFromDigest } from '../market/cid.js';
import { scanLogs } from './scan.js';

const PAGE = 40;
const STORIES = new Set(['Kept', 'Sold', 'LoanGiven', 'LoanRepaid', 'Seized']);

export function createMarket({ provider, address, abi, start, file = null, page = PAGE }) {
  const contract = new Contract(address, abi, provider);
  let scanned = start - 1;
  let stories = new Map();
  let entries = [];
  let running = null;
  let again = false;
  let loaded = !file;

  const load = async () => {
    const saved = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    loaded = true;
    if (!saved) return;
    scanned = saved.scanned;
    stories = new Map(saved.stories.map((s) => [s.key, s]));
  };

  const save = async () => {
    if (!file) return;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify({ scanned, stories: [...stories.values()] }));
    await rename(`${file}.tmp`, file);
  };

  const note = (log) => {
    const event = contract.interface.parseLog(log);
    if (!event || !STORIES.has(event.name)) return;
    const { id, seller, buyer, price, lender, amount, finder } = event.args.toObject();
    const key = `${log.transactionHash}:${log.index}`;
    stories.set(key, {
      key, type: event.name, id: Number(id), block: log.blockNumber, order: log.index, hash: log.transactionHash,
      from: seller ?? lender ?? finder, to: buyer ?? null, amount: String(price ?? amount ?? 0n)
    });
  };

  const readEntries = async () => {
    const total = Number(await contract.total());
    const found = [];
    for (let from = 1; from <= total; from += page) {
      for (const e of await contract.catalog(from, page)) {
        const { specimen: s, loan } = e;
        found.push({
          id: Number(e.id), owner: e.owner, genome: String(e.genome), price: String(e.price),
          finder: s.finder, seed: Number(s.seed), score: Number(s.score), found: Number(s.found), logHash: s.logHash, record: s.record, cid: cidFromDigest(s.record),
          loan: loan.amount === 0n ? null : {
            lender: BigInt(loan.lender) === 0n ? null : loan.lender, due: Number(loan.due), duration: Number(loan.duration), amount: String(loan.amount), fee: String(loan.fee)
          }
        });
      }
    }
    return found;
  };

  const update = async () => {
    if (!loaded) await load();
    entries = await readEntries();
    const latest = await provider.getBlockNumber();
    await scanLogs({
      provider, filter: { address }, from: Math.max(start, scanned - 10), to: latest,
      onLogs: (logs, end) => {
        logs.forEach(note);
        scanned = end;
      }
    });
    await save();
  };

  return {
    contract,
    get snapshot() {
      return { entries, stories: [...stories.values()].sort((a, b) => a.block - b.block || a.order - b.order) };
    },
    refresh() {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        do {
          again = false;
          await update();
        } while (again);
      })().finally(() => { running = null; });
      return running;
    }
  };
}
