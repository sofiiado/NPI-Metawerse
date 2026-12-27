import { verifyRun } from '../../verifier/verify.js';
import { toBase64, fromBase64 } from '../../sim/recording.js';

const post = async (url, body) => {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Serwer odrzucił żądanie');
  return data;
};

const local = {
  online: false,
  async begin() {
    return { runId: null, seed: crypto.getRandomValues(new Uint32Array(1))[0] };
  },
  async submit(session, run) {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return verifyRun({ seed: session.seed, log: fromBase64(run.log), claim: run.claim });
  }
};

const remote = (info) => ({
  online: true,
  info,
  begin: (player) => post('/api/sessions', { player }),
  submit: (session, run) => post('/api/runs', { runId: session.runId, ...run }),
  claim: (runId) => post('/api/claims', { runId }),
  balance: async (player) => BigInt((await post('/api/hall/balance', { player })).balance),
  fee: (player) => post('/api/hall/fee', { player }),
  async plant(hash) {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await post('/api/hall/plants', { hash })).plant;
      } catch (error) {
        if (attempt >= 5) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      }
    }
  },
  market: () => post('/api/market', {}),
  refreshMarket: () => post('/api/market/refresh', {}),
  finds: async (player) => (await post('/api/market/finds', { player })).finds,
  keep: (runId) => post('/api/market/keep', { runId }),
  live: () => new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/hall/live`)
});

export const encodeRun = (bytes, claim) => ({ log: toBase64(bytes), claim });

export async function connect() {
  if (__DEMO__) return local;
  try {
    const response = await fetch('/api/info');
    if (!response.ok) return local;
    return remote(await response.json());
  } catch {
    return local;
  }
}
