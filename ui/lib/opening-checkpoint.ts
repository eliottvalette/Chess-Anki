import type { OpeningCheckpointCounts, OpeningSide } from './opening-tree.ts';

export const OPENING_CHECKPOINT_PLY = 20;

export type OpeningCheckpointPosition = {
  fen: string;
  moves: string[];
  gamesByRoot: Record<string, Record<OpeningSide, number>>;
};

export type OpeningCheckpointPayload = {
  checkpoint20ByRoot: Record<string, Record<OpeningSide, OpeningCheckpointCounts>>;
  playedByRoot: Record<string, Record<OpeningSide, number>>;
  totalGamesBySide: Record<OpeningSide, number>;
  missingPositions: OpeningCheckpointPosition[];
};

export function recordOpeningCheckpointScore(
  counts: OpeningCheckpointCounts,
  side: OpeningSide,
  whiteScore: number,
  games: number,
) {
  counts.evaluated += games;
  const playerScore = side === 'white' ? whiteScore : -whiteScore;
  if (playerScore > 0) counts.positive += games;
  if (playerScore < 0) counts.negative += games;
}
