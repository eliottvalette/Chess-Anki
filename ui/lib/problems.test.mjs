import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';

import {
  createProblemStats,
  getProblemBoardMove,
  getProblemDifficulty,
  getProblemRetryAt,
  getProblemTargetSeconds,
  parseProblem,
  playProblemMove,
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
    lastMove: 'f6d4',
    solution: ['h3d7', 'g8f7', 'h1h7', 'g7h7', 'd7f7'],
    themes: ['deflection', 'clearance', 'endgame'],
  },
};

test('parseProblem checks every move in the multi-step solution', () => {
  const parsed = parseProblem(validPayload);
  assert.equal(parsed.solution.length, 5);
  assert.equal(parsed.lastMove, 'f6d4');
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
  assert.throws(
    () => parseProblem({ ...validPayload, puzzle: { ...validPayload.puzzle, lastMove: undefined } }),
    /invalid last opponent move/,
  );
  assert.throws(
    () => parseProblem({ ...validPayload, puzzle: { ...validPayload.puzzle, lastMove: 'a1a1' } }),
    /invalid last opponent move/,
  );
  assert.throws(
    () => parseProblem({ ...validPayload, puzzle: { ...validPayload.puzzle, lastMove: 'a6h3' } }),
    /invalid last opponent move/,
  );
});

test('board highlights the setup move, then each played move and the revealed final move', () => {
  const problem = parseProblem(validPayload);
  assert.equal(getProblemBoardMove(problem, 0, false), 'f6d4');
  assert.equal(getProblemBoardMove(problem, 1, false), 'h3d7');
  assert.equal(getProblemBoardMove(problem, 2, false), 'g8f7');
  assert.equal(getProblemBoardMove(problem, 2, true), 'd7f7');
  assert.throws(() => getProblemBoardMove(problem, 6, false), /invalid solution index/);
});

test('parseProblem accepts a promotion and rejects a missing promotion choice', () => {
  const promotion = {
    puzzle: {
      id: 'Q4q5Z',
      rating: 1200,
      fen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
      lastMove: 'g8h8',
      solution: ['a7a8q'],
      themes: ['promotion'],
    },
  };
  assert.equal(parseProblem(promotion).solution[0], 'a7a8q');
  assert.throws(() => parseProblem({ puzzle: { ...promotion.puzzle, solution: ['a7a8'] } }), /illegal solution move/);
});

test('wrong legal moves stay visible until redo, while illegal moves do not change the board', () => {
  const game = new Chess(validPayload.puzzle.fen);
  const initialFen = game.fen();
  const wrongMove = playProblemMove(game, 'h3d7', 'h3', 'h5');
  assert.equal(wrongMove.kind, 'incorrect');
  assert.equal(wrongMove.uci, 'h3h5');
  assert.equal(wrongMove.move.from, 'h3');
  assert.notEqual(game.fen(), initialFen);
  assert.ok(game.undo());
  assert.equal(game.fen(), initialFen);
  assert.deepEqual(playProblemMove(game, 'h3d7', 'a1', 'a8'), { kind: 'illegal' });
  assert.equal(game.fen(), initialFen);
  const correctMove = playProblemMove(game, 'h3d7', 'h3', 'd7');
  assert.equal(correctMove.kind, 'correct');
  assert.equal(correctMove.uci, 'h3d7');
  assert.notEqual(game.fen(), initialFen);
});

test('a wrong promotion can be undone and the correct piece then completes the move', () => {
  const game = new Chess('7k/P7/8/8/8/8/8/7K w - - 0 1');
  const initialFen = game.fen();
  const wrongPromotion = playProblemMove(game, 'a7a8q', 'a7', 'a8', 'n');
  assert.equal(wrongPromotion.kind, 'incorrect');
  assert.equal(wrongPromotion.uci, 'a7a8n');
  assert.equal(wrongPromotion.move.promotion, 'n');
  assert.notEqual(game.fen(), initialFen);
  assert.ok(game.undo());
  assert.equal(game.fen(), initialFen);
  const correctPromotion = playProblemMove(game, 'a7a8q', 'a7', 'a8', 'q');
  assert.equal(correctPromotion.kind, 'correct');
  assert.equal(correctPromotion.uci, 'a7a8q');
  assert.equal(correctPromotion.move.promotion, 'q');
  assert.notEqual(game.fen(), initialFen);
});

test('redo returns to the current step in a multi-move problem', () => {
  const game = new Chess(validPayload.puzzle.fen);
  assert.equal(playProblemMove(game, 'h3d7', 'h3', 'd7').kind, 'correct');
  game.move({ from: 'g8', to: 'f7' });
  const secondStepFen = game.fen();
  assert.equal(playProblemMove(game, 'h1h7', 'h1', 'h5').kind, 'incorrect');
  assert.ok(game.undo());
  assert.equal(game.fen(), secondStepFen);
  assert.equal(playProblemMove(game, 'h1h7', 'h1', 'h7').kind, 'correct');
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

test('Lichess rate limits wait at least one minute and honor longer retry headers', () => {
  const now = Date.parse('2026-12-30T00:00:00.000Z');
  assert.equal(getProblemRetryAt(null, now), now + 60_000);
  assert.equal(getProblemRetryAt('30', now), now + 60_000);
  assert.equal(getProblemRetryAt('120', now), now + 120_000);
  assert.equal(getProblemRetryAt(new Date(now + 90_000).toUTCString(), now), now + 90_000);
  assert.equal(getProblemRetryAt('invalid', now), now + 60_000);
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
  const retried = scoreProblemAttempt(1500, 1700, true, 1_000, 1);
  assert.equal(retried.points, 0);
  assert.equal(retried.ratingDelta, missed.ratingDelta);
  assert.equal(scoreProblemAttempt(1500, 1700, false, 1_000, 2).points, 0);
  assert.ok(scoreProblemAttempt(3000, 100, false, 1_000).ratingDelta < 0);
  assert.equal(getProblemTargetSeconds(1500, 1700), 40);
  assert.equal(getProblemTargetSeconds(1500, 4000), 60);
});

test('a failed puzzle remains a rating loss after a later practice completion', () => {
  const score = scoreProblemAttempt(1500, 1700, false, 12_000, 1);
  const attempt = {
    id: 'failed-then-completed',
    problemId: 'BTkoS',
    rating: 1700,
    themes: ['pin'],
    correct: false,
    mistakes: 1,
    responseMs: 12_000,
    ...score,
    at: '2026-12-30T00:00:00.000Z',
  };
  const failed = recordProblemAttempt(createProblemStats(), attempt);
  assert.ok(failed.rating < 1500);
  assert.equal(failed.attempted, 1);
  assert.equal(failed.solved, 0);
  assert.equal(failed.points, 0);
  assert.equal(recordProblemAttempt(failed, attempt), failed);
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
  assert.throws(() => scoreProblemAttempt(1500, 1700, true, 1_000, -1), /nonnegative mistakes/);
  const recent = [
    {
      ...createProblemStats().recent[0],
      id: 'attempt',
      problemId: 'BTkoS',
      rating: 1500,
      themes: [],
      correct: true,
      mistakes: -1,
      responseMs: 1_000,
      points: 10,
      ratingDelta: 0,
      at: '2026-12-29T00:00:00.000Z',
    },
  ];
  assert.throws(
    () => readProblemStats(JSON.stringify({ ...createProblemStats(), attempted: 1, solved: 1, recent })),
    /invalid recent attempt/,
  );
});
