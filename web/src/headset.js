import { KEY } from '../../sim/simulation.js';

const TURN = 65536;
const SNAP = Math.PI / 6;
const DEAD = 0.35;

export async function headsetReady() {
  try {
    return Boolean(await navigator.xr?.isSessionSupported('immersive-vr'));
  } catch {
    return false;
  }
}

export function createHeadset({ stage, onEnd, onTrigger }) {
  let session = null;
  let snapped = false;
  let pressed = false;

  return {
    get active() {
      return Boolean(session);
    },
    async begin() {
      const next = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
      session = next;
      next.addEventListener('end', () => {
        session = null;
        stage.surface();
        onEnd();
      });
      await stage.immerse(next);
    },
    end: () => session?.end(),
    steer(player) {
      let keys = 0;
      let trigger = false;
      for (const source of session?.inputSources ?? []) {
        const pad = source.gamepad;
        if (!pad) continue;
        const [, , x = 0, y = 0] = pad.axes;
        trigger ||= Boolean(pad.buttons[0]?.pressed);
        if (source.handedness === 'right') {
          if (Math.abs(x) > 0.7 && !snapped) stage.heading -= Math.sign(x) * SNAP;
          snapped = Math.abs(x) > (snapped ? DEAD : 0.7);
          continue;
        }
        if (y < -DEAD) keys |= KEY.FORWARD;
        if (y > DEAD) keys |= KEY.BACK;
        if (x < -DEAD) keys |= KEY.LEFT;
        if (x > DEAD) keys |= KEY.RIGHT;
      }
      if (trigger && !pressed) onTrigger();
      pressed = trigger;
      const { forward } = stage.sight();
      const wanted = (Math.atan2(-forward.x, -forward.z) / (Math.PI * 2)) * TURN;
      let turn = wanted - player.yaw;
      turn -= Math.round(turn / TURN) * TURN;
      return { turn: Math.max(-8191, Math.min(8191, Math.trunc(turn))), keys };
    }
  };
}
