import assert from 'node:assert/strict';
import test from 'node:test';

import { chooseProblemAngle } from './problem-sampling.ts';
import { createProblemStats } from './problems.ts';

const themeStats = (attempts, solved) => ({ attempts, solved, totalResponseMs: 0, points: 0 });
const randomSequence = (...values) => {
  let index = 0;
  return () => values[index++];
};

test('general puzzles remain the majority of the sampling mix', () => {
  const stats = createProblemStats();
  assert.equal(chooseProblemAngle(stats, randomSequence(0)), null);
  assert.equal(chooseProblemAngle(stats, randomSequence(0.649)), null);
});

test('weakness sampling favors established low-accuracy themes', () => {
  const stats = {
    ...createProblemStats(),
    attempted: 12,
    solved: 8,
    themes: {
      deflection: themeStats(4, 1),
      defensiveMove: themeStats(7, 3),
      pin: themeStats(7, 6),
      hangingPiece: themeStats(1, 0),
    },
  };
  assert.equal(chooseProblemAngle(stats, randomSequence(0.7, 0)), 'defensiveMove');
  assert.equal(chooseProblemAngle(stats, randomSequence(0.7, 0.99)), 'deflection');
});

test('a single miss cannot become an established weakness', () => {
  const stats = {
    ...createProblemStats(),
    attempted: 4,
    solved: 3,
    themes: { hangingPiece: themeStats(1, 0) },
  };
  assert.equal(chooseProblemAngle(stats, randomSequence(0.7)), null);
});

test('exploration selects an underplayed theme without narrowing the general share', () => {
  const stats = createProblemStats();
  const angle = chooseProblemAngle(stats, randomSequence(0.95, 0));
  assert.equal(angle, 'advancedPawn');
  assert.equal(chooseProblemAngle(stats, randomSequence(0.3)), null);
});

test('themes seen in either of the last two puzzles are not targeted', () => {
  const stats = {
    ...createProblemStats(),
    attempted: 6,
    solved: 4,
    themes: { deflection: themeStats(4, 1) },
    recent: [{ themes: ['advancedPawn'] }, { themes: ['deflection'] }],
  };
  assert.equal(chooseProblemAngle(stats, randomSequence(0.7)), null);
  assert.equal(chooseProblemAngle(stats, randomSequence(0.95, 0)), 'attraction');
});

test('invalid random draws fail explicitly', () => {
  assert.throws(() => chooseProblemAngle(createProblemStats(), () => 1), /random value/);
});
