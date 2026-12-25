const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

export function createAudio() {
  let ctx = null;
  let master = null;
  let echo = null;
  let drill = null;
  let muted = false;
  let note = 0;
  let nextDrip = 0;

  const noise = (seconds) => {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buffer;
  };

  function begin() {
    if (ctx) {
      ctx.resume();
      return;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    ctx = new Context();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    const impulse = ctx.createBuffer(2, ctx.sampleRate * 3.2, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = impulse.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2);
    }
    echo = ctx.createConvolver();
    echo.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    echo.connect(wet).connect(master);

    for (const [f, g] of [[55, 0.05], [82.4, 0.035], [110.3, 0.022], [164.6, 0.011]]) {
      const o = ctx.createOscillator();
      const a = ctx.createGain();
      const l = ctx.createOscillator();
      const lg = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      a.gain.value = g;
      l.frequency.value = 0.04 + Math.random() * 0.06;
      lg.gain.value = g * 0.6;
      l.connect(lg).connect(a.gain);
      o.connect(a).connect(echo);
      a.connect(master);
      o.start();
      l.start();
    }

    const source = ctx.createBufferSource();
    source.buffer = noise(2);
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 320;
    band.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 74;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.14;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 520;
    source.connect(band).connect(gain);
    hum.connect(humGain).connect(low).connect(gain);
    gain.connect(master);
    gain.connect(echo);
    source.start();
    hum.start();
    drill = { gain, band, hum };
  }

  function tone(frequency, length, level, type = 'sine', bend = 1) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(frequency, t);
    o.frequency.exponentialRampToValueAtTime(frequency * bend, t + length);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g);
    g.connect(master);
    g.connect(echo);
    o.start(t);
    o.stop(t + length + 0.05);
  }

  const chime = (step, level) => {
    const f = 523.25 * Math.pow(2, SCALE[step % SCALE.length] / 12);
    tone(f, 1.6, level);
    tone(f * 2.76, 0.7, level * 0.28);
    tone(f * 5.4, 0.3, level * 0.12);
  };

  return {
    begin,
    mute(value) {
      muted = value;
      if (master) master.gain.setTargetAtTime(value ? 0 : 0.6, ctx.currentTime, 0.05);
    },
    drill(active, kind, onCore) {
      if (!drill) return;
      const t = ctx.currentTime;
      drill.gain.gain.setTargetAtTime(active ? (kind === 'none' ? 0.05 : 0.17) : 0, t, 0.04);
      drill.band.frequency.setTargetAtTime(kind === 'deposit' ? (onCore ? 2100 : 1100) : 330, t, 0.05);
      drill.hum.frequency.setTargetAtTime(kind === 'deposit' ? (onCore ? 148 : 98) : 74, t, 0.05);
    },
    crack(combo) {
      note = combo;
      chime(note, 0.13);
    },
    shatter() {
      [0, 2, 4, 6].forEach((n, i) => setTimeout(() => chime(note + n, 0.1), i * 70));
    },
    pulse() {
      tone(180, 1.5, 0.22, 'sine', 3.4);
      tone(90, 1.1, 0.2, 'triangle', 1.6);
    },
    update(time) {
      if (!ctx || time < nextDrip) return;
      nextDrip = time + 1.2 + Math.random() * 4.5;
      tone(900 + Math.random() * 900, 0.14, 0.03, 'sine', 1.7);
    }
  };
}
