import { Contract, Wallet, hexlify, keccak256, parseEther, randomBytes } from 'ethers';
import { splitPrice } from '../market/specimen.js';
import { startChain, testWallet } from '../scripts/chain.js';
import { artifact, deployMarket, deployMine } from '../scripts/deployment.js';
import { createRandom } from '../sim/math.js';
import { createMarket } from '../verifier/market.js';
import { createVoucher, domainOf, signVoucher } from '../verifier/voucher.js';
import { describe, saveCsv, saveJson, wilson } from './common.js';

const STEPS = Number(process.env.STEPS ?? 1500);
const TRIES = Number(process.env.TRIES ?? 30);
const DAY = 86400;
const PLAYERS = 8;
const okr = (n) => parseEther(String(n));
const random = createRandom(20261228);
const pick = (list) => list[random.int(list.length)];

const chain = await startChain(8635);
const { provider } = chain;
const owner = testWallet(0, provider);
const signer = testWallet(1, provider);
const bank = testWallet(2, provider);
const mined = await deployMine(owner, signer.address);
const deployment = { ...mined, ...await deployMarket(owner, mined.mine) };
const deployGas = Number((await provider.getTransactionReceipt(deployment.marketTransaction)).gasUsed);
const mine = new Contract(deployment.mine, artifact('Kopalnia').abi, bank);
const token = new Contract(deployment.token, artifact('Okruch').abi, provider);
const market = new Contract(deployment.market, artifact('Targ').abi, provider);
const domain = domainOf(deployment.chainId, deployment.mine);
const clock = async () => (await provider.getBlock('latest')).timestamp;

async function dig(who, score, paid = true, by = signer) {
  const log = randomBytes(64);
  const voucher = createVoucher({ player: who.address, runId: hexlify(randomBytes(32)), log, seed: 1, score, now: (await clock()) * 1000 });
  const signature = await signVoucher(by, domain, voucher);
  if (paid) await (await mine.claim(voucher, signature)).wait();
  return { voucher, signature, record: keccak256(log) };
}

const attempt = async (who, method, args) => {
  const contract = market.connect(who);
  try {
    await contract[method].staticCall(...args);
  } catch (error) {
    return { ok: false, reason: error.revert?.name ?? error.shortMessage };
  }
  const receipt = await (await contract[method](...args)).wait();
  return { ok: receipt.status === 1, gas: Number(receipt.gasUsed) };
};

const players = [];
for (let i = 0; i < PLAYERS; i++) {
  const player = new Wallet(Wallet.createRandom().privateKey, provider);
  await (await bank.sendTransaction({ to: player.address, value: parseEther('5') })).wait();
  await (await token.connect(player).approve(deployment.market, okr(1e9))).wait();
  players.push(player);
}

const cash = new Map(players.map((p) => [p.address, 0n]));
let burned = 0n;
const lots = [];
const steps = [];
const pay = (from, to, amount) => {
  cash.set(from, cash.get(from) - amount);
  cash.set(to, cash.get(to) + amount);
};

async function newLot(who) {
  const score = 200 + random.int(1500);
  const run = await dig(who, score);
  cash.set(who.address, cash.get(who.address) + okr(score));
  const result = await attempt(who, 'keep', [run.voucher, run.signature, run.record]);
  lots.push({ id: lots.length + 1, owner: who.address, finder: who.address, price: 0n, loan: null });
  return { who, expected: true, result };
}

const ACTIONS = {
  async setPrice(who, lot) {
    const price = okr(random.int(4) === 0 ? 0 : 1 + random.int(600));
    const expected = lot.owner === who.address && !lot.loan?.lender;
    const result = await attempt(who, 'setPrice', [lot.id, price]);
    if (expected) Object.assign(lot, { price, loan: null });
    return { expected, result };
  },
  async buy(who, lot) {
    const price = random.int(8) === 0 ? lot.price + 1n : lot.price;
    const expected = lot.price > 0n && price === lot.price && cash.get(who.address) >= price;
    const result = await attempt(who, 'buy', [lot.id, price]);
    if (expected) {
      const share = splitPrice(price);
      pay(who.address, lot.owner, share.seller);
      pay(who.address, lot.finder, share.finder);
      cash.set(who.address, cash.get(who.address) - share.burned);
      burned += share.burned;
      Object.assign(lot, { owner: who.address, price: 0n, loan: null });
    }
    return { expected, result };
  },
  async askLoan(who, lot) {
    const loan = { amount: okr(random.int(400)), fee: okr(random.int(40)), duration: random.int(31) * DAY, lender: null };
    const expected = lot.owner === who.address && !lot.loan?.lender && loan.amount > 0n && loan.duration > 0;
    const result = await attempt(who, 'askLoan', [lot.id, loan.amount, loan.fee, loan.duration]);
    if (expected) Object.assign(lot, { price: 0n, loan });
    return { expected, result };
  },
  async lend(who, lot) {
    const terms = lot.loan ?? { amount: okr(5), fee: 0n, duration: DAY };
    const fee = random.int(8) === 0 ? terms.fee + 1n : terms.fee;
    const expected = Boolean(lot.loan) && !lot.loan.lender && fee === terms.fee && cash.get(who.address) >= terms.amount;
    const result = await attempt(who, 'lend', [lot.id, terms.amount, fee, terms.duration]);
    if (expected) {
      pay(who.address, lot.owner, terms.amount);
      lot.loan = { ...terms, lender: who.address, due: await clock() + terms.duration };
    }
    return { expected, result };
  },
  async repay(who, lot) {
    const owed = lot.loan ? lot.loan.amount + lot.loan.fee : 0n;
    const expected = Boolean(lot.loan?.lender) && cash.get(who.address) >= owed;
    const result = await attempt(who, 'repay', [lot.id]);
    if (expected) {
      pay(who.address, lot.loan.lender, owed);
      lot.loan = null;
    }
    return { expected, result };
  },
  async seize(who, lot) {
    if (lot.loan?.lender && random.int(2)) await provider.send('evm_increaseTime', [random.int(40) * DAY]);
    await provider.send('evm_mine', []);
    const expected = lot.loan?.lender === who.address && await clock() > lot.loan.due;
    const result = await attempt(who, 'seize', [lot.id]);
    if (expected) Object.assign(lot, { owner: who.address, price: 0n, loan: null });
    return { expected, result };
  },
  async transferFrom(who, lot) {
    const to = pick(players);
    const expected = lot.owner === who.address && !lot.loan?.lender;
    const result = await attempt(who, 'transferFrom', [lot.owner, to.address, lot.id]);
    if (expected) Object.assign(lot, { owner: to.address, price: 0n, loan: null });
    return { expected, result };
  }
};

for (const p of players) for (let i = 0; i < 3; i++) {
  const { result } = await newLot(p);
  steps.push({ step: steps.length, action: 'keep', expected: 1, accepted: Number(result.ok), gas: result.gas ?? '' });
}
const names = Object.keys(ACTIONS);
for (let i = 0; i < STEPS; i++) {
  const name = pick(names);
  const suited = { buy: (l) => l.price > 0n, lend: (l) => l.loan && !l.loan.lender, repay: (l) => l.loan?.lender, seize: (l) => l.loan?.lender }[name];
  const ready = suited && random.int(4) > 0 ? lots.filter(suited) : [];
  const lot = pick(ready.length ? ready : lots);
  const near = { setPrice: lot.owner, askLoan: lot.owner, transferFrom: lot.owner, seize: lot.loan?.lender, repay: lot.owner }[name];
  const who = (near && random.int(5) > 0 && players.find((p) => p.address === near)) || pick(players);
  const { expected, result } = await ACTIONS[name](who, lot);
  steps.push({ step: steps.length, action: name, expected: Number(expected), accepted: Number(result.ok), gas: result.gas ?? '' });
}
saveCsv('market-steps.csv', steps);

const view = createMarket({ provider, address: deployment.market, abi: artifact('Targ').abi, start: deployment.marketBlock });
await view.refresh();
const same = lots.filter((lot) => {
  const e = view.snapshot.entries[lot.id - 1];
  return e.owner === lot.owner && e.finder === lot.finder && BigInt(e.price) === lot.price && (e.loan?.lender ?? null) === (lot.loan?.lender ?? null)
    && BigInt(e.loan?.amount ?? 0) === (lot.loan?.amount ?? 0n) && BigInt(e.loan?.fee ?? 0) === (lot.loan?.fee ?? 0n);
}).length;
const balances = await Promise.all(players.map((p) => token.balanceOf(p.address)));
const equalBalances = balances.filter((b, i) => b === cash.get(players[i].address)).length;
const supply = await token.totalSupply();
const conserved = balances.reduce((a, b) => a + b, 0n) + burned === supply && await token.balanceOf(await market.SINK()) === burned && await token.balanceOf(deployment.market) === 0n;

const [ann, bob, eve] = [players[0], players[1], players[2]];
for (const p of [bob, eve]) for (let i = 0; i < 5; i++) await (await mine.connect(bank).claim(...await (async () => {
  await provider.send('evm_increaseTime', [DAY]);
  await provider.send('evm_mine', []);
  const r = await dig(p, 3000, false);
  return [r.voucher, r.signature];
})())).wait();
const fresh = async (who = ann) => {
  await provider.send('evm_increaseTime', [3600 * 8]);
  await provider.send('evm_mine', []);
  const run = await dig(who, 100);
  await (await market.connect(who).keep(run.voucher, run.signature, run.record)).wait();
  return market.total();
};
const must = async (who, method, args) => {
  const r = await attempt(who, method, args);
  if (!r.ok) throw new Error(`${method}: ${r.reason}`);
};
const pledged = async () => {
  const id = await fresh();
  await must(ann, 'askLoan', [id, okr(20), okr(1), DAY]);
  await must(bob, 'lend', [id, okr(20), okr(1), DAY]);
  return id;
};
const ATTACKS = {
  'okaz bez wypłaconego przebiegu': async () => {
    const r = await dig(eve, 100, false);
    return [eve, 'keep', [r.voucher, r.signature, r.record], 'NotPaidOut'];
  },
  'okaz z podrobionym wynikiem': async () => {
    await fresh();
    const r = await dig(ann, 100);
    return [ann, 'keep', [{ ...r.voucher, score: 3000 }, r.signature, r.record], 'BadSignature'];
  },
  'okaz z cudzego przebiegu': async () => {
    await fresh();
    const r = await dig(ann, 100);
    return [eve, 'keep', [r.voucher, r.signature, r.record], 'NotFinder'];
  },
  'drugi okaz z tego samego przebiegu': async () => {
    await fresh();
    const r = await dig(ann, 100);
    await must(ann, 'keep', [r.voucher, r.signature, r.record]);
    return [ann, 'keep', [r.voucher, r.signature, r.record], 'AlreadyKept'];
  },
  'sprzedaż cudzego okazu': async () => [eve, 'setPrice', [await fresh(), 1], 'NotOwner'],
  'podmiana ceny przed zakupem': async () => {
    const id = await fresh();
    await must(ann, 'setPrice', [id, okr(10)]);
    await must(ann, 'setPrice', [id, okr(500)]);
    return [eve, 'buy', [id, okr(10)], 'TermsChanged'];
  },
  'zakup za niższą kwotę': async () => {
    const id = await fresh();
    await must(ann, 'setPrice', [id, okr(10)]);
    return [eve, 'buy', [id, 1], 'TermsChanged'];
  },
  'sprzedaż zastawionego okazu': async () => [ann, 'setPrice', [await pledged(), okr(1)], 'Pledged'],
  'wyprowadzenie zastawu na inne konto': async () => [ann, 'transferFrom', [ann.address, eve.address, await pledged()], 'Pledged'],
  'przejęcie zastawu przed terminem': async () => [bob, 'seize', [await pledged()], 'NotDue'],
  'przejęcie zastawu przez obcą osobę': async () => {
    const id = await pledged();
    await provider.send('evm_increaseTime', [2 * DAY]);
    await provider.send('evm_mine', []);
    return [eve, 'seize', [id], 'NotLender'];
  }
};
const attempts = [];
for (const [attack, prepare] of Object.entries(ATTACKS)) for (let i = 0; i < TRIES; i++) {
  const [who, method, args, reason] = await prepare();
  const result = await attempt(who, method, args);
  attempts.push({ attack, attempt: i, blocked: Number(!result.ok && result.reason === reason), reason: result.reason ?? '' });
}
saveCsv('market-attacks.csv', attempts);
chain.stop();

const attacks = Object.keys(ATTACKS).map((attack) => {
  const own = attempts.filter((a) => a.attack === attack);
  const blocked = own.filter((a) => a.blocked).length;
  return { attack, tries: own.length, blocked, interval: wilson(blocked, own.length) };
});
const honest = steps.filter((s) => s.expected);
const agreed = steps.filter((s) => s.expected === s.accepted).length;
const summary = {
  model: {
    steps: steps.length, agreed, interval: wilson(agreed, steps.length), allowed: honest.length, refused: steps.length - honest.length,
    lots: lots.length, identicalLots: same, players: PLAYERS, equalBalances, tokensConserved: conserved
  },
  attacks, deployGas,
  gas: Object.fromEntries(['keep', ...names].map((n) => [n, describe(honest.filter((s) => s.action === n && s.gas !== '').map((s) => s.gas))]))
};
saveJson('market.json', summary);
console.table(attacks.map(({ interval, ...a }) => a));
console.log(JSON.stringify({ model: summary.model, deployGas }, null, 1));
console.table(Object.fromEntries(Object.entries(summary.gas).map(([k, g]) => [k, { n: g.n, mean: g.mean, margin95: g.margin95 }])));
process.exit(0);
