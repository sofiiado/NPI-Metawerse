export const RULES_V1 = [
  { id: 'reactionMedianMs', weight: 0.9, clean: 150, suspect: 90 },
  { id: 'reactionDeviationMs', weight: 0.6, clean: 35, suspect: 12 },
  { id: 'centering', weight: 0.75, clean: 0.2, suspect: 0.06 },
  { id: 'straightness', weight: 0.5, clean: 0.93, suspect: 0.985 },
  { id: 'peakShare', weight: 0.7, clean: 0.4, suspect: 0.75 },
  { id: 'constantSpeed', weight: 0.7, clean: 0.15, suspect: 0.4 }
];
