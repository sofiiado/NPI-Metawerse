import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Contract, Wallet, hexlify, randomBytes } from 'ethers';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rotateVerifier } from '../scripts/rotate-verifier.js';
import { readKey } from '../scripts/keys.js';
import { startChain, testWallet } from '../scripts/chain.js';
import { artifact, deployMine } from '../scripts/deployment.js';
import { createVoucher, domainOf, hashVoucher, signVoucher } from '../verifier/voucher.js';

let chain;
let owner;
let verifier;
let outsider;
let mine;
let token;
let domain;
let player;

const make = async (changes = {}) => {
  const { timestamp } = await chain.provider.getBlock('latest');
  return { ...createVoucher({ player, runId: hexlify(randomBytes(32)), log: new Uint8Array([1, 2, 3]), seed: 7, score: 120, now: timestamp * 1000 }), ...changes };
};

const refuses = async (promise, name) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error.revert?.name, name);
    return true;
  });
};

before(async () => {
  chain = await startChain(8611);
  owner = testWallet(0, chain.provider);
  verifier = testWallet(1, chain.provider);
  outsider = testWallet(2, chain.provider);
});

after(() => chain.stop());

beforeEach(async () => {
  const d = await deployMine(owner, verifier.address, { run: 1000, player: 1500, global: 2200 });
  mine = new Contract(d.mine, artifact('Kopalnia').abi, outsider);
  token = new Contract(d.token, artifact('Okruch').abi, outsider);
  domain = domainOf(d.chainId, d.mine);
  player = Wallet.createRandom().address;
});

test('ważny bon wypłaca tokeny graczowi, nawet gdy wysyła go ktoś inny', async () => {
  const v = await make();
  assert.equal(await mine.voucherDigest(v), hashVoucher(domain, v));
  await (await mine.claim(v, await signVoucher(verifier, domain, v))).wait();
  assert.equal(await token.balanceOf(player), 120n * 10n ** 18n);
});

test('bonu nie da się użyć dwa razy', async () => {
  const v = await make();
  const s = await signVoucher(verifier, domain, v);
  await (await mine.claim(v, s)).wait();
  await refuses(mine.claim.staticCall(v, s), 'AlreadyClaimed');
});

test('zmieniony bon i obcy podpis są odrzucane', async () => {
  const v = await make();
  const s = await signVoucher(verifier, domain, v);
  await refuses(mine.claim.staticCall({ ...v, score: 121 }, s), 'BadSignature');
  await refuses(mine.claim.staticCall({ ...v, player: outsider.address }, s), 'BadSignature');
  await refuses(mine.claim.staticCall(v, await signVoucher(outsider, domain, v)), 'BadSignature');
  await refuses(mine.claim.staticCall(v, await signVoucher(verifier, { ...domain, chainId: 1 }, v)), 'BadSignature');
});

test('wygasły bon jest odrzucany', async () => {
  const v = await make({ deadline: 1 });
  await refuses(mine.claim.staticCall(v, await signVoucher(verifier, domain, v)), 'VoucherExpired');
});

test('działają limity przebiegu, gracza i całej kopalni', async () => {
  const pay = async (changes) => {
    const v = await make(changes);
    return [v, await signVoucher(verifier, domain, v)];
  };
  await refuses(mine.claim.staticCall(...(await pay({ score: 1001 }))), 'RunLimitExceeded');
  await (await mine.claim(...(await pay({ score: 1000 })))).wait();
  await refuses(mine.claim.staticCall(...(await pay({ score: 501 }))), 'PlayerLimitExceeded');
  const other = Wallet.createRandom().address;
  await (await mine.claim(...(await pay({ score: 1000, player: other })))).wait();
  await refuses(mine.claim.staticCall(...(await pay({ score: 201 }))), 'GlobalLimitExceeded');
});

test('tylko kopalnia tworzy tokeny, a tylko właściciel zmienia ustawienia', async () => {
  await refuses(token.mint.staticCall(outsider.address, 1), 'OnlyMine');
  await refuses(mine.setVerifier.staticCall(outsider.address), 'OwnableUnauthorizedAccount');
  await refuses(mine.pause.staticCall(), 'OwnableUnauthorizedAccount');
});

test('pauza i wymiana weryfikatora odcinają stare bony', async () => {
  const v = await make();
  const s = await signVoucher(verifier, domain, v);
  await (await mine.connect(owner).pause()).wait();
  await refuses(mine.claim.staticCall(v, s), 'EnforcedPause');
  await (await mine.connect(owner).unpause()).wait();
  await (await mine.connect(owner).setVerifier(outsider.address)).wait();
  await refuses(mine.claim.staticCall(v, s), 'BadSignature');
});

test('wymiana klucza zapisuje nowy klucz i unieważnia stary', async () => {
  const envFile = join(mkdtempSync(join(tmpdir(), 'glebia-')), '.env');
  writeFileSync(envFile, `OWNER_KEY=a\r\nVERIFIER_KEY=${verifier.privateKey}\r\nPORT=1\r\n`);
  const result = await rotateVerifier({ rpc: chain.rpc, ownerKey: owner.privateKey, mine: await mine.getAddress(), envFile });
  const text = readFileSync(envFile, 'utf8');
  const fresh = new Wallet(/VERIFIER_KEY=(0x[0-9a-f]{64})\r\nPORT=1/.exec(text)[1]);
  assert.equal(result.previous, verifier.address);
  assert.equal(await mine.verifier(), fresh.address);
  const v = await make();
  await refuses(mine.claim.staticCall(v, await signVoucher(verifier, domain, v)), 'BadSignature');
  await mine.claim.staticCall(v, await signVoucher(fresh, domain, v));
});

test('klucz działa bez przedrostka, a błędny nie trafia do komunikatu', () => {
  assert.equal(readKey('K', { K: owner.privateKey.slice(2) }), owner.privateKey);
  assert.throws(() => readKey('K', { K: 'tajne123' }), (error) => !error.message.includes('tajne123'));
});
