import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, Wallet } from 'ethers';
import { artifact } from './deployment.js';
import { requireKey, run } from './keys.js';

export async function rotateVerifier({ rpc, ownerKey, mine, envFile }) {
  const text = readFileSync(envFile, 'utf8');
  if (!/^VERIFIER_KEY=.*$/m.test(text)) throw new Error('W pliku .env brakuje wiersza VERIFIER_KEY');
  const provider = new JsonRpcProvider(rpc);
  try {
    const contract = new Contract(mine, artifact('Kopalnia').abi, new Wallet(ownerKey, provider));
    const previous = await contract.verifier();
    const next = Wallet.createRandom();
    const tx = await contract.setVerifier(next.address);
    await tx.wait();
    writeFileSync(envFile, text.replace(/^VERIFIER_KEY=[^\r\n]*/m, `VERIFIER_KEY=${next.privateKey}`));
    return { previous, current: next.address, transaction: tx.hash };
  } finally {
    provider.destroy();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run(async () => {
    const { mine } = JSON.parse(readFileSync(new URL('../deployment.json', import.meta.url), 'utf8'));
    const result = await rotateVerifier({
      rpc: process.env.RPC_URL, ownerKey: requireKey('OWNER_KEY'), mine, envFile: fileURLToPath(new URL('../.env', import.meta.url))
    });
    console.log(`Poprzedni weryfikator: ${result.previous}\nNowy weryfikator:      ${result.current}\nTransakcja:            ${result.transaction}\nNowy klucz zapisano w pliku .env. Uruchom serwer ponownie.`);
  });
}
