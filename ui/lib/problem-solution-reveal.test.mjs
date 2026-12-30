import assert from 'node:assert/strict';
import test from 'node:test';

import { getSolutionRevealAction } from './problem-solution-reveal.ts';

test('a multi-move solution reveals one solver move in three clicks before the next reply', () => {
  const solution = ['h3d7', 'g8f7', 'h1h7', 'g7h7', 'd7f7'];
  for (const index of [0, 2, 4]) {
    assert.deepEqual(getSolutionRevealAction(solution, index, 'none'), { kind: 'piece', move: solution[index] });
    assert.deepEqual(getSolutionRevealAction(solution, index, 'piece'), { kind: 'arrow', move: solution[index] });
    assert.deepEqual(getSolutionRevealAction(solution, index, 'arrow'), { kind: 'play', move: solution[index] });
  }
  assert.deepEqual(getSolutionRevealAction(solution, 1, 'opponent'), { kind: 'wait' });
  assert.deepEqual(getSolutionRevealAction(solution, solution.length, 'none'), { kind: 'complete' });
});

test('a promotion stays part of the move until the third click', () => {
  assert.deepEqual(getSolutionRevealAction(['a7a8q'], 0, 'arrow'), { kind: 'play', move: 'a7a8q' });
});

test('invalid replay indexes fail explicitly', () => {
  assert.throws(() => getSolutionRevealAction(['e2e4'], -1, 'none'), /invalid move index/);
  assert.throws(() => getSolutionRevealAction(['e2e4'], 2, 'piece'), /invalid move index/);
  assert.throws(() => getSolutionRevealAction(['e2e4'], 0.5, 'arrow'), /invalid move index/);
});
