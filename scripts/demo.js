import { writeFileSync } from 'node:fs';
import { startChain, testWallet } from './chain.js';
import { deployMine } from './deployment.js';
import { startServer } from '../verifier/server.js';

const chain = await startChain();
const owner = testWallet(0, chain.provider);
const verifier = testWallet(1, chain.provider);
const relayer = testWallet(2, chain.provider);
const deployment = await deployMine(owner, verifier.address);
writeFileSync(new URL('../deployment.json', import.meta.url), JSON.stringify(deployment, null, 2));
const server = await startServer({ rpc: chain.rpc, deployment, verifierKey: verifier.privateKey, relayerKey: relayer.privateKey });
console.log(`Kopalnia: ${deployment.mine}\nOkruch:   ${deployment.token}\nGra:      http://localhost:${server.port}`);
process.on('SIGINT', async () => {
  await server.close();
  chain.stop();
  process.exit(0);
});
