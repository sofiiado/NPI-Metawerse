import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../detector/classify.js';

const human = { episodes: 40, reactionMedianMs: 450, reactionSpreadMs: 60, centering: 0.6, straightness: 0.9, peakShare: 0.3, burst: 0.4, constantSpeed: 0 };

test('jedna silna cecha kieruje do sprawdzenia, a dwie odrzucają', () => {
  assert.equal(classify(human).verdict, 'human');
  assert.equal(classify({ ...human, burst: 1 }).verdict, 'review');
  assert.equal(classify({ ...human, reactionMedianMs: 60 }).verdict, 'review');
  assert.equal(classify({ ...human, burst: 1, straightness: 1 }).verdict, 'bot');
});
