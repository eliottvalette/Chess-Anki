'use client';

import { Chess } from 'chess.js';
import {
  type ChangeEvent,
  type CSSProperties,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { WorkspaceMode } from '@/components/chess-lab-panels';
import { getAnalysisBoardSize } from '@/lib/board-size';
import { releaseBrowserEnginePool } from '@/lib/browser-analysis-engine';
import {
  buildGameReview,
  buildMoveUciHistory,
  extractMetadataFromGame,
  filterReviewMoments,
  formatScoreLabel,
  type GameMetadata,
  getAdvantageMeter,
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
  isPositionAnalysisCurrent,
  resolveLinesBoardEarlyOpeningConcern,
  resolveLinesBoardEvalCp,
  resolveLinesBoardScoreLabel,
  resolveLinesBoardWhiteAdvantage,
} from '@/lib/lines-board-eval';
import { resolveLinesBoardReviewCategory } from '@/lib/lines-board-review';
import { buildLinesStudyDebugSnapshot } from '@/lib/lines-debug-snapshot';
import type { LinesFeedback as DeckFeedback } from '@/lib/lines-feedback';
import { buildLinesReviewTransfer } from '@/lib/lines-review-transfer';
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
import { WorkspaceSnapshotStore } from '@/lib/workspace-snapshot-store';
import { useLabAudio } from '../../hooks/lab/useLabAudio';
import { useLabEngine } from '../../hooks/lab/useLabEngine';
import { useLabGame } from '../../hooks/lab/useLabGame';
import { useLabLines } from '../../hooks/lab/useLabLines';
import { useLabReplay } from '../../hooks/lab/useLabReplay';
import { useLabReview } from '../../hooks/lab/useLabReview';
import { useLinesSession } from '../../hooks/lab/useLinesSession';
import { useRecentGames } from '../../hooks/lab/useRecentGames';
import { useLabState } from '../../hooks/useLabState';
import {
  buildTimelineReviews,
  type CachedTimelineAnalysis,
  createEmptyWorkspaceSnapshot,
  getPositionCacheKey,
  getRecentGameCacheKey,
  isUsableCachedTimelineAnalysis,
  loadCachedTimelineAnalysis,
  normalizeWorkspaceSnapshot,
  readRecentGameAnalysis,
  saveCachedTimelineAnalysis,
  type WorkspaceSnapshot,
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
    setPositionLoading,
    setTimelineLoading,
    setTimelineProgress,
    serverError,
    setServerError,
    timelineError,
    setTimelineError,
    boardWidth,
    deckFeedback,
    setDeckFeedback,
    setDeckFeedbackArrowsVisible,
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
    chesscomUsername,
    recentChessGames,
    deckPlaybackBusy,
    setDeckPlaybackBusy,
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

  const workspaceSnapshotStoreRef = useRef(new WorkspaceSnapshotStore<WorkspaceSnapshot>());
  const workspaceStateRef = useRef<WorkspaceSnapshot>(createEmptyWorkspaceSnapshot());
  const modeRef = useRef<WorkspaceMode>('review');

  const currentFen = useMemo(() => game.fen(), [game]);

  useLayoutEffect(() => {
    if (mode === 'problems') return;
    const stage = boardStageRef.current;
    if (!stage) {
      return;
    }

    const updateSize = () => {
      const bounds = stage.getBoundingClientRect();
      const boardSize = getAnalysisBoardSize({
        containerWidth: bounds.width,
        containerHeight: bounds.height,
        containerTop: bounds.top,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
      if (boardSize !== null) labState.setBoardWidth((current) => (current === boardSize ? current : boardSize));
    };
    const observer = new ResizeObserver(updateSize);

    observer.observe(stage);
    window.addEventListener('resize', updateSize);
    const frame = window.requestAnimationFrame(updateSize);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updateSize);
      observer.disconnect();
    };
  }, [boardStageRef, labState.setBoardWidth, mode]);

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
  const currentLineKey = useMemo(() => getPositionCacheKey(initialFen, currentMoveList), [currentMoveList, initialFen]);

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

  const { cancelSoundSequence, playSound, playSoundSequence } = useLabAudio();

  const reviewDisplayAnalysis = useMemo(() => {
    if (!hasLoadedGame) {
      return null;
    }

    if (variationBaseIndex != null && variationIndex > 0) {
      return null;
    }

    return preMoveAnalyses[historyIndex] ?? timelineAnalyses[historyIndex - 1] ?? null;
  }, [hasLoadedGame, historyIndex, preMoveAnalyses, timelineAnalyses, variationBaseIndex, variationIndex]);
  const displayAnalysis = reviewDisplayAnalysis ?? positionAnalysis;
  const linesStudyTree = useMemo(() => {
    if (mode !== 'lines' || !activeOpeningTree) {
      return null;
    }

    return resolveLinesStudyOpeningTree(activeOpeningTree, labState.linesStudyMode, labState.learnMaxPly);
  }, [activeOpeningTree, labState.learnMaxPly, labState.linesStudyMode, mode]);
  const linesPositionCacheKey = useMemo(
    () => getPositionCacheKey(initialFen, currentMoveList),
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

    return formatScoreLabel(displayAnalysis, orientation);
  }, [displayAnalysis, linesBoardEvalCp, linesEngineAnalysisIsCurrent, mode, orientation]);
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

    return getAdvantageMeter(displayAnalysis);
  }, [displayAnalysis, linesBoardEvalCp, linesEngineAnalysisIsCurrent, mode]);
  const boardArrows = mode === 'lines' || !showArrow ? [] : getBestMoveArrow(displayAnalysis?.bestMove ?? null);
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
    const reviewCategory = linesBoardClassification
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
    const category = linesBoardClassification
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
      timelineRefineRequestIdRef,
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
      setDeckFeedback(snapshot.deckFeedback);
      setDeckFeedbackArrowsVisible(false);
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
      setBlackAvatarUrl,
      setDeckFeedback,
      setDeckFeedbackArrowsVisible,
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
      } else if (modeRef.current === 'lines') {
        persistLinesWorkspaceSnapshot();
      }

      const nextSnapshot = workspaceSnapshotStoreRef.current.load(nextMode);

      if (nextSnapshot) {
        applyWorkspaceSnapshot(nextSnapshot);
      } else if (nextMode === 'lines') {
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
      setDeckFeedback,
      setDeckFeedbackArrowsVisible,
      setMode,
      setShowArrow,
      persistReviewWorkspaceSnapshot,
      persistLinesWorkspaceSnapshot,
    ],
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

  const { goToReviewMoment, cancelReviewPlayback } = useLabReview(labState, {
    reviewPlaybackRequestIdRef,
    playSoundSequence,
    jumpToIndex,
    reviewPlayerSide,
    orientation,
  });

  const jumpToReviewIndex = useCallback(
    (index: number) => {
      if (mode === 'review') {
        cancelReviewPlayback();
      }
      jumpToIndex(index);
    },
    [cancelReviewPlayback, jumpToIndex, mode],
  );

  const handleGoToReviewMoment = useCallback(
    (index: number) => {
      goToReviewMoment(index, reviewMoments, { clearVariation, clearSelection });
    },
    [clearSelection, clearVariation, goToReviewMoment, reviewMoments],
  );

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

  const keyboardStateRef = useRef({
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

      if (state.mode === 'problems') {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        event.stopPropagation();
        suppressSpaceKeyUpRef.current = true;
        if (event.repeat) return;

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

        if (state.mode === 'review' && !state.openingDrillActive) {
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
            const playerSide = state.reviewPlayerSide;
            const isSelfMove =
              playerSide == null
                ? state.orientation === 'white'
                : (playerSide === 'white' && replayedMove.color === 'w') ||
                  (playerSide === 'black' && replayedMove.color === 'b');

            state.playSoundSequence([getPrimaryMoveSound(replayedMove, isSelfMove)]);
          }
        }

        state.setHistoryIndex(boundedIndex);
        if (state.openingDrillActive) {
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

        if (state.mode === 'review' && !state.openingDrillActive) {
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
            const playerSide = state.reviewPlayerSide;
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
        state.clearVariation();
        state.setGame(nextGame);
        state.clearSelection();
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();

        if (state.mode === 'review' && !state.openingDrillActive) {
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

        if (state.mode === 'review' && !state.openingDrillActive) {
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
    deckFeedback,
    positionAnalysis,
    preMoveAnalyses,
    timelineAnalyses,
    serverError,
    timelineError,
  };

  const pageClassName = [
    'chess-lab min-h-svh h-svh overflow-hidden p-[18px] text-(--text)',
    'max-[980px]:h-auto max-[980px]:min-h-svh max-[980px]:overflow-auto max-[720px]:p-3',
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
    boardPlayAllowed,
    tryMove,
    jumpToIndex,
    jumpToReviewIndex,
    cancelReviewPlayback,
    undoMove,
    highlightMoves,
    clearSelection,
    clearVariation,
    goToReviewMoment,
    handleGoToReviewMoment,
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
    clearLinesBoardPosition,
    linesForkCoverage,
    linesHasNextLearnBranch,
    linesStudyDebugSnapshot: getLinesStudyDebugSnapshot,
    currentFen,
    currentMoves,
    hasLoadedGame,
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
    whiteReviewName,
    blackReviewName,
    pageClassName,
    pageStyle,
    applyWorkspaceSnapshot,
    persistReviewWorkspaceSnapshot,
    persistLinesWorkspaceSnapshot,
    switchWorkspaceMode,
    resetWorkspace,
    cancelPendingAnalysisRequests,
    runTimelineAnalysis,
    loadPgnText,
    handleUpload,
    handlePgnPaste,
    loadRecentChessGame,
    fetchRecentChessGames,
    loadOpeningTrees,
    checkpointLoading,
    checkpointError,
    studyPreparing,
    preloadingGameLink,
    recentGamesWithAccuracy,
    // Refs needed by JSX
    boardStageRef,
    evalRailRef,
  };
}
