import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createProblemStats,
  getProblemDifficulty,
  parseProblem,
  readProblemStats,
  recordProblemAttempt,
  scoreProblemAttempt,
} from './problems.ts';

const validPayload = {
  game: { id: 'Mn1kCgRs' },
  puzzle: {
    id: 'BTkoS',
    rating: 1716,
    fen: '1r4q1/pb4k1/1p1p2p1/2pP2P1/2Pb1P2/1P5Q/P5K1/7R w - - 1 1',
    solution: ['h3d7', 'g8f7', 'h1h7', 'g7h7', 'd7f7'],
    themes: ['deflection', 'clearance', 'endgame'],
  },
};

test('parseProblem checks every move in the multi-step solution', () => {
  const parsed = parseProblem(validPayload);
  assert.equal(parsed.solution.length, 5);
  assert.equal(parsed.sourceUrl, 'https://lichess.org/training/BTkoS');
  assert.throws(
    () => parseProblem({ ...validPayload, puzzle: { ...validPayload.puzzle, solution: ['h3d7', 'a1a8'] } }),
    /illegal solution move/,
  );
  assert.throws(
    () => parseProblem({ ...validPayload, puzzle: { ...validPayload.puzzle, fen: 'bad' } }),
    /invalid starting position/,
  );
  assert.throws(
    () => parseProblem({ ...validPayload, puzzle: { ...validPayload.puzzle, themes: 'fork' } }),
    /invalid themes/,
  );
});

test('parseProblem accepts a promotion and rejects a missing promotion choice', () => {
  const promotion = {
    puzzle: {
      id: 'Q4q5Z',
      rating: 1200,
      fen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
      solution: ['a7a8q'],
      themes: ['promotion'],
    },
  };
  assert.equal(parseProblem(promotion).solution[0], 'a7a8q');
  assert.throws(() => parseProblem({ puzzle: { ...promotion.puzzle, solution: ['a7a8'] } }), /illegal solution move/);
});

test('difficulty changes at each rating boundary', () => {
  assert.deepEqual([1199, 1200, 1399, 1400, 1599, 1600, 1799, 1800].map(getProblemDifficulty), [
    'easiest',
    'easier',
    'easier',
    'normal',
    'normal',
    'harder',
    'harder',
    'hardest',
  ]);
});

test('time affects points, while result and relative puzzle rating affect rating', () => {
  const fast = scoreProblemAttempt(1500, 1700, true, 1_000);
  const slow = scoreProblemAttempt(1500, 1700, true, 100_000);
  const missed = scoreProblemAttempt(1500, 1700, false, 1_000);
  assert.ok(fast.points > slow.points);
  assert.equal(fast.ratingDelta, slow.ratingDelta);
  assert.equal(missed.points, 0);
  assert.ok(missed.ratingDelta < 0);
  assert.ok(fast.ratingDelta > scoreProblemAttempt(1500, 1300, true, 1_000).ratingDelta);
});

test('attempts update every distinct theme once and duplicate events do not count twice', () => {
  const attempt = {
    id: 'attempt-1',
    problemId: 'BTkoS',
    rating: 1716,
    themes: ['fork', 'fork', 'middlegame'],
    correct: true,
    responseMs: 12000,
    points: 72,
    ratingDelta: 18,
    at: '2026-12-29T00:00:00.000Z',
  };
  const once = recordProblemAttempt(createProblemStats(), attempt);
  assert.equal(once.attempted, 1);
  assert.equal(once.themes.fork.attempts, 1);
  assert.equal(once.themes.middlegame.solved, 1);
  assert.equal(recordProblemAttempt(once, attempt), once);
  const twice = recordProblemAttempt(once, { ...attempt, id: 'attempt-2', correct: false, points: 0, ratingDelta: -8 });
  assert.equal(twice.attempted, 2);
  assert.equal(twice.streak, 0);
  assert.equal(twice.bestStreak, 1);
  assert.equal(twice.themes.fork.solved, 1);
});

test('saved progress rejects corruption rather than resetting silently', () => {
  assert.deepEqual(readProblemStats(null), createProblemStats());
  assert.throws(() => readProblemStats('{broken'), /not valid JSON/);
  assert.throws(() => readProblemStats('{"version":2}'), /unsupported format/);
  assert.throws(
    () => readProblemStats(JSON.stringify({ ...createProblemStats(), themes: { fork: { attempts: -1 } } })),
    /invalid statistics/,
  );
  assert.throws(
    () => readProblemStats(JSON.stringify({ ...createProblemStats(), attempted: 1, recent: [{}] })),
    /invalid recent attempt/,
  );
  assert.throws(() => readProblemStats(JSON.stringify({ ...createProblemStats(), themes: [] })), /unsupported format/);
  assert.throws(() => readProblemStats(JSON.stringify({ ...createProblemStats(), rating: 0 })), /unsupported format/);
  assert.throws(() => scoreProblemAttempt(1500, 1700, true, -1), /nonnegative thinking time/);
});
