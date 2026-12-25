import { Contract, Wallet, hexlify, randomBytes } from 'ethers';
import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { createRandom } from '../sim/math.js';
import { createRecorder, decodeRecording, toBase64 } from '../sim/recording.js';
import { verifyRun } from '../verifier/verify.js';
import { createService } from '../verifier/service.js';
import { createVoucher, domainOf, signVoucher } from '../verifier/voucher.js';
import { startChain, testWallet } from '../scripts/chain.js';
import { artifact, deployMine } from '../scripts/deployment.js';
import { saveCsv, saveJson, wilson } from './common.js';

const TRIALS = Number(process.env.TRIALS ?? 30);
const TICKS = 3600;
const random = createRandom(20261225);
const rows = [];

const chain = await startChain(8622);
const owner = testWallet(0, chain.provider);
const signer = testWallet(1, chain.provider);
const thief = testWallet(2, chain.provider);
const deployment = await deployMine(owner, signer.address, { run: 3000, player: 1000000, global: 4000000 });
const mine = new Contract(deployment.mine, artifact('Kopalnia').abi, thief);
const domain = domainOf(deployment.chainId, deployment.mine);

const edit = (log, change) => {
  const r = decodeRecording(log, TICKS);
  change(r);
  const recorder = createRecorder();
  for (let i = 0; i < r.ticks; i++) recorder.push(r.turn[i], r.tilt[i], r.keys[i]);
  return recorder.finish();
};

const FORGERIES = {
  'zawyżony wynik': (run) => ({ ...run, claim: { ...run.claim, score: run.claim.score + 1 + random.int(500) } }),
  'zmieniony skrót stanu': (run) => ({ ...run, claim: { ...run.claim, digest: run.claim.digest.replace(/^./, (c) => (c === '0' ? '1' : '0')) } }),
  'zmieniony jeden obrót': (run) => ({ ...run, log: edit(run.log, (r) => { const i = random.int(r.ticks); r.turn[i] += r.turn[i] > 0 ? -1 : 1; }) }),
  'zmieniony jeden klawisz': (run) => ({ ...run, log: edit(run.log, (r) => { const i = random.int(r.ticks); r.keys[i] ^= 1 << random.int(4); }) }),
  'ucięty zapis': (run) => ({ ...run, log: run.log.subarray(0, run.log.length - 1 - random.int(400)) }),
  'zapis z innej jaskini': (run) => ({ ...run, seed: (run.seed + 1 + random.int(1000)) >>> 0 })
};

const note = (attack, trial, blocked, detail) => rows.push({ attack, trial, blocked: Number(Boolean(blocked)), detail });
const refusal = async (call) => {
  try {
    await call();
    return null;
  } catch (error) {
    return error.revert?.name ?? error.status ?? 'odmowa';
  }
};

for (let t = 0; t < TRIALS; t++) {
  const run = playRun(PROFILES.nasladowca, 400000 + t, 410000 + t, TICKS);
  const control = verifyRun(run);
  rows.push({ attack: 'kontrola: przebieg bez zmian', trial: t, blocked: Number(control.status === 'mismatch' || control.status === 'invalid'), detail: control.status });
  for (const [name, forge] of Object.entries(FORGERIES)) {
    const result = verifyRun(forge(run));
    note(name, t, result.status === 'mismatch' || result.status === 'invalid', result.status);
  }

  const clock = { now: 1_800_000_000_000 };
  const service = createService({ signer, domain, pool: { run: async (job) => verifyRun(job) }, now: () => clock.now });
  const session = service.begin(thief.address);
  const played = playRun(PROFILES.nasladowca, session.seed, 420000 + t, TICKS);
  const body = { runId: session.runId, log: toBase64(played.log), claim: played.claim };
  clock.now += random.int(50000);
  const quick = await service.submit(body);
  note('zgłoszenie szybsze niż rozgrywka', t, !quick.voucher, quick.status);
  const again = await refusal(() => service.submit(body));
  note('ponowne zgłoszenie przebiegu', t, again, again);

  const { timestamp } = await chain.provider.getBlock('latest');
  const voucher = createVoucher({ player: thief.address, runId: hexlify(randomBytes(32)), log: played.log, seed: 1, score: 100, now: timestamp * 1000 });
  const signature = await signVoucher(signer, domain, voucher);
  const forged = await refusal(async () => mine.claim.staticCall(voucher, await signVoucher(Wallet.createRandom(), domain, voucher)));
  note('bon z obcym podpisem', t, forged, forged);
  const raised = await refusal(() => mine.claim.staticCall({ ...voucher, score: 3000 }, signature));
  note('zmieniona kwota w bonie', t, raised, raised);
  await (await mine.claim(voucher, signature)).wait();
  const twice = await refusal(() => mine.claim.staticCall(voucher, signature));
  note('podwójna wypłata', t, twice, twice);
}

chain.stop();
saveCsv('attacks.csv', rows);
const summary = [...new Set(rows.map((r) => r.attack))].map((attack) => {
  const own = rows.filter((r) => r.attack === attack);
  const blocked = own.filter((r) => r.blocked).length;
  const [low, high] = wilson(blocked, own.length);
  return { attack, trials: own.length, blocked, low, high };
});
saveJson('attacks.json', { summary });
console.table(summary);
