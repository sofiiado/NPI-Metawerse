const sorted = (v) => [...v].sort((a, b) => a - b);

export function quantile(values, q) {
  if (values.length === 0) return 0;
  const s = sorted(values);
  const at = (s.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return s[lo] + (s[hi] - s[lo]) * (at - lo);
}

const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

const deviation = (v) => {
  const m = mean(v);
  return v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / (v.length - 1)) : 0;
};

const toMs = (ticks) => (ticks * 1000) / 60;

export function extractFeatures(telemetry) {
  const { episodes, speeds } = telemetry;
  const onsets = episodes.filter((e) => e.onset >= 0).map((e) => e.onset);
  const straightness = episodes.map((e) => Math.min(1, Math.max(0, e.gap - e.entry * e.size) / Math.max(1, e.path)));
  const steady = episodes.filter((e) => e.steady.length > 4).map((e) => quantile(e.steady, 0.5));
  const peakShare = episodes.map((e) => (e.path > 0 ? Math.max(...e.trace) / e.path : 0));
  const burst = episodes.filter((e) => e.trace.length > 1).map((e) => {
    let rise = e.trace[0];
    for (let i = 1; i < e.trace.length; i++) rise = Math.max(rise, e.trace[i] - e.trace[i - 1]);
    return rise / Math.max(1, ...e.trace);
  });
  let moving = 0;
  let equal = 0;
  for (let i = 1; i < speeds.length; i++) {
    if (speeds[i] < 60) continue;
    moving += 1;
    if (Math.abs(speeds[i] - speeds[i - 1]) <= speeds[i] * 0.01) equal += 1;
  }
  return {
    episodes: episodes.length,
    reactionMedianMs: toMs(quantile(onsets, 0.5)),
    reactionSpreadMs: toMs((quantile(onsets, 0.75) - quantile(onsets, 0.25)) / 1.349),
    reactionDeviationMs: toMs(deviation(onsets)),
    straightness: quantile(straightness, 0.5),
    centering: quantile(steady, 0.5),
    peakShare: quantile(peakShare, 0.5),
    burst: quantile(burst, 0.5),
    constantSpeed: moving > 0 ? equal / moving : 0
  };
}
