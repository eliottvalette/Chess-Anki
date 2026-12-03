import { Chess } from 'chess.js';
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
  historiesByRoot: Record<string, Partial<Record<OpeningSide, string[][]>>>;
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

export async function maxFirstDeviationPly(
  histories: string[][],
  side: OpeningSide,
  presetPly: number,
  bestMove: (fen: string, moves: string[]) => Promise<string | null>,
  isCurrent: () => boolean,
): Promise<number | null> {
  let maximum: number | null = null;
  for (const history of histories) {
    const board = new Chess();
    const moves: string[] = [];
    for (const san of history) {
      if (!isCurrent()) return null;
      const shouldEvaluate = moves.length >= presetPly && board.turn() === (side === 'white' ? 'w' : 'b');
      const best = shouldEvaluate ? await bestMove(board.fen(), [...moves]) : null;
      if (shouldEvaluate && !best) throw new Error(`Missing best move at ply ${moves.length + 1}.`);
      const played = board.move(san);
      moves.push(played.lan);
      if (shouldEvaluate && played.lan !== best) {
        maximum = Math.max(maximum ?? 0, moves.length);
        break;
      }
    }
  }
  return maximum;
}
