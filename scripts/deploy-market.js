import { readFileSync, writeFileSync } from 'node:fs';
import { JsonRpcProvider, Wallet } from 'ethers';
import { deployMarket } from './deployment.js';
import { requireKey, run } from './keys.js';

await run(async () => {
  const file = new URL('../deployment.json', import.meta.url);
  const deployment = JSON.parse(readFileSync(file, 'utf8'));
  if (deployment.market && !process.argv.includes('--nowy')) throw new Error(`Targ jest już wdrożony: ${deployment.market}`);
  if (!process.env.RPC_URL) throw new Error('Uzupełnij RPC_URL w pliku .env');
  const provider = new JsonRpcProvider(process.env.RPC_URL);
  try {
    const { chainId } = await provider.getNetwork();
    if (Number(chainId) !== Number(deployment.chainId)) throw new Error('RPC_URL wskazuje inną sieć niż plik deployment.json');
    console.log('Wdrażam targ. To potrwa do minuty.');
    const result = { ...deployment, ...await deployMarket(new Wallet(requireKey('OWNER_KEY'), provider), deployment.mine) };
    writeFileSync(file, JSON.stringify(result, null, 2));
    console.log(`Targ:       ${result.market}\nTransakcja: ${result.marketTransaction}\nUruchom teraz npm run server`);
  } finally {
    provider.destroy();
  }
});
