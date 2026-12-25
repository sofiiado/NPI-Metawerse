import { gzipSync } from 'node:zlib';
import { Contract, Wallet, hexlify, randomBytes } from 'ethers';
import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { toBase64 } from '../sim/recording.js';
import { startServer } from '../verifier/server.js';
import { createVoucher, domainOf, signVoucher } from '../verifier/voucher.js';
import { startChain, testWallet } from '../scripts/chain.js';
import { artifact, deployMine } from '../scripts/deployment.js';
import { describe, saveCsv, saveJson } from './common.js';

const CLAIMS = Number(process.env.CLAIMS ?? 50);
const TICKS = 1800;
const chain = await startChain(8633);
const signer = testWallet(1, chain.provider);
const payer = testWallet(2, chain.provider);
const deployment = await deployMine(testWallet(0, chain.provider), signer.address);
const mine = new Contract(deployment.mine, artifact('Kopalnia').abi, payer);
const domain = domainOf(deployment.chainId, deployment.mine);
const deployed = await chain.provider.getTransactionReceipt(deployment.transaction);
const rows = [];

for (let i = 0; i < CLAIMS; i++) {
  const player = Wallet.createRandom().address;
  for (const kind of ['pierwsza', 'kolejna']) {
    const { timestamp } = await chain.provider.getBlock('latest');
    const voucher = createVoucher({ player, runId: hexlify(randomBytes(32)), log: randomBytes(32), seed: i, score: 100 + i, now: timestamp * 1000 });
    const receipt = await (await mine.claim(voucher, await signVoucher(signer, domain, voucher))).wait();
    rows.push({ claim: i, kind, gas: Number(receipt.gasUsed) });
  }
}

const server = await startServer({ rpc: chain.rpc, deployment, verifierKey: signer.privateKey, relayerKey: testWallet(3, chain.provider).privateKey, port: 0 });
const post = async (path, body) => {
  const response = await fetch(`http://127.0.0.1:${server.port}/api/${path}`, { method: 'POST', body: JSON.stringify(body) });
  return { status: response.status, ...(await response.json()) };
};
const player = Wallet.createRandom().address;
const session = await post('sessions', { player });
const run = playRun(PROFILES.nasladowca, session.seed, 77, TICKS);
await new Promise((resolve) => setTimeout(resolve, (TICKS / 60) * 1000));
const start = performance.now();
const verdict = await post('runs', { runId: session.runId, log: toBase64(run.log), claim: run.claim });
const verified = performance.now();
const paid = await post('claims', { runId: session.runId });
const finished = performance.now();
const token = new Contract(deployment.token, artifact('Okruch').abi, chain.provider);
const pathResult = {
  verdict: verdict.status, score: verdict.score, transaction: paid.hash, balance: (await token.balanceOf(player)).toString(),
  verifyMs: verified - start, payoutMs: finished - verified
};
await server.close();
chain.stop();

const full = playRun(PROFILES.nasladowca, 600001, 600002);
const packed = gzipSync(full.log);
const calldataGas = packed.reduce((sum, byte) => sum + (byte === 0 ? 10 : 40), 21000);
saveCsv('gas.csv', rows);
const summary = {
  deployGas: Number(deployed.gasUsed),
  first: describe(rows.filter((r) => r.kind === 'pierwsza').map((r) => r.gas)),
  next: describe(rows.filter((r) => r.kind === 'kolejna').map((r) => r.gas)),
  storingLogOnChainGas: { bytes: packed.length, calldataGas },
  fullPath: pathResult
};
saveJson('gas.json', summary);
console.log(JSON.stringify(summary, null, 1));
