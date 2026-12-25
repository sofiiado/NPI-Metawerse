import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HDNodeWallet, JsonRpcProvider, Mnemonic } from 'ethers';

const PHRASE = 'test test test test test test test test test test test junk';
const root = fileURLToPath(new URL('..', import.meta.url));

export function testWallet(index, provider) {
  return HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(PHRASE), `m/44'/60'/0'/0/${index}`).connect(provider);
}

export async function startChain(port = 8545) {
  const child = spawn(process.execPath, ['node_modules/hardhat/internal/cli/bootstrap.js', 'node', '--port', String(port)], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HARDHAT_DISABLE_TELEMETRY_PROMPT: 'true' }
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => String(d).includes('Started HTTP') && resolve());
    child.once('exit', (code) => reject(new Error(`Sieć lokalna zakończyła się kodem ${code}`)));
  });
  const rpc = `http://127.0.0.1:${port}`;
  const provider = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
  return { rpc, provider, stop: () => { provider.destroy(); child.removeAllListeners(); child.kill(); } };
}
