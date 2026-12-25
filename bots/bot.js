import { createRandom } from '../sim/math.js';
import { EYE_HEIGHT, KEY } from '../sim/simulation.js';

const RAD = 65536 / (2 * Math.PI);

const wrap = (u) => {
  const v = ((u % 65536) + 65536) % 65536;
  return v > 32768 ? v - 65536 : v;
};

export function createBot(profile, seed) {
  const random = createRandom(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const skipped = new Map();
  let target = -1;
  let segment = -1;
  let wait = 0;
  let offset = [0, 0];
  let plan = null;
  let best = 1e9;
  let stalled = 0;
  let strafe = 1;
  let carry = [0, 0];

  function choose(sim) {
    const p = sim.player;
    let pick = -1;
    let cost = 1e9;
    for (const d of sim.world.deposits) {
      if (!d.alive || (skipped.get(d.id) ?? -1) > sim.state.tick) continue;
      const c = Math.hypot(d.x - p.x, (d.y - p.y - 1) * 2, d.z - p.z) + (d.hidden ? 6 : 0);
      if (c < cost) {
        cost = c;
        pick = d.id;
      }
    }
    return pick;
  }

  function retarget() {
    wait = Math.max(0, Math.round(profile.reaction[0] + normal() * profile.reaction[1]));
    const a = random() * 2 * Math.PI;
    const r = profile.spread * Math.sqrt(random());
    offset = [Math.cos(a) * r, Math.sin(a) * r];
    plan = null;
  }

  function steer(dy, dp) {
    const gap = Math.hypot(dy, dp);
    if (profile.turn === 'snap') return [dy, dp];
    if (profile.turn === 'linear') {
      const k = gap > profile.speed ? profile.speed / gap : 1;
      return [dy * k, dp * k];
    }
    if (profile.turn === 'ease') {
      const g = Math.min(0.9, Math.max(0.03, profile.gain + normal() * (profile.gainJitter ?? 0)));
      return [dy * g, dp * g];
    }
    if (!plan && gap > 180) {
      const length = Math.max(8, Math.round(profile.duration[0] + normal() * profile.duration[1] + Math.log2(1 + gap / 400) * 3));
      plan = { at: 0, length, bend: normal() * profile.curve, reach: 1 + normal() * profile.overshoot };
    }
    if (!plan) return [dy * 0.06, dp * 0.06];
    const s = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const now = s(plan.at / plan.length);
    const then = s((plan.at + 1) / plan.length);
    plan.at += 1;
    const k = Math.min(1.1, ((then - now) / Math.max(0.02, 1 - now)) * plan.reach);
    const side = plan.bend * Math.sin((Math.PI * plan.at) / plan.length) * k;
    if (plan.at >= plan.length) plan = null;
    return [dy * k - dp * side, dp * k + dy * side];
  }

  return function decide(sim) {
    const p = sim.player;
    const deposits = sim.world.deposits;
    if (target < 0 || !deposits[target].alive || stalled > 720) {
      if (stalled > 720) skipped.set(target, sim.state.tick + 3000);
      target = choose(sim);
      segment = -1;
      best = 1e9;
      stalled = 0;
      if (target < 0) return [0, 0, 0];
    }
    const d = deposits[target];
    if (d.segment !== segment) {
      segment = d.segment;
      retarget();
    }
    const x = d.x + d.ox - p.x;
    const y = d.y + d.oy - p.y - EYE_HEIGHT;
    const z = d.z + d.oz - p.z;
    const flat = Math.hypot(x, z);
    const distance = Math.hypot(flat, y);
    const size = (0.2 / distance) * RAD;
    let yaw = Math.atan2(-x, -z) * RAD + offset[0] * size;
    let pitch = Math.atan2(y, flat) * RAD + offset[1] * size;
    const close = distance < 3.4;
    let keys = 0;
    if (!close) {
      keys |= KEY.FORWARD;
      if (distance > 9) keys |= KEY.SPRINT;
      if (distance < best - 0.4) {
        best = distance;
        stalled = 0;
      } else {
        stalled += 1;
      }
      if (stalled > 50) {
        const phase = Math.floor(stalled / 40) % 4;
        pitch = [pitch, 0, -4200, 2600][phase];
        if (stalled % 80 === 60) keys |= KEY.JUMP;
        if (stalled > 240) keys |= strafe > 0 ? KEY.LEFT : KEY.RIGHT;
        if (stalled % 240 === 0) strafe = -strafe;
      }
      const aim = sim.state.aim;
      if (aim.kind === 'rock' && aim.distance < 2.6) keys |= KEY.MINE;
    } else {
      const aim = sim.state.aim;
      if (aim.kind !== 'none') keys |= KEY.MINE;
      if (aim.kind === 'none' || (aim.kind === 'rock' && distance > 1.6)) keys |= KEY.FORWARD;
      stalled += 1;
    }
    if (wait > 0) {
      wait -= 1;
      const t = profile.tremor;
      return [Math.round(normal() * t), Math.round(normal() * t), close ? KEY.MINE : keys];
    }
    const move = steer(wrap(yaw - p.yaw), pitch - p.pitch);
    const ty = move[0] + normal() * profile.tremor + carry[0];
    const tp = move[1] + normal() * profile.tremor + carry[1];
    const turn = Math.max(-8191, Math.min(8191, Math.round(ty)));
    const tilt = Math.max(-8191, Math.min(8191, Math.round(tp)));
    carry = [ty - Math.round(ty), tp - Math.round(tp)];
    return [turn, tilt, keys];
  };
}
