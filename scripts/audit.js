import { readFileSync } from 'node:fs';
import { Contract, JsonRpcProvider, keccak256 } from 'ethers';
import { verifyRun } from '../verifier/verify.js';
import { fromBase64 } from '../sim/recording.js';
import { artifact } from './deployment.js';

const [file, rpc = 'http://127.0.0.1:8545'] = process.argv.slice(2);
if (!file) {
  console.error('Użycie: npm run audit -- data/server/<przebieg>.json [adres RPC]');
  process.exit(1);
}
const record = JSON.parse(readFileSync(file, 'utf8'));
const deployment = JSON.parse(readFileSync(new URL('../deployment.json', import.meta.url), 'utf8'));
const provider = new JsonRpcProvider(rpc);
const mine = new Contract(deployment.mine, artifact('Kopalnia').abi, provider);
const [event] = await mine.queryFilter(mine.filters.Claimed(null, record.runId), deployment.block ?? 0);
provider.destroy();
if (!event) {
  console.error('Tego przebiegu nie ma w łańcuchu');
  process.exit(1);
}
const log = fromBase64(record.log);
const replayed = verifyRun({ seed: Number(event.args.seed), log, claim: record.claim });
const checks = {
  'skrót zapisu': keccak256(log) === event.args.logHash,
  'wynik po odtworzeniu': replayed.score === Number(event.args.score),
  'stan świata': replayed.digest === record.claim.digest
};
console.table(checks);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
