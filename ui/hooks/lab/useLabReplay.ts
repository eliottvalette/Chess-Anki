import { useCallback } from 'react';
import { restoreGameFromHistory, type StoredMove } from '@/lib/chess-analysis-client';
import { type ChessSoundKey, getPrimaryMoveSound } from '@/lib/chess-sounds';
import { delay } from '@/lib/lab-helpers';
import type { LabState } from '../useLabState';

const REPLAY_MOVE_MS = 300;

export function useLabReplay(
  state: LabState,
  context: {
    playSound: (key: ChessSoundKey) => void;
    clearVariation: () => void;
    clearSelection: () => void;
    replayInitialFenRef: React.MutableRefObject<string | null>;
    replayMovesRef: React.MutableRefObject<StoredMove[]>;
  },
) {
  const { deckPlaybackRequestIdRef, setDeckPlaybackBusy, setHistoryIndex, setDeckFeedbackArrowsVisible, setGame } =
    state;
  const { playSound, clearVariation, clearSelection, replayInitialFenRef, replayMovesRef } = context;

  return useCallback(
    async (targetIndex: number, playerSide: 'white' | 'black', startIndex = 0) => {
      const requestId = ++deckPlaybackRequestIdRef.current;
      const moves = replayMovesRef.current;
      const startFen = replayInitialFenRef.current;
      const boundedStart = Math.max(0, Math.min(startIndex, moves.length));
      const boundedTarget = Math.max(boundedStart, Math.min(targetIndex, moves.length));

      if (boundedTarget <= boundedStart) {
        setDeckPlaybackBusy(false);
        return true;
      }

      setDeckPlaybackBusy(true);
      for (let nextIndex = boundedStart + 1; nextIndex <= boundedTarget; nextIndex += 1) {
        if (deckPlaybackRequestIdRef.current !== requestId) return false;
        const nextGame = restoreGameFromHistory(moves, startFen, nextIndex);
        const replayedMove = moves[nextIndex - 1];
        if (replayedMove) {
          const isSelfMove =
            (playerSide === 'white' && replayedMove.color === 'w') ||
            (playerSide === 'black' && replayedMove.color === 'b');
          playSound(getPrimaryMoveSound(replayedMove, isSelfMove));
        }
        setHistoryIndex(nextIndex);
        setDeckFeedbackArrowsVisible(false);
        clearVariation();
        setGame(nextGame);
        clearSelection();
        await delay(REPLAY_MOVE_MS);
      }

      if (deckPlaybackRequestIdRef.current === requestId) {
        setDeckPlaybackBusy(false);
        return true;
      }
      return false;
    },
    [
      clearSelection,
      clearVariation,
      deckPlaybackRequestIdRef,
      playSound,
      replayInitialFenRef,
      replayMovesRef,
      setDeckFeedbackArrowsVisible,
      setDeckPlaybackBusy,
      setGame,
      setHistoryIndex,
    ],
  );
}
