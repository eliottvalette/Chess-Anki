import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { getLegalMoveSquareStyles } from './board-move-highlights.ts';

test('highlights legal destinations for different piece types', () => {
  const game = new Chess();
  assert.deepEqual(Object.keys(getLegalMoveSquareStyles(game, 'e2')).sort(), ['e2', 'e3', 'e4']);
  assert.deepEqual(Object.keys(getLegalMoveSquareStyles(game, 'g1')).sort(), ['f3', 'g1', 'h3']);
  assert.deepEqual(Object.keys(getLegalMoveSquareStyles(game, 'e7')), ['e7']);
});

test('distinguishes capture destinations and respects check', () => {
  const game = new Chess('4k3/8/8/8/8/3p4/4P3/4K3 w - - 0 1');
  const pawnStyles = getLegalMoveSquareStyles(game, 'e2');
  assert.deepEqual(Object.keys(pawnStyles).sort(), ['d3', 'e2', 'e3', 'e4'].sort());
  assert.ok(pawnStyles.d3.background?.includes('radial-gradient'));
  assert.ok(pawnStyles.d3.boxShadow);
  assert.equal(pawnStyles.e3.boxShadow, undefined);

  const checked = new Chess('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1');
  assert.deepEqual(Object.keys(getLegalMoveSquareStyles(checked, 'e1')).sort(), ['d1', 'e1', 'e2', 'f1']);
});
