import { writeFileSync } from 'node:fs';
import { JsonRpcProvider, Wallet, computeAddress } from 'ethers';
import { deployMine } from './deployment.js';
import { requireKey, run } from './keys.js';

await run(async () => {
  const owner = requireKey('OWNER_KEY');
  const verifier = requireKey('VERIFIER_KEY');
  if (!process.env.RPC_URL) throw new Error('Uzupełnij RPC_URL w pliku .env');
  const provider = new JsonRpcProvider(process.env.RPC_URL);
  try {
    const result = await deployMine(new Wallet(owner, provider), computeAddress(verifier));
    writeFileSync(new URL('../deployment.json', import.meta.url), JSON.stringify(result, null, 2));
    console.log(result);
  } finally {
    provider.destroy();
  }
});
