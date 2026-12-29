import { Chess } from 'chess.js';

export const PROBLEM_DIFFICULTIES = ['easiest', 'easier', 'normal', 'harder', 'hardest'] as const;
export type ProblemDifficulty = (typeof PROBLEM_DIFFICULTIES)[number];

export const PROBLEM_THEMES = [
  { id: 'mix', label: 'All themes', group: 'All', description: 'A mix of tactical ideas' },
  { id: 'fork', label: 'Fork', group: 'Tactics', description: 'Attack two or more pieces at once' },
  { id: 'pin', label: 'Pin', group: 'Tactics', description: 'Restrict a piece by attacking what is behind it' },
  { id: 'skewer', label: 'Skewer', group: 'Tactics', description: 'Attack a valuable piece to expose another' },
  {
    id: 'discoveredAttack',
    label: 'Discovered attack',
    group: 'Tactics',
    description: 'Move one piece to reveal another attack',
  },
  { id: 'deflection', label: 'Deflection', group: 'Tactics', description: 'Draw a defender away from its duty' },
  { id: 'attraction', label: 'Attraction', group: 'Tactics', description: 'Lure a piece to a vulnerable square' },
  { id: 'clearance', label: 'Clearance', group: 'Tactics', description: 'Clear a square or line for another piece' },
  {
    id: 'removeTheDefender',
    label: 'Remove the defender',
    group: 'Tactics',
    description: 'Eliminate a key defending piece',
  },
  {
    id: 'sacrifice',
    label: 'Sacrifice',
    group: 'Tactics',
    description: 'Give material to gain a stronger continuation',
  },
  { id: 'mateIn1', label: 'Mate in 1', group: 'Mate', description: 'Find the immediate checkmate' },
  { id: 'mateIn2', label: 'Mate in 2', group: 'Mate', description: 'Find a forced checkmate in two moves' },
  {
    id: 'backRankMate',
    label: 'Back rank mate',
    group: 'Mate',
    description: 'Checkmate a king trapped on its back rank',
  },
  { id: 'endgame', label: 'Endgame', group: 'Game phase', description: 'Convert or defend a late position' },
  {
    id: 'middlegame',
    label: 'Middlegame',
    group: 'Game phase',
    description: 'Find the best continuation in the middlegame',
  },
] as const;

export type ProblemThemeFilter = (typeof PROBLEM_THEMES)[number]['id'];

export type Problem = {
  id: string;
  fen: string;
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
    rating: Number(puzzle.rating),
    solution: [...(puzzle.solution as string[])],
    themes: [...(puzzle.themes as string[])],
    sourceUrl: `https://lichess.org/training/${puzzle.id}`,
  };
}

export function isUciMove(value: unknown): value is string {
  return typeof value === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(value);
}

export function getProblemDifficulty(rating: number): ProblemDifficulty {
  if (rating < 1200) return 'easiest';
  if (rating < 1400) return 'easier';
  if (rating < 1600) return 'normal';
  if (rating < 1800) return 'harder';
  return 'hardest';
}

export function scoreProblemAttempt(rating: number, puzzleRating: number, correct: boolean, responseMs: number) {
  if (!Number.isFinite(rating) || !Number.isFinite(puzzleRating) || !Number.isFinite(responseMs) || responseMs < 0) {
    throw new Error('Problem scoring requires finite ratings and nonnegative thinking time.');
  }
  const elapsedSeconds = Math.max(0, responseMs) / 1000;
  const targetSeconds = Math.max(15, Math.min(60, 35 + (puzzleRating - rating) / 40));
  const points = correct ? Math.round((100 * targetSeconds) / (targetSeconds + elapsedSeconds)) : 0;
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
  const ratingDelta = Math.round(24 * ((correct ? 1 : 0) - expected));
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
    !isNonnegativeInteger(data.points) ||
    !isNonnegativeInteger(data.attempted) ||
    !isNonnegativeInteger(data.solved) ||
    !isNonnegativeInteger(data.streak) ||
    !isNonnegativeInteger(data.bestStreak) ||
    Number(data.solved) > Number(data.attempted) ||
    Number(data.streak) > Number(data.solved) ||
    !data.themes ||
    typeof data.themes !== 'object' ||
    !Array.isArray(data.recent) ||
    data.recent.length > MAX_RECENT_ATTEMPTS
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
      Number(theme.solved) > Number(theme.attempts)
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
