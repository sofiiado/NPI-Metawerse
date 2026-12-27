import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, NonceManager, Wallet } from 'ethers';
import { readKey, requireKey, run } from '../scripts/keys.js';
import { createPool } from './pool.js';
import { createService, Refusal } from './service.js';
import { domainOf } from './voucher.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const BODY_LIMIT = 1024 * 1024;

async function readBody(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > BODY_LIMIT) throw new Refusal(413, 'Zgłoszenie jest za duże');
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw new Refusal(400, 'Nieprawidłowy JSON');
  }
}

export function startServer({ rpc, deployment, verifierKey, relayerKey, port = 8787, workers = 2, records = join(root, 'data/server') }) {
  const provider = new JsonRpcProvider(rpc);
  const { abi } = JSON.parse(readFileSync(join(root, 'artifacts/Kopalnia.json'), 'utf8'));
  const pool = createPool(workers);
  let relay = null;
  if (relayerKey) {
    const payer = new NonceManager(new Wallet(relayerKey, provider));
    const mine = new Contract(deployment.mine, abi, payer);
    relay = async (voucher, signature) => {
      try {
        const tx = await mine.claim(voucher, signature);
        await tx.wait();
        return tx.hash;
      } catch (error) {
        payer.reset();
        throw error;
      }
    };
  }
  const save = async (record) => {
    try {
      await mkdir(records, { recursive: true });
      await writeFile(join(records, `${record.runId}.json`), JSON.stringify(record));
    } catch (error) {
      console.error(`Nie zapisano przebiegu ${record.runId}: ${error.message}`);
    }
  };
  const service = createService({ signer: new Wallet(verifierKey), domain: domainOf(deployment.chainId, deployment.mine), pool, relay, save });
  const info = { network: deployment.network, chainId: deployment.chainId, mine: deployment.mine, token: deployment.token, relay: Boolean(relay), abi };
  const routes = {
    'POST /api/sessions': (body) => service.begin(body.player),
    'POST /api/runs': (body) => service.submit(body),
    'POST /api/claims': (body) => service.claim(body)
  };

  const server = http.createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && pathname === '/api/info') return send(200, info);
      const route = routes[`${request.method} ${pathname}`];
      if (route) return send(200, await route(await readBody(request)));
      if (request.method !== 'GET' || pathname.startsWith('/api/')) throw new Refusal(404, 'Nie ma takiego adresu');
      const file = normalize(join(root, 'dist', pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
      if (!file.startsWith(join(root, 'dist'))) throw new Refusal(403, 'Brak dostępu');
      const content = await readFile(file).catch(() => { throw new Refusal(404, 'Nie ma takiego pliku'); });
      response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      return response.end(content);
    } catch (error) {
      if (!(error instanceof Refusal)) console.error(error);
      return send(error.status ?? 500, { error: error instanceof Refusal ? error.message : 'Błąd serwera' });
    }
  });
  return new Promise((resolve) => {
    server.listen(port, () => resolve({
      port: server.address().port,
      close: async () => {
        server.close();
        provider.destroy();
        await pool.close();
      }
    }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run(async () => {
    const { RPC_URL, PORT } = process.env;
    if (!RPC_URL) throw new Error('Uzupełnij RPC_URL w pliku .env');
    const verifierKey = requireKey('VERIFIER_KEY');
    const relayerKey = readKey('RELAYER_KEY');
    const file = join(root, 'deployment.json');
    if (!existsSync(file)) throw new Error('Brak pliku deployment.json. Najpierw uruchom npm run deploy');
    const deployment = JSON.parse(readFileSync(file, 'utf8'));
    const running = await startServer({ rpc: RPC_URL, deployment, verifierKey, relayerKey, port: Number(PORT ?? 8787) });
    console.log(`Gra i weryfikator: http://localhost:${running.port}`);
  });
}
