import { writeFileSync } from 'node:fs';
import { JsonRpcProvider, Wallet, computeAddress } from 'ethers';
import { deployMine } from './deployment.js';

const { RPC_URL, OWNER_KEY, VERIFIER_KEY } = process.env;
if (!RPC_URL || !OWNER_KEY || !VERIFIER_KEY) {
  console.error('Ustaw RPC_URL, OWNER_KEY i VERIFIER_KEY w pliku .env');
  process.exit(1);
}
const provider = new JsonRpcProvider(RPC_URL);
const result = await deployMine(new Wallet(OWNER_KEY, provider), computeAddress(VERIFIER_KEY));
writeFileSync(new URL('../deployment.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(result);
provider.destroy();
