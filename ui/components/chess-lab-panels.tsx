'use client';

import {
  Background,
  type Edge,
  type Node as FlowNode,
  Handle,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react';
import dagre from 'dagre';
import {
  type ChangeEvent,
  createContext,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import '@xyflow/react/dist/style.css';

function OpeningTreeGraphAutoFollow({
  activeNodeId,
  followNode,
  treeId,
}: {
  activeNodeId: string | null;
  followNode: boolean;
  treeId: string | null;
}) {
  const { fitView, getNode, getZoom, setCenter } = useReactFlow();
  const previousTreeIdRef = useRef<string | null>(null);
  const previousNodeIdRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!treeId) {
      return;
    }

    const treeChanged = previousTreeIdRef.current !== treeId;
    previousTreeIdRef.current = treeId;

    const nodeChanged = followNode && previousNodeIdRef.current !== activeNodeId;
    previousNodeIdRef.current = activeNodeId;

    if (!treeChanged && !nodeChanged) {
      return;
    }

    const runFollow = () => {
      if (followNode && activeNodeId) {
        if (treeChanged) {
          void fitView({
            nodes: [{ id: activeNodeId }],
            maxZoom: 1.2,
            minZoom: 0.25,
            padding: 0.5,
            duration: 400,
          });
          return;
        }

        const node = getNode(activeNodeId);

        if (node) {
          void setCenter(node.position.x + 78, node.position.y + 29, {
            duration: 180,
            zoom: Math.min(Math.max(getZoom(), 0.25), 1.2),
          });
        }
        return;
      }

      if (treeChanged) {
        void fitView({ padding: 0.5, duration: 400 });
      }
    };

    requestAnimationFrame(() => {
      requestAnimationFrame(runFollow);
    });
  }, [activeNodeId, fitView, followNode, getNode, getZoom, setCenter, treeId]);

  return null;
}

import type { AnalysisLine, AnalysisResult } from '@/lib/analysis-types';
import {
  buildGameReview,
  type filterReviewMoments,
  formatBestMove,
  formatPrincipalVariation,
  type GameMetadata,
  type ReviewCategory,
  reviewCategoryMeta,
  type StoredMove,
  type TimelineReview,
  toChartScore,
} from '@/lib/chess-analysis-client';
import type { ChessComRecentGameSummary, ChessComRecentGameTimeClass } from '@/lib/chesscom';
import {
  type DeckProgressEntry,
  type DeckProgressSummary,
  getDeckCardOpeningGroup,
  getEffectiveMasteryScore,
  getMasteryGrade,
  type MasteryGrade,
} from '@/lib/deck-progress';
import { formatLinesLoadingStatus, type LinesLoadingKind } from '@/lib/lines-loading';
import {
  countLearnLines,
  countReviewDueNodes,
  filterAndSortOpeningTreeSummariesByColor,
  filterOpeningTreeSummaries,
  formatMasteryScoreLabel,
  formatOpeningTreeDisplayName,
  type LinesStudyMode,
  type OpeningTreeDetail,
  type OpeningTreeSummary,
  resolveOpeningTreeOutcomeSummary,
} from '@/lib/opening-tree';

export type TrainSessionStats = {
  completed: number;
  hits: number;
  misses: number;
};

import type { DeckCard, DeckFeedback } from '@/lib/opening-training';

const masteryGradeClassByGrade = {
  F: 'bg-[#d94b62] text-[#fff7f8]',
  E: 'bg-[#d94b62] text-[#fff7f8]',
  D: 'bg-[#d98a35] text-[#fff7ec]',
  C: 'bg-[#d98a35] text-[#fff7ec]',
  B: 'bg-[#7FBF75] text-[#F1F5EA]',
  A: 'bg-[#A8D8A0] text-[#050B08]',
  S: 'bg-[#A8D8A0] text-[#050B08]',
} as const satisfies Record<string, string>;

const masteryDistributionClassByGrade = {
  F: 'bg-[rgba(217,75,98,0.62)]',
  E: 'bg-[rgba(217,75,98,0.48)]',
  D: 'bg-[rgba(217,138,53,0.58)]',
  C: 'bg-[rgba(217,138,53,0.44)]',
  B: 'bg-[rgba(78,147,216,0.56)]',
  A: 'bg-[rgba(53,169,121,0.58)]',
  S: 'bg-[rgba(53,169,121,0.72)]',
} as const satisfies Record<string, string>;

export type WorkspaceMode = 'review' | 'train' | 'lines';

export type TrainingDeckSummary = {
  id: string;
  name: string;
  description: string;
  ownerProfileId: string | null;
  cardCount: number;
  newCount: number;
  learningCount: number;
  dueCount: number;
  ignoredCount: number;
  isOwned: boolean;
  canManage: boolean;
};

export function getModeLabel(mode: WorkspaceMode) {
  switch (mode) {
    case 'review':
      return 'Review';
    case 'train':
      return 'Train';
    case 'lines':
      return 'Lines';
  }
}

function formatRecentGameTimeClassLabel(timeClass: 'bullet' | 'blitz' | 'rapid') {
  switch (timeClass) {
    case 'bullet':
      return 'Bullet';
    case 'blitz':
      return 'Blitz';
    case 'rapid':
      return 'Rapid';
  }
}

export function DrillFeedbackBlock({ deckFeedback }: { deckFeedback: DeckFeedback | null }) {
  if (!deckFeedback) {
    return null;
  }

  return (
    <div
      className={`${'flex flex-col gap-[5px] rounded-[8px] px-[10px] py-[9px] text-[12px] text-(--text) text-(--text-muted) px-[10px] py-[8px] text-[11px] leading-[1.35] block overflow-visible transition-[border-color,background-color,color] duration-200 ease-out'} ${deckFeedback.pending ? 'border border-solid border-[rgba(226,238,220,0.08)] bg-[rgba(241,245,234,0.035)]' : deckFeedback.correct ? 'border border-solid border-[rgba(138,227,193,0.38)] bg-[rgba(56,148,115,0.14)]' : 'border border-solid border-[rgba(225,120,120,0.18)] bg-[rgba(225,120,120,0.07)]'}`}
    >
      <strong>{deckFeedback.pending ? 'Checking eval' : deckFeedback.correct ? 'Best move' : 'Miss'}</strong>
      <span>
        played {deckFeedback.playedSan} · best {deckFeedback.expectedSan}
        {deckFeedback.evalLossCp != null ? ` · loss ${formatCpSwing(deckFeedback.evalLossCp)}` : ''}
      </span>
      {!deckFeedback.pending && !deckFeedback.correct ? <span>← undo to retry</span> : null}
    </div>
  );
}

function LinesLoadingIndicator({ browsePly, kind }: { browsePly: number; kind: LinesLoadingKind }) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [browsePly, kind]);

  return (
    <div
      aria-live="polite"
      className="relative flex min-h-[38px] items-center gap-2.5 overflow-hidden rounded-md border border-[rgba(168,216,160,0.16)] bg-[rgba(168,216,160,0.055)] px-3 text-[12px] text-(--text-soft)"
      role="status"
    >
      <span
        aria-hidden="true"
        className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-[rgba(168,216,160,0.22)] border-t-[#A8D8A0]"
      />
      <span>{formatLinesLoadingStatus({ kind, browsePly, elapsedSeconds })}</span>
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px animate-pulse bg-[rgba(168,216,160,0.72)]" />
    </div>
  );
}

export const LinesPanel = memo(function LinesPanel({
  chesscomUsername,
  loadedUsername,
  onChesscomUsernameChange,
  onFetchLines,
  actionError,
  actionLoading,
  activeNodeId,
  activeTree,
  activeTreeId,
  canOpenInReview,
  checkpointLoading,
  checkpointError,
  studyPreparing,
  deckFeedback,
  deckPlaybackBusy,
  drillActive,
  forkCoverage,
  hasNextLearnBranch,
  learnBranchComplete,
  linesStudyMode,
  loading,
  onChangeTrainSide,
  onImportRecent: _onImportRecent,
  onNextLearnBranch,
  onOpenInReview,
  onQuitSession,
  onSelectNode,
  onSelectTree,
  onPreviewTreeRoot,
  onStartLearn,
  onStartReview,
  reviewIndex,
  reviewQueueLength,
  sessionTrainPlyCurrent,
  sessionTrainPlyTotal,
  studyDebugSnapshot,
  trainSide,
  trees,
  minForcedPlies,
  setMinForcedPlies,
  learnMaxPly,
  setLearnMaxPly,
  positionFilterActive,
  positionFilterLoading,
  onClearBoardPosition,
}: {
  chesscomUsername: string;
  loadedUsername: string;
  onChesscomUsernameChange: (value: string) => void;
  onFetchLines: () => void;
  actionError: string;
  actionLoading: boolean;
  activeNodeId: string | null;
  activeTree: OpeningTreeDetail | null;
  activeTreeId: string | null;
  canOpenInReview: boolean;
  checkpointLoading: boolean;
  checkpointError: string;
  studyPreparing: boolean;
  deckFeedback: DeckFeedback | null;
  deckPlaybackBusy: boolean;
  drillActive: boolean;
  forkCoverage?: Record<string, { playedEdgeIds: string[]; remainingEdgeIds: string[] }>;
  hasNextLearnBranch: boolean;
  learnBranchComplete: boolean;
  linesStudyMode: LinesStudyMode;
  loading: boolean;
  onChangeTrainSide: (side: 'white' | 'black') => void;
  onImportRecent: () => void;
  onNextLearnBranch: () => void;
  onOpenInReview: () => void;
  onQuitSession: () => void;
  onSelectNode: (nodeId: string) => void;
  onSelectTree: (treeId: string) => void;
  onPreviewTreeRoot: (tree: OpeningTreeSummary) => void;
  onStartLearn: () => void;
  onStartReview: () => void;
  reviewIndex: number;
  reviewQueueLength: number;
  sessionTrainPlyCurrent: number;
  sessionTrainPlyTotal: number;
  studyDebugSnapshot: () => string;
  trainSide: 'white' | 'black';
  trees: OpeningTreeSummary[];
  minForcedPlies: number;
  setMinForcedPlies: (value: number) => void;
  learnMaxPly: number;
  setLearnMaxPly: (value: number) => void;
  positionFilterActive: boolean;
  positionFilterLoading: boolean;
  onClearBoardPosition: () => void;
}) {
  const catalogTrees = useMemo(() => filterOpeningTreeSummaries(trees), [trees]);
  const filteredTrees = useMemo(
    () => filterAndSortOpeningTreeSummariesByColor(catalogTrees, trainSide),
    [catalogTrees, trainSide],
  );
  const graphLayout = useMemo(() => layoutOpeningTreeGraph(activeTree), [activeTree]);
  const graphNodes = useMemo(
    () => buildOpeningTreeGraphNodes(activeTree, graphLayout, trainSide),
    [activeTree, graphLayout, trainSide],
  );
  const graphEdges = useMemo(
    () => buildOpeningTreeGraphEdges(activeTree, drillActive, forkCoverage ?? {}),
    [activeTree, drillActive, forkCoverage],
  );
  const inSession = linesStudyMode !== 'idle';
  const graphSelectedNodeId = inSession ? null : activeNodeId;
  const graphInteraction = useMemo(
    () => ({
      drillActive: linesStudyMode !== 'idle' || drillActive,
      onSelectNode,
      selectedNodeId: graphSelectedNodeId,
    }),
    [drillActive, graphSelectedNodeId, linesStudyMode, onSelectNode],
  );
  const graphReadOnly = linesStudyMode !== 'idle';
  const studyReady = activeTree?.studyTrainSide === trainSide;
  const reviewDueCount = useMemo(
    () => (activeTree ? countReviewDueNodes(activeTree, trainSide) : 0),
    [activeTree, trainSide],
  );
  const learnLineCount = useMemo(
    () => (activeTree ? countLearnLines(activeTree, trainSide, learnMaxPly) : 0),
    [activeTree, learnMaxPly, trainSide],
  );
  const activeTreeSummary = useMemo(
    () => resolveOpeningTreeOutcomeSummary(trees, activeTreeId, activeTree),
    [activeTree, activeTreeId, trees],
  );
  const activeOutcomeSource = activeTreeSummary ?? activeTree;
  const whiteOutcomeBar = formatSideOutcomeBar(activeOutcomeSource, 'white', checkpointLoading);
  const blackOutcomeBar = formatSideOutcomeBar(activeOutcomeSource, 'black', checkpointLoading);
  const showNextLearnBranch = hasNextLearnBranch && learnBranchComplete && !inSession;
  const loadingKind: LinesLoadingKind | null = positionFilterLoading
    ? 'position'
    : actionLoading
      ? 'detail'
      : loading
        ? 'catalog'
        : null;
  const [copyDebugLabel, setCopyDebugLabel] = useState('Copy');

  const handleCopyStudyDebug = async () => {
    await navigator.clipboard.writeText(studyDebugSnapshot());
    setCopyDebugLabel('Copied!');
    window.setTimeout(() => {
      setCopyDebugLabel('Copy');
    }, 2000);
  };

  const graph = useMemo(
    () => ({
      nodes: graphNodes,
      edges: graphEdges,
    }),
    [graphEdges, graphNodes],
  );
  const activeForkStats = useMemo(() => {
    if (!activeTree || !activeNodeId) {
      return null;
    }

    const entry = forkCoverage?.[activeNodeId];

    if (entry) {
      return {
        played: entry.playedEdgeIds.length,
        total: entry.playedEdgeIds.length + entry.remainingEdgeIds.length,
      };
    }

    const outgoing = activeTree.edges?.filter((edge) => edge.fromNodeId === activeNodeId) ?? [];

    if (outgoing.length < 2) {
      return null;
    }

    return { played: 0, total: outgoing.length };
  }, [activeNodeId, activeTree, forkCoverage]);

  const browseFilters = (
    <div className="grid grid-cols-3 gap-3 border-b border-[rgba(226,238,220,0.06)] pb-4 mb-2">
      <label className="col-span-1 flex min-w-0 flex-col gap-1">
        <span className="text-[10px] font-normal text-(--text-soft)">Min ply</span>
        <input
          className={`w-full min-w-0 box-border min-h-[32px] border-0 rounded-[6px] bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-2 py-0 text-[13px] text-(--text) outline-none transition-[background-color] duration-150  ${positionFilterActive ? 'cursor-not-allowed opacity-50' : ''}`}
          disabled={positionFilterActive}
          id="filter-min-forced-plies"
          min={1}
          onChange={(event) => setMinForcedPlies(Math.max(1, Number(event.target.value) || 1))}
          type="number"
          value={minForcedPlies}
        />
      </label>
      <div className="col-span-2 flex min-w-0 flex-col gap-1">
        <span className="text-[10px] font-normal text-(--text-soft)">Color sort</span>
        <fieldset
          aria-label="Color sort"
          className="m-0 grid min-h-[32px] min-w-0 grid-cols-2 gap-1 rounded-[6px] border border-[rgba(226,238,220,0.10)] bg-[rgba(2,8,5,0.42)] p-1"
        >
          {(['white', 'black'] as const).map((side) => {
            const selected = trainSide === side;

            return (
              <button
                aria-pressed={selected}
                className={`min-w-0 rounded-[4px] border-0 px-2 text-[12px] transition-[background-color,color] duration-150 ${
                  selected
                    ? 'bg-[rgba(152,184,255,0.12)] font-medium text-[#A8D8A0]'
                    : 'bg-transparent font-normal text-(--text-soft) hover:bg-[rgba(168,216,160,0.045)] hover:text-[rgba(241,245,234,0.85)]'
                }`}
                key={side}
                onClick={() => onChangeTrainSide(side)}
                type="button"
              >
                {side === 'white' ? 'White' : 'Black'}
              </button>
            );
          })}
        </fieldset>
      </div>
    </div>
  );

  return (
    <>
      {actionError ? (
        <p role="alert" className="m-0 text-sm leading-[1.45] text-[#E17878]">
          {actionError}
        </p>
      ) : null}
      {!activeTree ? (
        <section className="flex flex-col gap-3 flex-shrink-0">
          <div className="flex min-w-0 items-center justify-between gap-3.5">
            <h2 className="m-0 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] font-normal leading-[1.15] tracking-normal text-(--text)">
              Lines
            </h2>
          </div>
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              onFetchLines();
            }}
          >
            <label className="text-[13px] text-(--text-muted)" htmlFor="lines-chesscom-username">
              Chess.com username
            </label>
            <input
              id="lines-chesscom-username"
              className="box-border min-h-[40px] w-full rounded-[6px] border border-[rgba(226,238,220,0.10)] bg-[rgba(2,8,5,0.42)] px-3 text-[14px] text-(--text) outline-none focus:border-(--accent)"
              value={chesscomUsername}
              onChange={(event) => onChesscomUsernameChange(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              className="min-h-[40px] w-full rounded-[6px] bg-(--accent) px-3 text-[13px] font-medium text-[rgba(5,12,9,0.94)] disabled:opacity-50"
              disabled={!chesscomUsername.trim() || loading}
              type="submit"
            >
              {loading ? 'Loading' : 'Fetch lines'}
            </button>
          </form>
          {loadingKind ? (
            <LinesLoadingIndicator
              browsePly={minForcedPlies}
              key={`${loadingKind}:${minForcedPlies}`}
              kind={loadingKind}
            />
          ) : null}
          {checkpointLoading ? (
            <p className="m-0 text-[11px] text-(--text-muted)" role="status">
              Evaluating move 10
            </p>
          ) : null}
          {checkpointError ? (
            <p className="m-0 text-xs text-(--text-muted)" role="alert">
              {checkpointError}
            </p>
          ) : null}
          {!loadedUsername ? null : catalogTrees.length === 0 ? (
            loadingKind || actionError ? null : (
              <p className="m-0 text-sm leading-[1.45] text-(--text-muted)">
                No opening lines found in this player’s recent public bullet and blitz games.
              </p>
            )
          ) : (
            <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto overflow-x-hidden pr-[3px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {browseFilters}
              {positionFilterActive ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-(--text-soft)">Filtered by board position</span>
                  <button
                    className="cursor-pointer rounded-md border border-(--border-soft) bg-transparent px-2 py-1 text-[11px] text-(--text-muted) transition-[border-color] duration-150 hover:border-(--accent)"
                    onClick={onClearBoardPosition}
                    type="button"
                  >
                    Reset board
                  </button>
                </div>
              ) : null}
              {filteredTrees.length === 0 ? (
                <p className="m-0 text-sm leading-[1.45] text-(--text-muted)">No lines match the current filters.</p>
              ) : (
                <div className="flex min-h-0 flex-col gap-2">
                  {filteredTrees.map((tree) => {
                    const isSelected = tree.id === activeTreeId;
                    const itemBackground = isSelected
                      ? 'bg-[rgba(168,216,160,0.08)]'
                      : 'bg-[rgba(168,216,160,0.025)] hover:bg-[rgba(168,216,160,0.045)]';
                    const evalFillPercent =
                      tree.openingEvalCp == null ? null : formatOpeningEvalFillPercent(tree.openingEvalCp);
                    const outcomeBar = formatSideOutcomeBar(tree, trainSide, checkpointLoading);
                    const presence = tree.presenceBySide?.[trainSide];

                    return (
                      <button
                        className={`relative flex w-full min-w-0 cursor-pointer flex-col gap-1 overflow-hidden rounded-none border-b border-[rgba(226,238,220,0.04)] px-2 py-2.5 text-left transition-[background-color] duration-150 ${itemBackground}`}
                        key={tree.id}
                        onClick={() => onSelectTree(tree.id)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          onPreviewTreeRoot(tree);
                        }}
                        title={outcomeBar.title}
                        type="button"
                      >
                        <OutcomeBar bar={outcomeBar} position="top" />
                        <span className="flex min-w-0 items-start justify-between gap-2.5 w-full">
                          <strong className="min-w-0 text-[14px] font-normal leading-[1.25] text-[rgba(241,245,234,0.88)] wrap-anywhere">
                            {formatLinesTreeTitle(tree)}
                          </strong>
                          <span className="flex-none text-[11px] font-normal leading-none text-(--text-soft)">
                            {tree.masteryScore > 0 ? formatMasteryScoreLabel(tree.masteryScore) : 'New'}
                          </span>
                        </span>
                        <span className="flex w-full items-baseline justify-between gap-2 text-[11px] leading-[1.35] text-(--text-muted)">
                          <span>
                            {presence?.total
                              ? `${formatPresenceLabel((100 * presence.games) / presence.total)} as ${trainSide === 'white' ? 'White' : 'Black'}`
                              : '— presence'}
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            Max ply {tree.maxFirstDeviationBySide?.[trainSide] ?? '—'}
                          </span>
                        </span>
                        <span className="grid grid-cols-2 gap-2.5 [&_span]:text-[10px] font-normal leading-none text-(--text-soft)">
                          <span>
                            {formatLineCount(tree.presenceBySide?.white.games ?? tree.linesWhite ?? 0, 'white')}
                          </span>
                          <span>
                            {formatLineCount(tree.presenceBySide?.black.games ?? tree.linesBlack ?? 0, 'black')}
                          </span>
                        </span>
                        {evalFillPercent != null ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[rgba(0,0,0,0.82)]"
                            title={formatOpeningEvalTitle(tree.openingEvalCp ?? null)}
                          >
                            <span
                              className="block h-full bg-[rgba(245,247,242,0.9)]"
                              style={{ width: `${evalFillPercent}%` }}
                            />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      ) : null}

      {activeTree ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
          <div className="flex w-full shrink-0 items-stretch gap-2">
            <button
              className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(225,120,120,0.07)] px-3 text-[13px] font-normal text-[#E17878] transition-[background-color,color] duration-150 hover:bg-[rgba(225,120,120,0.12)] disabled:cursor-not-allowed disabled:opacity-50 w-full min-w-0 self-stretch"
              onClick={() => (inSession ? onQuitSession() : onSelectTree(''))}
              type="button"
            >
              {inSession ? 'Quit' : 'Back'}
            </button>
          </div>
          {!inSession ? (
            <div className="flex shrink-0 flex-col gap-2">
              <div className="flex flex-col gap-0.5">
                <p className="m-0 text-[10px] font-medium uppercase tracking-[0.08em] text-(--text-muted)">
                  Your color
                </p>
                <div className="flex w-full items-stretch gap-2 bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] rounded-[6px] p-1">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <button
                      className={`${trainSide === 'white' ? 'box-border flex min-h-[32px] items-center justify-center rounded-[4px] border-0 bg-[rgba(152,184,255,0.1)] px-2 text-[13px] font-medium text-[#A8D8A0] transition-[background-color,color] duration-150 w-full' : 'box-border flex min-h-[32px] items-center justify-center rounded-[4px] border-0 bg-[rgba(168,216,160,0.025)] px-2 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(168,216,160,0.045)] hover:text-[rgba(241,245,234,0.85)] w-full'}`}
                      onClick={() => onChangeTrainSide('white')}
                      disabled={studyPreparing}
                      title={whiteOutcomeBar.title}
                      type="button"
                    >
                      White
                    </button>
                    <OutcomeBar bar={whiteOutcomeBar} />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <button
                      className={`${trainSide === 'black' ? 'box-border flex min-h-[32px] items-center justify-center rounded-[4px] border-0 bg-[rgba(152,184,255,0.1)] px-2 text-[13px] font-medium text-[#A8D8A0] transition-[background-color,color] duration-150 w-full' : 'box-border flex min-h-[32px] items-center justify-center rounded-[4px] border-0 bg-[rgba(168,216,160,0.025)] px-2 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(168,216,160,0.045)] hover:text-[rgba(241,245,234,0.85)] w-full'}`}
                      onClick={() => onChangeTrainSide('black')}
                      disabled={studyPreparing}
                      title={blackOutcomeBar.title}
                      type="button"
                    >
                      Black
                    </button>
                    <OutcomeBar bar={blackOutcomeBar} />
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-0.5 mt-2">
                <p className="m-0 text-[10px] font-medium uppercase tracking-[0.08em] text-(--text-muted) mb-1">
                  Study mode
                </p>
                <div className="flex w-full items-stretch gap-2">
                  <button
                    className="box-border flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[6px] border border-transparent bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-3 py-1 text-center transition-[background-color] duration-150 hover:bg-[rgba(138,227,193,0.12)]"
                    onClick={onStartLearn}
                    disabled={studyPreparing || actionLoading}
                    type="button"
                  >
                    <span className="text-[13px] font-medium text-[#8AE3C1]">Learn line</span>
                    {studyReady ? (
                      <span className="text-[10px] text-[rgba(241,245,234,0.42)]">
                        {learnLineCount} {learnLineCount === 1 ? 'line' : 'lines'}
                      </span>
                    ) : null}
                  </button>
                  <button
                    className="box-border flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[6px] border border-transparent bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-3 py-1 text-center transition-[background-color] duration-150 hover:bg-[rgba(168,216,160,0.12)] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={studyPreparing || actionLoading}
                    onClick={onStartReview}
                    type="button"
                  >
                    <span className="text-[13px] font-medium text-[#A8D8A0]">Review</span>
                    {studyReady ? (
                      <span className="text-[10px] text-[rgba(241,245,234,0.42)]">{reviewDueCount} due</span>
                    ) : null}
                  </button>
                </div>
                {studyPreparing ? (
                  <p className="m-0 text-xs text-(--text-muted)" role="status">
                    Preparing lines with Stockfish
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col gap-0.5 mt-2">
                <label className="flex min-w-0 items-center justify-between gap-1">
                  <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-(--text-muted)">
                    Max study ply (0 = all)
                  </span>
                  <input
                    className="w-[80px] min-w-0 box-border min-h-[32px] border-0 rounded-[6px] bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-2 py-0 text-[13px] text-right text-(--text) outline-none transition-[background-color] duration-150  disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={inSession || studyPreparing}
                    id="learn-max-ply"
                    min={0}
                    onChange={(event) => setLearnMaxPly(Math.max(0, Number(event.target.value) || 0))}
                    type="number"
                    value={learnMaxPly}
                  />
                </label>
              </div>
            </div>
          ) : null}
          <button
            className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-[rgba(168,216,160,0.22)] bg-[rgba(168,216,160,0.08)] px-3 text-[13px] font-medium text-[#A8D8A0] transition-[background-color,border-color] duration-150 hover:border-[rgba(168,216,160,0.38)] hover:bg-[rgba(168,216,160,0.14)] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!canOpenInReview || (graphReadOnly && deckPlaybackBusy)}
            onClick={onOpenInReview}
            type="button"
          >
            Review
          </button>
          <button
            className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border-0 bg-[rgba(241,245,234,0.04)] px-3 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(241,245,234,0.12)] hover:text-(--text)"
            onClick={() => void handleCopyStudyDebug()}
            type="button"
          >
            {copyDebugLabel} debug
          </button>
          {showNextLearnBranch ? (
            <button
              className="box-border flex min-h-[48px] w-full shrink-0 items-center justify-center rounded-[10px] border border-[rgba(138,227,193,0.52)] bg-[rgba(56,148,115,0.34)] px-4 text-sm font-medium text-[#d8f8ec] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[border-color,background-color] duration-150 hover:border-[rgba(138,227,193,0.72)] hover:bg-[rgba(56,148,115,0.48)]"
              onClick={onNextLearnBranch}
              disabled={studyPreparing}
              type="button"
            >
              Next branch
            </button>
          ) : learnBranchComplete && !showNextLearnBranch ? (
            <p className="m-0 shrink-0 rounded-[10px] border border-[rgba(138,227,193,0.28)] bg-[rgba(56,148,115,0.12)] px-3 py-2 text-xs text-[#d8f8ec]">
              Branch complete.
            </p>
          ) : null}

          <section
            className={`relative flex min-h-0 flex-1 flex-col gap-3 overflow-hidden rounded-xl border border-(--border-soft) bg-(--surface) p-[15px] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-lg backdrop-saturate-[1.16] transition-[border-color,background-color,box-shadow] duration-200 ease-out ${drillActive ? (deckFeedback?.correct ? 'border border-[rgba(138,227,193,0.38)] bg-[rgba(56,148,115,0.14)]' : deckFeedback?.pending === false ? 'border border-[rgba(225,120,120,0.18)] bg-[rgba(225,120,120,0.07)]' : 'border border-[rgba(226,238,220,0.08)] bg-[rgba(241,245,234,0.035)]') : ''}`}
          >
            <div className="flex min-w-0 shrink-0 items-center justify-between gap-2.5">
              <div className="flex min-w-0 flex-col gap-1">
                <strong className="text-base leading-[1.2] tracking-normal text-(--text) wrap-anywhere">
                  {formatOpeningTreeDisplayName(activeTree.name)}
                </strong>
                {inSession ? (
                  <span
                    className={`inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      linesStudyMode === 'learn'
                        ? 'border border-[rgba(138,227,193,0.42)] bg-[rgba(56,148,115,0.2)] text-[#d8f8ec]'
                        : 'border border-[rgba(168,216,160,0.38)] bg-[rgba(168,216,160,0.18)] text-[#D9F2D1]'
                    }`}
                  >
                    {linesStudyMode === 'learn'
                      ? `Learn · move ${sessionTrainPlyCurrent}/${sessionTrainPlyTotal}${learnMaxPly > 0 ? ` · ≤${learnMaxPly}` : ''}`
                      : `Review · ${reviewIndex + 1}/${reviewQueueLength}`}
                  </span>
                ) : null}
              </div>
            </div>

            <DrillFeedbackBlock deckFeedback={deckFeedback} />

            <div className="flex shrink-0 items-center justify-between gap-2.5 text-xs text-(--text-soft)">
              <span>depth {activeTree.targetDepth}</span>
              {learnMaxPly > 0 && linesStudyMode !== 'review' ? <span>cap ply {learnMaxPly}</span> : null}
              <span>{activeTree.nodes?.length ?? activeTree.nodeCount} nodes</span>
              {activeForkStats ? (
                <span>
                  {activeForkStats.played}/{activeForkStats.total} replies
                </span>
              ) : null}
            </div>

            <div className="relative min-h-0 flex-1 overflow-hidden rounded-[10px] border border-(--border) bg-[rgba(8,18,14,0.76)] [&_.react-flow]:size-full [&_.react-flow__pane]:cursor-grab [&_.react-flow__pane.dragging]:cursor-grabbing [&_.react-flow__viewport]:cursor-grab [&_.react-flow__edge-text]:fill-[#F1F5EA] [&_.react-flow__edge-text]:text-[11px] [&_.react-flow__edge-text]:font-normal [&_.react-flow__edge-textbg]:fill-[rgba(5,12,9,0.88)] [&_.react-flow__edge-textbg]:stroke-[rgba(226,238,220,0.18)] [&_.react-flow__edge-path]:stroke-[rgba(168,216,160,0.68)] [&_.react-flow__edge-path]:stroke-[1.7] [&_.react-flow__node-default]:p-0 [&_.react-flow__node-default]:text-(--text)">
              {deckPlaybackBusy && !inSession ? (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[rgba(4,8,15,0.58)] text-sm text-(--text-muted)">
                  Loading line...
                </div>
              ) : null}
              <OpeningTreeGraphInteractionContext.Provider value={graphInteraction}>
                <ReactFlowProvider key={activeTreeId ?? 'none'}>
                  <ReactFlow
                    edges={graph.edges}
                    minZoom={0.25}
                    nodeTypes={openingTreeGraphNodeTypes}
                    nodes={graph.nodes}
                    onlyRenderVisibleElements
                    nodesDraggable={false}
                    panOnDrag
                    selectNodesOnDrag={false}
                    zoomOnScroll={false}
                    panOnScroll={false}
                    zoomOnDoubleClick={false}
                    nodesConnectable={false}
                    onNodeClick={graphReadOnly ? undefined : (_, node) => onSelectNode(node.id)}
                    proOptions={{ hideAttribution: true }}
                  >
                    <Background />
                    <OpeningTreeGraphAutoFollow activeNodeId={activeNodeId} followNode treeId={activeTreeId} />
                  </ReactFlow>
                </ReactFlowProvider>
              </OpeningTreeGraphInteractionContext.Provider>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
});

type OutcomeBarModel = {
  hasPresence: boolean;
  positivePercent: number;
  negativePercent: number;
  title: string;
};

function OutcomeBar({ bar, position }: { bar: OutcomeBarModel; position?: 'top' }) {
  return (
    <span
      aria-hidden="true"
      className={`${position === 'top' ? 'pointer-events-none absolute inset-x-0 top-0' : 'relative'} block h-0.5 w-full overflow-hidden rounded-full bg-[rgba(241,245,234,0.22)]`}
      title={bar.title}
    >
      {bar.hasPresence ? (
        <>
          <span
            className="absolute left-0 top-0 block h-full bg-[rgba(88,188,121,0.92)]"
            style={{ width: `${bar.positivePercent}%` }}
          />
          <span
            className="absolute right-0 top-0 block h-full bg-[rgba(225,82,92,0.92)]"
            style={{ width: `${bar.negativePercent}%` }}
          />
        </>
      ) : null}
    </span>
  );
}

function formatLinesTreeTitle(tree: OpeningTreeSummary) {
  const rootLine = tree.rootSan.join(' ').trim();
  const displayName = formatOpeningTreeDisplayName(tree.name);

  if (!displayName || displayName === 'Opening') {
    return rootLine || 'Starting position';
  }

  return displayName;
}

function formatPresenceLabel(value: number | undefined) {
  const percent = Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
  const text = Number.isInteger(percent) ? String(percent) : percent.toFixed(2).replace(/\.?0+$/, '');

  return `${text}% presence`;
}

function formatLineCount(count: number, side: 'white' | 'black') {
  return `${count} ${count === 1 ? 'line' : 'lines'} ${side}`;
}

function formatSideOutcomeBar(tree: OpeningTreeSummary | null, side: 'white' | 'black', loading: boolean) {
  const { eligible, evaluated, positive, negative } = tree?.checkpoint20?.[side] ?? {
    eligible: 0,
    evaluated: 0,
    positive: 0,
    negative: 0,
  };
  const positivePercent = eligible ? (100 * positive) / eligible : 0;
  const scorePending = loading && (evaluated < eligible || !tree?.presenceBySide);
  const title = evaluated
    ? `After 10 moves · ${positivePercent.toFixed(1)}% in your favor · ${positive} positive · ${negative} negative · ${evaluated - positive - negative} equal · ${evaluated}/${eligible} evaluated`
    : scorePending
      ? 'Evaluating move 10'
      : 'No evaluations available after 10 moves';
  return {
    hasPresence: evaluated > 0,
    positivePercent,
    negativePercent: eligible ? (100 * negative) / eligible : 0,
    title,
  };
}

const OPENING_EVAL_MIN_CP = -60;
const OPENING_EVAL_CENTER_CP = 30;
const OPENING_EVAL_MAX_CP = 120;
const OPENING_EVAL_LOG_FACTOR = 8;

function logarithmicProgress(value: number) {
  const clamped = Math.max(0, Math.min(1, value));
  return Math.log1p(OPENING_EVAL_LOG_FACTOR * clamped) / Math.log1p(OPENING_EVAL_LOG_FACTOR);
}

function formatOpeningEvalFillPercent(evalCp: number) {
  if (evalCp <= OPENING_EVAL_MIN_CP) {
    return 0;
  }

  if (evalCp >= OPENING_EVAL_MAX_CP) {
    return 100;
  }

  if (evalCp <= OPENING_EVAL_CENTER_CP) {
    const progress = (evalCp - OPENING_EVAL_MIN_CP) / (OPENING_EVAL_CENTER_CP - OPENING_EVAL_MIN_CP);
    return Math.round(logarithmicProgress(progress) * 50 * 100) / 100;
  }

  const progress = (evalCp - OPENING_EVAL_CENTER_CP) / (OPENING_EVAL_MAX_CP - OPENING_EVAL_CENTER_CP);
  return Math.round((50 + logarithmicProgress(progress) * 50) * 100) / 100;
}

function formatOpeningEvalTitle(evalCp: number | null) {
  if (evalCp == null) {
    return '';
  }

  const pawns = evalCp / 100;
  const prefix = pawns > 0 ? '+' : '';

  return `Eval ${prefix}${pawns.toFixed(2)}`;
}

const openingTreeLayoutCache = new Map<string, Map<string, { x: number; y: number }>>();
const OPENING_TREE_LAYOUT_CACHE_LIMIT = 8;

function layoutOpeningTreeGraph(tree: OpeningTreeDetail | null) {
  if (!tree?.nodes?.length) {
    return new Map<string, { x: number; y: number }>();
  }

  const cacheKey = `${tree.id}:${tree.nodes.length}:${tree.edges?.length ?? 0}`;
  const cachedLayout = openingTreeLayoutCache.get(cacheKey);

  if (cachedLayout) {
    return cachedLayout;
  }

  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: 'TB', nodesep: 32, ranksep: 64 });

  for (const node of tree.nodes) {
    graph.setNode(node.id, { width: 156, height: 58 });
  }

  for (const edge of tree.edges ?? []) {
    graph.setEdge(edge.fromNodeId, edge.toNodeId);
  }

  dagre.layout(graph);

  const positions = new Map<string, { x: number; y: number }>();

  for (const node of tree.nodes) {
    const point = graph.node(node.id) ?? { x: 0, y: 0 };
    positions.set(node.id, { x: point.x - 78, y: point.y - 29 });
  }

  openingTreeLayoutCache.set(cacheKey, positions);

  if (openingTreeLayoutCache.size > OPENING_TREE_LAYOUT_CACHE_LIMIT) {
    const oldestKey = openingTreeLayoutCache.keys().next().value;

    if (oldestKey !== undefined) {
      openingTreeLayoutCache.delete(oldestKey);
    }
  }

  return positions;
}

type OpeningTreeGraphNodeData = {
  ply: number;
  sideToMove: 'white' | 'black';
  trainSide: 'white' | 'black';
  bestSan: string | null;
  recentGames: number;
  seenCount: number;
  masteryScore: number;
};

type OpeningTreeGraphInteraction = {
  drillActive: boolean;
  onSelectNode: (nodeId: string) => void;
  selectedNodeId: string | null;
};

const OpeningTreeGraphInteractionContext = createContext<OpeningTreeGraphInteraction>({
  drillActive: false,
  onSelectNode: () => undefined,
  selectedNodeId: null,
});

const OpeningTreeGraphNode = memo(function OpeningTreeGraphNode({ id, data }: NodeProps) {
  const nodeData = data as OpeningTreeGraphNodeData;
  const { drillActive, onSelectNode, selectedNodeId } = useContext(OpeningTreeGraphInteractionContext);
  const selected = selectedNodeId === id;
  const isTrainTurn = nodeData.sideToMove === nodeData.trainSide;
  const isWeak = nodeData.masteryScore < 60 && isTrainTurn;
  const showAnswer = isTrainTurn && nodeData.bestSan && !drillActive;

  return (
    <div className="relative">
      <Handle className="opacity-0" position={Position.Top} type="target" />
      <button
        className={[
          'flex min-h-[58px] w-[156px] cursor-pointer flex-col justify-center gap-1 rounded-[10px] border px-2.5 py-2 text-left text-(--text) shadow-[0_8px_20px_rgba(0,0,0,0.24)] transition-[border-color,background-color,box-shadow] duration-200 ease-out [&_strong]:overflow-hidden [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-[13px] [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap [&_span]:text-[10px] font-normal text-(--text-soft)',
          selected
            ? 'border-[rgba(168,216,160,0.42)] shadow-[0_8px_22px_rgba(0,0,0,0.28),0_0_0_2px_rgba(168,216,160,0.16)]'
            : 'border-[rgba(226,238,220,0.075)]',
          isTrainTurn
            ? 'border-[rgba(168,216,160,0.38)] bg-[rgba(168,216,160,0.18)]'
            : 'border-[rgba(226,238,220,0.075)] bg-[rgba(8,18,14,0.76)]',
          isWeak ? 'border-[rgba(255,176,84,0.36)] bg-[rgba(130,82,32,0.18)]' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => {
          if (!drillActive) {
            onSelectNode(id);
          }
        }}
        type="button"
      >
        <strong>{isTrainTurn && showAnswer ? `Best: ${nodeData.bestSan}` : `Ply ${nodeData.ply}`}</strong>
        <span>
          {isTrainTurn
            ? nodeData.seenCount > 0
              ? formatMasteryScoreLabel(nodeData.masteryScore)
              : nodeData.recentGames > 0
                ? `${nodeData.recentGames} games`
                : 'New'
            : 'Opponent'}
        </span>
      </button>
      <Handle className="opacity-0" position={Position.Bottom} type="source" />
    </div>
  );
});

const openingTreeGraphNodeTypes = {
  openingTreeNode: OpeningTreeGraphNode,
};

function buildOpeningTreeGraphNodes(
  tree: OpeningTreeDetail | null,
  layout: Map<string, { x: number; y: number }>,
  trainSide: 'white' | 'black',
): FlowNode[] {
  if (!tree?.nodes?.length) {
    return [];
  }

  return tree.nodes.map((node) => ({
    id: node.id,
    type: 'openingTreeNode',
    position: layout.get(node.id) ?? { x: 0, y: 0 },
    sourcePosition: Position.Bottom,
    targetPosition: Position.Top,
    data: {
      ply: node.ply,
      sideToMove: node.sideToMove,
      trainSide,
      bestSan: node.bestSan,
      recentGames: node.recentGames,
      seenCount: node.seenCount,
      masteryScore: node.masteryScore,
    },
    draggable: false,
  }));
}

function buildOpeningTreeGraphEdges(
  tree: OpeningTreeDetail | null,
  drillActive: boolean,
  forkCoverage: Record<string, { playedEdgeIds: string[]; remainingEdgeIds: string[] }>,
): Edge[] {
  if (!tree?.edges?.length || !tree?.nodes?.length) {
    return [];
  }

  const nodeIds = new Set(tree.nodes.map((node) => node.id));

  return tree.edges
    .filter((edge) => nodeIds.has(edge.fromNodeId) && nodeIds.has(edge.toNodeId))
    .map((edge) => {
      const fromCoverage = forkCoverage[edge.fromNodeId];
      const isPlayed = fromCoverage?.playedEdgeIds.includes(edge.id) ?? false;
      const isRemaining = fromCoverage?.remainingEdgeIds.includes(edge.id) ?? false;
      const forkEdgeStyle =
        drillActive && (isPlayed || isRemaining)
          ? {
              stroke: isPlayed ? 'rgba(138, 227, 193, 0.95)' : 'rgba(152, 184, 255, 0.55)',
              strokeWidth: isPlayed ? 2.8 : 2.2,
              opacity: isRemaining ? 1 : 0.72,
            }
          : edge.isEngineBest
            ? { stroke: 'rgba(138, 227, 193, 0.95)', strokeWidth: 2.8 }
            : undefined;

      return {
        id: edge.id,
        source: edge.fromNodeId,
        target: edge.toNodeId,
        animated: drillActive ? isRemaining : edge.isEngineBest,
        label: edge.san,
        style: forkEdgeStyle,
        labelBgPadding: [6, 4],
        labelBgBorderRadius: 6,
        labelShowBg: true,
      } satisfies Edge;
    });
}

const reviewNavigationClass =
  'box-border flex min-h-[40px] w-full min-w-0 items-center justify-center self-stretch rounded-[6px] border px-3.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export function ReviewPanel({
  activeReviewMoment,
  metadata,
  whiteAvatarUrl,
  blackAvatarUrl,
  blackReviewName,
  chesscomUsername,
  goToReviewMoment,
  hasLoadedGame,
  historyIndex,
  jumpToIndex,
  loadRecentGame,
  moveHistoryLength,
  movePairs,
  onBack,
  onChesscomUsernameChange,
  onRecentGameTimeClassChange,
  onFetchRecentGames,
  onLoadMoreRecentGames,
  recentGames,
  recentGamesError,
  recentGamesHasMore,
  recentGamesLoading,
  preloadingGameLink,
  recentGameTimeClass,
  reviewDeckSaveStatus,
  reviewMoments,
  reviewSaveMoveSan,
  positionLoading,
  canSaveReviewCard,
  deckSummaries,
  onSaveReviewCard,
  onGoCreateDeck,
  onSelectSaveDeck,
  selectedDeckId,
  setShowArrow,
  timelineAnalyses,
  timelineAnalysesLength,
  timelineError,
  timelineLoading,
  timelineProgress,
  timelineReviews,
  whiteReviewName,
}: {
  metadata: GameMetadata | null;
  whiteAvatarUrl: string | null;
  blackAvatarUrl: string | null;
  activeReviewMoment: ReturnType<typeof filterReviewMoments>[number] | null;
  blackReviewName: string;
  chesscomUsername: string;
  goToReviewMoment: (index: number) => void;
  hasLoadedGame: boolean;
  historyIndex: number;
  jumpToIndex: (index: number) => void;
  loadRecentGame: (game: ChessComRecentGameSummary) => void;
  moveHistoryLength: number;
  movePairs: Array<{
    moveNumber: number;
    white: StoredMove | null;
    whitePly: number;
    black: StoredMove | null;
    blackPly: number;
  }>;
  onBack: () => void;
  onChesscomUsernameChange: (value: string) => void;
  onRecentGameTimeClassChange: (value: ChessComRecentGameTimeClass) => void;
  onFetchRecentGames: () => void;
  onLoadMoreRecentGames: () => void;
  recentGames: ChessComRecentGameSummary[];
  recentGamesError: string;
  recentGamesHasMore: boolean;
  recentGamesLoading: boolean;
  preloadingGameLink: string | null;
  recentGameTimeClass: ChessComRecentGameTimeClass;
  reviewDeckSaveStatus: string;
  reviewMoments: ReturnType<typeof filterReviewMoments>;
  reviewSaveMoveSan: string | null;
  positionLoading: boolean;
  canSaveReviewCard: boolean;
  deckSummaries: TrainingDeckSummary[];
  onSaveReviewCard: () => void;
  onGoCreateDeck: () => void;
  onSelectSaveDeck: (deckId: string) => void;
  selectedDeckId: string | null;
  setShowArrow: (value: boolean) => void;
  timelineAnalyses: AnalysisResult[];
  timelineAnalysesLength: number;
  timelineError: string;
  timelineLoading: boolean;
  timelineProgress: number | null;
  timelineReviews: TimelineReview[];
  whiteReviewName: string;
}) {
  const reviewPanelProps = {
    activeReviewMoment,
    metadata,
    whiteAvatarUrl,
    blackAvatarUrl,
    blackReviewName,
    chesscomUsername,
    goToReviewMoment,
    historyIndex,
    jumpToIndex,
    loadRecentGame,
    movePairs,
    moveHistoryLength,
    onChesscomUsernameChange,
    onRecentGameTimeClassChange,
    onFetchRecentGames,
    onLoadMoreRecentGames,
    recentGames,
    recentGamesError,
    recentGamesHasMore,
    recentGamesLoading,
    preloadingGameLink,
    recentGameTimeClass,
    reviewDeckSaveStatus,
    reviewMoments,
    reviewSaveMoveSan,
    positionLoading,
    canSaveReviewCard,
    deckSummaries,
    onSaveReviewCard,
    onGoCreateDeck,
    onSelectSaveDeck,
    selectedDeckId,
    setShowArrow,
    timelineAnalyses,
    timelineAnalysesLength,
    timelineError,
    timelineLoading,
    timelineProgress,
    timelineReviews,
    whiteReviewName,
  };

  if (!hasLoadedGame) {
    return <GameReviewPanel {...reviewPanelProps} hasLoadedGame={false} />;
  }

  return (
    <div className="min-h-0 h-full grid grid-rows-[auto_minmax(0,1fr)] gap-[10px]">
      <section className="min-h-0 flex-[0_0_auto]">
        <button
          className={`${reviewNavigationClass} border-[rgba(255,141,145,0.2)] bg-[rgba(255,141,145,0.04)] text-(--danger) hover:bg-[rgba(255,141,145,0.08)]`}
          onClick={onBack}
          type="button"
        >
          Back
        </button>
      </section>
      <GameReviewPanel {...reviewPanelProps} hasLoadedGame={true} />
    </div>
  );
}

export function TrainPanel({
  activeCard,
  activeCardProgress,
  deckActionError,
  deckActionLoading,
  deckCounterSan,
  deckLoadError,
  deckBusy,
  deckLibraryLoading,
  deckSummaries,
  deckFeedback,
  deckPlaybackBusy,
  deckStats,
  deckLineMastery,
  canDeleteCard,
  deleteCardLabel,
  newDeckTitle,
  nextCard,
  onBack,
  onCreateDeck,
  onGenerateRecentDeck,
  onNext,
  onDeleteCard,
  onTrainDeck,
  onTrainAll,
  onRenameDeck,
  onDeleteDeck,
  onLogout,
  focusCreateDeck,
  onCreateDeckFocusHandled,
  onNewDeckTitleChange,
  selectedDeckId,
  trainAllSession,
  trainSessionCardCurrent,
  trainSessionCardTotal,
}: {
  activeCard: DeckCard | null;
  activeCardProgress: DeckProgressEntry | null;
  deckLineMastery: ReturnType<typeof import('@/lib/deck-progress').summarizeLineMastery>;
  deckActionError: string;
  deckActionLoading: boolean;
  deckCounterSan: string | null;
  deckLoadError: string;
  deckBusy: boolean;
  deckLibraryLoading: boolean;
  deckSummaries: TrainingDeckSummary[];
  deckFeedback: DeckFeedback | null;
  deckPlaybackBusy: boolean;
  deckStats: DeckProgressSummary;
  canDeleteCard: boolean;
  deleteCardLabel: string;
  newDeckTitle: string;
  nextCard: DeckCard | null;
  onBack: () => void;
  onCreateDeck: () => void;
  onGenerateRecentDeck: () => void;
  onNext: () => void;
  onDeleteCard: () => void;
  onTrainDeck: (deckId: string) => void;
  onTrainAll: () => void;
  onRenameDeck: (deckId: string, name: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onLogout: () => void;
  focusCreateDeck: boolean;
  onCreateDeckFocusHandled: () => void;
  onNewDeckTitleChange: (value: string) => void;
  selectedDeckId: string | null;
  trainAllSession: boolean;
  trainSessionCardCurrent: number;
  trainSessionCardTotal: number;
  trainSessionStats: TrainSessionStats;
}) {
  if (!activeCard) {
    return (
      <>
        <LearnPanel
          deckActionError={deckActionError}
          deckActionLoading={deckActionLoading}
          deckLoadError={deckLoadError}
          deckBusy={deckBusy}
          deckLibraryLoading={deckLibraryLoading}
          deckSummaries={deckSummaries}
          focusCreateDeck={focusCreateDeck}
          newDeckTitle={newDeckTitle}
          onCreateDeck={onCreateDeck}
          onCreateDeckFocusHandled={onCreateDeckFocusHandled}
          onGenerateRecentDeck={onGenerateRecentDeck}
          onNewDeckTitleChange={onNewDeckTitleChange}
          onTrainDeck={onTrainDeck}
          onTrainAll={onTrainAll}
          onRenameDeck={onRenameDeck}
          onDeleteDeck={onDeleteDeck}
          selectedDeckId={selectedDeckId}
        />
        <TrainingLogoutButton onLogout={onLogout} />
      </>
    );
  }

  return (
    <>
      <div className="flex w-full items-stretch gap-[8px]">
        <button
          className={`box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-[rgba(255,141,145,0.2)] bg-[rgba(255,141,145,0.04)] px-3.5 text-xs font-medium text-(--danger) transition-[background-color,color] duration-150 hover:bg-[rgba(255,141,145,0.08)] disabled:cursor-not-allowed disabled:opacity-50 w-full min-w-0 self-stretch`}
          onClick={onBack}
          type="button"
        >
          Back
        </button>
      </div>
      <DeckPanel
        activeCard={activeCard}
        activeCardProgress={activeCardProgress}
        deckLineMastery={deckLineMastery}
        deckCounterSan={deckCounterSan}
        deckLoadError={deckLoadError}
        deckLoading={deckBusy}
        deckFeedback={deckFeedback}
        deckPlaybackBusy={deckPlaybackBusy}
        deckStats={deckStats}
        canDeleteCard={canDeleteCard}
        deleteCardLabel={deleteCardLabel}
        deckActionLoading={deckActionLoading}
        nextCard={nextCard}
        onDeleteCard={onDeleteCard}
        onNext={onNext}
        trainAllSession={trainAllSession}
        trainSessionCardCurrent={trainSessionCardCurrent}
        trainSessionCardTotal={trainSessionCardTotal}
      />
      <TrainingLogoutButton onLogout={onLogout} />
    </>
  );
}

function TrainingLogoutButton({ onLogout }: { onLogout: () => void }) {
  return (
    <button
      className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-[rgba(255,141,145,0.18)] bg-[rgba(255,141,145,0.025)] px-3 text-[13px] font-normal text-[rgba(255,190,191,0.78)] transition-[background-color,color,border-color] duration-150 hover:border-[rgba(255,141,145,0.34)] hover:bg-[rgba(255,141,145,0.07)] hover:text-[#ffd8d8] w-full mt-2"
      onClick={onLogout}
      type="button"
    >
      Log out
    </button>
  );
}

export function TrainingProfilePanel({
  bootstrapping,
  error,
  submitting,
  password,
  setPassword,
  setUsername,
  username,
  onSubmit,
}: {
  bootstrapping: boolean;
  error: string;
  submitting: boolean;
  password: string;
  setPassword: (value: string) => void;
  setUsername: (value: string) => void;
  username: string;
  onSubmit: () => void;
}) {
  const profileBusy = bootstrapping || submitting;
  const statusText = bootstrapping ? 'syncing' : submitting ? 'signing in' : 'required';

  return (
    <section
      className={`relative min-h-0 rounded-xl border border-(--border-soft) bg-(--surface) p-[15px] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-lg backdrop-saturate-[1.16] flex flex-[0_0_auto] flex-col gap-[18px] overflow-visible`}
    >
      <div className="min-w-0 flex items-center justify-between gap-[14px]">
        <h2 className="m-0 min-w-0 text-(--text) font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] leading-[1.15]">
          Training Profile
        </h2>
        <span className="text-[14px] leading-[1.45] text-(--text-muted)">{statusText}</span>
      </div>
      <form
        className="grid grid-cols-2 gap-[8px] grid-cols-1fr"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <input
          className="w-full min-w-0 box-border min-h-[40px] rounded-[6px] border border-[rgba(226,238,220,0.10)] bg-[rgba(2,8,5,0.42)] px-3 py-0 text-[13px] font-normal text-(--text) outline-none transition-[background-color,border-color,box-shadow] duration-150 placeholder:text-[rgba(241,245,234,0.34)] focus:border-[rgba(168,216,160,0.48)] focus:bg-[rgba(2,8,5,0.58)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] col-span-full"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          autoCorrect="off"
          disabled={profileBusy}
          name="training_profile_username"
          placeholder="username"
          spellCheck={false}
        />
        <input
          className="w-full min-w-0 box-border min-h-[40px] rounded-[6px] border border-[rgba(226,238,220,0.10)] bg-[rgba(2,8,5,0.42)] px-3 py-0 text-[13px] font-normal text-(--text) outline-none transition-[background-color,border-color,box-shadow] duration-150 placeholder:text-[rgba(241,245,234,0.34)] focus:border-[rgba(168,216,160,0.48)] focus:bg-[rgba(2,8,5,0.58)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] col-span-full"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          disabled={profileBusy}
          name="training_profile_password"
          placeholder="password"
          type="password"
        />
        <button
          className={`box-border flex min-h-[42px] items-center justify-center rounded-[10px] border border-[rgba(198,215,255,0.38)] bg-[rgba(39,51,75,0.72)] px-3.5 text-xs font-normal text-[#f8fbff] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[border-color,background-color,color,transform,box-shadow] duration-150 hover:border-[rgba(198,215,255,0.58)] hover:bg-[rgba(46,58,82,0.58)] hover:text-(--text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-strong) disabled:cursor-not-allowed disabled:border-[rgba(214,226,244,0.1)] disabled:bg-[rgba(9,14,23,0.26)] disabled:text-(--text-disabled) disabled:shadow-none col-span-full w-full`}
          disabled={profileBusy || username.trim().length < 3 || password.length < 4}
          type="submit"
        >
          {submitting ? 'Opening profile' : 'Open profile'}
        </button>
      </form>
      {error ? <p className="text-[14px] leading-[1.45] m-0 text-[#E17878]">{error}</p> : null}
    </section>
  );
}

export function AnalyzePanel({
  currentFen,
  historyIndex,
  jumpToIndex,
  movePairs,
  positionAnalysis,
  positionLoading,
}: {
  currentFen: string;
  historyIndex: number;
  jumpToIndex: (index: number) => void;
  movePairs: Array<{
    moveNumber: number;
    white: StoredMove | null;
    whitePly: number;
    black: StoredMove | null;
    blackPly: number;
  }>;
  positionAnalysis: AnalysisResult | null;
  positionLoading: boolean;
}) {
  const engineLines = getDisplayEngineLines(positionAnalysis);

  return (
    <>
      {engineLines.length > 0 ? (
        <EngineLinesSection
          currentFen={currentFen}
          lines={engineLines}
          positionAnalysis={positionAnalysis}
          positionLoading={positionLoading}
        />
      ) : null}
      <section
        className={`relative min-h-0 rounded-xl border border-(--border-soft) bg-(--surface) p-[15px] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-lg backdrop-saturate-[1.16]`}
      >
        <div className="min-w-0 flex items-center justify-between gap-[14px]">
          <h2 className="m-0 min-w-0 text-(--text) font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] leading-[1.15]">
            Line
          </h2>
          <span className="text-[14px] leading-[1.45] text-(--text-muted)">
            {movePairs.length ? `${movePairs.length} moves` : 'manual board'}
          </span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-0 overflow-y-auto overflow-x-hidden rounded-xl border border-[rgba(214,226,244,0.12)] bg-[rgba(6,10,17,0.38)] pr-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {movePairs.length === 0 ? (
            <p className="text-[14px] leading-[1.45] text-(--text-muted) m-0">Play on the board or import a PGN.</p>
          ) : (
            <>
              <div
                className="grid grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-0 min-h-[30px] px-[10px] py-0 border-b border-b-[rgba(214,226,244,0.1)] bg-[rgba(255,255,255,0.03)] text-(--text-soft) text-[11px] font-normal"
                aria-hidden="true"
              >
                <span />
                <span>White</span>
                <span>Black</span>
              </div>
              {movePairs.map((pair) => (
                <div
                  className="grid grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)] gap-0 items-center min-h-[42px] px-[10px] py-0 border-b border-b-[rgba(214,226,244,0.07)] border-b-0"
                  key={pair.moveNumber}
                >
                  <span className="text-[14px] leading-[1.45] text-[13px] font-normal text-(--text-soft)">
                    {pair.moveNumber}.
                  </span>
                  <button
                    className={`${'min-w-0 min-h-[42px] grid grid-cols-[1.5em_0.72em_minmax(0,1fr)] items-center px-[12px] py-0 border-0 rounded-none bg-transparent text-(--text) text-[15px] font-normal text-left overflow-hidden text-ellipsis whitespace-nowrap shadow-[none] bg-[rgba(255,255,255,0.035)] op-34'} ${historyIndex === pair.whitePly ? 'bg-[rgba(198,215,255,0.14)] text-(--accent-strong) shadow-[inset_0_-2px_0_rgba(198,215,255,0.7)]' : ''}`}
                    onClick={() => jumpToIndex(pair.whitePly)}
                    type="button"
                  >
                    {pair.white ? renderMoveFigurine(pair.white.san) : '...'}
                  </button>
                  <button
                    className={`${'min-w-0 min-h-[42px] grid grid-cols-[1.5em_0.72em_minmax(0,1fr)] items-center px-[12px] py-0 border-0 rounded-none bg-transparent text-(--text) text-[15px] font-normal text-left overflow-hidden text-ellipsis whitespace-nowrap shadow-[none] bg-[rgba(255,255,255,0.035)] op-34'} ${historyIndex === pair.blackPly ? 'bg-[rgba(198,215,255,0.14)] text-(--accent-strong) shadow-[inset_0_-2px_0_rgba(198,215,255,0.7)]' : ''}`}
                    onClick={() => jumpToIndex(pair.blackPly)}
                    disabled={!pair.black}
                    type="button"
                  >
                    {pair.black ? renderMoveFigurine(pair.black.san) : ''}
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </section>
    </>
  );
}

export function GameReviewPanel({
  activeReviewMoment,
  metadata,
  whiteAvatarUrl,
  blackAvatarUrl,
  blackReviewName,
  chesscomUsername,
  goToReviewMoment,
  hasLoadedGame,
  historyIndex,
  jumpToIndex,
  loadRecentGame,
  movePairs,
  moveHistoryLength,
  onChesscomUsernameChange,
  onRecentGameTimeClassChange,
  onFetchRecentGames,
  onLoadMoreRecentGames,
  recentGames,
  recentGamesError,
  recentGamesHasMore,
  recentGamesLoading,
  preloadingGameLink,
  recentGameTimeClass,
  reviewDeckSaveStatus,
  reviewMoments,
  reviewSaveMoveSan,
  positionLoading,
  canSaveReviewCard,
  deckSummaries,
  onSaveReviewCard,
  onGoCreateDeck,
  onSelectSaveDeck,
  selectedDeckId,
  setShowArrow,
  timelineAnalyses,
  timelineAnalysesLength,
  timelineError,
  timelineLoading,
  timelineProgress,
  timelineReviews,
  whiteReviewName,
}: {
  metadata: GameMetadata | null;
  whiteAvatarUrl: string | null;
  blackAvatarUrl: string | null;
  activeReviewMoment: ReturnType<typeof filterReviewMoments>[number] | null;
  blackReviewName: string;
  chesscomUsername: string;
  goToReviewMoment: (index: number) => void;
  hasLoadedGame: boolean;
  historyIndex: number;
  jumpToIndex: (index: number) => void;
  loadRecentGame: (game: ChessComRecentGameSummary) => void;
  movePairs: Array<{
    moveNumber: number;
    white: StoredMove | null;
    whitePly: number;
    black: StoredMove | null;
    blackPly: number;
  }>;
  moveHistoryLength: number;
  onChesscomUsernameChange: (value: string) => void;
  onRecentGameTimeClassChange: (value: ChessComRecentGameTimeClass) => void;
  onFetchRecentGames: () => void;
  onLoadMoreRecentGames: () => void;
  recentGames: ChessComRecentGameSummary[];
  recentGamesError: string;
  recentGamesHasMore: boolean;
  recentGamesLoading: boolean;
  preloadingGameLink: string | null;
  recentGameTimeClass: ChessComRecentGameTimeClass;
  reviewDeckSaveStatus: string;
  reviewMoments: ReturnType<typeof filterReviewMoments>;
  reviewSaveMoveSan: string | null;
  positionLoading: boolean;
  canSaveReviewCard: boolean;
  deckSummaries: TrainingDeckSummary[];
  onSaveReviewCard: () => void;
  onGoCreateDeck: () => void;
  onSelectSaveDeck: (deckId: string) => void;
  selectedDeckId: string | null;
  setShowArrow: (value: boolean) => void;
  timelineAnalyses: AnalysisResult[];
  timelineAnalysesLength: number;
  timelineError: string;
  timelineLoading: boolean;
  timelineProgress: number | null;
  timelineReviews: TimelineReview[];
  whiteReviewName: string;
}) {
  const [showMoves, setShowMoves] = useState(false);
  const summary = useMemo(() => buildGameReview(timelineReviews, metadata), [timelineReviews, metadata]);
  const historyScrollRef = useRef<HTMLDivElement | null>(null);
  const activeRowRef = useRef<HTMLTableRowElement | null>(null);
  const currentReview = historyIndex > 0 ? (timelineReviews[historyIndex - 1] ?? null) : null;
  const activeMomentIsQueued =
    activeReviewMoment != null &&
    (historyIndex === Math.max(0, activeReviewMoment.ply - 1) || historyIndex === activeReviewMoment.ply);
  const coachReview = activeMomentIsQueued ? activeReviewMoment : (currentReview ?? activeReviewMoment);
  const coachBadgeSrc = coachReview ? getReviewBadgeSrc(coachReview) : null;
  const displayActivePly = activeMomentIsQueued && activeReviewMoment ? activeReviewMoment.ply : historyIndex;
  const nextMomentIndex = useMemo(
    () => reviewMoments.findIndex((moment) => moment.ply > historyIndex),
    [historyIndex, reviewMoments],
  );
  const hasNextReviewStep = nextMomentIndex >= 0 || historyIndex < moveHistoryLength;

  useLayoutEffect(() => {
    if (!hasLoadedGame) {
      return;
    }

    const scroller = historyScrollRef.current;
    if (!scroller) {
      return;
    }

    if (displayActivePly <= 0) {
      scroller.scrollTo({ top: 0 });
      return;
    }

    const activeRow = activeRowRef.current;
    if (!activeRow) {
      return;
    }

    const scrollTop = scroller.scrollTop + activeRow.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top: scrollTop });
  }, [displayActivePly, hasLoadedGame, showMoves]);

  if (!hasLoadedGame) {
    return (
      <>
        <section
          className={`relative min-h-0 rounded-xl border-0 bg-transparent flex flex-[0_0_auto] flex-col gap-[18px] overflow-visible`}
        >
          <div className="min-w-0 flex items-center justify-between gap-[14px]">
            <h2 className="m-0 min-w-0 text-[rgba(241,245,234,0.88)] font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[18px] leading-[1.15]">
              Game Review
            </h2>
            <span className="text-[13px] leading-[1.45] text-(--text-soft)">
              {recentGamesLoading ? 'loading' : recentGames.length ? `${recentGames.length} games` : 'ready'}
            </span>
          </div>
          <p className="text-[13px] leading-[1.45] text-(--text-muted) m-0 mt-[-6px]">
            Use your Chess.com username to pull recent public games.
          </p>
          <div className="flex flex-col gap-2">
            <input
              className="w-full min-w-0 box-border min-h-[40px] border border-[rgba(241,245,234,0.08)] rounded-[6px] bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] text-[rgba(241,245,234,0.88)] px-[12px] py-0 font-inherit outline-none transition-[border-color,background-color,box-shadow] focus:border-(--accent) focus:bg-[rgba(8,18,14,0.64)] focus:shadow-[0_0_0_1px_var(--accent)] text-[14px]"
              value={chesscomUsername}
              onChange={(event) => onChesscomUsernameChange(event.target.value)}
              autoComplete="off"
              autoCorrect="off"
              name="chesscom_lookup_handle"
              placeholder=""
              spellCheck={false}
            />
            <button
              className={`${chesscomUsername.trim() && !recentGamesLoading ? 'box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-(--accent) px-3 text-[13px] font-medium text-[rgba(5,12,9,0.94)] transition-[background-color,color] duration-150 hover:bg-[#7FBF75] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-strong) disabled:cursor-not-allowed disabled:opacity-50 w-full' : 'box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-3 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(241,245,234,0.06)] hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-50 w-full'}`}
              disabled={!chesscomUsername.trim() || recentGamesLoading}
              onClick={onFetchRecentGames}
              type="button"
            >
              {recentGamesLoading ? 'Loading' : 'Fetch games'}
            </button>
          </div>
          <div className="flex gap-2 border-b border-[rgba(226,238,220,0.06)] pb-4 mb-1">
            {(['bullet', 'blitz', 'rapid'] as const).map((timeClass) => (
              <button
                className={`${recentGameTimeClass === timeClass ? 'flex-1 box-border flex min-h-[32px] items-center justify-center rounded-[4px] border-0 bg-[rgba(152,184,255,0.1)] px-2 text-[13px] font-medium text-[#A8D8A0] transition-[background-color,color] duration-150 w-full' : 'flex-1 box-border flex min-h-[32px] items-center justify-center rounded-[4px] border-0 bg-[rgba(168,216,160,0.025)] px-2 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(168,216,160,0.045)] hover:text-[rgba(241,245,234,0.85)] w-full'}`}
                key={timeClass}
                onClick={() => onRecentGameTimeClassChange(timeClass)}
                type="button"
              >
                {formatRecentGameTimeClassLabel(timeClass)}
              </button>
            ))}
          </div>
          {recentGamesError ? (
            <p className="text-[14px] leading-[1.45] m-0 text-[#E17878]">{recentGamesError}</p>
          ) : null}
        </section>
        {recentGames.length ? (
          <section
            className={`relative min-h-0 rounded-xl border-0 bg-transparent flex min-h-0 max-h-[calc(100svh-250px)] flex-[0_1_auto] flex-col gap-2.5`}
          >
            <div className="flex min-w-0 items-center justify-between gap-3.5">
              <h2 className="m-0 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] font-normal leading-[1.15] tracking-normal text-(--text)">
                Recent {capitalizeRecentGameTimeClass(recentGameTimeClass)}
              </h2>
              <span className="text-sm leading-[1.45] text-(--text-muted)">click to review</span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden pr-[3px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {recentGames.map((game) => (
                <button
                  className={`grid min-h-[44px] min-w-0 w-full grid-cols-[7ch_minmax(0,1fr)_5.5ch_8ch] items-center gap-x-2.5 tabular-nums border-b border-[rgba(226,238,220,0.04)] bg-[rgba(168,216,160,0.025)] px-2 py-2 text-[13px] transition-[background-color] duration-150 hover:bg-[rgba(168,216,160,0.045)] disabled:cursor-not-allowed disabled:opacity-50`}
                  key={game.link}
                  onClick={() => loadRecentGame(game)}
                  type="button"
                >
                  <span
                    className={`min-w-0 truncate text-left text-[12px] ${game.outcome === 'win' ? 'text-[rgba(138,227,193,0.6)]' : game.outcome === 'loss' ? 'text-[rgba(255,141,145,0.6)]' : 'text-[rgba(241,245,234,0.42)]'}`}
                  >
                    {formatRecentGameAge(game)}
                  </span>
                  <span
                    className={`min-w-0 truncate text-left text-[13px] font-normal ${game.outcome === 'win' ? 'text-[#8AE3C1]' : game.outcome === 'loss' ? 'text-[#FF8D91]' : 'text-[rgba(241,245,234,0.85)]'}`}
                  >
                    {formatRecentGamePlayers(game)}
                  </span>
                  <span
                    className="flex flex-col items-start text-left text-[12px] leading-[1.2] tabular-nums"
                    aria-label="Accuracy, white then black"
                  >
                    {game.link === preloadingGameLink &&
                    game.accuracies.white == null &&
                    game.accuracies.black == null ? (
                      <span className="grid h-[2.4em] w-full place-items-center" role="status">
                        <span
                          aria-hidden="true"
                          className="size-3.5 rounded-full border-2 border-[rgba(168,216,160,0.22)] border-t-[#A8D8A0] motion-safe:animate-spin"
                        />
                        <span className="sr-only">Analyzing game</span>
                      </span>
                    ) : (
                      (['white', 'black'] as const).map((side) => (
                        <span key={side} className={recentGameAccuracyColor(game, side)}>
                          {game.accuracies[side] == null ? '—' : `${game.accuracies[side].toFixed(1)}%`}
                        </span>
                      ))
                    )}
                  </span>
                  <span
                    className={`min-w-0 truncate text-left text-[12px] ${game.outcome === 'win' ? 'text-[rgba(138,227,193,0.6)]' : game.outcome === 'loss' ? 'text-[rgba(255,141,145,0.6)]' : 'text-[rgba(241,245,234,0.42)]'}`}
                  >
                    {game.moveCount ? `${game.moveCount} moves` : '-'}
                  </span>
                </button>
              ))}
            </div>
            {recentGamesHasMore ? (
              <button
                className={`box-border flex min-h-[36px] items-center justify-center rounded-none border-0 bg-transparent px-3 text-[13px] font-normal text-(--accent) transition-colors duration-150 hover:text-(--accent-strong) disabled:cursor-not-allowed disabled:opacity-50 w-fit mx-auto mt-2`}
                onClick={onLoadMoreRecentGames}
                disabled={recentGamesLoading}
                type="button"
              >
                {recentGamesLoading ? 'Loading' : 'Load 10 more'}
              </button>
            ) : null}
          </section>
        ) : null}
      </>
    );
  }

  const timeline = (
    <ReviewTimelineStrip
      historyIndex={historyIndex}
      jumpToIndex={(ply) => {
        jumpToIndex(ply);
        setShowMoves(true);
      }}
      moveHistoryLength={moveHistoryLength}
      timelineAnalyses={timelineAnalyses}
      timelineAnalysesLength={timelineAnalysesLength}
      timelineError={timelineError}
      timelineLoading={timelineLoading}
      timelineProgress={timelineProgress}
      timelineReviews={timelineReviews}
    />
  );

  if (!showMoves) {
    const players = [
      { side: 'white', name: whiteReviewName, avatar: whiteAvatarUrl },
      { side: 'black', name: blackReviewName, avatar: blackAvatarUrl },
    ] as const;
    const categories: ReviewCategory[] = [
      'brilliant',
      'great',
      'book',
      'best',
      'excellent',
      'inaccuracy',
      'mistake',
      'miss',
      'blunder',
    ];

    return (
      <section className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-3" aria-label="Game review highlights">
        <div className="min-h-0 space-y-3 overflow-y-auto">
          {timeline}
          <table className="w-full table-fixed border-collapse text-sm tabular-nums">
            <thead>
              <tr className="text-(--text)">
                <td />
                {players.map(({ side, name }) => (
                  <th key={side} scope="col" className="truncate pb-1 font-medium" title={name}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-center">
              <tr>
                <th scope="row" className="py-2 text-left font-normal text-(--text-soft)">
                  Players
                </th>
                {players.map(({ side, avatar }) => (
                  <td key={side}>
                    {avatar ? (
                      <span
                        aria-hidden="true"
                        className="mx-auto block size-9 rounded-md bg-cover bg-center"
                        style={{ backgroundImage: `url(${JSON.stringify(avatar)})` }}
                      />
                    ) : (
                      <span aria-label={side} className="text-xl">
                        {side === 'white' ? '♔' : '♚'}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
              <tr className="border-b border-white/10 text-(--text)">
                <th scope="row" className="py-2 text-left font-normal">
                  Accuracy
                </th>
                {players.map(({ side }) => (
                  <td key={side} className="text-lg">
                    {summary.accuracy[side]?.toFixed(1) ?? '—'}
                  </td>
                ))}
              </tr>
              {categories.map((category) => {
                const { label, color } = reviewCategoryMeta[category];
                return (
                  <tr key={category} className="odd:bg-white/4">
                    <th scope="row" className="py-1.5 text-left font-normal">
                      <span
                        className="mr-2 inline-block size-1.5 rounded-sm"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      {label}
                    </th>
                    {players.map(({ side }) => (
                      <td key={side} style={{ color }}>
                        {timelineReviews.length ? summary.counts[side][category] : '—'}
                      </td>
                    ))}
                  </tr>
                );
              })}
              <tr className="border-y border-white/10 text-(--text)">
                <th
                  scope="row"
                  className="py-2 text-left font-normal"
                  title="Estimated performance rating for this game"
                >
                  Game Rating
                </th>
                {players.map(({ side }) => (
                  <td key={side} className="text-lg">
                    {summary.gameRating[side] ?? '—'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <section className="border-b border-white/10 pb-2 text-sm">
            <h3 className="mb-2 font-medium text-(--text)">Advanced Stats</h3>
            <ReviewAdvancedStats reviews={timelineReviews} />
          </section>
        </div>
        <button
          className={`${reviewNavigationClass} border-(--accent)/25 bg-(--accent)/5 text-(--accent) hover:bg-(--accent)/12`}
          type="button"
          onClick={() => setShowMoves(true)}
        >
          Move by Move
        </button>
      </section>
    );
  }

  return (
    <section className="min-h-0 h-full grid grid-rows-[auto_minmax(0,1fr)_62px_auto] gap-[10px] overflow-hidden">
      <div className="flex flex-col gap-2 pb-3 border-b border-[rgba(226,238,220,0.06)] shrink-0 mt-1">
        <div className="min-w-0 flex items-center justify-between gap-[14px] text-(--text) text-[15px] overflow-hidden text-ellipsis whitespace-nowrap">
          <div className="min-w-0 flex items-center gap-[8px] text-[rgba(241,245,234,0.88)] text-[14px] font-normal overflow-hidden text-ellipsis whitespace-nowrap">
            {coachBadgeSrc ? (
              <span
                role="img"
                aria-label={coachReview?.label ?? 'Review'}
                className="inline-block h-[17px] w-[17px] shrink-0 bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: `url(${coachBadgeSrc})` }}
              />
            ) : coachReview ? null : (
              <span className="shrink-0 text-[11px] font-normal text-[rgba(241,245,234,0.42)]">Review</span>
            )}
            <strong className="font-medium text-[15px]">
              {coachReview
                ? [coachReview.moveLabel, coachReview.label].filter(Boolean).join(' · ')
                : `${whiteReviewName} vs ${blackReviewName}`}
            </strong>
          </div>
          <span className="text-[12px] leading-[1.45] text-[rgba(241,245,234,0.42)]">
            {coachReview ? formatReviewEvaluation(coachReview) : '—'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <button
            className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(138,227,193,0.1)] px-3 text-[13px] font-medium text-[#8AE3C1] transition-[background-color,color] duration-150 hover:bg-[rgba(138,227,193,0.18)] disabled:cursor-not-allowed disabled:opacity-50 w-full"
            onClick={() => {
              setShowArrow(true);
              if (coachReview) {
                jumpToIndex(Math.max(0, coachReview.ply - 1));
              }
            }}
            disabled={!coachReview?.bestMoveSan}
            type="button"
          >
            Best
          </button>
          <button
            className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(152,184,255,0.1)] px-3 text-[13px] font-medium text-[#A8D8A0] transition-[background-color,color] duration-150 hover:bg-[rgba(152,184,255,0.18)] disabled:cursor-not-allowed disabled:opacity-50 w-full"
            onClick={() => goToReviewMoment(nextMomentIndex >= 0 ? nextMomentIndex : reviewMoments.length)}
            disabled={!hasNextReviewStep}
            type="button"
          >
            Next
          </button>
        </div>
      </div>

      <div
        className="min-h-0 overflow-y-auto overflow-x-hidden px-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        ref={historyScrollRef}
      >
        <table className="w-full table-fixed border-collapse" aria-label="Reviewed moves">
          <tbody>
            {movePairs.map((pair) => {
              const isActiveRow = pair.whitePly === displayActivePly || pair.blackPly === displayActivePly;

              return (
                <tr
                  className="h-[38px] bg-[rgba(255,255,255,0.026)]"
                  key={pair.moveNumber}
                  ref={isActiveRow ? activeRowRef : undefined}
                >
                  <th
                    className="text-(--text-soft) text-[12px] font-normal text-right w-[34px] pt-0 pb-0 pl-[2px] pr-[8px] align-middle"
                    scope="row"
                  >
                    {pair.moveNumber}.
                  </th>
                  <ReviewMoveBadgeCell review={timelineReviews[pair.whitePly - 1] ?? null} />
                  <td className="p-0 align-middle">
                    <ReviewMoveButton
                      activePly={displayActivePly}
                      jumpToIndex={jumpToIndex}
                      move={pair.white}
                      ply={pair.whitePly}
                      review={timelineReviews[pair.whitePly - 1] ?? null}
                    />
                  </td>
                  <ReviewMoveBadgeCell review={timelineReviews[pair.blackPly - 1] ?? null} />
                  <td className="p-0 align-middle">
                    <ReviewMoveButton
                      activePly={displayActivePly}
                      jumpToIndex={jumpToIndex}
                      move={pair.black}
                      ply={pair.blackPly}
                      review={timelineReviews[pair.blackPly - 1] ?? null}
                    />
                  </td>
                </tr>
              );
            })}
            {metadata?.result && metadata.result !== '*' && (
              <tr>
                <td colSpan={5} className="py-2 text-center text-sm text-(--text-soft)">
                  {metadata.result}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {timeline}

      {hasLoadedGame ? (
        <ReviewSaveDeckPanel
          canSaveReviewCard={canSaveReviewCard}
          deckSummaries={deckSummaries}
          onGoCreateDeck={onGoCreateDeck}
          onSaveReviewCard={onSaveReviewCard}
          onSelectSaveDeck={onSelectSaveDeck}
          reviewDeckSaveStatus={reviewDeckSaveStatus}
          reviewSaveMoveSan={reviewSaveMoveSan}
          positionLoading={positionLoading}
          selectedDeckId={selectedDeckId}
        />
      ) : null}
    </section>
  );
}

function formatReviewEvaluation(review: TimelineReview) {
  const sign = review.color === 'w' ? 1 : -1;
  if (review.afterMate != null) {
    const mate = review.afterMate * sign;
    return `${mate < 0 ? '−' : ''}M${Math.abs(mate)}`;
  }
  return review.afterCp == null ? '—' : ((review.afterCp * sign) / 100).toFixed(2);
}

function ReviewAdvancedStats({ reviews }: { reviews: TimelineReview[] }) {
  const stats = useMemo(() => {
    const opening: TimelineReview[] = [];
    const tactics: TimelineReview[] = [];
    const strategy: TimelineReview[] = [];
    const endgame: TimelineReview[] = [];

    for (const review of reviews) {
      // Use remaining non-pawn material as a phase proxy.
      const position = review.fenBefore.split(' ')[0];
      const nonPawnPieces = position.match(/[qrbn]/gi)?.length ?? 0;
      if (nonPawnPieces <= 6) {
        endgame.push(review);
      } else if (review.ply <= 20) {
        opening.push(review);
      } else if (review.isKeyMoment) {
        tactics.push(review);
      } else {
        strategy.push(review);
      }
    }

    return [
      { label: 'Opening', definition: 'First 10 moves outside the endgame', moves: opening },
      { label: 'Tactics', definition: 'Key moments in the middlegame', moves: tactics },
      { label: 'Strategy', definition: 'Other middlegame moves', moves: strategy },
      {
        label: 'Endgame',
        definition: 'Positions with at most six queens, rooks, bishops or knights total',
        moves: endgame,
      },
    ].map(({ label, definition, moves }) => ({
      label,
      definition,
      accuracy: buildGameReview(moves, null).accuracy,
    }));
  }, [reviews]);

  return (
    <table className="w-full table-fixed text-center tabular-nums" aria-label="Accuracy by phase and move type">
      <thead>
        <tr className="text-xs text-(--text-soft)">
          <td />
          <th scope="col">White</th>
          <th scope="col">Black</th>
        </tr>
      </thead>
      <tbody>
        {stats.map(({ label, definition, accuracy }) => (
          <tr key={label} className="odd:bg-white/4">
            <th scope="row" className="py-1.5 text-left font-normal" title={definition}>
              {label}
            </th>
            <td>{accuracy.white == null ? '—' : `${accuracy.white.toFixed(1)}%`}</td>
            <td>{accuracy.black == null ? '—' : `${accuracy.black.toFixed(1)}%`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ReviewSaveDeckPanel({
  canSaveReviewCard,
  deckSummaries,
  onGoCreateDeck,
  onSaveReviewCard,
  onSelectSaveDeck,
  positionLoading,
  reviewDeckSaveStatus,
  reviewSaveMoveSan,
  selectedDeckId,
}: {
  canSaveReviewCard: boolean;
  deckSummaries: TrainingDeckSummary[];
  onGoCreateDeck: () => void;
  onSaveReviewCard: () => void;
  onSelectSaveDeck: (deckId: string) => void;
  positionLoading: boolean;
  reviewDeckSaveStatus: string;
  reviewSaveMoveSan: string | null;
  selectedDeckId: string | null;
}) {
  const ownedDecks = deckSummaries.filter((deck) => deck.isOwned);
  const hasOwnedDeck = ownedDecks.length > 0;
  const activeDeckId =
    selectedDeckId && ownedDecks.some((deck) => deck.id === selectedDeckId)
      ? selectedDeckId
      : (ownedDecks[0]?.id ?? '');
  const saveButtonLabel =
    reviewDeckSaveStatus === 'Saving' ? 'Adding' : reviewDeckSaveStatus === 'Saved' ? 'Added' : 'Add card';

  useEffect(() => {
    if (!hasOwnedDeck || !activeDeckId || activeDeckId === selectedDeckId) {
      return undefined;
    }

    onSelectSaveDeck(activeDeckId);

    return undefined;
  }, [activeDeckId, hasOwnedDeck, onSelectSaveDeck, selectedDeckId]);

  return (
    <section className="flex flex-col gap-3 flex-shrink-0 pt-3 border-t border-[rgba(226,238,220,0.06)] mt-auto mb-2">
      {positionLoading ? (
        <p className="text-[13px] leading-[1.45] text-(--text-muted) m-0">
          Engine is finding the best move for this position.
        </p>
      ) : reviewSaveMoveSan ? (
        <p className="text-[13px] leading-[1.45] text-(--text-muted) m-0">
          Create a training card where the answer is{' '}
          <span className="inline-block rounded-[4px] bg-[rgba(138,227,193,0.1)] px-1.5 py-0.5 text-[12px] font-medium text-[#8AE3C1]">
            {reviewSaveMoveSan}
          </span>
          .
        </p>
      ) : (
        <p className="text-[13px] leading-[1.45] text-(--text-muted) m-0">
          No best move is available for this position yet.
        </p>
      )}

      {hasOwnedDeck ? (
        <label className="flex flex-col gap-[6px] min-w-0">
          <span className="text-[10px] font-normal text-[rgba(241,245,234,0.42)] uppercase tracking-wider">
            Target deck
          </span>
          <select
            className="w-full min-w-0 box-border min-h-[34px] border-0 rounded-[6px] bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-2 py-0 text-[13px] text-(--text) outline-none transition-[background-color] duration-150  appearance-none cursor-pointer pr-8"
            onChange={(event: ChangeEvent<HTMLSelectElement>) => onSelectSaveDeck(event.target.value)}
            value={activeDeckId}
          >
            {ownedDecks.map((deck) => (
              <option key={deck.id} value={deck.id} className="bg-[#0f1724]">
                {deck.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-[13px] leading-[1.45] text-(--text-muted) m-0">
          Create a personal deck in Train, then come back here to save this position.
        </p>
      )}

      {hasOwnedDeck ? (
        <button
          className={`${reviewDeckSaveStatus === 'Saved' ? 'box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(138,227,193,0.1)] px-3 text-[13px] font-medium text-[#8AE3C1] transition-[background-color,color] duration-150 hover:bg-[rgba(138,227,193,0.18)] disabled:cursor-not-allowed disabled:opacity-50 w-full' : 'box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-3 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(241,245,234,0.06)] hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-50 w-full'}`}
          disabled={!canSaveReviewCard}
          onClick={onSaveReviewCard}
          type="button"
        >
          {saveButtonLabel}
        </button>
      ) : (
        <button
          className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-3 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(241,245,234,0.06)] hover:text-(--text) w-full"
          onClick={onGoCreateDeck}
          type="button"
        >
          Create a deck
        </button>
      )}
    </section>
  );
}

function ReviewMoveButton({
  activePly,
  jumpToIndex,
  move,
  ply,
  review,
}: {
  activePly: number;
  jumpToIndex: (index: number) => void;
  move: StoredMove | null;
  ply: number;
  review: TimelineReview | null;
}) {
  if (!move) {
    return <span className="w-full min-w-0 min-h-[30px]" />;
  }

  const isActive = activePly === ply;
  const moveColor = getReviewMoveColor(review);

  return (
    <button
      className={`w-full min-w-0 min-h-[30px] relative inline-flex items-center justify-start gap-[6px] border border-solid border-transparent rounded-[7px] bg-[rgba(168,216,160,0.025)] pt-0 pb-0 pl-[2px] pr-[8px] font-inherit text-[15px] font-normal text-left cursor-pointer text-(--text-muted) hover:bg-[rgba(255,255,255,0.06)] hover:text-(--text) ${isActive ? 'bg-[rgba(198,215,255,0.14)] text-(--text)' : ''}`}
      onClick={() => jumpToIndex(ply)}
      style={moveColor ? { color: moveColor } : undefined}
      type="button"
    >
      <span className="flex-[1_1_auto] min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
        {renderMoveFigurine(move.san)}
      </span>
    </button>
  );
}

function ReviewMoveBadgeCell({ review }: { review: TimelineReview | null }) {
  const badgeSrc = getReviewBadgeSrc(review);

  return (
    <td className="w-[24px] p-0 text-center align-middle">
      {badgeSrc ? (
        <span
          aria-hidden="true"
          className="inline-block h-[17px] w-[17px] align-middle bg-contain bg-center bg-no-repeat drop-shadow-[0_2px_3px_rgba(0,0,0,0.28)] pointer-events-none"
          style={{ backgroundImage: `url(${badgeSrc})` }}
        />
      ) : null}
    </td>
  );
}

function ReviewTimelineStrip({
  historyIndex,
  jumpToIndex,
  moveHistoryLength,
  timelineAnalyses,
  timelineAnalysesLength,
  timelineError,
  timelineLoading,
  timelineProgress,
  timelineReviews,
}: {
  historyIndex: number;
  jumpToIndex: (index: number) => void;
  moveHistoryLength: number;
  timelineAnalyses: AnalysisResult[];
  timelineAnalysesLength: number;
  timelineError: string;
  timelineLoading: boolean;
  timelineProgress: number | null;
  timelineReviews: TimelineReview[];
}) {
  const scores = timelineAnalyses.map((analysis) => Math.max(-10, Math.min(10, toChartScore(analysis))));
  const pointCount = Math.max(1, scores.length);
  const cursorX =
    moveHistoryLength <= 1 ? 0 : ((Math.max(1, historyIndex) - 1) / Math.max(1, moveHistoryLength - 1)) * 100;
  const progressValue = getTimelineProgressValue(timelineProgress);
  const timelinePoints = scores.map((score, index) => {
    const x = pointCount <= 1 ? 0 : (index / (pointCount - 1)) * 100;
    const y = 14 - Math.tanh(score / 4) * 10.5;
    return { x, y };
  });
  const boundaryPath = timelinePoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
  const whiteAreaPath = timelinePoints.length
    ? `M 0 28 L ${timelinePoints.map((point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' L ')} L 100 28 Z`
    : '';
  const loadingAreaPath =
    'M 0 28 L 0 11.8 L 9 13.2 L 18 10.4 L 29 15.6 L 41 12.6 L 53 17.2 L 66 11.4 L 78 14.8 L 90 9.8 L 100 12.8 L 100 28 Z';
  const loadingBoundaryPath =
    'M 0 11.8 L 9 13.2 L 18 10.4 L 29 15.6 L 41 12.6 L 53 17.2 L 66 11.4 L 78 14.8 L 90 9.8 L 100 12.8';
  const hasTimeline = timelineAnalysesLength > 0;

  return (
    <div className="border border-solid border-[rgba(214,226,244,0.14)] rounded-[10px] bg-[rgba(8,12,19,0.78)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] relative min-h-0 p-0 overflow-hidden">
      <div
        className={`relative h-[62px] w-full min-h-0 overflow-hidden rounded-[10px] bg-[#3a3631] ${timelineLoading ? 'blur-[1.6px] saturate-[0.9] scale-[1.01]' : ''}`}
      >
        <svg
          className="block h-full w-full cursor-pointer overflow-hidden rounded-[7px]"
          viewBox="0 0 100 28"
          preserveAspectRatio="none"
          aria-label="Evaluation timeline"
        >
          <rect className="fill-[#3d3934] opacity-100" x="0" y="0" width="100" height="28" />
          <path className="fill-[#f5f2e8] opacity-[0.96]" d={hasTimeline ? whiteAreaPath : loadingAreaPath} />
          <line className="stroke-[rgba(245,242,232,0.22)] stroke-0.55" x1="0" x2="100" y1="14" y2="14" />
          <path
            className="fill-none stroke-[rgba(245,242,232,0.88)] [stroke-linecap:round] [stroke-linejoin:round] stroke-1.1 [vector-effect:non-scaling-stroke]"
            d={hasTimeline ? boundaryPath : loadingBoundaryPath}
          />
          <line
            className="stroke-[rgba(255,196,128,0.95)] stroke-1.4"
            x1={cursorX}
            x2={cursorX}
            y1="0"
            y2="28"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {hasTimeline
          ? timelineReviews.map((review) => {
              const dotColor = getReviewDotColor(review);

              if (!dotColor) {
                return null;
              }

              const point = timelinePoints[review.ply - 1] ?? { x: 0, y: 14 };

              return (
                <button
                  aria-label={`Go to ${review.moveLabel}`}
                  className="absolute h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-[999px] border-0 p-0 shadow-none"
                  key={review.ply}
                  onClick={() => jumpToIndex(review.ply)}
                  style={{
                    backgroundColor: `color-mix(in srgb, ${dotColor} 62%, white)`,
                    left: `${point.x}%`,
                    top: `${(point.y / 28) * 100}%`,
                  }}
                  type="button"
                />
              );
            })
          : null}
      </div>
      {timelineLoading ? (
        <div
          className="absolute left-[12px] right-[12px] top-[50%] flex flex-col gap-[7px] px-[11px] py-[10px] border border-solid border-[rgba(245,242,232,0.18)] rounded-[9px] bg-[rgba(12,15,20,0.62)] shadow-[0_12px_34px_rgba(0,0,0,0.22)] translate-y-[-50%] backdrop-blur-[14px]"
          role="status"
          aria-label={`Analysis ${formatTimelineProgress(progressValue)}`}
        >
          <div className="flex items-center justify-between gap-[10px] text-[rgba(245,242,232,0.78)] text-[11px] font-normal text-[#f8f3e8] text-[13px] tracking-0">
            <span>Deep analysis</span>
            <strong>{formatTimelineProgress(progressValue)}</strong>
          </div>
          <div className="relative h-[8px] overflow-hidden rounded-[999px] bg-[rgba(245,242,232,0.12)]">
            <span
              className="absolute inset-0 origin-left rounded-[inherit] bg-[linear-gradient(90deg,#e65d55_0%,#f09a45_48%)] shadow-[0_0_18px_rgba(240,154,69,0.34)] transition-transform duration-200 ease-out will-change-transform"
              style={{ transform: `scaleX(${progressValue / 100})` }}
            />
          </div>
        </div>
      ) : null}
      {!timelineLoading && timelineAnalysesLength === 0 ? (
        <div className="absolute inset-0 flex items-center justify-center text-[rgba(13,17,24,0.7)] text-[12px] font-normal">
          No review yet.
        </div>
      ) : null}
      {timelineError ? (
        <span className="absolute left-[10px] right-[10px] bottom-[8px] text-(--danger) text-[11px] leading-[1.2] overflow-hidden text-ellipsis whitespace-nowrap">
          {timelineError}
        </span>
      ) : null}
    </div>
  );
}

function formatTimelineProgress(progress: number | null) {
  return `${getTimelineProgressValue(progress)}%`;
}

function getTimelineProgressValue(progress: number | null) {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(progress)));
}

function getReviewDotColor(review: TimelineReview | null) {
  if (!review?.category) {
    return null;
  }

  if (!REVIEW_DOT_CATEGORIES.has(review.category)) {
    return null;
  }

  return review.colorHex ?? '#b8f7a1';
}

function getReviewMoveColor(review: TimelineReview | null) {
  if (!review?.category) {
    return null;
  }

  return review.colorHex ?? reviewCategoryMeta[review.category]?.color ?? null;
}

function getReviewBadgeSrc(review: TimelineReview | null) {
  if (!review?.category) {
    return null;
  }

  return reviewCategoryMeta[review.category]?.badge ?? null;
}

const REVIEW_DOT_CATEGORIES = new Set<ReviewCategory>([
  'brilliant',
  'great',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]);

function formatRecentGamePlayers(game: ChessComRecentGameSummary) {
  const player = game.playerUsername ?? 'You';
  const opponent = game.opponentUsername ?? 'opponent';
  return game.playerColor === 'black' ? `${opponent} vs ${player}` : `${player} vs ${opponent}`;
}

function recentGameAccuracyColor(game: ChessComRecentGameSummary, side: 'white' | 'black') {
  if (
    game.accuracies[side] == null ||
    game.playerColor === 'unknown' ||
    (game.outcome !== 'win' && game.outcome !== 'loss')
  ) {
    return 'text-[rgba(241,245,234,0.42)]';
  }
  const sideWon = (game.playerColor === side) === (game.outcome === 'win');
  return sideWon ? 'text-[#8AE3C1]' : 'text-[#FF8D91]';
}

function formatRecentGameAge(game: ChessComRecentGameSummary) {
  const playedAt = getRecentGameTime(game);

  if (!playedAt) {
    return 'recent';
  }

  const elapsedMs = Date.now() - playedAt.getTime();
  const elapsedMinutes = Math.max(0, Math.floor(elapsedMs / 60_000));

  if (elapsedMinutes < 1) {
    return 'now';
  }

  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} min`;
  }

  const elapsedHours = Math.floor(elapsedMinutes / 60);

  if (elapsedHours < 24) {
    return `${elapsedHours} h`;
  }

  const elapsedDays = Math.floor(elapsedHours / 24);

  if (elapsedDays < 30) {
    return `${elapsedDays} d`;
  }

  const elapsedMonths = Math.floor(elapsedDays / 30);

  if (elapsedMonths < 12) {
    return `${elapsedMonths} mo`;
  }

  return `${Math.floor(elapsedMonths / 12)} y`;
}

function getRecentGameTime(game: ChessComRecentGameSummary) {
  if (typeof game.endTime === 'number') {
    return new Date(game.endTime * 1000);
  }

  if (game.utcDate) {
    const normalizedDate = game.utcDate.replaceAll('.', '-');
    const normalizedTime = game.utcTime ?? '00:00:00';
    const date = new Date(`${normalizedDate}T${normalizedTime}Z`);

    if (!Number.isNaN(date.getTime())) {
      return date;
    }
  }

  return null;
}

function capitalizeRecentGameTimeClass(value: ChessComRecentGameTimeClass) {
  if (value === 'all') {
    return 'Games';
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
}

const MASTERY_GRADE_ORDER: MasteryGrade[] = ['F', 'E', 'D', 'C', 'B', 'A', 'S'];

function buildMasteryGradeDistribution(lines: ReturnType<typeof import('@/lib/deck-progress').summarizeLineMastery>) {
  const counts = new Map<MasteryGrade, number>();

  for (const grade of MASTERY_GRADE_ORDER) {
    counts.set(grade, 0);
  }

  for (const line of lines) {
    counts.set(line.grade, (counts.get(line.grade) ?? 0) + 1);
  }

  const total = lines.length;

  if (total === 0) {
    return [];
  }

  return MASTERY_GRADE_ORDER.flatMap((grade) => {
    const count = counts.get(grade) ?? 0;

    if (count === 0) {
      return [];
    }

    return [
      {
        grade,
        count,
        percent: Math.round((count / total) * 100),
      },
    ];
  });
}

function getMasteryGradeClass(grade: MasteryGrade) {
  return masteryGradeClassByGrade[grade];
}

function getOpeningDisplayName(card: DeckCard) {
  return getDeckCardOpeningGroup(card).name;
}

function formatNextReview(progress: DeckProgressEntry | null) {
  if (!progress || progress.seenCount === 0 || !progress.dueAt) {
    return 'not scheduled';
  }

  const due = Date.parse(progress.dueAt);
  const deltaMs = due - Date.now();

  if (!Number.isFinite(due) || deltaMs <= 0) {
    return 'due now';
  }

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (deltaMs < hour) {
    return `in ${Math.max(1, Math.round(deltaMs / minute))} min`;
  }

  if (deltaMs < day) {
    return `in ${Math.max(1, Math.round(deltaMs / hour))} h`;
  }

  return `in ${Math.max(1, Math.round(deltaMs / day))} d`;
}

function DeckLibraryItem({
  deck,
  deckActionLoading,
  deckBusy,
  isSelected,
  onDeleteDeck,
  onRenameDeck,
  onTrainDeck,
}: {
  deck: TrainingDeckSummary;
  deckActionLoading: boolean;
  deckBusy: boolean;
  isSelected: boolean;
  onDeleteDeck: (deckId: string) => void;
  onRenameDeck: (deckId: string, name: string) => void;
  onTrainDeck: (deckId: string) => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const selectDisabled = deckBusy || deckActionLoading || deck.cardCount === 0;

  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }

    const closeMenu = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) {
        return;
      }

      setMenuOpen(false);
    };

    window.addEventListener('pointerdown', closeMenu);

    return () => {
      window.removeEventListener('pointerdown', closeMenu);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!renaming) {
      return undefined;
    }

    renameInputRef.current?.focus();
    renameInputRef.current?.select();

    return undefined;
  }, [renaming]);

  function startRename() {
    setMenuOpen(false);
    setRenameDraft(deck.name);
    setRenaming(true);
  }

  function cancelRename() {
    setRenaming(false);
    setRenameDraft(deck.name);
  }

  function submitRename() {
    const trimmedName = renameDraft.trim();

    if (!trimmedName) {
      cancelRename();
      return;
    }

    if (trimmedName !== deck.name) {
      onRenameDeck(deck.id, trimmedName);
    }

    setRenaming(false);
  }

  function handleDeleteDeck() {
    setMenuOpen(false);
    onDeleteDeck(deck.id);
  }

  return (
    <div className="relative min-w-0">
      <button
        aria-current={isSelected ? 'true' : undefined}
        className={`flex w-full min-w-0 flex-col gap-[4px] rounded-none border-b border-[rgba(226,238,220,0.04)] py-2.5 pl-2 pr-11 text-left transition-[background-color,color] duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${isSelected ? 'bg-[rgba(168,216,160,0.08)] text-(--text)' : 'bg-[rgba(168,216,160,0.025)] text-(--text-muted) hover:bg-[rgba(168,216,160,0.045)] hover:text-[rgba(241,245,234,0.88)]'}`}
        disabled={selectDisabled}
        onClick={() => onTrainDeck(deck.id)}
        type="button"
      >
        <span className="flex min-w-0 items-center justify-between gap-2.5 w-full">
          {renaming ? (
            <input
              className="w-full min-w-0 box-border min-h-[34px] border-0 rounded-[6px] bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] text-[13px] text-(--text) px-[10px] py-0 font-normal outline-none transition-[background-color] duration-150 "
              onBlur={submitRename}
              onChange={(event) => setRenameDraft(event.target.value)}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submitRename();
                }

                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelRename();
                }
              }}
              onPointerDown={(event) => event.stopPropagation()}
              ref={renameInputRef}
              value={renameDraft}
            />
          ) : (
            <strong className="text-[14px] font-normal text-[rgba(241,245,234,0.88)] truncate">{deck.name}</strong>
          )}
          <span className="text-[12px] text-[rgba(241,245,234,0.42)] flex-shrink-0">{deck.cardCount} cards</span>
        </span>
        <span className="flex min-w-0 items-center gap-3 text-[12px] text-[rgba(241,245,234,0.42)]">
          <span>{deck.newCount} new</span>
          <span>{deck.learningCount} learning</span>
          <span>{deck.dueCount} due</span>
        </span>
      </button>

      {deck.canManage ? (
        <div className="absolute top-2 right-2 z-2" ref={menuRef}>
          <button
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label={`Deck options for ${deck.name}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border-0 bg-[rgba(168,216,160,0.025)] text-[rgba(241,245,234,0.42)] transition-[background-color,color] duration-150 hover:bg-[rgba(241,245,234,0.06)] hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-45"
            disabled={deckBusy || deckActionLoading}
            onClick={(event) => {
              event.stopPropagation();
              setMenuOpen((open) => !open);
            }}
            type="button"
          >
            <DeckMoreIcon />
          </button>

          {menuOpen ? (
            <div
              className="absolute top-[calc(100%+4px)] right-0 z-5 flex min-w-[148px] flex-col gap-1 rounded-[10px] border border-[rgba(214,226,244,0.18)] bg-[rgba(8,12,19,0.96)] p-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.34)]"
              role="menu"
            >
              <button
                className="min-h-[34px] rounded-lg border border-transparent bg-[rgba(168,216,160,0.025)] px-2.5 text-left text-xs text-(--text) transition-[border-color,background-color,color] duration-150 hover:border-[rgba(214,226,244,0.16)] hover:bg-[rgba(4,8,15,0.72)]"
                onClick={startRename}
                role="menuitem"
                type="button"
              >
                Rename
              </button>
              <button
                className="min-h-[34px] rounded-lg border border-transparent bg-[rgba(168,216,160,0.025)] px-2.5 text-left text-xs text-[#ffc8c6] transition-[border-color,background-color,color] duration-150 hover:border-[rgba(255,120,120,0.28)] hover:bg-[rgba(120,28,28,0.22)] hover:text-[#ffe0df]"
                onClick={handleDeleteDeck}
                role="menuitem"
                type="button"
              >
                Delete
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DeckMoreIcon() {
  return (
    <svg className="w-[16px] h-[16px] block" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" fill="currentColor" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <circle cx="19" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

export function LearnPanel({
  deckActionError,
  deckActionLoading,
  deckBusy,
  deckLibraryLoading,
  deckLoadError,
  deckSummaries,
  focusCreateDeck,
  newDeckTitle,
  onCreateDeck,
  onCreateDeckFocusHandled,
  onGenerateRecentDeck,
  onNewDeckTitleChange,
  onTrainDeck,
  onTrainAll,
  onRenameDeck,
  onDeleteDeck,
  selectedDeckId,
}: {
  deckActionError: string;
  deckActionLoading: boolean;
  deckBusy: boolean;
  deckLibraryLoading: boolean;
  deckLoadError: string;
  deckSummaries: TrainingDeckSummary[];
  focusCreateDeck: boolean;
  newDeckTitle: string;
  onCreateDeck: () => void;
  onCreateDeckFocusHandled: () => void;
  onGenerateRecentDeck: () => void;
  onNewDeckTitleChange: (value: string) => void;
  onTrainDeck: (deckId: string) => void;
  onTrainAll: () => void;
  onRenameDeck: (deckId: string, name: string) => void;
  onDeleteDeck: (deckId: string) => void;
  selectedDeckId: string | null;
}) {
  const createDeckInputRef = useRef<HTMLInputElement | null>(null);
  const createDeckSectionRef = useRef<HTMLElement | null>(null);
  const totalCardCount = deckSummaries.reduce((total, deck) => total + deck.cardCount, 0);
  const canTrainAll = totalCardCount > 0 && !deckBusy && !deckActionLoading;

  useEffect(() => {
    if (!focusCreateDeck) {
      return undefined;
    }

    createDeckSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    createDeckInputRef.current?.focus();
    createDeckInputRef.current?.select();
    const timer = window.setTimeout(() => onCreateDeckFocusHandled(), 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [focusCreateDeck, onCreateDeckFocusHandled]);

  return (
    <>
      <section className="flex flex-col gap-3 flex-shrink-0">
        <div className="min-w-0 flex items-center justify-between gap-[14px]">
          <h2 className="m-0 min-w-0 text-(--text) font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] leading-[1.15]">
            Decks
          </h2>
          <span className="text-[14px] leading-[1.45] text-(--text-muted)">
            {deckLibraryLoading ? 'loading' : `${deckSummaries.length} decks`}
          </span>
        </div>
        {deckSummaries.length === 0 ? (
          <p className="text-[14px] leading-[1.45] text-(--text-muted) m-0">
            {deckLibraryLoading
              ? 'Loading decks.'
              : deckLoadError
                ? 'Learning setup is empty. Create a deck or reseed Supabase.'
                : 'Create a deck, then add cards from Review.'}
          </p>
        ) : (
          <div className="min-h-0 flex flex-col gap-[8px]">
            {deckSummaries.map((deck) => (
              <DeckLibraryItem
                deck={deck}
                deckActionLoading={deckActionLoading}
                deckBusy={deckBusy}
                isSelected={deck.id === selectedDeckId}
                key={deck.id}
                onDeleteDeck={onDeleteDeck}
                onRenameDeck={onRenameDeck}
                onTrainDeck={onTrainDeck}
              />
            ))}
          </div>
        )}
        {deckLoadError ? <p className="text-[14px] leading-[1.45] m-0 text-[#E17878]">{deckLoadError}</p> : null}
      </section>
      <section
        className="flex flex-col gap-3 flex-shrink-0 pt-3 border-t border-[rgba(226,238,220,0.06)]"
        ref={createDeckSectionRef}
      >
        <div className="min-w-0 flex items-center justify-between gap-[14px]">
          <h2 className="m-0 min-w-0 text-(--text) font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] leading-[1.15]">
            Create deck
          </h2>
          <span className="text-[14px] leading-[1.45] text-(--text-muted)">manual</span>
        </div>
        <div className="flex gap-2 items-stretch w-full">
          <input
            className="flex-1 min-w-0 box-border min-h-[40px] border-0 rounded-[6px] bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] text-[13px] text-(--text) px-3 py-0 font-normal outline-none transition-[background-color] duration-150 "
            onChange={(event) => onNewDeckTitleChange(event.target.value)}
            placeholder="Deck title"
            ref={createDeckInputRef}
            value={newDeckTitle}
          />
          <button
            className={`${newDeckTitle.trim() && !deckActionLoading ? 'box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-(--accent) px-4 text-[13px] font-medium text-[rgba(5,12,9,0.94)] transition-[background-color,color] duration-150 hover:bg-[#7FBF75] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-strong) disabled:cursor-not-allowed disabled:opacity-50' : 'box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(2,8,5,0.42)] border border-[rgba(226,238,220,0.10)] focus:border-[rgba(168,216,160,0.48)] focus:ring-[3px] focus:ring-[rgba(168,216,160,0.08)] px-4 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(241,245,234,0.06)] hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-50'}`}
            disabled={deckActionLoading || !newDeckTitle.trim()}
            onClick={onCreateDeck}
            type="button"
          >
            Create
          </button>
        </div>
      </section>
      {deckSummaries.length > 0 ? (
        <button
          className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border-0 bg-[rgba(168,216,160,0.025)] px-3 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(168,216,160,0.045)] hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-50 w-full mt-2"
          disabled={!canTrainAll}
          onClick={onTrainAll}
          type="button"
        >
          Cram all decks
        </button>
      ) : null}
      <button
        className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border-0 bg-[rgba(168,216,160,0.025)] px-3 text-[13px] font-normal text-(--text-soft) transition-[background-color,color] duration-150 hover:bg-[rgba(168,216,160,0.045)] hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-50 w-full mt-2"
        onClick={onGenerateRecentDeck}
        disabled={deckActionLoading}
        type="button"
      >
        {deckActionLoading ? 'Generating...' : 'Auto-deck last 50 games'}
      </button>
      {deckActionError ? <p className="text-[14px] leading-[1.45] m-0 text-[#E17878]">{deckActionError}</p> : null}
    </>
  );
}

export function DeckPanel({
  activeCard,
  activeCardProgress,
  deckCounterSan,
  deckLoadError,
  deckLoading,
  deckFeedback,
  deckPlaybackBusy,
  deckStats,
  canDeleteCard,
  deleteCardLabel,
  deckActionLoading,
  nextCard,
  onNext,
  onDeleteCard,
  trainAllSession,
  trainSessionCardCurrent,
  trainSessionCardTotal,
  deckLineMastery,
}: {
  activeCard: DeckCard | null;
  activeCardProgress: DeckProgressEntry | null;
  deckLineMastery: ReturnType<typeof import('@/lib/deck-progress').summarizeLineMastery>;
  deckCounterSan: string | null;
  deckLoadError: string;
  deckLoading: boolean;
  deckFeedback: DeckFeedback | null;
  deckPlaybackBusy: boolean;
  deckStats: DeckProgressSummary;
  canDeleteCard: boolean;
  deleteCardLabel: string;
  deckActionLoading: boolean;
  nextCard: DeckCard | null;
  onNext: () => void;
  onDeleteCard: () => void;
  trainAllSession: boolean;
  trainSessionCardCurrent: number;
  trainSessionCardTotal: number;
}) {
  const card = activeCard ?? nextCard;
  const sessionProgressPercent =
    trainSessionCardTotal > 0 ? Math.round((trainSessionCardCurrent / trainSessionCardTotal) * 100) : 0;
  const cardGrade = activeCardProgress ? getMasteryGrade(activeCardProgress) : 'F';
  const cardScore = activeCardProgress ? getEffectiveMasteryScore(activeCardProgress) : 0;
  const activeOpeningGroup = card ? getDeckCardOpeningGroup(card) : null;
  const activeLineMastery = activeOpeningGroup
    ? deckLineMastery.find((line) => line.id === activeOpeningGroup.id)
    : null;
  const gradeDistribution = useMemo(() => buildMasteryGradeDistribution(deckLineMastery), [deckLineMastery]);

  return (
    <>
      <section className="flex flex-col gap-3 flex-shrink-0">
        {card ? (
          <>
            <div className="flex items-center justify-between gap-[10px] min-w-0">
              <div className="flex min-w-0 flex-col gap-[4px]">
                <strong className="text-(--text) text-[16px] leading-[1.2] tracking-0 wrap-anywhere text-[15px] leading-[1.15]">
                  {getOpeningDisplayName(card)}
                </strong>
                <span className="text-(--text-muted) text-[11px] leading-[1.1] leading-[1.3]">Active card</span>
              </div>
              <span
                className={`inline-flex items-center justify-center min-w-[24px] h-[24px] rounded-[4px] text-[12px] font-medium tracking-0 ${getMasteryGradeClass(cardGrade)}`}
                title="Active card grade"
              >
                {cardGrade}
              </span>
            </div>
            <div
              className="w-full h-[6px] rounded-[999px] bg-[rgba(214,226,244,0.08)] overflow-hidden h-[5px]"
              aria-hidden="true"
            >
              <div
                className="h-full w-full origin-left rounded-[inherit] bg-[rgba(138,227,193,0.72)] transition-transform duration-200 ease-out will-change-transform"
                style={{ transform: `scaleX(${cardScore / 100})` }}
              />
            </div>
            <div className="flex items-center justify-between gap-[10px] text-(--text-soft) text-[12px] text-[11px] leading-[1.3]">
              <span>Card {formatMasteryScoreLabel(cardScore)}</span>
              <span>
                {trainAllSession
                  ? `${trainSessionCardCurrent}/${trainSessionCardTotal}`
                  : `${deckStats.due + deckStats.new} cards`}
              </span>
            </div>
            {trainAllSession ? (
              <div
                className="w-full h-[6px] rounded-[999px] bg-[rgba(214,226,244,0.08)] overflow-hidden h-[5px]"
                role="status"
                aria-label="Cram progress"
              >
                <div
                  className="h-full w-full origin-left rounded-[inherit] bg-[rgba(138,227,193,0.72)] transition-transform duration-200 ease-out will-change-transform"
                  style={{ transform: `scaleX(${sessionProgressPercent / 100})` }}
                />
              </div>
            ) : null}
            {deckFeedback ? (
              <div
                className={`${'flex flex-col gap-[5px] rounded-[8px] px-[10px] py-[9px] text-[12px] text-(--text) text-(--text-muted) px-[10px] py-[8px] text-[11px] leading-[1.35] block overflow-visible transition-[border-color,background-color,color] duration-200 ease-out'} ${deckFeedback.pending ? 'border border-solid border-[rgba(226,238,220,0.08)] bg-[rgba(241,245,234,0.035)]' : deckFeedback.correct ? 'border border-solid border-[rgba(138,227,193,0.38)] bg-[rgba(56,148,115,0.14)]' : 'border border-solid border-[rgba(225,120,120,0.18)] bg-[rgba(225,120,120,0.07)]'}`}
              >
                <strong>{deckFeedback.pending ? 'Checking eval' : deckFeedback.correct ? 'Best move' : 'Miss'}</strong>
                <span>
                  played {deckFeedback.playedSan} · best {deckFeedback.expectedSan}
                  {deckFeedback.evalLossCp != null ? ` · loss ${formatCpSwing(deckFeedback.evalLossCp)}` : ''}
                  {deckFeedback.maxEvalLossCp != null ? ` / ${formatCpSwing(deckFeedback.maxEvalLossCp)}` : ''}
                  {deckFeedback.scoreSwingCp != null ? ` · swing ${formatCpSwing(deckFeedback.scoreSwingCp)}` : ''}
                </span>
                {!deckFeedback.pending ? (
                  <span>
                    {trainAllSession
                      ? 'Cram only · grade unchanged'
                      : `${activeCardProgress ? `${getMasteryGrade(activeCardProgress)} · ${formatMasteryScoreLabel(getEffectiveMasteryScore(activeCardProgress))}` : ''} · ${formatNextReview(activeCardProgress)}`}
                  </span>
                ) : null}
                {!deckFeedback.pending && !deckFeedback.correct && deckCounterSan ? (
                  <span>counter {deckCounterSan}</span>
                ) : null}
              </div>
            ) : null}
            <div className="flex gap-2 min-w-0 mt-1">
              <button
                className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(225,120,120,0.07)]  px-3 text-[13px] font-normal text-[#E17878] transition-[background-color,color] duration-150 hover:bg-[rgba(225,120,120,0.12)] disabled:cursor-not-allowed disabled:opacity-50 w-full"
                disabled={!card || !canDeleteCard || deckActionLoading}
                onClick={onDeleteCard}
                type="button"
              >
                {deleteCardLabel}
              </button>
              <button
                className="box-border flex min-h-[40px] items-center justify-center rounded-[6px] border border-transparent bg-[rgba(152,184,255,0.1)] px-3 text-[13px] font-medium text-[#A8D8A0] transition-[background-color,color] duration-150 hover:bg-[rgba(152,184,255,0.18)] disabled:cursor-not-allowed disabled:opacity-50 w-full"
                disabled={deckPlaybackBusy}
                onClick={onNext}
                type="button"
              >
                Next
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-[14px] leading-[1.45] text-(--text-muted) m-0">
              {deckLoading
                ? 'Loading learning cards from Supabase.'
                : trainAllSession
                  ? 'No cram cards loaded.'
                  : 'Nothing to study right now in this deck.'}
            </p>
            {deckLoadError ? <p className="text-[14px] leading-[1.45] m-0 text-[#E17878]">{deckLoadError}</p> : null}
          </>
        )}
      </section>
      {!trainAllSession && activeLineMastery ? (
        <section className="flex flex-col gap-2.5 flex-shrink-0 pt-3 border-t border-[rgba(226,238,220,0.06)]">
          <div className="flex items-center justify-between gap-[10px] min-w-0">
            <div className="flex min-w-0 flex-col gap-[4px]">
              <strong className="text-[13px] font-normal text-[rgba(241,245,234,0.88)] leading-[1.2]">
                Opening mastery
              </strong>
              <span className="text-[11px] text-[rgba(241,245,234,0.42)] leading-tight wrap-anywhere">
                {activeLineMastery.cardCount} cards in {getOpeningDisplayName(card!)}
              </span>
            </div>
            <span
              className={`inline-flex items-center justify-center min-w-[24px] h-[24px] rounded-[4px] text-[12px] font-medium tracking-0 ${getMasteryGradeClass(activeLineMastery.grade)}`}
              title="Line metric grade"
            >
              {activeLineMastery.grade}
            </span>
          </div>
          <div
            className="w-full h-[5px] rounded-[999px] bg-[rgba(214,226,244,0.08)] overflow-hidden"
            aria-hidden="true"
          >
            <div
              className="h-full w-full origin-left rounded-[inherit] bg-[rgba(138,227,193,0.72)] transition-transform duration-200 ease-out will-change-transform"
              style={{ transform: `scaleX(${activeLineMastery.masteryScore / 100})` }}
            />
          </div>
          <div className="flex items-center justify-between gap-[10px] text-[11px] text-[rgba(241,245,234,0.42)] leading-[1.3]">
            <span>Opening {formatMasteryScoreLabel(activeLineMastery.masteryScore)}</span>
            <span>{activeLineMastery.newCount + activeLineMastery.dueCount} due/new</span>
          </div>
        </section>
      ) : null}
      {!trainAllSession && gradeDistribution.length > 0 ? (
        <section className="flex flex-col gap-2.5 flex-shrink-0 pt-3 border-t border-[rgba(226,238,220,0.06)]">
          <div className="flex items-center justify-between gap-[10px] text-[11px] text-[rgba(241,245,234,0.42)]">
            <span>Opening spread</span>
            <span>{deckLineMastery.length} openings</span>
          </div>
          <div
            aria-label={`Line metric spread: ${gradeDistribution.map((segment) => `${segment.grade} ${segment.percent}%`).join(', ')}`}
            className="flex w-full min-h-[8px] gap-[2px] rounded-[999px] p-[2px] bg-transparent"
            role="img"
          >
            {gradeDistribution.map((segment) => (
              <div
                className={`min-w-[4px] rounded-[999px] transition-all duration-220 ease-[ease] ${masteryDistributionClassByGrade[segment.grade]}`}
                key={segment.grade}
                style={{ flex: `${segment.count} ${segment.count} 0` }}
                title={`${segment.grade} · ${segment.count} line${segment.count === 1 ? '' : 's'} · ${segment.percent}%`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            {gradeDistribution.map((segment) => (
              <span
                className="inline-flex items-center gap-[4px] text-[11px] text-[rgba(241,245,234,0.42)]"
                key={segment.grade}
              >
                <span
                  className={`w-[6px] h-[6px] rounded-[50%] flex-[0_0_auto] ${masteryDistributionClassByGrade[segment.grade]}`}
                />
                <span>{segment.grade}</span>
                <span>{segment.percent}%</span>
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

export function PgnImportDialog({
  fileName,
  handlePgnPaste,
  handleUpload,
  onClose,
  pgnDraft,
  setPgnDraft,
}: {
  fileName: string;
  handlePgnPaste: () => void;
  handleUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onClose: () => void;
  pgnDraft: string;
  setPgnDraft: (value: string) => void;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop closes on click outside dialog
    <div
      className="fixed inset-0 z-20 flex items-center justify-center p-[18px] bg-[rgba(1,5,12,0.62)] backdrop-blur-[10px]"
      onMouseDown={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          onClose();
        }
      }}
    >
      <section
        className="w-[min(680px,calc(100vw-36px))] max-h-min(720px,calc(100svh min-h-0 grid grid-rows-[auto_auto_minmax(220px,1fr)_auto] gap-[14px] overflow-hidden border border-solid border-(--border) rounded-[16px] bg-[rgba(12,18,29,0.9)] shadow-(--glass-shadow) p-[18px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pgn-import-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="min-w-0 flex items-center justify-between gap-[14px]">
          <div>
            <h2
              className="m-0 min-w-0 text-(--text) font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] leading-[1.15]"
              id="pgn-import-title"
            >
              Import PGN
            </h2>
            <p className="text-[14px] leading-[1.45] text-(--text-muted) m-0 text-(--text) font-normal">
              Use this only when you want full-game review.
            </p>
          </div>
          <button
            className="inline-flex h-9 w-9 flex-none items-center justify-center rounded-[10px] border border-(--border) bg-[rgba(9,14,23,0.38)] p-0 font-normal text-(--text) shadow-[inset_0_1px_0_rgba(0,0,0,0.24)] transition-[border-color,background-color,color] duration-150 hover:border-[rgba(214,226,244,0.28)] hover:bg-[rgba(4,8,15,0.58)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-strong) disabled:cursor-not-allowed disabled:border-[rgba(214,226,244,0.1)] disabled:bg-[rgba(9,14,23,0.26)] disabled:text-(--text-disabled) disabled:shadow-none"
            onClick={onClose}
            title="Close import"
            type="button"
          >
            X
          </button>
        </div>
        <div className="grid gap-[8px] grid-cols-2 grid-cols-1fr">
          <label
            className={`box-border flex min-h-[42px] items-center justify-center rounded-[10px] border border-[rgba(198,215,255,0.38)] bg-[rgba(39,51,75,0.72)] px-3.5 text-xs font-normal text-[#f8fbff] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[border-color,background-color,color,transform,box-shadow] duration-150 hover:border-[rgba(198,215,255,0.58)] hover:bg-[rgba(46,58,82,0.58)] hover:text-(--text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-strong) disabled:cursor-not-allowed disabled:border-[rgba(214,226,244,0.1)] disabled:bg-[rgba(9,14,23,0.26)] disabled:text-(--text-disabled) disabled:shadow-none`}
            htmlFor="pgn-upload"
          >
            Load file
          </label>
          <button
            className={`box-border flex min-h-[42px] items-center justify-center rounded-[10px] border border-(--border) bg-[rgba(9,14,23,0.38)] px-3.5 text-xs font-normal text-(--text) shadow-[inset_0_1px_0_rgba(0,0,0,0.24)] transition-[border-color,background-color,color,transform,box-shadow] duration-150 hover:border-[rgba(214,226,244,0.28)] hover:bg-[rgba(4,8,15,0.58)] hover:text-(--text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-strong) disabled:cursor-not-allowed disabled:border-[rgba(214,226,244,0.1)] disabled:bg-[rgba(9,14,23,0.26)] disabled:text-(--text-disabled) disabled:shadow-none w-full`}
            onClick={() => void handlePgnPaste()}
            disabled={!pgnDraft.trim()}
            type="button"
          >
            Paste PGN
          </button>
        </div>
        <input className="hidden" id="pgn-upload" type="file" accept=".pgn" onChange={handleUpload} />
        <textarea
          className="box-border h-full min-h-0 w-full resize-none overflow-auto rounded-[10px] border border-(--border) bg-[rgba(7,12,20,0.72)] p-3 font-mono text-xs leading-[1.55] text-(--text) outline-none focus:border-(--accent) focus:shadow-[0_0_0_3px_rgba(152,184,255,0.16)] placeholder:text-(--text-disabled) [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          value={pgnDraft}
          onChange={(event) => setPgnDraft(event.target.value)}
          placeholder={'[Event "Live Chess"]\n[White "LosValettos"]\n[Black "rafaelpiresrj"]\n\n1. e4 e5 2. Nf3 Nc6'}
          spellCheck={false}
        />
        <p className="text-[14px] leading-[1.45] text-(--text-muted) m-0 text-(--text) font-normal">
          {fileName || 'No PGN loaded'}
        </p>
      </section>
    </div>
  );
}

function EngineLinesSection({
  currentFen,
  lines,
  positionAnalysis,
  positionLoading,
}: {
  currentFen: string;
  lines: AnalysisLine[];
  positionAnalysis: AnalysisResult | null;
  positionLoading: boolean;
}) {
  return (
    <section
      className={`relative min-h-0 rounded-xl border border-(--border-soft) bg-(--surface) p-[15px] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-lg backdrop-saturate-[1.16]`}
    >
      <div className="min-w-0 flex items-center justify-between gap-[14px]">
        <h2 className="m-0 min-w-0 text-(--text) font-normal tracking-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] leading-[1.15]">
          Engine
        </h2>
        <span className="text-[14px] leading-[1.45] text-(--text-muted)">
          {positionLoading ? 'updating' : `depth ${positionAnalysis?.depth ?? '--'}`}
        </span>
      </div>
      <div className="flex min-h-0 flex-col gap-2.5 overflow-y-auto overflow-x-hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {lines.map((line) => (
          <div
            className="border border-solid border-[rgba(214,226,244,0.16)] rounded-[8px] bg-[rgba(7,12,20,0.44)] p-[10px]"
            key={line.multipv}
          >
            <div className="min-w-0 flex items-center justify-between gap-[14px] grid grid-cols-[auto_minmax(0,1fr)_auto] text-(--text-muted) text-[13px] gap-[10px] text-(--text) text-[16px] overflow-hidden text-ellipsis whitespace-nowrap">
              <span className="text-(--accent-strong) font-normal">#{line.multipv}</span>
              <strong>{line.bestMove ? formatBestMove(currentFen, line.bestMove) : '--'}</strong>
              <span>{formatLineScore(line)}</span>
            </div>
            <p className="mx-0 mt-[8px] mb-0 text-(--text-muted) text-[12px] leading-[1.45] whitespace-nowrap overflow-hidden text-ellipsis">
              {formatPvLine(currentFen, line.pv)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function getDisplayEngineLines(positionAnalysis: AnalysisResult | null) {
  if (!positionAnalysis || positionAnalysis.depth <= 0) {
    return [];
  }

  return (positionAnalysis.lines ?? []).filter((line) => Boolean(line.bestMove) || line.pv.length > 0).slice(0, 3);
}

function formatCpSwing(value: number) {
  return `${(value / 100).toFixed(2)} pawns`;
}

function formatLineScore(line: AnalysisLine) {
  const score = line.whitePerspective;

  if (!score) {
    return '--';
  }

  if (score.type === 'mate') {
    return score.value > 0 ? `#${score.value}` : `-#${Math.abs(score.value)}`;
  }

  const pawns = score.value / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

function formatPvLine(fen: string, pv: string[]) {
  if (pv.length === 0) {
    return 'No principal variation yet.';
  }

  const line = formatPrincipalVariation(fen, pv);

  if (line === 'No principal variation yet.') {
    return line;
  }

  return formatMoveFigurine(line).replaceAll(' ', '  →  ');
}

function formatMoveFigurine(san: string) {
  const pieces: Record<string, string> = {
    K: '♔',
    Q: '♕',
    R: '♖',
    B: '♗',
    N: '♘',
  };

  return san.replace(/^[KQRBN]/, (piece) => pieces[piece] ?? piece);
}

function renderMoveFigurine(san: string): ReactNode {
  const pieces: Record<string, string> = {
    K: '♔',
    Q: '♕',
    R: '♖',
    B: '♗',
    N: '♘',
  };

  const pieceCode = san[0] ?? '';
  const icon = pieces[pieceCode];

  if (!icon) {
    return <>{san}</>;
  }

  return (
    <>
      <span className="text-[1.95em] leading-none text-center">{icon}</span>
      <span className="w-[0.72em]" aria-hidden="true" />
      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{san.slice(1)}</span>
    </>
  );
}
