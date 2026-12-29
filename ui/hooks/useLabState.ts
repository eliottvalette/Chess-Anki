import { Chess } from 'chess.js';
import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { AnalysisResult } from '@/lib/analysis-types';
import type { GameMetadata, ReviewSide, StoredMove } from '@/lib/chess-analysis-client';
import type { ChessComRecentGameSummary, ChessComRecentGameTimeClass } from '@/lib/chesscom';
import type { LinesFeedback as DeckFeedback } from '@/lib/lines-feedback';
import type {
  DrillPathStep,
  LearnBranchCompletion,
  OpeningDrillExpectedMove,
  OpeningTreeDetail,
  OpeningTreeSummary,
} from '@/lib/opening-tree';
import type { WorkspaceMode } from '../components/chess-lab-panels';
import type { LinesStudySessionLog } from '../lib/lines-study-session-log.ts';

function readStoredLinesFilter(storageKey: string, fallback: number) {
  if (typeof window === 'undefined') {
    return fallback;
  }

  const saved = localStorage.getItem(storageKey);

  if (!saved) {
    return fallback;
  }

  const parsed = Number.parseInt(saved, 10);

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return parsed;
}

export function useLabState() {
  const [game, setGame] = useState(() => new Chess());
  const [initialFen, setInitialFen] = useState<string | null>(null);
  const [moveHistory, setMoveHistory] = useState<StoredMove[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [variationBaseIndex, setVariationBaseIndex] = useState<number | null>(null);
  const [variationMoves, setVariationMoves] = useState<StoredMove[]>([]);
  const [variationIndex, setVariationIndex] = useState(0);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [squareStyles, setSquareStyles] = useState<Record<string, CSSProperties>>({});
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [showArrow, setShowArrow] = useState(true);
  const [mode, setMode] = useState<WorkspaceMode>('review');
  const [reviewSide, setReviewSide] = useState<ReviewSide>('both');
  const [reviewIndex, setReviewIndex] = useState(0);
  const [metadata, setMetadata] = useState<GameMetadata | null>(null);
  const [whiteAvatarUrl, setWhiteAvatarUrl] = useState<string | null>(null);
  const [blackAvatarUrl, setBlackAvatarUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [pgnDraft, setPgnDraft] = useState('');
  const [pgnDialogOpen, setPgnDialogOpen] = useState(false);
  const [positionAnalysis, setPositionAnalysis] = useState<AnalysisResult | null>(null);
  const [preMoveAnalyses, setPreMoveAnalyses] = useState<AnalysisResult[]>([]);
  const [timelineAnalyses, setTimelineAnalyses] = useState<AnalysisResult[]>([]);
  const [positionLoading, setPositionLoading] = useState(false);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineProgress, setTimelineProgress] = useState<number | null>(null);
  const [serverError, setServerError] = useState('');
  const [timelineError, setTimelineError] = useState('');
  const [boardWidth, setBoardWidth] = useState(640);
  const [deckFeedback, setDeckFeedback] = useState<DeckFeedback | null>(null);
  const [deckFeedbackArrowsVisible, setDeckFeedbackArrowsVisible] = useState(false);
  const [openingTrees, setOpeningTrees] = useState<OpeningTreeSummary[]>([]);
  const [minForcedPlies, setMinForcedPlies] = useState(() => readStoredLinesFilter('chess-lab-min-plies', 4));
  const [learnMaxPly, setLearnMaxPly] = useState(() => readStoredLinesFilter('chess-lab-learn-max-ply', 0));

  useEffect(() => {
    localStorage.setItem('chess-lab-min-plies', minForcedPlies.toString());
  }, [minForcedPlies]);

  useEffect(() => {
    localStorage.setItem('chess-lab-learn-max-ply', learnMaxPly.toString());
  }, [learnMaxPly]);

  const [activeOpeningTree, setActiveOpeningTree] = useState<OpeningTreeDetail | null>(null);
  const [openingTreesLoading, setOpeningTreesLoading] = useState(false);
  const [openingTreeActionLoading, setOpeningTreeActionLoading] = useState(false);
  const [openingTreeActionError, setOpeningTreeActionError] = useState('');
  const [selectedOpeningTreeId, setSelectedOpeningTreeId] = useState<string | null>(null);
  const [activeOpeningNodeId, setActiveOpeningNodeId] = useState<string | null>(null);
  const [openingDrillStatus, setOpeningDrillStatus] = useState('');
  const [openingDrillExpected, setOpeningDrillExpected] = useState<OpeningDrillExpectedMove | null>(null);
  const [openingDrillActive, setOpeningDrillActive] = useState(false);
  const [linesStudyMode, setLinesStudyMode] = useState<'idle' | 'learn' | 'review'>('idle');
  const [linesReviewQueue, setLinesReviewQueue] = useState<string[]>([]);
  const [linesReviewIndex, setLinesReviewIndex] = useState(0);
  const [linesLearnBranchComplete, setLinesLearnBranchComplete] = useState(false);
  const [linesCompletedLearnBranches, setLinesCompletedLearnBranches] = useState<LearnBranchCompletion[]>([]);
  const [linesActiveLearnBranch, setLinesActiveLearnBranch] = useState<LearnBranchCompletion | null>(null);
  const [linesStudySessionLog, setLinesStudySessionLog] = useState<LinesStudySessionLog | null>(null);
  const [linesTrainPlyCurrent, setLinesTrainPlyCurrent] = useState(0);
  const [linesTrainPlyTotal, setLinesTrainPlyTotal] = useState(0);
  const [linesBrowseOverrideTrees, setLinesBrowseOverrideTrees] = useState<OpeningTreeSummary[] | null>(null);
  const [linesPositionFilterLoading, setLinesPositionFilterLoading] = useState(false);
  const [activeTrainSide, setActiveTrainSide] = useState<'white' | 'black'>('white');
  const drillPathRef = useRef<DrillPathStep[]>([]);
  const drillPathIndexRef = useRef(0);
  const [chesscomUsername, setChesscomUsername] = useState('');
  const [linesUsername, setLinesUsername] = useState('');
  const [recentGameTimeClass, setRecentGameTimeClass] = useState<ChessComRecentGameTimeClass>('blitz');
  const [recentChessGames, setRecentChessGames] = useState<ChessComRecentGameSummary[]>([]);
  const [recentChessGamesLoading, setRecentChessGamesLoading] = useState(false);
  const [recentChessGamesHasMore, setRecentChessGamesHasMore] = useState(false);
  const [recentChessGamesNextOffset, setRecentChessGamesNextOffset] = useState(0);
  const [recentChessGamesNextCursor, setRecentChessGamesNextCursor] = useState<string | null>(null);
  const [recentChessGamesError, setRecentChessGamesError] = useState('');
  const [recentPreloadTick, setRecentPreloadTick] = useState(0);
  const [deckPlaybackBusy, setDeckPlaybackBusy] = useState(false);

  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const evalRailRef = useRef<HTMLDivElement | null>(null);
  const positionRequestIdRef = useRef(0);
  const timelineRequestIdRef = useRef(0);
  const timelineRefineRequestIdRef = useRef(0);
  const reviewPlaybackRequestIdRef = useRef(0);
  const deckPlaybackRequestIdRef = useRef(0);
  const deckReplayMovesRef = useRef<StoredMove[]>([]);
  const deckReplayInitialFenRef = useRef<string | null>(null);

  return {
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
    selectedSquare,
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
    setReviewSide,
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
    setPgnDraft,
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
    timelineLoading,
    setTimelineLoading,
    timelineProgress,
    setTimelineProgress,
    serverError,
    setServerError,
    timelineError,
    setTimelineError,
    boardWidth,
    setBoardWidth,
    deckFeedback,
    setDeckFeedback,
    deckFeedbackArrowsVisible,
    setDeckFeedbackArrowsVisible,
    openingTrees,
    setOpeningTrees,
    minForcedPlies,
    setMinForcedPlies,
    learnMaxPly,
    setLearnMaxPly,
    activeOpeningTree,
    setActiveOpeningTree,
    openingTreesLoading,
    setOpeningTreesLoading,
    openingTreeActionLoading,
    setOpeningTreeActionLoading,
    openingTreeActionError,
    setOpeningTreeActionError,
    selectedOpeningTreeId,
    setSelectedOpeningTreeId,
    activeOpeningNodeId,
    setActiveOpeningNodeId,
    openingDrillStatus,
    setOpeningDrillStatus,
    openingDrillExpected,
    setOpeningDrillExpected,
    openingDrillActive,
    setOpeningDrillActive,
    linesStudyMode,
    setLinesStudyMode,
    linesReviewQueue,
    setLinesReviewQueue,
    linesReviewIndex,
    setLinesReviewIndex,
    linesLearnBranchComplete,
    setLinesLearnBranchComplete,
    linesCompletedLearnBranches,
    setLinesCompletedLearnBranches,
    linesActiveLearnBranch,
    setLinesActiveLearnBranch,
    linesStudySessionLog,
    setLinesStudySessionLog,
    linesTrainPlyCurrent,
    setLinesTrainPlyCurrent,
    linesTrainPlyTotal,
    setLinesTrainPlyTotal,
    linesBrowseOverrideTrees,
    setLinesBrowseOverrideTrees,
    linesPositionFilterLoading,
    setLinesPositionFilterLoading,
    drillPathRef,
    drillPathIndexRef,
    activeTrainSide,
    setActiveTrainSide,
    chesscomUsername,
    setChesscomUsername,
    linesUsername,
    setLinesUsername,
    recentGameTimeClass,
    setRecentGameTimeClass,
    recentChessGames,
    setRecentChessGames,
    recentChessGamesLoading,
    setRecentChessGamesLoading,
    recentChessGamesHasMore,
    setRecentChessGamesHasMore,
    recentChessGamesNextOffset,
    setRecentChessGamesNextOffset,
    recentChessGamesNextCursor,
    setRecentChessGamesNextCursor,
    recentChessGamesError,
    setRecentChessGamesError,
    recentPreloadTick,
    setRecentPreloadTick,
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
  };
}

export type LabState = ReturnType<typeof useLabState>;
