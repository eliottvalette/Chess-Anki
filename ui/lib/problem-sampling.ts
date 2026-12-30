import type { ProblemStats } from './problems';

const ADAPTIVE_THEME_IDS = [
  'advancedPawn',
  'attraction',
  'backRankMate',
  'bishopEndgame',
  'capturingDefender',
  'clearance',
  'defensiveMove',
  'deflection',
  'discoveredAttack',
  'discoveredCheck',
  'endgame',
  'exposedKing',
  'fork',
  'hangingPiece',
  'interference',
  'intermezzo',
  'kingsideAttack',
  'mateIn1',
  'mateIn2',
  'mateIn3',
  'mateIn4',
  'middlegame',
  'opening',
  'pawnEndgame',
  'pin',
  'promotion',
  'queenEndgame',
  'queenRookEndgame',
  'queensideAttack',
  'quietMove',
  'rookEndgame',
  'sacrifice',
  'skewer',
  'trappedPiece',
  'zugzwang',
] as const;

const GENERAL_SHARE = 0.65;
const WEAKNESS_SHARE = 0.25;
const PRIOR_ATTEMPTS = 6;
const MIN_WEAKNESS_ATTEMPTS = 3;
const MIN_WEAKNESS_GAP = 0.03;

function draw(random: () => number) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('Problem sampling requires a random value from 0 inclusive to 1 exclusive.');
  }
  return value;
}

function pickWeightedTheme(candidates: { id: string; weight: number }[], random: () => number): string | null {
  if (candidates.length === 0) return null;
  const total = candidates.reduce((sum, candidate) => sum + candidate.weight, 0);
  let threshold = draw(random) * total;
  for (const candidate of candidates) {
    threshold -= candidate.weight;
    if (threshold < 0) return candidate.id;
  }
  return candidates.at(-1)?.id ?? null;
}

export function chooseProblemAngle(stats: ProblemStats, random: () => number = Math.random): string | null {
  const roll = draw(random);
  if (roll < GENERAL_SHARE) return null;

  const recentThemes = new Set(stats.recent.slice(0, 2).flatMap((attempt) => attempt.themes));
  const availableThemes = ADAPTIVE_THEME_IDS.filter((id) => !recentThemes.has(id));

  if (roll < GENERAL_SHARE + WEAKNESS_SHARE) {
    if (stats.attempted === 0) return null;
    const baseline = stats.solved / stats.attempted;
    const candidates = availableThemes.flatMap((id) => {
      const theme = stats.themes[id];
      if (!theme || theme.attempts < MIN_WEAKNESS_ATTEMPTS) return [];
      const smoothedAccuracy = (theme.solved + PRIOR_ATTEMPTS * baseline) / (theme.attempts + PRIOR_ATTEMPTS);
      const gap = baseline - smoothedAccuracy;
      if (gap < MIN_WEAKNESS_GAP) return [];
      return [{ id, weight: gap * (theme.attempts / (theme.attempts + PRIOR_ATTEMPTS)) }];
    });
    return pickWeightedTheme(candidates, random);
  }

  const candidates = availableThemes.flatMap((id) => {
    const attempts = stats.themes[id]?.attempts ?? 0;
    return attempts < MIN_WEAKNESS_ATTEMPTS ? [{ id, weight: 1 / (attempts + 1) }] : [];
  });
  return pickWeightedTheme(candidates, random);
}
