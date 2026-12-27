import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BLOCK_LIMIT, cidOf, digestOf, isCid } from '../market/cid.js';

export function createStorage({ folder, api = null, wait = 3000 }) {
  const call = (path, init = {}) => fetch(`${api}/api/v0/${path}`, { method: 'POST', signal: AbortSignal.timeout(wait), ...init });

  async function pin(bytes, cid) {
    if (!api) return false;
    try {
      const body = new FormData();
      body.append('file', new Blob([bytes]), 'przebieg.bin');
      const response = await call('add?cid-version=1&raw-leaves=true&pin=true', { body });
      return response.ok && (await response.json()).Hash === cid;
    } catch {
      return false;
    }
  }

  return {
    async put(bytes) {
      if (bytes.length === 0 || bytes.length > BLOCK_LIMIT) throw new Error('Zapis ma nieprawidłową długość');
      const cid = cidOf(bytes);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, cid), bytes);
      return { cid, digest: digestOf(bytes), pinned: await pin(bytes, cid) };
    },
    async get(cid) {
      if (!isCid(cid)) return null;
      const own = await readFile(join(folder, cid)).catch(() => null);
      if (own && cidOf(own) === cid) return own;
      if (!api) return null;
      try {
        const response = await call(`cat?arg=${cid}&length=${BLOCK_LIMIT + 1}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        return response.ok && cidOf(bytes) === cid ? bytes : null;
      } catch {
        return null;
      }
    }
  };
}
