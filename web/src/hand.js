export function createHand(unitsPerPixel) {
  let moves = [];

  const add = (time, x, y) => {
    if (x === 0 && y === 0) return;
    const k = unitsPerPixel();
    moves.push({ time, turn: -x * k, tilt: -y * k });
  };

  return {
    push(event) {
      const parts = event.getCoalescedEvents?.() ?? [];
      let x = event.movementX;
      let y = event.movementY;
      for (const part of parts) {
        add(part.timeStamp, part.movementX, part.movementY);
        x -= part.movementX;
        y -= part.movementY;
      }
      add(event.timeStamp, x, y);
    },
    take(until) {
      const sum = [0, 0];
      const later = [];
      for (const m of moves) {
        if (m.time <= until) {
          sum[0] += m.turn;
          sum[1] += m.tilt;
        } else {
          later.push(m);
        }
      }
      moves = later;
      return sum;
    },
    waiting() {
      return moves.reduce((s, m) => [s[0] + m.turn, s[1] + m.tilt], [0, 0]);
    },
    clear() {
      moves = [];
    }
  };
}
