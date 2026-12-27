import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contract, Wallet, hexlify, keccak256, parseEther, randomBytes } from 'ethers';
import { cidFromDigest, cidOf, digestOf } from '../market/cid.js';
import { RARITIES, readGenome, splitPrice } from '../market/specimen.js';
import { artifact, deployMarket, deployMine } from '../scripts/deployment.js';
import { startChain, testWallet } from '../scripts/chain.js';
import { createFinds } from '../verifier/finds.js';
import { createMarket } from '../verifier/market.js';
import { createStorage } from '../verifier/storage.js';
import { createVoucher, domainOf, signVoucher } from '../verifier/voucher.js';
import { writeFile } from 'node:fs/promises';

const okr = (n) => parseEther(String(n));
const DAY = 86400;
let chain, signer, ann, bob, eve, mine, token, market, domain, deployment, folder;

const as = (who) => market.connect(who);
const refused = (promise, name) => assert.rejects(promise, (e) => (e.revert ?? market.interface.parseError(e.data))?.name === name);
const balance = (who) => token.balanceOf(who.address);

async function digRun(who, score = 1000, claim = true) {
  const { timestamp } = await chain.provider.getBlock('latest');
  const log = randomBytes(40);
  const voucher = createVoucher({ player: who.address, runId: hexlify(randomBytes(32)), log, seed: 7, score, now: timestamp * 1000 });
  const signature = await signVoucher(signer, domain, voucher);
  if (claim) await (await mine.claim(voucher, signature)).wait();
  return { voucher, signature, log, record: digestOf(log) };
}

async function specimen(who, score) {
  const { voucher, signature, record } = await digRun(who, score);
  await (await as(who).keep(voucher, signature, record)).wait();
  return market.total();
}

const allow = async (who, amount) => (await token.connect(who).approve(await market.getAddress(), amount)).wait();
const later = async (seconds) => {
  await chain.provider.send('evm_increaseTime', [seconds]);
  await chain.provider.send('evm_mine', []);
};

before(async () => {
  chain = await startChain(8641);
  signer = testWallet(1, chain.provider);
  [ann, bob, eve] = [3, 4, 5].map((i) => testWallet(i, chain.provider));
  const owner = testWallet(0, chain.provider);
  const mined = await deployMine(owner, signer.address);
  deployment = { ...mined, ...await deployMarket(owner, mined.mine) };
  mine = new Contract(deployment.mine, artifact('Kopalnia').abi, testWallet(2, chain.provider));
  token = new Contract(deployment.token, artifact('Okruch').abi, chain.provider);
  market = new Contract(deployment.market, artifact('Targ').abi, chain.provider);
  domain = domainOf(deployment.chainId, deployment.mine);
  folder = mkdtempSync(join(tmpdir(), 'targ-'));
  await digRun(bob, 3000);
  await digRun(eve, 3000);
});
after(() => chain?.stop());

test('okaz dostaje tylko gracz z potwierdzonym i wypłaconym przebiegiem', async () => {
  const run = await digRun(ann, 900, false);
  await refused(as(ann).keep(run.voucher, run.signature, run.record), 'NotPaidOut');
  await (await mine.claim(run.voucher, run.signature)).wait();
  await refused(as(eve).keep(run.voucher, run.signature, run.record), 'NotFinder');
  await refused(as(ann).keep({ ...run.voucher, score: 3000 }, run.signature, run.record), 'BadSignature');
  await (await as(ann).keep(run.voucher, run.signature, run.record)).wait();
  await refused(as(ann).keep(run.voucher, run.signature, run.record), 'AlreadyKept');
  assert.equal(await market.ownerOf(await market.total()), ann.address);
});

test('opis okazu w łańcuchu zgadza się z grą', async () => {
  const id = await specimen(ann);
  const uri = await market.tokenURI(id);
  const data = JSON.parse(Buffer.from(uri.split(',')[1], 'base64').toString('utf8'));
  const look = readGenome(await market.genomeOf(id));
  const trait = (name) => data.attributes.find((a) => a.trait_type === name).value;
  assert.equal(trait('rzadkość'), look.rarityName);
  assert.equal(trait('odmiana'), look.kind);
  assert.equal(trait('czystość'), look.purity);
  assert.equal(trait('wynik'), 1000);
  assert.equal(data.record, `ipfs://f01551220${(await market.specimens(id)).record.slice(2)}`);
  assert.match(Buffer.from(data.image.split(',')[1], 'base64').toString(), /^<svg.*<\/svg>$/);
});

test('sprzedaż dzieli cenę między sprzedającego, znalazcę i spalenie', async () => {
  const id = await specimen(ann);
  await refused(as(bob).setPrice(id, 1), 'NotOwner');
  await (await as(ann).setPrice(id, okr(200))).wait();
  await allow(bob, okr(200));
  await refused(as(bob).buy(id, okr(100)), 'TermsChanged');
  await (await as(bob).buy(id, okr(200))).wait();
  assert.equal(await market.ownerOf(id), bob.address);
  assert.equal(await market.prices(id), 0n);
  await (await as(bob).setPrice(id, okr(301))).wait();
  const start = await Promise.all([ann, bob, eve].map(balance));
  await allow(eve, okr(301));
  await (await as(eve).buy(id, okr(301))).wait();
  const end = await Promise.all([ann, bob, eve].map(balance));
  const share = splitPrice(okr(301));
  assert.deepEqual(end.map((v, i) => v - start[i]), [share.finder, share.seller, -okr(301)]);
});

test('przekazanie okazu kasuje cenę', async () => {
  const id = await specimen(ann);
  await (await as(ann).setPrice(id, okr(5))).wait();
  await (await as(ann).transferFrom(ann.address, bob.address, id)).wait();
  await refused(as(eve).buy(id, okr(5)), 'NotForSale');
});

test('pożyczka blokuje okaz do spłaty', async () => {
  const id = await specimen(ann);
  await (await as(ann).askLoan(id, okr(300), okr(15), 7 * DAY)).wait();
  await allow(bob, okr(300));
  await refused(as(bob).lend(id, okr(300), okr(1), 7 * DAY), 'TermsChanged');
  const start = await balance(ann);
  await (await as(bob).lend(id, okr(300), okr(15), 7 * DAY)).wait();
  assert.equal(await balance(ann) - start, okr(300));
  await refused(as(ann).setPrice(id, okr(1)), 'Pledged');
  await refused(as(ann).transferFrom(ann.address, eve.address, id), 'Pledged');
  await refused(as(bob).seize(id), 'NotDue');
  await allow(ann, okr(315));
  const lent = await balance(bob);
  await (await as(ann).repay(id)).wait();
  assert.equal(await balance(bob) - lent, okr(315));
  await (await as(ann).transferFrom(ann.address, eve.address, id)).wait();
});

test('po terminie okaz przejmuje tylko pożyczkodawca', async () => {
  const id = await specimen(ann);
  await (await as(ann).askLoan(id, okr(10), 0, DAY)).wait();
  await allow(bob, okr(10));
  await (await as(bob).lend(id, okr(10), 0, DAY)).wait();
  await later(DAY + 5);
  await refused(as(eve).seize(id), 'NotLender');
  await (await as(bob).seize(id)).wait();
  assert.equal(await market.ownerOf(id), bob.address);
  await refused(as(ann).repay(id), 'NoLoan');
});

test('serwer odtwarza targ z łańcucha i wydaje bon także po zmianie klucza', async () => {
  const run = await digRun(ann, 1540);
  await writeFile(join(folder, `${run.voucher.runId}.json`), JSON.stringify({
    runId: run.voucher.runId, player: ann.address, seed: 7, log: Buffer.from(run.log).toString('base64'), result: { status: 'accepted', score: 1540 }
  }));
  const next = Wallet.createRandom();
  await (await mine.connect(testWallet(0, chain.provider)).setVerifier(next.address)).wait();
  await refused(as(ann).keep(run.voucher, run.signature, run.record), 'BadSignature');
  const storage = createStorage({ folder: join(folder, 'ipfs') });
  const finds = createFinds({ folder, signer: next, domain, storage, market, mine });
  await finds.load();
  assert.deepEqual(await finds.waiting(ann.address), [{ runId: run.voucher.runId, score: 1540 }]);
  assert.deepEqual(await finds.waiting(bob.address), []);
  const ready = await finds.prepare(run.voucher.runId);
  await (await as(ann).keep(ready.voucher, ready.signature, ready.record)).wait();
  await (await mine.connect(testWallet(0, chain.provider)).setVerifier(signer.address)).wait();
  await assert.rejects(finds.prepare(run.voucher.runId), /już istnieje/);
  await assert.rejects(finds.prepare('../../tajne'), /Nie ma/);

  const view = createMarket({ provider: chain.provider, address: deployment.market, abi: artifact('Targ').abi, start: deployment.marketBlock, page: 3 });
  await view.refresh();
  const { entries, stories } = view.snapshot;
  assert.equal(entries.length, Number(await market.total()));
  assert.equal(entries.at(-1).score, 1540);
  assert.equal(entries.at(-1).cid, ready.cid);
  const bytes = await storage.get(ready.cid);
  assert.equal(keccak256(bytes), entries.at(-1).logHash);
  assert.equal(stories.filter((s) => s.type === 'Sold').length, 2);
  assert.equal(stories.filter((s) => s.type === 'Seized').length, 1);
});

test('identyfikator IPFS jest zgodny ze standardem, a zmieniony zapis nie przechodzi', async () => {
  assert.equal(cidOf(new TextEncoder().encode('hello world')), 'bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e');
  const storage = createStorage({ folder: join(folder, 'zapisy') });
  const { cid, digest, pinned } = await storage.put(new Uint8Array([1, 2, 3]));
  assert.equal(cidFromDigest(digest), cid);
  assert.equal(pinned, false);
  assert.deepEqual([...await storage.get(cid)], [1, 2, 3]);
  await writeFile(join(folder, 'zapisy', cid), Buffer.from([1, 2, 4]));
  assert.equal(await storage.get(cid), null);
  assert.equal(await storage.get('../0x00'), null);
});

test('rzadkości pojawiają się z zapowiedzianą częstością', () => {
  const counts = new Array(RARITIES.length).fill(0);
  const n = 20000;
  for (let i = 0; i < n; i++) counts[readGenome(keccak256(new Uint8Array([i & 255, i >> 8, 9]))).rarity] += 1;
  RARITIES.forEach((r, i) => assert.ok(Math.abs(counts[i] / n - r.share) < 4 * Math.sqrt((r.share * (1 - r.share)) / n), r.name));
});
