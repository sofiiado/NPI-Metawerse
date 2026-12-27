const ramp = (value, clean, suspect) => {
  const t = (value - clean) / (suspect - clean);
  return t < 0 ? 0 : t > 1 ? 1 : t;
};

export const MIN_EPISODES = 6;
export const REJECT_AT = 0.7;
export const REVIEW_AT = 0.45;
export const STRONG_SIGNAL = 0.5;
export const MIN_STRONG = 2;

export const RULES = [
  { id: 'reactionMedianMs', label: 'Czas reakcji na zmianę celu', weight: 0.9, clean: 150, suspect: 90 },
  { id: 'reactionSpreadMs', label: 'Zmienność czasu reakcji', weight: 0.6, clean: 25, suspect: 8 },
  { id: 'centering', label: 'Odchylenie od środka celu', weight: 0.75, clean: 0.2, suspect: 0.06 },
  { id: 'straightness', label: 'Prostota toru celowania', weight: 0.5, clean: 0.93, suspect: 0.985 },
  { id: 'peakShare', label: 'Skokowość ruchu', weight: 0.7, clean: 0.4, suspect: 0.75 },
  { id: 'burst', label: 'Gwałtowność startu ruchu', weight: 0.7, clean: 0.65, suspect: 0.92 },
  { id: 'constantSpeed', label: 'Stała prędkość obrotu', weight: 0.7, clean: 0.15, suspect: 0.4 }
];

export function classify(features, rules = RULES) {
  if (features.episodes < MIN_EPISODES) return { verdict: 'insufficient', suspicion: null, signals: [] };
  const signals = rules.map((rule) => ({
    id: rule.id,
    label: rule.label,
    value: features[rule.id],
    suspicion: ramp(features[rule.id], rule.clean, rule.suspect)
  }));
  const human = signals.reduce((p, s, i) => p * (1 - rules[i].weight * s.suspicion), 1);
  const suspicion = 1 - human;
  let verdict = 'human';
  const strong = signals.filter((s) => s.suspicion > STRONG_SIGNAL).length;
  if (suspicion >= REJECT_AT && strong >= MIN_STRONG) verdict = 'bot';
  else if (suspicion >= REVIEW_AT) verdict = 'review';
  return { verdict, suspicion, signals };
}
