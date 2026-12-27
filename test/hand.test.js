import test from 'node:test';
import assert from 'node:assert/strict';
import { createHand } from '../web/src/hand.js';

const part = (timeStamp, movementX, movementY = 0) => ({ timeStamp, movementX, movementY });

test('ruchy z jednej klatki trafiają do kroków według czasu zdarzenia', () => {
  const hand = createHand(() => 1);
  hand.push({ ...part(30, 6), getCoalescedEvents: () => [part(10, 1), part(20, 2), part(30, 3)] });
  assert.equal(hand.take(16)[0], -1);
  assert.equal(hand.waiting()[0], -5);
  assert.equal(hand.take(33)[0], -5);
  assert.equal(hand.take(100)[0], 0);
});

test('suma ruchu zgadza się też bez pełnej listy zdarzeń', () => {
  const hand = createHand(() => 2);
  hand.push({ ...part(30, 6, 1), getCoalescedEvents: () => [part(10, 1), part(20, 2)] });
  hand.push(part(40, 5, 1));
  assert.deepEqual(hand.take(50), [-22, -4]);
});
