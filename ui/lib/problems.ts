import { Chess, type Square } from 'chess.js';

export const PROBLEM_DIFFICULTIES = ['easiest', 'easier', 'normal', 'harder', 'hardest'] as const;
export type ProblemDifficulty = (typeof PROBLEM_DIFFICULTIES)[number];

export const PROBLEM_THEMES = [
  { id: 'mix', label: 'All themes', group: 'All' },
  { id: 'fork', label: 'Fork', group: 'Tactics' },
  { id: 'pin', label: 'Pin', group: 'Tactics' },
  { id: 'skewer', label: 'Skewer', group: 'Tactics' },
  { id: 'discoveredAttack', label: 'Discovered attack', group: 'Tactics' },
  { id: 'deflection', label: 'Deflection', group: 'Tactics' },
  { id: 'attraction', label: 'Attraction', group: 'Tactics' },
  { id: 'clearance', label: 'Clearance', group: 'Tactics' },
  { id: 'removeTheDefender', label: 'Remove the defender', group: 'Tactics' },
  { id: 'sacrifice', label: 'Sacrifice', group: 'Tactics' },
  { id: 'mateIn1', label: 'Mate in 1', group: 'Mate' },
  { id: 'mateIn2', label: 'Mate in 2', group: 'Mate' },
  { id: 'backRankMate', label: 'Back rank mate', group: 'Mate' },
  { id: 'endgame', label: 'Endgame', group: 'Game phase' },
  { id: 'middlegame', label: 'Middlegame', group: 'Game phase' },
] as const;

export type Problem = {
  id: string;
  fen: string;
  lastMove: string;
  solution: string[];
  rating: number;
  themes: string[];
  sourceUrl: string;
};

export type ProblemAttempt = {
  id: string;
  problemId: string;
  rating: number;
  themes: string[];
  correct: boolean;
  mistakes?: number;
  responseMs: number;
  points: number;
  ratingDelta: number;
  at: string;
};

export type ProblemThemeStats = {
  attempts: number;
  solved: number;
  totalResponseMs: number;
  points: number;
};

export type ProblemStats = {
  version: 1;
  rating: number;
  points: number;
  attempted: number;
  solved: number;
  streak: number;
  bestStreak: number;
  themes: Record<string, ProblemThemeStats>;
  recent: ProblemAttempt[];
};

export const PROBLEM_STORAGE_KEY = 'chess-lab-problems-v1';
export const MAX_RECENT_ATTEMPTS = 100;

export function createProblemStats(): ProblemStats {
  return {
    version: 1,
    rating: 1500,
    points: 0,
    attempted: 0,
    solved: 0,
    streak: 0,
    bestStreak: 0,
    themes: {},
    recent: [],
  };
}

export function parseProblem(value: unknown): Problem {
  if (!value || typeof value !== 'object') throw new Error('The puzzle response is empty.');
  const body = value as Record<string, unknown>;
  const puzzle = body.puzzle as Record<string, unknown> | undefined;
  if (!puzzle || typeof puzzle !== 'object') throw new Error('The puzzle response has no puzzle.');
  if (typeof puzzle.id !== 'string' || !/^[a-zA-Z0-9]{5,8}$/.test(puzzle.id)) {
    throw new Error('The puzzle response has an invalid ID.');
  }
  if (typeof puzzle.fen !== 'string') throw new Error(`Puzzle ${puzzle.id} has no starting position.`);
  if (!Number.isInteger(puzzle.rating) || Number(puzzle.rating) < 100 || Number(puzzle.rating) > 4000) {
    throw new Error(`Puzzle ${puzzle.id} has an invalid rating.`);
  }
  if (
    !Array.isArray(puzzle.solution) ||
    puzzle.solution.length === 0 ||
    puzzle.solution.length > 50 ||
    !puzzle.solution.every(isUciMove)
  ) {
    throw new Error(`Puzzle ${puzzle.id} has an invalid solution.`);
  }
  if (!Array.isArray(puzzle.themes) || !puzzle.themes.every((theme) => typeof theme === 'string' && theme.length > 0)) {
    throw new Error(`Puzzle ${puzzle.id} has invalid themes.`);
  }

  let position: Chess;
  try {
    position = new Chess(puzzle.fen);
  } catch {
    throw new Error(`Puzzle ${puzzle.id} has an invalid starting position.`);
  }
  if (position.isGameOver()) throw new Error(`Puzzle ${puzzle.id} starts in a finished position.`);
  const lastMove = puzzle.lastMove;
  if (!isUciMove(lastMove) || lastMove.slice(0, 2) === lastMove.slice(2, 4)) {
    throw new Error(`Puzzle ${puzzle.id} has an invalid last opponent move.`);
  }
  const lastMovePiece = position.get(lastMove.slice(2, 4) as Square);
  if (!lastMovePiece || lastMovePiece.color === position.turn()) {
    throw new Error(`Puzzle ${puzzle.id} has an invalid last opponent move.`);
  }
  for (const uci of puzzle.solution as string[]) {
    try {
      position.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      throw new Error(`Puzzle ${puzzle.id} has an illegal solution move: ${uci}.`);
    }
  }

  return {
    id: puzzle.id,
    fen: puzzle.fen,
    lastMove,
    rating: Number(puzzle.rating),
    solution: [...(puzzle.solution as string[])],
    themes: [...(puzzle.themes as string[])],
    sourceUrl: `https://lichess.org/training/${puzzle.id}`,
  };
}

export function isUciMove(value: unknown): value is string {
  return typeof value === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(value);
}

export function getProblemBoardMove(problem: Problem, solutionIndex: number, solutionShown: boolean): string {
  if (!Number.isInteger(solutionIndex) || solutionIndex < 0 || solutionIndex > problem.solution.length) {
    throw new Error('Problem board position has an invalid solution index.');
  }
  const move = solutionShown
    ? problem.solution.at(-1)
    : solutionIndex === 0
      ? problem.lastMove
      : problem.solution[solutionIndex - 1];
  if (!move) throw new Error('Problem board position has no move to highlight.');
  return move;
}

export function playProblemMove(game: Chess, expectedUci: string, from: string, to: string, promotion?: string) {
  try {
    const played = game.move({ from, to, promotion });
    const uci = `${played.from}${played.to}${played.promotion ?? ''}`;
    return { kind: uci === expectedUci ? 'correct' : 'incorrect', uci, move: played } as const;
  } catch {
    return { kind: 'illegal' } as const;
  }
}

export function getProblemDifficulty(rating: number): ProblemDifficulty {
  if (rating < 1200) return 'easiest';
  if (rating < 1400) return 'easier';
  if (rating < 1600) return 'normal';
  if (rating < 1800) return 'harder';
  return 'hardest';
}

export function getProblemRetryAt(retryAfter: string | null, now: number): number {
  const minimum = now + 60_000;
  if (!retryAfter) return minimum;
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.max(minimum, now + seconds * 1000);
  const date = Date.parse(retryAfter);
  return Number.isFinite(date) ? Math.max(minimum, date) : minimum;
}

export function getProblemTargetSeconds(rating: number, puzzleRating: number): number {
  if (!Number.isFinite(rating) || !Number.isFinite(puzzleRating)) {
    throw new Error('Problem target time requires finite ratings.');
  }
  return Math.max(15, Math.min(60, 35 + (puzzleRating - rating) / 40));
}

export function scoreProblemAttempt(
  rating: number,
  puzzleRating: number,
  correct: boolean,
  responseMs: number,
  mistakes = 0,
) {
  if (
    !Number.isFinite(rating) ||
    !Number.isFinite(puzzleRating) ||
    !Number.isFinite(responseMs) ||
    responseMs < 0 ||
    !isNonnegativeInteger(mistakes)
  ) {
    throw new Error('Problem scoring requires finite ratings, nonnegative thinking time, and nonnegative mistakes.');
  }
  const elapsedSeconds = Math.max(0, responseMs) / 1000;
  const targetSeconds = getProblemTargetSeconds(rating, puzzleRating);
  const firstTryCorrect = correct && mistakes === 0;
  const points = firstTryCorrect ? Math.round((100 * targetSeconds) / (targetSeconds + elapsedSeconds)) : 0;
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
  const rawRatingDelta = Math.round(24 * (Number(firstTryCorrect) - expected));
  const ratingDelta = firstTryCorrect ? rawRatingDelta : Math.min(-1, rawRatingDelta);
  return { points, ratingDelta };
}

export function recordProblemAttempt(stats: ProblemStats, attempt: ProblemAttempt): ProblemStats {
  if (stats.recent.some((entry) => entry.id === attempt.id)) return stats;
  const themes = { ...stats.themes };
  for (const theme of new Set(attempt.themes)) {
    const previous = themes[theme] ?? { attempts: 0, solved: 0, totalResponseMs: 0, points: 0 };
    themes[theme] = {
      attempts: previous.attempts + 1,
      solved: previous.solved + Number(attempt.correct),
      totalResponseMs: previous.totalResponseMs + attempt.responseMs,
      points: previous.points + attempt.points,
    };
  }
  const streak = attempt.correct ? stats.streak + 1 : 0;
  return {
    ...stats,
    rating: Math.max(100, Math.min(3000, stats.rating + attempt.ratingDelta)),
    points: stats.points + attempt.points,
    attempted: stats.attempted + 1,
    solved: stats.solved + Number(attempt.correct),
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
    themes,
    recent: [attempt, ...stats.recent].slice(0, MAX_RECENT_ATTEMPTS),
  };
}

export function readProblemStats(raw: string | null): ProblemStats {
  if (raw === null) return createProblemStats();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Saved problem progress is not valid JSON.');
  }
  if (!value || typeof value !== 'object') throw new Error('Saved problem progress has an invalid format.');
  const data = value as Record<string, unknown>;
  if (
    data.version !== 1 ||
    !isNonnegativeInteger(data.rating) ||
    Number(data.rating) < 100 ||
    Number(data.rating) > 3000 ||
    !isNonnegativeInteger(data.points) ||
    !isNonnegativeInteger(data.attempted) ||
    !isNonnegativeInteger(data.solved) ||
    !isNonnegativeInteger(data.streak) ||
    !isNonnegativeInteger(data.bestStreak) ||
    Number(data.solved) > Number(data.attempted) ||
    Number(data.streak) > Number(data.solved) ||
    Number(data.bestStreak) < Number(data.streak) ||
    !data.themes ||
    typeof data.themes !== 'object' ||
    Array.isArray(data.themes) ||
    !Array.isArray(data.recent) ||
    data.recent.length > MAX_RECENT_ATTEMPTS ||
    data.recent.length > Number(data.attempted)
  ) {
    throw new Error('Saved problem progress has an unsupported format.');
  }
  for (const [name, value] of Object.entries(data.themes)) {
    const theme = value as Record<string, unknown>;
    if (
      !name ||
      !theme ||
      !isNonnegativeInteger(theme.attempts) ||
      !isNonnegativeInteger(theme.solved) ||
      !isNonnegativeInteger(theme.totalResponseMs) ||
      !isNonnegativeInteger(theme.points) ||
      Number(theme.solved) > Number(theme.attempts) ||
      Number(theme.attempts) > Number(data.attempted) ||
      Number(theme.solved) > Number(data.solved)
    ) {
      throw new Error(`Saved problem progress has invalid statistics for ${name || 'a theme'}.`);
    }
  }
  for (const item of data.recent) {
    const attempt = item as Record<string, unknown>;
    if (
      !attempt ||
      typeof attempt.id !== 'string' ||
      typeof attempt.problemId !== 'string' ||
      !isNonnegativeInteger(attempt.rating) ||
      !Array.isArray(attempt.themes) ||
      !attempt.themes.every((theme: unknown) => typeof theme === 'string') ||
      typeof attempt.correct !== 'boolean' ||
      (attempt.mistakes !== undefined && !isNonnegativeInteger(attempt.mistakes)) ||
      !isNonnegativeInteger(attempt.responseMs) ||
      !isNonnegativeInteger(attempt.points) ||
      !Number.isInteger(attempt.ratingDelta) ||
      typeof attempt.at !== 'string'
    ) {
      throw new Error('Saved problem progress has an invalid recent attempt.');
    }
  }
  return data as ProblemStats;
}

function isNonnegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0;
}

export function getProblemThemeLabel(theme: string) {
  const known = PROBLEM_THEMES.find((entry) => entry.id === theme);
  if (known) return known.label;
  return theme.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase());
}
