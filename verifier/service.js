import { randomBytes, randomInt } from 'node:crypto';
import { getAddress } from 'ethers';
import { TICK_RATE } from '../sim/simulation.js';
import { createVoucher, signVoucher } from './voucher.js';

export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SESSION_LIFE = 30 * 60 * 1000;
const OPEN_SESSIONS = 5;
const CLOCK_TOLERANCE = 0.97;

export function createService({ signer, domain, pool, relay, save = () => {}, now = Date.now }) {
  const sessions = new Map();

  const sweep = () => {
    for (const [id, s] of sessions) if (now() - s.startedAt > SESSION_LIFE * 2) sessions.delete(id);
  };

  return {
    begin(input) {
      sweep();
      let player;
      try {
        player = getAddress(input);
      } catch {
        throw new Refusal(400, 'Nieprawidłowy adres portfela');
      }
      let open = 0;
      for (const s of sessions.values()) if (s.player === player && s.state === 'open' && now() - s.startedAt < SESSION_LIFE) open += 1;
      if (open >= OPEN_SESSIONS) throw new Refusal(429, 'Zbyt wiele otwartych przebiegów');
      const runId = `0x${randomBytes(32).toString('hex')}`;
      const seed = randomInt(0, 2 ** 32);
      sessions.set(runId, { player, seed, startedAt: now(), state: 'open' });
      return { runId, seed };
    },

    async submit({ runId, log, claim }) {
      const session = sessions.get(runId);
      if (!session) throw new Refusal(404, 'Nieznany przebieg');
      if (session.state !== 'open') throw new Refusal(409, 'Przebieg został już zgłoszony');
      const elapsed = now() - session.startedAt;
      if (elapsed > SESSION_LIFE) throw new Refusal(410, 'Przebieg wygasł');
      if (typeof log !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(log) || !Number.isInteger(claim?.score) || typeof claim.digest !== 'string') {
        throw new Refusal(400, 'Niekompletne zgłoszenie');
      }
      session.state = 'checking';
      const bytes = new Uint8Array(Buffer.from(log, 'base64'));
      let result;
      try {
        result = await pool.run({ seed: session.seed, log: bytes, claim });
      } catch (error) {
        session.state = 'rejected';
        throw new Refusal(500, error.message);
      }
      if (result.ticks && elapsed < (result.ticks / TICK_RATE) * 1000 * CLOCK_TOLERANCE) {
        result = { status: 'mismatch', score: result.score, reason: 'Zapis jest dłuższy niż czas od rozpoczęcia gry' };
      }
      session.state = result.status === 'accepted' ? 'accepted' : 'rejected';
      save({ runId, player: session.player, seed: session.seed, elapsed, log, claim, result });
      if (result.status !== 'accepted') return result;
      session.voucher = createVoucher({ player: session.player, runId, log: bytes, seed: session.seed, score: result.score, now: now() });
      session.signature = await signVoucher(signer, domain, session.voucher);
      return { ...result, voucher: session.voucher, signature: session.signature };
    },

    async claim({ runId }) {
      const session = sessions.get(runId);
      if (!session?.voucher) throw new Refusal(404, 'Brak zatwierdzonego przebiegu');
      if (!relay) throw new Refusal(501, 'Serwer nie opłaca wypłat');
      if (session.state === 'paid') throw new Refusal(409, 'Tokeny zostały już wypłacone');
      session.state = 'paid';
      try {
        return { hash: await relay(session.voucher, session.signature) };
      } catch (error) {
        session.state = 'accepted';
        throw new Refusal(502, error.shortMessage ?? error.message);
      }
    }
  };
}

