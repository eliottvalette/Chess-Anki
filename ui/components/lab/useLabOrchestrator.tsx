'use client';

import { Chess } from 'chess.js';
import {
  type ChangeEvent,
  type CSSProperties,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { WorkspaceMode } from '@/components/chess-lab-panels';
import { buildDeterministicAnalyzeRequest } from '@/lib/analysis-profile';
import type { AnalysisResult } from '@/lib/analysis-types';
import { releaseBrowserEnginePool } from '@/lib/browser-analysis-engine';
import {
  buildLiveTrainMoveReview,
  cardMoveReviewsFromTimeline,
  resolveTrainBoardMoveReview,
  resolveTrainReplayBestMoveUci,
  shouldUseLiveTrainMoveReview,
} from '@/lib/card-move-reviews';
import {
  analyzeSinglePosition,
  buildGameReview,
  buildMoveUciHistory,
  extractMetadataFromGame,
  filterReviewMoments,
  formatBestMove,
  formatEvalCpLabel,
  formatScoreLabel,
  type GameMetadata,
  getAdvantageMeter,
  getAdvantageMeterFromEvalCp,
  getBestMoveArrow,
  type ReviewCategory,
  restoreGameFromHistory,
  restoreGameFromVariationBranch,
  reviewCategoryMeta,
  type StoredMove,
  type TimelineReview,
  toStoredMove,
} from '@/lib/chess-analysis-client';
import { type ChessSoundKey, getMoveSoundSequence, getPrimaryMoveSound } from '@/lib/chess-sounds';
import type { ChessComRecentGameSummary } from '@/lib/chesscom';
import {
  getDeckProgressEntry,
  getDeckStudyQueue,
  sortCardsForReview,
  summarizeDeckProgress,
  summarizeLineMastery,
} from '@/lib/deck-progress';
import {
  isPositionAnalysisCurrent,
  resolveLinesBoardEarlyOpeningConcern,
  resolveLinesBoardEvalCp,
  resolveLinesBoardScoreLabel,
  resolveLinesBoardWhiteAdvantage,
} from '@/lib/lines-board-eval';
import { resolveLinesBoardReviewCategory } from '@/lib/lines-board-review';
import { buildLinesStudyDebugSnapshot } from '@/lib/lines-debug-snapshot';
import { buildLinesReviewTransfer } from '@/lib/lines-review-transfer';
import type { DeckCard, DeckFeedback } from '@/lib/opening-training';
import {
  classifyBoardMoveAtHistoryIndex,
  hasRemainingLearnBranches,
  isStandardStartFenKey,
  linesMoveCategoryToReviewCategory,
  normalizeOpeningFen,
  type OpeningTreeDetail,
  openingTreeDetailToSummary,
  resolveLinesStudyOpeningTree,
} from '@/lib/opening-tree';
import type { SavedOpeningAttempt } from '@/lib/opening-trees-client';
import { requestOpeningTreesJson } from '@/lib/opening-trees-client';
import { resolvePostMoveVerifiedReviewCardAnswer } from '@/lib/review-card-answer';
import { WorkspaceSnapshotStore } from '@/lib/workspace-snapshot-store';
import { useLabAudio } from '../../hooks/lab/useLabAudio';
import { useLabDeckManager } from '../../hooks/lab/useLabDeckManager';
import { useLabEngine } from '../../hooks/lab/useLabEngine';
import { useLabGame } from '../../hooks/lab/useLabGame';
import { useLabLines } from '../../hooks/lab/useLabLines';
import { useLabReplay } from '../../hooks/lab/useLabReplay';
import { useLabReview } from '../../hooks/lab/useLabReview';
import { useLabTraining } from '../../hooks/lab/useLabTraining';
import { useLinesSession } from '../../hooks/lab/useLinesSession';
import { useRecentGames } from '../../hooks/lab/useRecentGames';
import { useTrainingProfile } from '../../hooks/lab/useTrainingProfile';
import { useLabState } from '../../hooks/useLabState';
import {
  buildTimelineReviews,
  type CachedTimelineAnalysis,
  clearTrainingCredentials,
  createEmptyTrainSessionStats,
  createEmptyWorkspaceSnapshot,
  dedupeBoardArrows,
  getPositionCacheKey,
  getRecentGameCacheKey,
  isOpponentTurnFromFen,
  isUsableCachedTimelineAnalysis,
  LAST_TRAINING_DECK_STORAGE_KEY,
  loadCachedTimelineAnalysis,
  normalizeWorkspaceSnapshot,
  persistTrainingCredentials,
  readRecentGameAnalysis,
  saveCachedTimelineAnalysis,
} from '../../lib/lab-helpers';

const TIMELINE_CACHE_PROGRESS = 4;
const TIMELINE_ENGINE_PROGRESS_OFFSET = 8;
const TIMELINE_ENGINE_PROGRESS_WEIGHT = 0.84;
const LAST_MOVE_STYLE = {
  backgroundColor: 'rgba(214, 182, 109, 0.20)',
  boxShadow: 'inset 0 0 0 2px rgba(214, 182, 109, 0.45)',
} satisfies CSSProperties;
const RECENT_GAMES_PRELOAD_SCAN_MS = 3_000;

function getReviewMoveStyle(category: ReviewCategory | null | undefined): CSSProperties {
  if (!category) {
    return LAST_MOVE_STYLE;
  }

  const color = reviewCategoryMeta[category]?.color;

  if (!color) {
    return LAST_MOVE_STYLE;
  }

  return {
    backgroundColor: `color-mix(in srgb, ${color} 38%, transparent)`,
    boxShadow: `inset 0 0 0 2px color-mix(in srgb, ${color} 62%, transparent)`,
  };
}

function getBoardSquareCenter(square: string, orientation: 'white' | 'black', boardWidth: number) {
  const fileIndex = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);

  if (fileIndex < 0 || fileIndex > 7 || !Number.isInteger(rank) || rank < 1 || rank > 8) {
    return null;
  }

  const visualFile = orientation === 'white' ? fileIndex : 7 - fileIndex;
  const visualRank = orientation === 'white' ? 8 - rank : rank - 1;
  const squareSize = boardWidth / 8;

  return {
    left: visualFile * squareSize + squareSize * 0.78,
    top: visualRank * squareSize + squareSize * 0.22,
    squareSize,
  };
}

const CAPTURED_PIECE_ORDER = ['q', 'r', 'b', 'n', 'p'] as const;
const CAPTURED_PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
};
const CAPTURED_PIECE_ICONS: Record<'white' | 'black', Record<string, string>> = {
  white: {
    p: '♙',
    n: '♘',
    b: '♗',
    r: '♖',
    q: '♕',
  },
  black: {
    p: '♟',
    n: '♞',
    b: '♝',
    r: '♜',
    q: '♛',
  },
};

function buildCapturedPieces(moves: StoredMove[], playerColor: 'white' | 'black') {
  const playerMoveColor = playerColor === 'white' ? 'w' : 'b';
  const capturedColor = playerColor === 'white' ? 'black' : 'white';
  const counts = new Map<string, number>();

  for (const move of moves) {
    if (move.color !== playerMoveColor || !move.captured) {
      continue;
    }

    counts.set(move.captured, (counts.get(move.captured) ?? 0) + 1);
  }

  return CAPTURED_PIECE_ORDER.flatMap((piece) =>
    Array.from({ length: counts.get(piece) ?? 0 }, () => CAPTURED_PIECE_ICONS[capturedColor][piece] ?? ''),
  ).filter(Boolean);
}

function getCapturedMaterialValue(moves: StoredMove[], playerColor: 'white' | 'black') {
  const playerMoveColor = playerColor === 'white' ? 'w' : 'b';

  return moves.reduce((total, move) => {
    if (move.color !== playerMoveColor || !move.captured) {
      return total;
    }

    return total + (CAPTURED_PIECE_VALUES[move.captured] ?? 0);
  }, 0);
}

export type TrainingProfile = {
  id: string;
  username: string;
};

type TrainSessionStats = {
  completed: number;
  hits: number;
  misses: number;
};

type WorkspaceSnapshot = {
  initialFen: string | null;
  moveHistory: StoredMove[];
  historyIndex: number;
  variationBaseIndex: number | null;
  variationMoves: StoredMove[];
  variationIndex: number;
  metadata: GameMetadata | null;
  whiteAvatarUrl: string | null;
  blackAvatarUrl: string | null;
  fileName: string;
  orientation: 'white' | 'black';
  showArrow: boolean;
  reviewIndex: number;
  activeDeckCard: DeckCard | null;
  deckFeedback: DeckFeedback | null;
  deckIndex: number;
  trainAllSession: boolean;
  trainAllQueue: DeckCard[];
  trainSessionIndex: number;
  trainSessionStats: TrainSessionStats;
  positionAnalysis: AnalysisResult | null;
  preMoveAnalyses: AnalysisResult[];
  timelineAnalyses: AnalysisResult[];
  serverError: string;
  timelineError: string;
};

export function useLabOrchestrator() {
  const labState = useLabState();
  const {
    game,
    setGame,
    initialFen,
    setInitialFen,
    moveHistory,
    setMoveHistory,
    historyIndex,
    setHistoryIndex,
    variationBaseIndex,
    setVariationBaseIndex,
    variationMoves,
    setVariationMoves,
    variationIndex,
    setVariationIndex,
    setSelectedSquare,
    squareStyles,
    setSquareStyles,
    orientation,
    setOrientation,
    showArrow,
    setShowArrow,
    mode,
    setMode,
    reviewSide,
    reviewIndex,
    setReviewIndex,
    metadata,
    setMetadata,
    whiteAvatarUrl,
    setWhiteAvatarUrl,
    blackAvatarUrl,
    setBlackAvatarUrl,
    fileName,
    setFileName,
    pgnDraft,
    pgnDialogOpen,
    setPgnDialogOpen,
    positionAnalysis,
    setPositionAnalysis,
    preMoveAnalyses,
    setPreMoveAnalyses,
    timelineAnalyses,
    setTimelineAnalyses,
    positionLoading,
    setPositionLoading,
    setTimelineLoading,
    setTimelineProgress,
    serverError,
    setServerError,
    timelineError,
    setTimelineError,
    boardWidth,
    deckIndex,
    setDeckIndex,
    trainAllSession,
    setTrainAllSession,
    trainAllQueue,
    setTrainAllQueue,
    trainSessionIndex,
    setTrainSessionIndex,
    trainSessionStats,
    setTrainSessionStats,
    activeDeckCard,
    setActiveDeckCard,
    deckFeedback,
    setDeckFeedback,
    deckFeedbackArrowsVisible,
    setDeckFeedbackArrowsVisible,
    openingLines,
    deckCards,
    setDeckCards,
    setDeckSummaries,
    selectedDeckId,
    setSelectedDeckId,
    deckLibraryLoading,
    deckCardsLoading,
    setDeckActionLoading,
    setDeckActionError,
    setOpeningTrees,
    setActiveOpeningTree,
    setSelectedOpeningTreeId,
    setActiveOpeningNodeId,
    activeOpeningTree,
    activeTrainSide,
    activeOpeningNodeId,
    openingDrillActive,
    drillPathRef,
    drillPathIndexRef,
    setReviewDeckSaveStatus,
    deckProgress,
    setDeckProgress,
    chesscomUsername,
    recentChessGames,
    trainingProfile,
    setTrainingProfile,
    trainingProfileBootstrapping,
    setTrainingProfileSubmitting,
    setTrainingProfileError,
    trainingUsername,
    setTrainingUsername,
    trainingPassword,
    setTrainingPassword,
    trainingCredentialsHydratedRef,
    setFocusTrainCreateDeck,
    saveReplayFromStart,
    deckPlaybackBusy,
    setDeckPlaybackBusy,
    trainAnalysisTick,
    boardStageRef,
    evalRailRef,
    positionRequestIdRef,
    timelineRequestIdRef,
    timelineRefineRequestIdRef,
    reviewPlaybackRequestIdRef,
    deckPlaybackRequestIdRef,
    deckReplayMovesRef,
    deckReplayInitialFenRef,
  } = labState;

  const activeRecentGameCacheKeyRef = useRef<string | null>(null);
  const activeRecentGameLinkRef = useRef<string | null>(null);
  const activeRecentGamePgnRef = useRef<string | null>(null);
  const linesBoardFilterPreviewKeyRef = useRef<string | null>(null);
  const lastReviewInteractionAtRef = useRef(Date.now());
  const progressHydratedRef = useRef(false);
  const progressSyncTimerRef = useRef<number | null>(null);
  const lastDeckLibraryProfileIdRef = useRef<string | null>(null);

  const workspaceSnapshotStoreRef = useRef(new WorkspaceSnapshotStore<WorkspaceSnapshot>());
  const workspaceStateRef = useRef<WorkspaceSnapshot>(createEmptyWorkspaceSnapshot());
  const modeRef = useRef<WorkspaceMode>('review');

  const currentFen = useMemo(() => game.fen(), [game]);

  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }

      const { width, height } = entry.contentRect;
      const isMobile = window.innerWidth <= 980;

      let availableWidth = width;
      let availableHeight = height;

      if (!isMobile) {
        // Subtract toolbar (46) + flex gap (12) + eval bar (32) + spacer (32) + grid gaps (14 * 2) = 150px
        availableWidth -= 150;
      }

      // Subtract player bars (approx 44px each = 88px) and gaps = ~110px
      availableHeight -= 110;

      const maxSquare = Math.floor(Math.min(availableWidth, availableHeight));
      const boardSize = Math.max(280, maxSquare);

      labState.setBoardWidth(boardSize);
    });

    observer.observe(stage);

    return () => {
      observer.disconnect();
    };
  }, [boardStageRef, labState.setBoardWidth]);

  useEffect(() => {
    const shouldFilter =
      mode === 'lines' &&
      Boolean(labState.linesUsername) &&
      labState.linesStudyMode === 'idle' &&
      !openingDrillActive &&
      labState.activeOpeningTree == null;

    if (!shouldFilter) {
      if (labState.activeOpeningTree != null) {
        labState.setLinesBrowseOverrideTrees(null);
      }
      labState.setLinesPositionFilterLoading(false);
      return;
    }

    const fenKey = normalizeOpeningFen(currentFen);

    if (isStandardStartFenKey(fenKey) && historyIndex === 0) {
      labState.setLinesBrowseOverrideTrees(null);
      labState.setLinesPositionFilterLoading(false);
      return;
    }

    const boardLineKey = buildMoveUciHistory(moveHistory.slice(0, historyIndex)).join(' ');
    const previewLineKey = linesBoardFilterPreviewKeyRef.current;

    if (previewLineKey != null && (previewLineKey === boardLineKey || previewLineKey.startsWith(`${boardLineKey} `))) {
      labState.setLinesBrowseOverrideTrees(null);
      labState.setLinesPositionFilterLoading(false);
      return;
    }

    linesBoardFilterPreviewKeyRef.current = null;

    let cancelled = false;
    let debounceTimer: number | null = null;
    labState.setLinesPositionFilterLoading(true);
    labState.setOpeningTreeActionError('');

    debounceTimer = window.setTimeout(() => {
      void (async () => {
        try {
          const payload = await requestOpeningTreesJson<{
            error?: string;
            tree?: OpeningTreeDetail | null;
          }>(
            `/api/opening-trees?atFenKey=${encodeURIComponent(fenKey)}&username=${encodeURIComponent(labState.linesUsername)}&trainSide=${activeTrainSide}`,
          );

          if (cancelled) {
            return;
          }

          if (payload.tree) {
            labState.setLinesBrowseOverrideTrees([openingTreeDetailToSummary(payload.tree)]);
          } else {
            labState.setLinesBrowseOverrideTrees([]);
          }
        } catch (error) {
          if (cancelled) {
            return;
          }

          labState.setLinesBrowseOverrideTrees([]);
          labState.setOpeningTreeActionError(error instanceof Error ? error.message : 'Unable to filter lines.');
        } finally {
          if (!cancelled) {
            labState.setLinesPositionFilterLoading(false);
          }
        }
      })();
    }, 400);

    return () => {
      cancelled = true;

      if (debounceTimer != null) {
        window.clearTimeout(debounceTimer);
      }
    };
  }, [
    activeTrainSide,
    currentFen,
    historyIndex,
    moveHistory,
    mode,
    openingDrillActive,
    labState.linesStudyMode,
    labState.linesUsername,
    labState.activeOpeningTree,
    labState.setLinesBrowseOverrideTrees,
    labState.setLinesPositionFilterLoading,
    labState.setOpeningTreeActionError,
  ]);

  const hasLoadedGame = moveHistory.length > 0 && metadata !== null;
  const currentMoves = useMemo(() => {
    if (variationBaseIndex != null) {
      return [...moveHistory.slice(0, variationBaseIndex), ...variationMoves.slice(0, variationIndex)];
    }

    return moveHistory.slice(0, historyIndex);
  }, [historyIndex, moveHistory, variationBaseIndex, variationIndex, variationMoves]);

  const currentMoveList = useMemo(() => buildMoveUciHistory(currentMoves), [currentMoves]);
  const currentLineKey = useMemo(
    () => getPositionCacheKey(initialFen, currentMoveList, activeDeckCard ? 'training' : 'review'),
    [activeDeckCard, currentMoveList, initialFen],
  );

  const engineContext = useMemo(
    () => ({
      currentFen,
      currentMoveList,
      currentLineKey,
      skipLinesEngineAnalysis: false,
    }),
    [currentFen, currentLineKey, currentMoveList],
  );

  const {
    analyzeTimelineDeep,
    clearEngineCache,
    fetchCachedPositionAnalysis,
    positionCacheRef,
    positionInFlightRef,
    timelineBatchInFlightRef,
  } = useLabEngine(labState, engineContext);

  const linesEngineSuspended = engineContext.skipLinesEngineAnalysis;

  useEffect(() => {
    if (linesEngineSuspended) {
      void releaseBrowserEnginePool();
    }
  }, [linesEngineSuspended]);

  const recentGamesAnalysis = useMemo(() => ({ analyzeTimelineDeep }), [analyzeTimelineDeep]);

  const recentGamesRefs = useMemo(
    () => ({
      modeRef,
      positionInFlightRef,
      lastReviewInteractionAtRef,
    }),
    [positionInFlightRef],
  );

  const {
    fetchRecentChessGames,
    preloadingGameLink,
    preloadRecentGameAnalysis,
    cancelRecentPreload,
    recentGamesWithAccuracy,
    rememberRecentGameAccuracy,
  } = useRecentGames(labState, recentGamesRefs, recentGamesAnalysis);

  const trainingProfileRefs = useMemo(
    () => ({
      progressHydratedRef,
      progressSyncTimerRef,
      trainingCredentialsHydratedRef,
    }),
    [trainingCredentialsHydratedRef],
  );

  const { saveTrainingAttempt, hydrateTrainingProgressRef } = useTrainingProfile(labState, trainingProfileRefs);

  const { cancelSoundSequence, playSound, playSoundSequence } = useLabAudio();

  const trainAnswerFeedback = useMemo(
    () =>
      deckFeedback && !deckFeedback.pending
        ? {
            correct: deckFeedback.correct,
            playedUci: deckFeedback.playedUci,
            evalLossCp: deckFeedback.evalLossCp,
          }
        : null,
    [deckFeedback],
  );
  const trainPositionAnalyses = useMemo(() => {
    void trainAnalysisTick;
    const prefetchComplete = Boolean(activeDeckCard && deckFeedback && !deckFeedback.pending);
    const maxMoveCount = prefetchComplete ? moveHistory.length : Math.min(moveHistory.length, historyIndex + 1);
    const analyses: Array<AnalysisResult | null> = [];

    for (let moveCount = 0; moveCount <= maxMoveCount; moveCount += 1) {
      const moveList = buildMoveUciHistory(currentMoves.slice(0, moveCount));
      const cacheKey = getPositionCacheKey(initialFen, moveList, 'training');
      analyses[moveCount] = positionCacheRef.current.get(cacheKey) ?? null;
    }

    if (positionAnalysis) {
      analyses[historyIndex] = positionAnalysis;
    }

    return analyses;
    // trainAnalysisTick busts stale reads from positionCacheRef after async analysis completes.
  }, [
    activeDeckCard,
    currentMoves,
    deckFeedback,
    historyIndex,
    initialFen,
    moveHistory.length,
    positionAnalysis,
    trainAnalysisTick,
    positionCacheRef,
  ]);
  const activeTrainMoveReview = useMemo(() => {
    if (!activeDeckCard || historyIndex <= 0) {
      return null;
    }

    const moveIndex = historyIndex - 1;

    if (shouldUseLiveTrainMoveReview(activeDeckCard, currentMoves, moveIndex, trainAnswerFeedback)) {
      return buildLiveTrainMoveReview(moveIndex, currentMoves, trainPositionAnalyses, initialFen);
    }

    return resolveTrainBoardMoveReview(activeDeckCard, moveIndex, currentMoves, initialFen, trainAnswerFeedback);
  }, [activeDeckCard, currentMoves, historyIndex, initialFen, trainAnswerFeedback, trainPositionAnalyses]);
  const trainUsesLivePositionEval = useMemo(() => {
    if (!activeDeckCard || historyIndex <= 0) {
      return false;
    }

    return shouldUseLiveTrainMoveReview(activeDeckCard, currentMoves, historyIndex - 1, trainAnswerFeedback);
  }, [activeDeckCard, currentMoves, historyIndex, trainAnswerFeedback]);
  const reviewDisplayAnalysis = useMemo(() => {
    if (!hasLoadedGame || activeDeckCard) {
      return null;
    }

    if (variationBaseIndex != null && variationIndex > 0) {
      return null;
    }

    return preMoveAnalyses[historyIndex] ?? timelineAnalyses[historyIndex - 1] ?? null;
  }, [
    activeDeckCard,
    hasLoadedGame,
    historyIndex,
    preMoveAnalyses,
    timelineAnalyses,
    variationBaseIndex,
    variationIndex,
  ]);
  const displayAnalysis = reviewDisplayAnalysis ?? positionAnalysis;
  const linesStudyTree = useMemo(() => {
    if (mode !== 'lines' || !activeOpeningTree) {
      return null;
    }

    return resolveLinesStudyOpeningTree(activeOpeningTree, labState.linesStudyMode, labState.learnMaxPly);
  }, [activeOpeningTree, labState.learnMaxPly, labState.linesStudyMode, mode]);
  const linesPositionCacheKey = useMemo(
    () => getPositionCacheKey(initialFen, currentMoveList, 'review'),
    [currentMoveList, initialFen],
  );
  const linesEngineAnalysisIsCurrent = useMemo(
    () => isPositionAnalysisCurrent(positionAnalysis, positionCacheRef.current.get(linesPositionCacheKey)),
    [linesPositionCacheKey, positionAnalysis, positionCacheRef],
  );
  const linesBoardEvalCp = useMemo(() => {
    if (!linesStudyTree) {
      return null;
    }

    return resolveLinesBoardEvalCp(linesStudyTree, moveHistory, historyIndex, currentFen, activeOpeningNodeId);
  }, [activeOpeningNodeId, currentFen, historyIndex, linesStudyTree, moveHistory]);
  const boardScoreLabel = useMemo(() => {
    if (mode === 'lines') {
      return resolveLinesBoardScoreLabel({
        linesBoardEvalCp,
        orientation,
        currentEngineAnalysis: displayAnalysis,
        engineAnalysisIsCurrent: linesEngineAnalysisIsCurrent,
      });
    }

    if (displayAnalysis) {
      return formatScoreLabel(displayAnalysis, orientation);
    }

    if (!trainUsesLivePositionEval && activeTrainMoveReview?.whiteEvalCp != null) {
      return formatEvalCpLabel(activeTrainMoveReview.whiteEvalCp, orientation);
    }

    if (activeDeckCard && historyIndex > 0) {
      const whiteEvalCp = activeDeckCard.moveReviews[historyIndex - 1]?.whiteEvalCp;

      if (whiteEvalCp != null) {
        return formatEvalCpLabel(whiteEvalCp, orientation);
      }
    }

    return formatScoreLabel(displayAnalysis, orientation);
  }, [
    activeDeckCard,
    activeTrainMoveReview,
    displayAnalysis,
    historyIndex,
    linesBoardEvalCp,
    linesEngineAnalysisIsCurrent,
    mode,
    orientation,
    trainUsesLivePositionEval,
  ]);
  const whiteAdvantage = useMemo(() => {
    if (mode === 'lines') {
      return resolveLinesBoardWhiteAdvantage({
        linesBoardEvalCp,
        currentEngineAnalysis: displayAnalysis,
        engineAnalysisIsCurrent: linesEngineAnalysisIsCurrent,
      });
    }

    if (displayAnalysis) {
      return getAdvantageMeter(displayAnalysis);
    }

    if (!trainUsesLivePositionEval && activeTrainMoveReview?.whiteEvalCp != null) {
      return getAdvantageMeterFromEvalCp(activeTrainMoveReview.whiteEvalCp);
    }

    if (activeDeckCard && historyIndex > 0) {
      const whiteEvalCp = activeDeckCard.moveReviews[historyIndex - 1]?.whiteEvalCp;

      if (whiteEvalCp != null) {
        return getAdvantageMeterFromEvalCp(whiteEvalCp);
      }
    }

    return getAdvantageMeter(displayAnalysis);
  }, [
    activeDeckCard,
    activeTrainMoveReview,
    displayAnalysis,
    historyIndex,
    linesBoardEvalCp,
    linesEngineAnalysisIsCurrent,
    mode,
    trainUsesLivePositionEval,
  ]);
  const isTrainCardFinished =
    (activeDeckCard != null || mode === 'lines') && deckFeedback != null && !deckFeedback.pending;
  const isAtDeckFailureFeedbackView =
    isTrainCardFinished &&
    deckFeedback != null &&
    !deckFeedback.correct &&
    deckFeedbackArrowsVisible &&
    historyIndex === moveHistory.length;
  const isViewingDeckFailurePosition =
    isAtDeckFailureFeedbackView && activeDeckCard != null && isOpponentTurnFromFen(currentFen, activeDeckCard.side);
  const trainReplayBestMoveUci = useMemo(() => {
    if (!isTrainCardFinished || !activeDeckCard) {
      return null;
    }

    return resolveTrainReplayBestMoveUci(
      activeDeckCard,
      historyIndex,
      moveHistory,
      trainPositionAnalyses,
      positionAnalysis,
    );
  }, [activeDeckCard, historyIndex, isTrainCardFinished, moveHistory, positionAnalysis, trainPositionAnalyses]);
  const reviewBestMoveArrow =
    !activeDeckCard && (mode === 'review' || showArrow) ? getBestMoveArrow(displayAnalysis?.bestMove ?? null) : [];
  const deckAnswerArrow = isAtDeckFailureFeedbackView
    ? getBestMoveArrow(deckFeedback?.expectedUci ?? activeDeckCard?.answerUci ?? null)
    : [];
  const trainBestMoveArrow =
    isTrainCardFinished && !isAtDeckFailureFeedbackView ? getBestMoveArrow(trainReplayBestMoveUci) : [];
  const deckOpponentArrow =
    isViewingDeckFailurePosition && !positionLoading && positionAnalysis?.bestMove
      ? getBestMoveArrow(positionAnalysis?.bestMove ?? null, '#ff456f')
      : [];
  const deckOpponentBestSan =
    isViewingDeckFailurePosition && !positionLoading && positionAnalysis?.bestMove
      ? formatBestMove(currentFen, positionAnalysis.bestMove)
      : null;
  const reviewSaveMoveSan =
    !activeDeckCard && hasLoadedGame && !positionLoading && displayAnalysis?.bestMove
      ? formatBestMove(currentFen, displayAnalysis.bestMove)
      : null;
  const boardArrows =
    mode === 'lines'
      ? []
      : activeDeckCard
        ? dedupeBoardArrows([...trainBestMoveArrow, ...deckAnswerArrow, ...deckOpponentArrow])
        : reviewBestMoveArrow;
  const whiteReviewName = metadata?.whitePlayer ?? 'White';
  const blackReviewName = metadata?.blackPlayer ?? 'Black';
  const whiteBoardPlayer = useMemo(
    () => ({
      color: 'white' as const,
      name: whiteReviewName,
      elo: metadata?.whiteElo ?? '',
      avatarUrl: whiteAvatarUrl,
      captured: buildCapturedPieces(currentMoves, 'white'),
      materialAdvantage: Math.max(
        0,
        getCapturedMaterialValue(currentMoves, 'white') - getCapturedMaterialValue(currentMoves, 'black'),
      ),
    }),
    [currentMoves, metadata?.whiteElo, whiteAvatarUrl, whiteReviewName],
  );
  const blackBoardPlayer = useMemo(
    () => ({
      color: 'black' as const,
      name: blackReviewName,
      elo: metadata?.blackElo ?? '',
      avatarUrl: blackAvatarUrl,
      captured: buildCapturedPieces(currentMoves, 'black'),
      materialAdvantage: Math.max(
        0,
        getCapturedMaterialValue(currentMoves, 'black') - getCapturedMaterialValue(currentMoves, 'white'),
      ),
    }),
    [blackAvatarUrl, blackReviewName, currentMoves, metadata?.blackElo],
  );
  const topBoardPlayer = orientation === 'white' ? blackBoardPlayer : whiteBoardPlayer;
  const bottomBoardPlayer = orientation === 'white' ? whiteBoardPlayer : blackBoardPlayer;
  const sortedDeckCards = useMemo(() => sortCardsForReview(deckCards, deckProgress), [deckCards, deckProgress]);
  const availableDeckCards = useMemo(
    () => getDeckStudyQueue(sortedDeckCards, deckProgress),
    [deckProgress, sortedDeckCards],
  );
  const trainStatsCards = trainAllSession ? trainAllQueue : deckCards;
  const deckStats = useMemo(
    () => summarizeDeckProgress(trainStatsCards, deckProgress),
    [deckProgress, trainStatsCards],
  );
  const trainSessionCardTotal = trainAllSession ? trainAllQueue.length : availableDeckCards.length;
  const trainSessionCardCurrent = trainAllSession
    ? trainSessionIndex + 1
    : Math.max(
        1,
        (activeDeckCard ? availableDeckCards.findIndex((card) => card.id === activeDeckCard.id) : deckIndex) + 1,
      );
  const nextDeckCard = availableDeckCards[deckIndex % Math.max(1, availableDeckCards.length)] ?? null;
  const viewedDeckCard = activeDeckCard ?? nextDeckCard;
  const activeDeckProgress = useMemo(
    () => (viewedDeckCard ? getDeckProgressEntry(deckProgress, viewedDeckCard.id) : null),
    [deckProgress, viewedDeckCard],
  );
  const deckLineMastery = useMemo(() => summarizeLineMastery(deckCards, deckProgress), [deckCards, deckProgress]);
  const reviewPlayerSide = useMemo(() => {
    if (!metadata) {
      return null;
    }

    const username = chesscomUsername.trim().toLowerCase();

    if (!username) {
      return null;
    }

    if (metadata.whitePlayer.trim().toLowerCase() === username) {
      return 'white' as const;
    }

    if (metadata.blackPlayer.trim().toLowerCase() === username) {
      return 'black' as const;
    }

    return null;
  }, [chesscomUsername, metadata]);

  const [timelineReviews, setTimelineReviews] = useState<TimelineReview[]>([]);

  const gameReview = useMemo(() => buildGameReview(timelineReviews, metadata), [metadata, timelineReviews]);
  const reviewMoments = useMemo(
    () => filterReviewMoments(gameReview.keyMoments, reviewSide),
    [gameReview.keyMoments, reviewSide],
  );
  const activeReviewMoment = reviewMoments[reviewIndex] ?? null;
  const linesBoardClassification = useMemo(() => {
    if (mode !== 'lines' || !activeOpeningTree || historyIndex <= 0) {
      return null;
    }

    const classified = classifyBoardMoveAtHistoryIndex(activeOpeningTree, moveHistory, historyIndex, activeTrainSide);

    if (!classified) {
      return null;
    }

    const move = moveHistory[historyIndex - 1];

    if (!move || move.uci !== classified.moveUci) {
      return null;
    }

    return {
      move,
      category: classified.category,
      evalLossCp: classified.evalLossCp,
    };
  }, [activeOpeningTree, activeTrainSide, historyIndex, mode, moveHistory]);
  const linesEarlyOpeningConcern = useMemo(() => {
    const classification = linesBoardClassification
      ? { category: linesBoardClassification.category, evalLossCp: linesBoardClassification.evalLossCp }
      : null;

    return resolveLinesBoardEarlyOpeningConcern({
      mode,
      trainSide: activeTrainSide,
      historyIndex,
      linesBoardEvalCp,
      linesBoardClassification: classification,
    });
  }, [activeTrainSide, historyIndex, linesBoardClassification, linesBoardEvalCp, mode]);
  const linesBoardReviewCategory = useMemo(() => {
    const lastMove = currentMoves[currentMoves.length - 1];
    const classifiedMove = linesBoardClassification?.move ?? lastMove;
    const baseCategory = linesBoardClassification
      ? linesMoveCategoryToReviewCategory(linesBoardClassification.category)
      : null;

    return resolveLinesBoardReviewCategory({
      baseCategory,
      feedback: deckFeedback,
      lastMoveUci: classifiedMove?.uci ?? null,
      studyMode: labState.linesStudyMode,
    });
  }, [currentMoves, deckFeedback, labState.linesStudyMode, linesBoardClassification]);
  const boardSquareStyles = useMemo(() => {
    const nextStyles: Record<string, CSSProperties> = {};
    const lastMove = currentMoves[currentMoves.length - 1];
    const reviewCategory = activeDeckCard
      ? (activeTrainMoveReview?.category ?? null)
      : linesBoardClassification
        ? linesBoardReviewCategory
        : hasLoadedGame && variationBaseIndex == null && historyIndex > 0
          ? timelineReviews[historyIndex - 1]?.category
          : null;
    const styledMove = linesBoardClassification?.move ?? lastMove;
    const lastMoveStyle = getReviewMoveStyle(reviewCategory);

    if (styledMove) {
      nextStyles[styledMove.from] = lastMoveStyle;
      nextStyles[styledMove.to] = lastMoveStyle;
    }

    return {
      ...nextStyles,
      ...squareStyles,
    };
  }, [
    activeDeckCard,
    activeTrainMoveReview,
    currentMoves,
    hasLoadedGame,
    historyIndex,
    linesBoardClassification,
    linesBoardReviewCategory,
    squareStyles,
    timelineReviews,
    variationBaseIndex,
  ]);
  const boardReviewBadge = useMemo(() => {
    if (historyIndex <= 0 || variationBaseIndex != null) {
      return null;
    }

    const lastMove = currentMoves[currentMoves.length - 1];
    const category = activeDeckCard
      ? (activeTrainMoveReview?.category ?? null)
      : linesBoardClassification
        ? linesBoardReviewCategory
        : hasLoadedGame
          ? timelineReviews[historyIndex - 1]?.category
          : null;

    const badgeMove = linesBoardClassification?.move ?? lastMove;

    if (!badgeMove || !category) {
      return null;
    }

    const meta = reviewCategoryMeta[category];
    const placement = getBoardSquareCenter(badgeMove.to, orientation, boardWidth);

    if (!meta?.badge || !placement) {
      return null;
    }

    return {
      badge: meta.badge,
      color: meta.color,
      ...placement,
    };
  }, [
    activeDeckCard,
    activeTrainMoveReview,
    boardWidth,
    currentMoves,
    hasLoadedGame,
    historyIndex,
    linesBoardClassification,
    linesBoardReviewCategory,
    orientation,
    timelineReviews,
    variationBaseIndex,
  ]);

  const movePairs = useMemo(() => {
    const pairs: Array<{
      moveNumber: number;
      white: StoredMove | null;
      whitePly: number;
      black: StoredMove | null;
      blackPly: number;
    }> = [];

    for (let index = 0; index < moveHistory.length; index += 2) {
      pairs.push({
        moveNumber: index / 2 + 1,
        white: moveHistory[index] ?? null,
        whitePly: index + 1,
        black: moveHistory[index + 1] ?? null,
        blackPly: index + 2,
      });
    }

    return pairs;
  }, [moveHistory]);

  useEffect(() => {
    const markInteraction = () => {
      lastReviewInteractionAtRef.current = Date.now();
    };

    window.addEventListener('pointerdown', markInteraction, { passive: true });
    window.addEventListener('keydown', markInteraction);

    return () => {
      window.removeEventListener('pointerdown', markInteraction);
      window.removeEventListener('keydown', markInteraction);
    };
  }, []);
  const scanRecentGamePreload = useEffectEvent(() => preloadRecentGameAnalysis());

  useEffect(() => {
    if (recentChessGames.length === 0 || mode !== 'review') {
      return undefined;
    }

    let stopped = false;
    let scanning = false;
    const scan = async () => {
      if (scanning || document.visibilityState !== 'visible') {
        return;
      }

      scanning = true;
      try {
        while (!stopped && (await scanRecentGamePreload())) {
          // Yield so the completed row and the next spinner can paint.
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        }
      } finally {
        scanning = false;
      }
    };

    void scan();
    const timer = window.setInterval(scan, RECENT_GAMES_PRELOAD_SCAN_MS);
    document.addEventListener('visibilitychange', scan);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', scan);
    };
  }, [mode, recentChessGames.length]);

  const suppressSpaceKeyUpRef = useRef(false);
  const loadTrainingDeckRef = useRef<
    (
      deckId?: string | null,
      options?: { autoStart?: boolean; allDecks?: boolean; libraryLoading?: boolean },
    ) => Promise<void>
  >(async () => undefined);
  const deckCardPromptStartedAtRef = useRef<number | null>(null);
  const advanceDrillToStepRef = useRef<
    (stepIndex: number, options?: { isOpponentMovePlayback?: boolean; syncOnly?: boolean }) => void
  >(() => {});
  const advanceReviewCardRef = useRef<() => void>(() => {});
  const cancelDrillOpponentMoveRef = useRef<() => void>(() => {});
  const linesGameTimeoutRef = useRef<number | null>(null);
  const learnBranchForkConfirmedRef = useRef(false);
  const updateLinesNodeProgressRef = useRef<(update: SavedOpeningAttempt) => void>(() => {});
  const playDeckReplayToIndexRef = useRef<
    ((targetIndex: number, trainSide: 'white' | 'black', startIndex?: number) => Promise<boolean | undefined>) | null
  >(null);
  const linesSession = useLinesSession();

  const gameContext = useMemo(
    () => ({
      advanceDrillToStepRef,
      advanceReviewCardRef,
      cancelDrillOpponentMoveRef,
      linesGameTimeoutRef,
      playSoundSequence,
      playSound,
      saveTrainingAttempt,
      timelineRefineRequestIdRef,
      deckCardPromptStartedAtRef,
      modeRef,
      drillPathRef,
      drillPathIndexRef,
      linesSession,
      playDeckReplayToIndexRef,
      deckPlaybackRequestIdRef,
      deckReplayInitialFenRef,
      deckReplayMovesRef,
      updateLinesNodeProgressRef,
    }),
    [
      playSoundSequence,
      playSound,
      saveTrainingAttempt,
      timelineRefineRequestIdRef,
      deckPlaybackRequestIdRef,
      deckReplayInitialFenRef,
      deckReplayMovesRef,
      updateLinesNodeProgressRef,
      drillPathRef,
      drillPathIndexRef,
      linesSession,
    ],
  );

  const {
    clearSelection,
    clearVariation,
    highlightMoves,
    boardPlayAllowed,
    tryMove,
    jumpToIndex,
    undoMove,
    stepReviewHistoryBack,
    stepReviewHistoryForward,
  } = useLabGame(labState, gameContext);
  const applyWorkspaceSnapshot = useCallback(
    (snapshot: WorkspaceSnapshot) => {
      positionRequestIdRef.current += 1;
      timelineRequestIdRef.current += 1;
      timelineRefineRequestIdRef.current += 1;
      const appliedVariationIndex = snapshot.variationIndex ?? snapshot.variationMoves.length;
      const nextGame =
        snapshot.variationBaseIndex != null
          ? restoreGameFromVariationBranch(
              snapshot.moveHistory,
              snapshot.initialFen,
              snapshot.variationBaseIndex,
              snapshot.variationMoves,
              appliedVariationIndex,
            )
          : restoreGameFromHistory(snapshot.moveHistory, snapshot.initialFen, snapshot.historyIndex);

      setInitialFen(snapshot.initialFen);
      setMoveHistory(snapshot.moveHistory);
      setHistoryIndex(snapshot.historyIndex);
      setVariationBaseIndex(snapshot.variationBaseIndex);
      setVariationMoves(snapshot.variationMoves);
      setVariationIndex(appliedVariationIndex);
      setGame(nextGame);
      setMetadata(snapshot.metadata);
      setWhiteAvatarUrl(snapshot.whiteAvatarUrl);
      setBlackAvatarUrl(snapshot.blackAvatarUrl);
      setFileName(snapshot.fileName);
      setOrientation(snapshot.orientation);
      setShowArrow(snapshot.showArrow);
      setReviewIndex(snapshot.reviewIndex);
      setActiveDeckCard(snapshot.activeDeckCard);
      setDeckFeedback(snapshot.deckFeedback);
      setDeckFeedbackArrowsVisible(false);
      setDeckIndex(snapshot.deckIndex);
      setTrainAllSession(snapshot.trainAllSession);
      setTrainAllQueue([...(snapshot.trainAllQueue ?? [])]);
      setTrainSessionIndex(snapshot.trainSessionIndex ?? 0);
      setTrainSessionStats({ ...(snapshot.trainSessionStats ?? createEmptyTrainSessionStats()) });
      setPositionAnalysis(snapshot.positionAnalysis);
      setPreMoveAnalyses(snapshot.preMoveAnalyses);
      setTimelineAnalyses(snapshot.timelineAnalyses);
      setTimelineReviews(
        buildTimelineReviews(
          snapshot.moveHistory,
          snapshot.preMoveAnalyses,
          snapshot.timelineAnalyses,
          snapshot.initialFen,
          snapshot.metadata,
        ),
      );
      setPositionLoading(false);
      setTimelineLoading(false);
      setServerError(snapshot.serverError);
      setTimelineError(snapshot.timelineError);
      setSelectedSquare(null);
      setSquareStyles({});
    },
    [
      setActiveDeckCard,
      setBlackAvatarUrl,
      setDeckFeedback,
      setDeckFeedbackArrowsVisible,
      setDeckIndex,
      setFileName,
      setGame,
      setHistoryIndex,
      setInitialFen,
      setMetadata,
      setMoveHistory,
      setOrientation,
      setPositionAnalysis,
      setPreMoveAnalyses,
      setReviewIndex,
      setServerError,
      setShowArrow,
      setTimelineAnalyses,
      setTimelineError,
      setTrainAllQueue,
      setTrainAllSession,
      setTrainSessionIndex,
      setTrainSessionStats,
      setVariationBaseIndex,
      setVariationMoves,
      setVariationIndex,
      setWhiteAvatarUrl,
      setPositionLoading,
      setTimelineLoading,
      setSelectedSquare,
      setSquareStyles,
      timelineRefineRequestIdRef,
      timelineRequestIdRef,
      positionRequestIdRef,
    ],
  );

  const persistReviewWorkspaceSnapshot = useCallback(() => {
    if (modeRef.current !== 'review' || workspaceStateRef.current.metadata == null) {
      return;
    }

    workspaceSnapshotStoreRef.current.save('review', normalizeWorkspaceSnapshot(workspaceStateRef.current));
  }, []);

  const persistTrainWorkspaceSnapshot = useCallback(() => {
    if (modeRef.current !== 'train') {
      return;
    }

    workspaceSnapshotStoreRef.current.save('train', normalizeWorkspaceSnapshot(workspaceStateRef.current));
  }, []);

  const persistLinesWorkspaceSnapshot = useCallback(() => {
    if (modeRef.current !== 'lines') {
      return;
    }

    workspaceSnapshotStoreRef.current.save('lines', normalizeWorkspaceSnapshot(workspaceStateRef.current));
  }, []);

  const switchWorkspaceMode = useCallback(
    (nextMode: WorkspaceMode) => {
      if (modeRef.current === nextMode) {
        return;
      }

      if (modeRef.current === 'review') {
        persistReviewWorkspaceSnapshot();
      } else if (modeRef.current === 'train') {
        persistTrainWorkspaceSnapshot();
      } else if (modeRef.current === 'lines') {
        persistLinesWorkspaceSnapshot();
      }

      const nextSnapshot = workspaceSnapshotStoreRef.current.load(nextMode);

      if (nextSnapshot) {
        applyWorkspaceSnapshot(nextSnapshot);
      } else if (nextMode === 'lines') {
        setActiveDeckCard(null);
        setDeckFeedback(null);
        setDeckFeedbackArrowsVisible(false);
      }

      setMode(nextMode);
      if (nextMode === 'review') {
        setShowArrow(true);
      }
    },
    [
      applyWorkspaceSnapshot,
      setActiveDeckCard,
      setDeckFeedback,
      setDeckFeedbackArrowsVisible,
      setMode,
      setShowArrow,
      persistTrainWorkspaceSnapshot,
      persistReviewWorkspaceSnapshot,
      persistLinesWorkspaceSnapshot,
    ],
  );

  const openTrainCreateDeck = useCallback(() => {
    if (!trainingProfile) {
      setFocusTrainCreateDeck(true);
      return;
    }

    switchWorkspaceMode('train');
    setFocusTrainCreateDeck(true);
  }, [switchWorkspaceMode, trainingProfile, setFocusTrainCreateDeck]);

  const trainingContext = useMemo(
    () => ({
      playSound,
      playSoundSequence,
      clearVariation,
      clearSelection,
      persistReviewWorkspaceSnapshot,
      deckCardPromptStartedAtRef,
      deckReplayInitialFenRef,
      deckReplayMovesRef,
      timelineRefineRequestIdRef,
      modeRef,
    }),
    [
      clearSelection,
      clearVariation,
      persistReviewWorkspaceSnapshot,
      playSound,
      playSoundSequence,
      timelineRefineRequestIdRef,
      deckReplayInitialFenRef,
      deckReplayMovesRef,
    ],
  );

  const { playDeckReplayToIndex, startDeckCardWithReplay, loadTrainingDeck, selectedDeckIdRef } = useLabTraining(
    labState,
    trainingContext,
  );

  const playBoardMovesToIndex = useLabReplay(labState, {
    playSound,
    clearVariation,
    clearSelection,
    replayInitialFenRef: deckReplayInitialFenRef,
    replayMovesRef: deckReplayMovesRef,
  });

  useEffect(() => {
    playDeckReplayToIndexRef.current = playBoardMovesToIndex;
  }, [playBoardMovesToIndex]);

  const deckProgressRef = useRef(deckProgress);
  const deckFeedbackRef = useRef(deckFeedback);

  const linesContext = useMemo(
    () => ({
      playSound,
      playSoundSequence,
      cancelSoundSequence,
      playDeckReplayToIndex: playBoardMovesToIndex,
      clearSelection,
      clearVariation,
      fetchCachedPositionAnalysis,
      positionRequestIdRef,
      timelineRequestIdRef,
      deckReplayInitialFenRef,
      deckReplayMovesRef,
      deckPlaybackRequestIdRef,
      linesGameTimeoutRef,
      modeRef,
      linesSession,
      learnBranchForkConfirmedRef,
      linesBoardFilterPreviewKeyRef,
      updateLinesNodeProgressRef,
    }),
    [
      clearSelection,
      clearVariation,
      fetchCachedPositionAnalysis,
      playBoardMovesToIndex,
      cancelSoundSequence,
      playSound,
      playSoundSequence,
      positionRequestIdRef,
      timelineRequestIdRef,
      deckReplayMovesRef,
      deckReplayInitialFenRef,
      deckPlaybackRequestIdRef,
      linesSession,
      updateLinesNodeProgressRef,
    ],
  );

  const {
    loadOpeningTrees,
    cancelOpeningTreesLoad,
    checkpointLoading,
    checkpointError,
    studyPreparing,
    importRecentOpeningTrees,
    advanceDrillToStep,
    advanceReviewCard,
    startLinesLearn,
    startLinesReview,
    startNextLearnBranch,
    startOpeningDrill,
    quitLinesSession,
    stopOpeningDrill,
    cancelDrillOpponentMove,
    previewOpeningTreeRoot,
    selectOpeningTree,
    selectOpeningNode,
  } = useLabLines(labState, linesContext);

  useEffect(() => {
    cancelDrillOpponentMoveRef.current = cancelDrillOpponentMove;
  }, [cancelDrillOpponentMove]);

  useEffect(() => {
    advanceDrillToStepRef.current = advanceDrillToStep;
  }, [advanceDrillToStep]);

  useEffect(() => {
    advanceReviewCardRef.current = advanceReviewCard;
  }, [advanceReviewCard]);

  const { createTrainingDeck, generateRecentTrainingDeck, renameTrainingDeck, deleteTrainingDeck } = useLabDeckManager(
    labState,
    { loadTrainingDeck },
  );

  const { goToReviewMoment, cancelReviewPlayback } = useLabReview(labState, {
    reviewPlaybackRequestIdRef,
    playSoundSequence,
    jumpToIndex,
    activeDeckCard,
    reviewPlayerSide,
    orientation,
  });

  const jumpToReviewIndex = useCallback(
    (index: number) => {
      if (mode === 'review' && !activeDeckCard) {
        cancelReviewPlayback();
      }
      jumpToIndex(index);
    },
    [activeDeckCard, cancelReviewPlayback, jumpToIndex, mode],
  );

  const handleGoToReviewMoment = useCallback(
    (index: number) => {
      goToReviewMoment(index, reviewMoments, { clearVariation, clearSelection });
    },
    [clearSelection, clearVariation, goToReviewMoment, reviewMoments],
  );

  loadTrainingDeckRef.current = loadTrainingDeck;

  useEffect(() => {
    deckProgressRef.current = deckProgress;
  }, [deckProgress]);

  useEffect(() => {
    deckFeedbackRef.current = deckFeedback;
  }, [deckFeedback]);

  useEffect(() => {
    selectedDeckIdRef.current = selectedDeckId;
  }, [selectedDeckId, selectedDeckIdRef]);

  useEffect(() => {
    if (!trainingProfile?.id || trainingProfileBootstrapping || trainAllSession || mode !== 'train') {
      if (!trainingProfile?.id) {
        lastDeckLibraryProfileIdRef.current = null;
      }

      return;
    }

    if (lastDeckLibraryProfileIdRef.current === trainingProfile.id) {
      return;
    }

    lastDeckLibraryProfileIdRef.current = trainingProfile.id;
    const storedDeckId =
      typeof window === 'undefined' ? null : window.localStorage.getItem(LAST_TRAINING_DECK_STORAGE_KEY);

    void loadTrainingDeckRef.current(storedDeckId, { libraryLoading: true });
  }, [mode, trainingProfile?.id, trainingProfileBootstrapping, trainAllSession]);

  useEffect(() => {
    if (!labState.linesUsername || mode !== 'lines') {
      if (!labState.linesUsername) {
        setOpeningTrees([]);
        setActiveOpeningTree(null);
        setSelectedOpeningTreeId(null);
        setActiveOpeningNodeId(null);
      }

      return;
    }

    void loadOpeningTrees();
    return cancelOpeningTreesLoad;
  }, [
    cancelOpeningTreesLoad,
    loadOpeningTrees,
    mode,
    labState.linesUsername,
    setOpeningTrees,
    setSelectedOpeningTreeId,
    setActiveOpeningTree,
    setActiveOpeningNodeId,
  ]);

  useEffect(() => {
    setReviewIndex((value) => Math.max(0, Math.min(value, Math.max(0, reviewMoments.length - 1))));
  }, [reviewMoments.length, setReviewIndex]);

  const loadDeckCard = useCallback(
    async (card: DeckCard | null) => {
      if (!card) {
        return;
      }

      await startDeckCardWithReplay(card, openingLines);
    },
    [openingLines, startDeckCardWithReplay],
  );

  const finishDeckTrainingSession = useCallback(() => {
    const wasTrainAllSession = trainAllSession;
    const restoreDeckId =
      selectedDeckId ??
      (typeof window !== 'undefined' ? window.localStorage.getItem(LAST_TRAINING_DECK_STORAGE_KEY) : null);

    setTrainAllSession(false);
    setTrainAllQueue([]);
    setTrainSessionIndex(0);
    setTrainSessionStats(createEmptyTrainSessionStats());
    setActiveDeckCard(null);
    setDeckFeedback(null);
    setDeckFeedbackArrowsVisible(false);
    positionRequestIdRef.current += 1;
    setGame(new Chess());
    setInitialFen(null);
    setMoveHistory([]);
    setHistoryIndex(0);
    clearVariation();
    setMetadata(null);
    setWhiteAvatarUrl(null);
    setBlackAvatarUrl(null);
    setFileName('');
    setPositionAnalysis(null);
    setPreMoveAnalyses([]);
    setTimelineAnalyses([]);
    setPositionLoading(false);
    setTimelineLoading(false);
    setServerError('');
    setTimelineError('');
    clearSelection();

    if (wasTrainAllSession) {
      void loadTrainingDeck(restoreDeckId, { autoStart: false, libraryLoading: false });
    }
  }, [
    loadTrainingDeck,
    selectedDeckId,
    trainAllSession,
    setTrainAllQueue,
    setDeckFeedback,
    positionRequestIdRef,
    setMoveHistory,
    setTrainAllSession,
    setFileName,
    setTimelineLoading,
    setTimelineError,
    clearSelection,
    setTrainSessionIndex,
    setWhiteAvatarUrl,
    setTimelineAnalyses,
    setHistoryIndex,
    setActiveDeckCard,
    setGame,
    setDeckFeedbackArrowsVisible,
    setPositionLoading,
    setTrainSessionStats,
    setPositionAnalysis,
    setPreMoveAnalyses,
    setBlackAvatarUrl,
    setServerError,
    setMetadata,
    setInitialFen,
    clearVariation,
  ]);

  const deckBusy = deckLibraryLoading || deckCardsLoading;

  const trainDeckFromLibrary = useCallback(
    async (deckId: string) => {
      setTrainAllSession(false);
      setTrainAllQueue([]);
      setTrainSessionIndex(0);
      setTrainSessionStats(createEmptyTrainSessionStats());
      setActiveDeckCard(null);
      setDeckFeedback(null);
      setDeckFeedbackArrowsVisible(false);
      setSelectedDeckId(deckId);

      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LAST_TRAINING_DECK_STORAGE_KEY, deckId);
      }

      if (deckId === selectedDeckId && deckCards.length > 0 && !deckBusy) {
        const nextCard = getDeckStudyQueue(deckCards, deckProgress)[0] ?? null;

        if (nextCard) {
          setDeckIndex(0);
          await startDeckCardWithReplay(nextCard, openingLines);
        }

        return;
      }

      await loadTrainingDeck(deckId, { autoStart: true, libraryLoading: false });
    },
    [
      deckBusy,
      deckCards,
      deckProgress,
      loadTrainingDeck,
      openingLines,
      selectedDeckId,
      startDeckCardWithReplay,
      setTrainAllQueue,
      setDeckFeedback,
      setDeckFeedbackArrowsVisible,
      setTrainSessionStats,
      setSelectedDeckId,
      setDeckIndex,
      setTrainSessionIndex,
      setTrainAllSession,
      setActiveDeckCard,
    ],
  );

  const trainAllDecks = useCallback(async () => {
    setTrainAllSession(true);
    setActiveDeckCard(null);
    setDeckFeedback(null);
    setDeckFeedbackArrowsVisible(false);
    await loadTrainingDeck(undefined, { autoStart: true, allDecks: true });
  }, [loadTrainingDeck, setActiveDeckCard, setDeckFeedbackArrowsVisible, setTrainAllSession, setDeckFeedback]);

  function selectSaveDeck(deckId: string) {
    setSelectedDeckId(deckId);

    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_TRAINING_DECK_STORAGE_KEY, deckId);
    }
  }

  const advanceDeckCard = useCallback(() => {
    deckPlaybackRequestIdRef.current += 1;
    setDeckPlaybackBusy(false);
    const feedback = deckFeedbackRef.current;

    if (feedback && !feedback.pending) {
      setTrainSessionStats((previous) => ({
        completed: previous.completed + 1,
        hits: previous.hits + (feedback.correct ? 1 : 0),
        misses: previous.misses + (feedback.correct ? 0 : 1),
      }));
    }

    if (trainAllSession) {
      if (trainAllQueue.length === 0) {
        return;
      }

      if (trainSessionIndex >= trainAllQueue.length - 1) {
        finishDeckTrainingSession();
        return;
      }

      const nextIndex = trainSessionIndex + 1;
      setTrainSessionIndex(nextIndex);
      loadDeckCard(trainAllQueue[nextIndex]);
      return;
    }

    const sessionCards = availableDeckCards;

    if (sessionCards.length === 0) {
      return;
    }

    const currentCardId = activeDeckCard?.id ?? null;
    const nextPriorityCard = sessionCards.find((card) => card.id !== currentCardId) ?? sessionCards[0];
    const nextIndex = sessionCards.findIndex((card) => card.id === nextPriorityCard.id);

    setDeckIndex(nextIndex);
    loadDeckCard(nextPriorityCard);
  }, [
    activeDeckCard,
    availableDeckCards,
    finishDeckTrainingSession,
    loadDeckCard,
    trainAllQueue,
    trainAllSession,
    trainSessionIndex,
    setTrainSessionIndex,
    setTrainSessionStats,
    setDeckPlaybackBusy,
    setDeckIndex,
    deckPlaybackRequestIdRef,
  ]);

  const deleteActiveDeckCard = useCallback(async () => {
    const card = activeDeckCard ?? nextDeckCard;

    if (!card || !selectedDeckId) {
      return;
    }

    setDeckActionLoading(true);
    setDeckActionError('');

    try {
      const response = await fetch('/api/training-deck', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_card',
          deckId: selectedDeckId,
          cardId: card.id,
        }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? 'Unable to delete card.');
      }

      const remainingCards = deckCards.filter((entry) => entry.id !== card.id);
      const nextProgress = { ...deckProgress };
      delete nextProgress[card.id];

      setDeckCards(remainingCards);
      setDeckProgress(nextProgress);
      setActiveDeckCard(null);
      setDeckFeedback(null);
      setDeckFeedbackArrowsVisible(false);

      const nextTrainingCard = getDeckStudyQueue(remainingCards, nextProgress)[0] ?? null;

      if (nextTrainingCard) {
        loadDeckCard(nextTrainingCard);
      } else {
        positionRequestIdRef.current += 1;
        setGame(new Chess());
        setInitialFen(null);
        setMoveHistory([]);
        setHistoryIndex(0);
        clearVariation();
        setMetadata(null);
        setFileName('');
        setPositionAnalysis(null);
        setPreMoveAnalyses([]);
        setTimelineAnalyses([]);
        clearSelection();
      }

      await loadTrainingDeck(selectedDeckId);
    } catch (error) {
      setDeckActionError(error instanceof Error ? error.message : 'Unable to delete card.');
    } finally {
      setDeckActionLoading(false);
    }
  }, [
    activeDeckCard,
    deckCards,
    deckProgress,
    loadDeckCard,
    loadTrainingDeck,
    nextDeckCard,
    selectedDeckId,
    setPositionAnalysis,
    setDeckActionError,
    setMetadata,
    setTimelineAnalyses,
    setGame,
    setDeckFeedbackArrowsVisible,
    setActiveDeckCard,
    setDeckActionLoading,
    setMoveHistory,
    setFileName,
    setPreMoveAnalyses,
    setInitialFen,
    setDeckFeedback,
    setDeckCards,
    setDeckProgress,
    clearVariation,
    positionRequestIdRef,
    setHistoryIndex,
    clearSelection,
  ]);

  const keyboardStateRef = useRef({
    activeDeckCard: null as typeof activeDeckCard,
    advanceDeckCard: (() => undefined) as typeof advanceDeckCard,
    cancelReviewPlayback: (() => undefined) as typeof cancelReviewPlayback,
    clearSelection: (() => undefined) as typeof clearSelection,
    clearVariation: (() => undefined) as typeof clearVariation,
    deckFeedback: null as typeof deckFeedback,
    deckPlaybackBusy: false,
    historyIndex: 0,
    initialFen: null as string | null,
    jumpToIndex: ((_index: number) => undefined) as typeof jumpToIndex,
    mode: 'review' as WorkspaceMode,
    moveHistory: [] as StoredMove[],
    openingDrillActive: false,
    orientation: 'white' as 'white' | 'black',
    pgnDialogOpen: false,
    playSoundSequence: ((_soundKeys: ChessSoundKey[]) => undefined) as typeof playSoundSequence,
    spaceMoveUci: null as string | null | undefined,
    reviewPlayerSide: null as typeof reviewPlayerSide,
    stepReviewHistoryBack: (() => undefined) as typeof stepReviewHistoryBack,
    stepReviewHistoryForward: (() => undefined) as typeof stepReviewHistoryForward,
    setDeckFeedback: ((_value: DeckFeedback | null) => undefined) as typeof setDeckFeedback,
    setDeckFeedbackArrowsVisible: ((_value: boolean) => undefined) as typeof setDeckFeedbackArrowsVisible,
    setGame: ((_game: Chess) => undefined) as typeof setGame,
    setHistoryIndex: ((_value: number) => undefined) as typeof setHistoryIndex,
    tryMove: ((_from: string, _to: string) => false) as typeof tryMove,
  });

  keyboardStateRef.current = {
    activeDeckCard,
    advanceDeckCard,
    cancelReviewPlayback,
    clearSelection,
    clearVariation,
    deckFeedback,
    deckPlaybackBusy,
    historyIndex,
    initialFen,
    jumpToIndex,
    mode,
    moveHistory,
    openingDrillActive,
    orientation,
    pgnDialogOpen,
    playSoundSequence,
    spaceMoveUci:
      mode === 'lines' && openingDrillActive ? labState.openingDrillExpected?.uci : positionAnalysis?.bestMove,
    reviewPlayerSide,
    stepReviewHistoryBack,
    stepReviewHistoryForward,
    setDeckFeedback,
    setDeckFeedbackArrowsVisible,
    setGame,
    setHistoryIndex,
    tryMove,
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = keyboardStateRef.current;
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (isTyping || state.pgnDialogOpen) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        event.stopPropagation();
        suppressSpaceKeyUpRef.current = true;
        if (event.repeat) return;

        if (state.mode === 'train' && state.activeDeckCard) {
          if (state.deckPlaybackBusy) {
            return;
          }

          if (state.activeDeckCard && state.deckFeedback && !state.deckFeedback.pending) {
            state.advanceDeckCard();
          }

          return;
        }

        const move = state.spaceMoveUci;

        if (move && move.length >= 4) {
          state.tryMove(move.slice(0, 2), move.slice(2, 4), move[4]);
        }

        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();

        if (state.mode === 'lines' && state.deckPlaybackBusy) {
          return;
        }

        if (state.mode === 'review' && !state.activeDeckCard && !state.openingDrillActive) {
          state.cancelReviewPlayback();
          state.stepReviewHistoryBack();
          return;
        }

        if (state.mode === 'lines' && state.historyIndex > 0) {
          state.jumpToIndex(state.historyIndex - 1);
          return;
        }

        if (state.openingDrillActive) {
          state.jumpToIndex(state.historyIndex - 1);
          return;
        }

        const boundedIndex = Math.max(0, Math.min(state.historyIndex - 1, state.moveHistory.length));
        const nextGame = restoreGameFromHistory(state.moveHistory, state.initialFen, boundedIndex);

        if (boundedIndex === state.historyIndex - 1) {
          const replayedMove = state.moveHistory[boundedIndex];

          if (replayedMove) {
            const playerSide = state.activeDeckCard?.side ?? state.reviewPlayerSide;
            const isSelfMove =
              playerSide == null
                ? state.orientation === 'white'
                : (playerSide === 'white' && replayedMove.color === 'w') ||
                  (playerSide === 'black' && replayedMove.color === 'b');

            state.playSoundSequence([getPrimaryMoveSound(replayedMove, isSelfMove)]);
          }
        }

        state.setHistoryIndex(boundedIndex);
        if (state.activeDeckCard || state.openingDrillActive) {
          state.setDeckFeedbackArrowsVisible(false);
          state.setDeckFeedback(null);
        }
        state.clearVariation();
        state.setGame(nextGame);
        state.clearSelection();
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();

        if (state.mode === 'lines' && state.deckPlaybackBusy) {
          return;
        }

        if (state.mode === 'review' && !state.activeDeckCard && !state.openingDrillActive) {
          state.cancelReviewPlayback();
          state.stepReviewHistoryForward();
          return;
        }

        if (state.mode === 'lines' && state.historyIndex < state.moveHistory.length) {
          state.jumpToIndex(state.historyIndex + 1, { playForwardSound: true });
          return;
        }

        if (state.openingDrillActive) {
          state.jumpToIndex(state.historyIndex + 1, { playForwardSound: true });
          return;
        }

        const boundedIndex = Math.max(0, Math.min(state.historyIndex + 1, state.moveHistory.length));
        const nextGame = restoreGameFromHistory(state.moveHistory, state.initialFen, boundedIndex);

        if (boundedIndex === state.historyIndex + 1) {
          const replayedMove = state.moveHistory[state.historyIndex];

          if (replayedMove) {
            const playerSide = state.activeDeckCard?.side ?? state.reviewPlayerSide;
            const isSelfMove =
              playerSide == null
                ? state.orientation === 'white'
                : (playerSide === 'white' && replayedMove.color === 'w') ||
                  (playerSide === 'black' && replayedMove.color === 'b');

            state.playSoundSequence(
              getMoveSoundSequence({
                move: replayedMove,
                isSelfMove,
                isCheck: nextGame.isCheck(),
                isCheckmate: nextGame.isCheckmate(),
                isGameOver: nextGame.isGameOver(),
              }),
            );
          }
        }

        state.setHistoryIndex(boundedIndex);
        if (state.activeDeckCard) {
          state.setDeckFeedbackArrowsVisible(false);
        }
        state.clearVariation();
        state.setGame(nextGame);
        state.clearSelection();
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();

        if (state.mode === 'review' && !state.activeDeckCard && !state.openingDrillActive) {
          state.cancelReviewPlayback();
          state.jumpToIndex(state.moveHistory.length);
          return;
        }

        if (state.openingDrillActive) {
          state.jumpToIndex(state.moveHistory.length);
          return;
        }

        const boundedIndex = state.moveHistory.length;
        const nextGame = restoreGameFromHistory(state.moveHistory, state.initialFen, boundedIndex);

        state.setHistoryIndex(boundedIndex);
        if (state.activeDeckCard) {
          state.setDeckFeedbackArrowsVisible(false);
        }
        state.clearVariation();
        state.setGame(nextGame);
        state.clearSelection();
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();

        if (state.mode === 'lines' && state.openingDrillActive) {
          return;
        }

        if (state.mode === 'review' && !state.activeDeckCard && !state.openingDrillActive) {
          state.cancelReviewPlayback();
          state.jumpToIndex(0);
          return;
        }

        if (state.openingDrillActive) {
          state.jumpToIndex(state.moveHistory.length > 0 ? 1 : 0);
          return;
        }

        const boundedIndex = state.moveHistory.length > 0 ? 1 : 0;
        const nextGame = restoreGameFromHistory(state.moveHistory, state.initialFen, boundedIndex);

        state.setHistoryIndex(boundedIndex);
        if (state.activeDeckCard) {
          state.setDeckFeedbackArrowsVisible(false);
        }
        state.clearVariation();
        state.setGame(nextGame);
        state.clearSelection();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || !suppressSpaceKeyUpRef.current) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      suppressSpaceKeyUpRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);

  function openLinesPositionInReview() {
    const transfer = buildLinesReviewTransfer({
      initialFen,
      moves: currentMoves,
      trainSide: activeTrainSide,
      treeName: activeOpeningTree?.name ?? '',
      username: chesscomUsername,
    });

    if (transfer.moveHistory.length === 0) {
      return;
    }

    cancelDrillOpponentMove();
    cancelSoundSequence();
    cancelReviewPlayback();
    deckPlaybackRequestIdRef.current += 1;
    setDeckPlaybackBusy(false);
    activeRecentGameCacheKeyRef.current = null;
    activeRecentGameLinkRef.current = null;
    activeRecentGamePgnRef.current = null;

    const snapshot = normalizeWorkspaceSnapshot({
      ...createEmptyWorkspaceSnapshot(),
      fileName: transfer.fileName,
      historyIndex: transfer.historyIndex,
      initialFen: transfer.initialFen,
      metadata: transfer.metadata,
      moveHistory: transfer.moveHistory,
      orientation: transfer.orientation,
      showArrow: true,
    });

    persistLinesWorkspaceSnapshot();
    workspaceSnapshotStoreRef.current.save('review', snapshot);
    applyWorkspaceSnapshot(snapshot);
    setTimelineProgress(null);
    setMode('review');
    modeRef.current = 'review';
    void runTimelineAnalysis(transfer.moveHistory, transfer.initialFen, transfer.metadata);
  }

  async function runTimelineAnalysis(
    nextMoves = moveHistory,
    nextInitialFen = initialFen,
    nextMetadata: GameMetadata | null = metadata,
  ) {
    cancelRecentPreload('interactive review started');
    const requestId = ++timelineRequestIdRef.current;
    timelineRefineRequestIdRef.current += 1;

    if (nextMoves.length === 0) {
      setPreMoveAnalyses([]);
      setTimelineAnalyses([]);
      setTimelineReviews([]);
      setTimelineError('');
      setTimelineLoading(false);
      setTimelineProgress(null);
      return;
    }

    setTimelineLoading(true);
    setTimelineProgress(TIMELINE_ENGINE_PROGRESS_OFFSET);
    setTimelineError('');

    try {
      const sequence = await analyzeTimelineDeep(
        nextMoves,
        nextInitialFen,
        (progress) => {
          if (timelineRequestIdRef.current === requestId) {
            setTimelineProgress(TIMELINE_ENGINE_PROGRESS_OFFSET + progress * TIMELINE_ENGINE_PROGRESS_WEIGHT);
          }
        },
        'review',
      );

      if (timelineRequestIdRef.current !== requestId) {
        return;
      }

      const nextPreMoveAnalyses = sequence.slice(0, -1);
      const nextTimelineAnalyses = sequence.slice(1);
      setPreMoveAnalyses(nextPreMoveAnalyses);
      setTimelineAnalyses(nextTimelineAnalyses);

      setTimelineProgress(96);

      const reviews = buildTimelineReviews(
        nextMoves,
        nextPreMoveAnalyses,
        nextTimelineAnalyses,
        nextInitialFen,
        nextMetadata,
      );
      setTimelineReviews(reviews);

      setTimelineProgress(100);

      if (activeRecentGameCacheKeyRef.current) {
        rememberRecentGameAccuracy(
          activeRecentGameCacheKeyRef.current,
          buildGameReview(reviews, nextMetadata).accuracy,
        );
        void saveCachedTimelineAnalysis({
          cacheKey: activeRecentGameCacheKeyRef.current,
          gameLink: activeRecentGameLinkRef.current,
          pgn: activeRecentGamePgnRef.current,
          preMoveAnalyses: nextPreMoveAnalyses,
          timelineAnalyses: nextTimelineAnalyses,
        });
      }
    } catch (error) {
      if (timelineRequestIdRef.current !== requestId) {
        return;
      }

      setPreMoveAnalyses([]);
      setTimelineAnalyses([]);
      setTimelineReviews([]);
      setTimelineError(error instanceof Error ? error.message : 'Unable to analyze the line.');
    } finally {
      if (timelineRequestIdRef.current === requestId) {
        setTimelineLoading(false);
        setTimelineProgress(null);
      }
    }
  }

  async function loadPgnText(
    name: string,
    content: string,
    preferredOrientation?: 'white' | 'black',
    options?: {
      cachedAnalysis?: CachedTimelineAnalysis | null;
      cacheKey?: string | null;
      gameLink?: string | null;
      skipAnalysis?: boolean;
      whiteAvatarUrl?: string | null;
      blackAvatarUrl?: string | null;
    },
  ) {
    cancelRecentPreload('game opened');
    persistTrainWorkspaceSnapshot();
    workspaceSnapshotStoreRef.current.remove('review');
    timelineRefineRequestIdRef.current += 1;
    activeRecentGameCacheKeyRef.current = options?.cacheKey ?? null;
    activeRecentGameLinkRef.current = options?.gameLink ?? null;
    activeRecentGamePgnRef.current = options?.cacheKey ? content : null;

    try {
      const loadedGame = new Chess();
      loadedGame.loadPgn(content);

      const nextInitialFen = loadedGame.header().FEN ?? null;
      const nextHistory = loadedGame.history({ verbose: true }).map(toStoredMove);
      const nextGame = restoreGameFromHistory(nextHistory, nextInitialFen, 0);
      const requestedCachedAnalysis = options?.cachedAnalysis ?? null;
      const cachedAnalysis = isUsableCachedTimelineAnalysis(requestedCachedAnalysis, nextHistory.length)
        ? requestedCachedAnalysis
        : null;

      const nextMetadata = extractMetadataFromGame(loadedGame);

      setInitialFen(nextInitialFen);
      setMoveHistory(nextHistory);
      setHistoryIndex(0);
      clearVariation();
      setGame(nextGame);
      setMetadata(nextMetadata);
      setWhiteAvatarUrl(options?.whiteAvatarUrl ?? null);
      setBlackAvatarUrl(options?.blackAvatarUrl ?? null);
      setFileName(name);
      setMode('review');
      modeRef.current = 'review';
      setShowArrow(true);
      setReviewIndex(0);
      setActiveDeckCard(null);
      setDeckFeedback(null);
      setDeckFeedbackArrowsVisible(false);
      setPositionAnalysis(null);
      setPreMoveAnalyses(cachedAnalysis?.preMoveAnalyses ?? []);
      setTimelineAnalyses(cachedAnalysis?.timelineAnalyses ?? []);
      setTimelineError('');
      setTimelineProgress(null);
      setServerError('');
      setPgnDialogOpen(false);
      if (preferredOrientation) {
        setOrientation(preferredOrientation);
      }
      clearSelection();
      playSound('game-start');

      if (cachedAnalysis) {
        const reviews = buildTimelineReviews(
          nextHistory,
          cachedAnalysis.preMoveAnalyses,
          cachedAnalysis.timelineAnalyses,
          nextInitialFen,
          nextMetadata,
        );
        setTimelineReviews(reviews);
        if (options?.cacheKey) {
          rememberRecentGameAccuracy(options.cacheKey, buildGameReview(reviews, nextMetadata).accuracy);
        }
      } else {
        setTimelineReviews([]);
      }

      if (!cachedAnalysis && options?.skipAnalysis) {
        setTimelineLoading(false);
        setTimelineProgress(null);
      } else if (!cachedAnalysis) {
        await runTimelineAnalysis(nextHistory, nextInitialFen, nextMetadata);
      }
    } catch (error) {
      setTimelineAnalyses([]);
      setTimelineError('Invalid PGN file.');
      setServerError(error instanceof Error ? error.message : 'Unable to load PGN.');
    }
  }

  function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = async (loadEvent) => {
      await loadPgnText(file.name, String(loadEvent.target?.result ?? ''));
    };

    reader.readAsText(file);
    event.target.value = '';
  }

  async function handlePgnPaste() {
    if (!pgnDraft.trim()) {
      return;
    }

    await loadPgnText('Pasted PGN', pgnDraft.trim());
  }

  async function loadRecentChessGame(gameSummary: ChessComRecentGameSummary) {
    lastReviewInteractionAtRef.current = Date.now();

    const cacheKey = getRecentGameCacheKey(gameSummary);
    const memoryEntry = readRecentGameAnalysis(cacheKey);
    const parsedGame = new Chess();
    parsedGame.loadPgn(gameSummary.pgn);
    const nextInitialFen = parsedGame.header().FEN ?? null;
    const nextHistory = parsedGame.history({ verbose: true }).map(toStoredMove);
    const nextMetadata = extractMetadataFromGame(parsedGame);

    const memoryCachedAnalysis = isUsableCachedTimelineAnalysis(memoryEntry, nextHistory.length) ? memoryEntry : null;
    const buildRecentReviews = (analysis: CachedTimelineAnalysis) => {
      const reviews = buildTimelineReviews(
        nextHistory,
        analysis.preMoveAnalyses,
        analysis.timelineAnalyses,
        nextInitialFen,
        nextMetadata,
      );
      rememberRecentGameAccuracy(cacheKey, buildGameReview(reviews, nextMetadata).accuracy);
      return reviews;
    };

    await loadPgnText(gameSummary.link, gameSummary.pgn, gameSummary.playerColor === 'black' ? 'black' : 'white', {
      cachedAnalysis: memoryCachedAnalysis,
      cacheKey,
      gameLink: gameSummary.link || gameSummary.url,
      skipAnalysis: !memoryCachedAnalysis,
      whiteAvatarUrl: gameSummary.whiteAvatar,
      blackAvatarUrl: gameSummary.blackAvatar,
    });

    if (!memoryCachedAnalysis) {
      void (async () => {
        setTimelineLoading(true);
        setTimelineProgress(TIMELINE_CACHE_PROGRESS);
        const analysis = await loadCachedTimelineAnalysis(cacheKey, { includeInFlight: false });

        if (activeRecentGameCacheKeyRef.current !== cacheKey) {
          return;
        }

        if (isUsableCachedTimelineAnalysis(analysis, nextHistory.length)) {
          setPreMoveAnalyses(analysis.preMoveAnalyses);
          setTimelineAnalyses(analysis.timelineAnalyses);
          setTimelineReviews(buildRecentReviews(analysis));
          setTimelineProgress(100);
          return;
        }

        await runTimelineAnalysis(nextHistory, nextInitialFen, nextMetadata);
      })().finally(() => {
        if (activeRecentGameCacheKeyRef.current === cacheKey) {
          setTimelineLoading(false);
          setTimelineProgress(null);
        }
      });
    }
  }

  async function openTrainingProfile() {
    setTrainingProfileSubmitting(true);
    setTrainingProfileError('');

    try {
      const response = await fetch('/api/training-profile', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: trainingUsername, password: trainingPassword }),
      });
      const payload = (await response.json()) as { profile?: TrainingProfile; error?: string };

      if (!response.ok || !payload.profile) {
        throw new Error(payload.error ?? 'Unable to open training profile.');
      }

      setTrainingProfile(payload.profile);
      setTrainingUsername(payload.profile.username);
      persistTrainingCredentials(payload.profile.username, trainingPassword);
      setTrainingPassword(trainingPassword);
      await hydrateTrainingProgressRef.current({ saveMerged: false });
      await loadTrainingDeck(selectedDeckId);
    } catch (error) {
      setTrainingProfileError(error instanceof Error ? error.message : 'Unable to open training profile.');
    } finally {
      setTrainingProfileSubmitting(false);
    }
  }

  async function logoutTrainingProfile() {
    try {
      const response = await fetch('/api/training-profile', {
        method: 'DELETE',
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error('Unable to log out of the training profile.');
      }

      clearTrainingCredentials();
      setTrainingProfile(null);
      setTrainingUsername('');
      setTrainingPassword('');
      setTrainingProfileError('');
      setDeckCards([]);
      setDeckSummaries([]);
      setDeckProgress({});
      setSelectedDeckId(null);
    } catch (error) {
      setTrainingProfileError(error instanceof Error ? error.message : 'Unable to log out of the training profile.');
    }
  }

  async function saveReviewPositionToDeck() {
    setReviewDeckSaveStatus('Saving');
    setDeckActionError('');

    try {
      const rootAnalysis = displayAnalysis;
      const side = game.turn() === 'b' ? 'black' : 'white';

      if (!selectedDeckId || !rootAnalysis?.bestMove) {
        throw new Error('Choose a deck and wait for analysis before saving.');
      }

      const verifiedRootAnalysis = await analyzeSinglePosition(
        buildDeterministicAnalyzeRequest({
          fen: currentFen,
        }),
      );

      const verifiedAnswer = await resolvePostMoveVerifiedReviewCardAnswer({
        fen: currentFen,
        side,
        rootAnalysis: verifiedRootAnalysis,
        analyzePosition: (request) => analyzeSinglePosition(request),
      });
      const setupMoves = saveReplayFromStart ? currentMoves.map((move) => move.san) : [];
      const replayFromStart = saveReplayFromStart && setupMoves.length > 0;
      const moveReviews = replayFromStart ? cardMoveReviewsFromTimeline(timelineReviews, setupMoves.length) : [];

      const response = await fetch('/api/training-deck', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'add_card',
          deckId: selectedDeckId,
          card: {
            lineName: `${whiteReviewName} vs ${blackReviewName}`,
            eco: metadata?.eco ?? 'GAME',
            side,
            ply: historyIndex,
            fen: currentFen,
            answerUci: verifiedAnswer.answerUci,
            answerSan: verifiedAnswer.answerSan,
            prompt: `${side === 'white' ? 'White' : 'Black'} to move: find the best response.`,
            context: currentMoves.length > 0 ? currentMoves.map((move) => move.san).join(' ') : 'Starting position',
            referenceEvalCp: verifiedAnswer.referenceEvalCp,
            replayFromStart,
            initialFen: replayFromStart ? initialFen : null,
            setupMoves,
            moveReviews,
          },
        }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? 'Unable to save card.');
      }

      setReviewDeckSaveStatus('Saved');
      await loadTrainingDeck(selectedDeckId);
      window.setTimeout(() => setReviewDeckSaveStatus(''), 1200);
    } catch (error) {
      setReviewDeckSaveStatus('');
      setDeckActionError(error instanceof Error ? error.message : 'Unable to save card.');
    }
  }

  function cancelPendingAnalysisRequests() {
    positionRequestIdRef.current += 1;
    timelineRequestIdRef.current += 1;
  }

  function resetWorkspace() {
    cancelPendingAnalysisRequests();
    timelineRefineRequestIdRef.current += 1;
    workspaceSnapshotStoreRef.current.clear();
    setGame(new Chess());
    setInitialFen(null);
    setMoveHistory([]);
    setHistoryIndex(0);
    clearVariation();
    setMetadata(null);
    setFileName('');
    setMode('review');
    modeRef.current = 'review';
    setReviewIndex(0);
    setPositionAnalysis(null);
    setPreMoveAnalyses([]);
    setTimelineAnalyses([]);
    setPositionLoading(false);
    setTimelineLoading(false);
    setServerError('');
    setTimelineError('');
    setActiveDeckCard(null);
    setDeckFeedback(null);
    setDeckFeedbackArrowsVisible(false);
    clearEngineCache();
    positionInFlightRef.current.clear();
    timelineBatchInFlightRef.current.clear();
    clearSelection();
    playSound('game-start');
  }

  modeRef.current = mode;
  workspaceStateRef.current = {
    initialFen,
    moveHistory,
    historyIndex,
    variationBaseIndex,
    variationMoves,
    variationIndex,
    metadata,
    whiteAvatarUrl,
    blackAvatarUrl,
    fileName,
    orientation,
    showArrow,
    reviewIndex,
    activeDeckCard,
    deckFeedback,
    deckIndex,
    trainAllSession,
    trainAllQueue,
    trainSessionIndex,
    trainSessionStats,
    positionAnalysis,
    preMoveAnalyses,
    timelineAnalyses,
    serverError,
    timelineError,
  };

  const pageClassName = [
    'chess-lab min-h-svh h-svh overflow-hidden p-[18px] text-(--text)',
    'max-[980px]:h-auto max-[980px]:min-h-svh max-[980px]:overflow-auto max-[720px]:p-3',
    mode === 'train' ? 'chess-lab--train' : '',
    mode === 'train' && activeDeckCard ? 'chess-lab--train-session max-[720px]:overflow-auto max-[720px]:p-1' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const pageStyle = {
    backgroundColor: '#050B08',
    backgroundImage:
      'radial-gradient(circle at 42% 45%, rgba(168, 216, 160, 0.08), transparent 42%), linear-gradient(90deg, rgba(3, 8, 6, 0.88) 0%, rgba(3, 8, 6, 0.62) 45%, rgba(3, 8, 6, 0.86) 100%), url("/bg-forest.png")',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundAttachment: 'scroll',
  } satisfies CSSProperties;

  const clearLinesBoardPosition = useCallback(() => {
    setGame(new Chess());
    setInitialFen(null);
    setMoveHistory([]);
    setHistoryIndex(0);
    clearVariation();
    labState.setLinesBrowseOverrideTrees(null);
  }, [clearVariation, labState.setLinesBrowseOverrideTrees, setGame, setHistoryIndex, setInitialFen, setMoveHistory]);

  const resolvedActiveOpeningTree = useMemo(() => {
    if (
      labState.activeOpeningTree?.id !== labState.selectedOpeningTreeId ||
      !Array.isArray(labState.activeOpeningTree.nodes)
    ) {
      return null;
    }

    return resolveLinesStudyOpeningTree(labState.activeOpeningTree, labState.linesStudyMode, labState.learnMaxPly);
  }, [labState.activeOpeningTree, labState.learnMaxPly, labState.linesStudyMode, labState.selectedOpeningTreeId]);

  const overriddenLabState = useMemo(
    () => ({
      ...labState,
      activeOpeningTree: resolvedActiveOpeningTree,
    }),
    [labState, resolvedActiveOpeningTree],
  );

  const handleSelectOpeningTree = useCallback(
    (treeId: string, trainSide?: 'white' | 'black') => selectOpeningTree(treeId, trainSide),
    [selectOpeningTree],
  );

  const linesForkCoverage = useMemo(() => {
    void linesSession.forkCoverageRevision;
    return linesSession.getForkCoverage();
  }, [linesSession, linesSession.forkCoverageRevision]);

  const linesHasNextLearnBranch = useMemo(() => {
    const tree = labState.activeOpeningTree;

    if (!tree) {
      return false;
    }

    const learnTree = resolveLinesStudyOpeningTree(tree, 'learn', labState.learnMaxPly) ?? tree;

    return hasRemainingLearnBranches(
      learnTree,
      labState.activeTrainSide,
      labState.linesCompletedLearnBranches,
      labState.linesActiveLearnBranch,
    );
  }, [
    labState.activeOpeningTree,
    labState.activeTrainSide,
    labState.learnMaxPly,
    labState.linesCompletedLearnBranches,
    labState.linesActiveLearnBranch,
  ]);

  const getLinesStudyDebugSnapshot = useCallback(() => {
    return buildLinesStudyDebugSnapshot({
      linesStudyMode: labState.linesStudyMode,
      trainSide: labState.activeTrainSide,
      tree: labState.activeOpeningTree,
      activeNodeId: labState.activeOpeningNodeId,
      openingDrillActive: labState.openingDrillActive,
      openingDrillStatus: labState.openingDrillStatus,
      openingDrillExpected: labState.openingDrillExpected,
      deckFeedback: labState.deckFeedback,
      deckPlaybackBusy: labState.deckPlaybackBusy,
      linesLearnBranchComplete: labState.linesLearnBranchComplete,
      completedLearnBranches: labState.linesCompletedLearnBranches,
      historyIndex: labState.historyIndex,
      moveHistory: labState.moveHistory,
      initialFen: labState.initialFen,
      linesReviewQueue: labState.linesReviewQueue,
      linesReviewIndex: labState.linesReviewIndex,
      sessionTrainPlyCurrent: labState.linesTrainPlyCurrent,
      sessionTrainPlyTotal: labState.linesTrainPlyTotal,
      learnMaxPly: labState.learnMaxPly,
      forkCoverage: linesForkCoverage,
      currentFen,
      sessionLog: labState.linesStudySessionLog,
      activeLearnBranch: labState.linesActiveLearnBranch,
      drillPath: [...drillPathRef.current],
      drillPathIndex: drillPathIndexRef.current,
      boardPlayAllowed,
      hasNextLearnBranch: linesHasNextLearnBranch,
    });
  }, [
    boardPlayAllowed,
    currentFen,
    drillPathIndexRef,
    drillPathRef,
    labState.activeOpeningNodeId,
    labState.activeOpeningTree,
    labState.activeTrainSide,
    labState.deckFeedback,
    labState.deckPlaybackBusy,
    labState.historyIndex,
    labState.initialFen,
    labState.linesActiveLearnBranch,
    labState.linesCompletedLearnBranches,
    labState.linesLearnBranchComplete,
    labState.linesReviewIndex,
    labState.linesReviewQueue,
    labState.linesStudyMode,
    labState.linesStudySessionLog,
    labState.linesTrainPlyCurrent,
    labState.linesTrainPlyTotal,
    labState.learnMaxPly,
    labState.moveHistory,
    labState.openingDrillActive,
    labState.openingDrillExpected,
    labState.openingDrillStatus,
    linesForkCoverage,
    linesHasNextLearnBranch,
  ]);

  return {
    labState: overriddenLabState,
    gameContext,
    linesContext,
    trainingContext,
    tryMove,
    jumpToIndex,
    jumpToReviewIndex,
    cancelReviewPlayback,
    undoMove,
    highlightMoves,
    clearSelection,
    clearVariation,
    createTrainingDeck,
    generateRecentTrainingDeck,
    renameTrainingDeck,
    deleteTrainingDeck,
    goToReviewMoment,
    handleGoToReviewMoment,
    advanceDeckCard,
    trainDeckFromLibrary,
    trainAllDecks,
    finishDeckTrainingSession,
    loadTrainingDeck,
    selectOpeningTree: handleSelectOpeningTree,
    previewOpeningTreeRoot,
    selectOpeningNode,
    startLinesLearn,
    startLinesReview,
    startNextLearnBranch,
    startOpeningDrill,
    openLinesPositionInReview,
    quitLinesSession,
    stopOpeningDrill,
    importRecentOpeningTrees,
    clearLinesBoardPosition,
    linesForkCoverage,
    linesHasNextLearnBranch,
    linesStudyDebugSnapshot: getLinesStudyDebugSnapshot,
    currentFen,
    currentMoves,
    hasLoadedGame,
    isTrainCardFinished,
    displayAnalysis,
    reviewMoments,
    activeReviewMoment,
    timelineReviews,
    boardSquareStyles,
    boardArrows,
    boardReviewBadge,
    movePairs,
    topBoardPlayer,
    bottomBoardPlayer,
    boardScoreLabel,
    whiteAdvantage,
    linesEarlyOpeningConcern,
    deckOpponentBestSan,
    reviewSaveMoveSan,
    deckBusy,
    deckStats,
    deckLineMastery,
    trainSessionCardCurrent,
    trainSessionCardTotal,
    nextDeckCard,
    activeDeckProgress,
    whiteReviewName,
    blackReviewName,
    pageClassName,
    pageStyle,
    applyWorkspaceSnapshot,
    persistReviewWorkspaceSnapshot,
    persistTrainWorkspaceSnapshot,
    persistLinesWorkspaceSnapshot,
    switchWorkspaceMode,
    openTrainCreateDeck,
    resetWorkspace,
    cancelPendingAnalysisRequests,
    runTimelineAnalysis,
    loadPgnText,
    handleUpload,
    handlePgnPaste,
    loadRecentChessGame,
    openTrainingProfile,
    logoutTrainingProfile,
    saveReviewPositionToDeck,
    selectSaveDeck,
    fetchRecentChessGames,
    loadOpeningTrees,
    checkpointLoading,
    checkpointError,
    studyPreparing,
    preloadingGameLink,
    recentGamesWithAccuracy,
    deleteActiveDeckCard,
    // Refs needed by JSX
    boardStageRef,
    evalRailRef,
  };
}
