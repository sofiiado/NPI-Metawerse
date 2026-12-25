import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet, verifyTypedData } from 'ethers';
import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { verifyRun } from '../verifier/verify.js';
import { classify } from '../detector/classify.js';
import { createService } from '../verifier/service.js';
import { domainOf, TYPES } from '../verifier/voucher.js';
import { toBase64 } from '../sim/recording.js';

const pool = { run: async (job) => verifyRun(job) };
const domain = domainOf(31337, '0x5FbDB2315678afecb367f032d93F642f64180aa3');
const player = Wallet.createRandom().address;

const setup = () => {
  const clock = { now: 1_800_000_000_000 };
  const signer = Wallet.createRandom();
  const service = createService({ signer, domain, pool, now: () => clock.now });
  return { clock, signer, service };
};

const TICKS = 5400;
const body = (runId, run) => ({ runId, log: toBase64(run.log), claim: run.claim });

test('poprawny przebieg zgadza się ze zgłoszeniem', () => {
  const run = playRun(PROFILES.nasladowca, 42, 1, TICKS);
  const result = verifyRun(run);
  assert.equal(result.digest, run.claim.digest);
  assert.equal(result.score, run.claim.score);
});

test('zawyżony wynik i podmieniony seed są wykrywane', () => {
  const run = playRun(PROFILES.nasladowca, 42, 1, 1800);
  assert.equal(verifyRun({ ...run, claim: { ...run.claim, score: run.claim.score + 1 } }).status, 'mismatch');
  assert.equal(verifyRun({ ...run, seed: 43 }).status, 'mismatch');
});

test('bot skokowy jest odrzucany', () => {
  assert.equal(verifyRun(playRun(PROFILES.skokowy, 42, 1, TICKS)).status, 'bot');
});

test('krótki przebieg nie dostaje oceny', () => {
  assert.equal(classify({ episodes: 2 }).verdict, 'insufficient');
});

test('serwer podpisuje bon tylko raz i dla właściwego gracza', async () => {
  const { clock, signer, service } = setup();
  const session = service.begin(player);
  const run = playRun(PROFILES.nasladowca, session.seed, 9, TICKS);
  clock.now += (TICKS / 60) * 1000;
  const result = await service.submit(body(session.runId, run));
  assert.equal(result.status, 'accepted');
  assert.equal(result.voucher.player, player);
  assert.equal(verifyTypedData(domain, TYPES, result.voucher, result.signature), signer.address);
  await assert.rejects(service.submit(body(session.runId, run)), { status: 409 });
});

test('zapis dłuższy niż czas rzeczywisty jest odrzucany', async () => {
  const { clock, service } = setup();
  const session = service.begin(player);
  const run = playRun(PROFILES.nasladowca, session.seed, 9, TICKS);
  clock.now += 20_000;
  const result = await service.submit(body(session.runId, run));
  assert.equal(result.status, 'mismatch');
  assert.equal(result.voucher, undefined);
});

test('serwer odrzuca nieznane, wygasłe i nadmiarowe sesje', async () => {
  const { clock, service } = setup();
  assert.throws(() => service.begin('abc'), { status: 400 });
  await assert.rejects(service.submit({ runId: '0x00' }), { status: 404 });
  const first = service.begin(player);
  for (let i = 0; i < 4; i++) service.begin(player);
  assert.throws(() => service.begin(player), { status: 429 });
  clock.now += 31 * 60 * 1000;
  await assert.rejects(service.submit({ runId: first.runId, log: 'AAAA', claim: { score: 0, digest: '' } }), { status: 410 });
});
