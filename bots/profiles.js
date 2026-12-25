export const PROFILES = {
  skokowy: { reaction: [0, 0], turn: 'snap', spread: 0, tremor: 0 },
  liniowy: { reaction: [4, 0], turn: 'linear', speed: 260, spread: 0, tremor: 0 },
  plynny: { reaction: [10, 0], turn: 'ease', gain: 0.22, spread: 0, tremor: 0 },
  zaszumiony: { reaction: [11, 3], turn: 'ease', gain: 0.18, gainJitter: 0.06, spread: 0.25, tremor: 6 },
  nasladowca: { reaction: [15, 4.5], turn: 'jerk', duration: [15, 5], curve: 0.16, spread: 0.55, tremor: 7, overshoot: 0.1 }
};
