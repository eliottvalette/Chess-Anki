import type { CSSProperties } from 'react';
import type { AnalysisResult } from './analysis-types';
import {
  classifyTimelineMoves,
  type GameMetadata,
  type ReviewCategory,
  reviewCategoryMeta,
  type StoredMove,
  type TimelineReview,
  toStoredMove,
} from './chess-analysis-client';
import { lruMapGet, lruMapSet } from './lru-map.ts';

const LAST_MOVE_STYLE: CSSProperties = {
  backgroundColor: 'rgba(255, 255, 0, 0.4)',
};

export { toStoredMove };

import type { LinesFeedback as DeckFeedback } from '@/lib/lines-feedback';
import { REVIEW_ANALYSIS_PROFILE } from './analysis-profile';
import type { ChessComRecentGameSummary } from './chesscom';
import { resolveOpeningBookFlagsLocal } from './opening-book';
import type { OpeningTreeDetail, OpeningTreeSummary } from './opening-tree';

export const RECENT_GAMES_PAGE_SIZE = 50;
export const GAME_ANALYSIS_CACHE_VERSION = 'v1';
export const TIMELINE_ANALYSIS_PROFILE_KEY = `game-review-v${REVIEW_ANALYSIS_PROFILE.version}-d${REVIEW_ANALYSIS_PROFILE.depth}-pv${REVIEW_ANALYSIS_PROFILE.multipv}`;

export type WorkspaceSnapshot = {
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
  deckFeedback: DeckFeedback | null;
  positionAnalysis: AnalysisResult | null;
  preMoveAnalyses: AnalysisResult[];
  timelineAnalyses: AnalysisResult[];
  serverError: string;
  timelineError: string;
};

export function createEmptyWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    initialFen: null,
    moveHistory: [],
    historyIndex: 0,
    variationBaseIndex: null,
    variationMoves: [],
    variationIndex: 0,
    metadata: null,
    whiteAvatarUrl: null,
    blackAvatarUrl: null,
    fileName: '',
    orientation: 'white',
    showArrow: true,
    reviewIndex: 0,
    deckFeedback: null,
    positionAnalysis: null,
    preMoveAnalyses: [],
    timelineAnalyses: [],
    serverError: '',
    timelineError: '',
  };
}

export function normalizeWorkspaceSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    ...snapshot,
    moveHistory: [...snapshot.moveHistory],
    variationMoves: [...snapshot.variationMoves],
    variationIndex: snapshot.variationIndex ?? snapshot.variationMoves.length,
    preMoveAnalyses: [...snapshot.preMoveAnalyses],
    timelineAnalyses: [...snapshot.timelineAnalyses],
  };
}

export function buildTimelineReviews(
  moves: StoredMove[],
  preMoveAnalyses: AnalysisResult[],
  timelineAnalyses: AnalysisResult[],
  requestInitialFen: string | null,
  requestMetadata: GameMetadata | null,
): TimelineReview[] {
  const reviewedMoveCount = Math.min(moves.length, preMoveAnalyses.length, timelineAnalyses.length);

  if (reviewedMoveCount === 0) {
    return [];
  }

  const reviewedMoves = moves.slice(0, reviewedMoveCount);
  const openingBookFlags = resolveOpeningBookFlagsLocal(reviewedMoves, requestInitialFen);

  return classifyTimelineMoves(
    reviewedMoves,
    preMoveAnalyses.slice(0, reviewedMoveCount),
    timelineAnalyses.slice(0, reviewedMoveCount),
    requestInitialFen,
    requestMetadata,
    openingBookFlags,
  );
}

export function getPositionAnalysisProfileKey() {
  return `review-d${REVIEW_ANALYSIS_PROFILE.depth}-pv${REVIEW_ANALYSIS_PROFILE.multipv}`;
}

export function getPositionCacheKey(initialFen: string | null, moves: string[]) {
  return `analysis:v${GAME_ANALYSIS_CACHE_VERSION}:${getPositionAnalysisProfileKey()}:${initialFen ?? 'startpos'}|${moves.join(' ')}`;
}

export function getTimelinePositionCacheKey(initialFen: string | null, moves: string[]) {
  return `timeline:${TIMELINE_ANALYSIS_PROFILE_KEY}:${initialFen ?? 'startpos'}|${moves.join(' ')}`;
}

export function dedupeBoardArrows(arrows: Array<{ startSquare: string; endSquare: string; color: string }>) {
  const unique = new Map<string, { startSquare: string; endSquare: string; color: string }>();

  for (const arrow of arrows) {
    unique.set(`${arrow.startSquare}-${arrow.endSquare}`, arrow);
  }

  return [...unique.values()];
}

export function isOpponentTurnFromFen(fen: string, side: 'white' | 'black') {
  const turn = fen.trim().split(/\s+/)[1];
  const playerTurn = turn === 'b' ? 'black' : 'white';
  return playerTurn !== side;
}

export function readCookie(name: string) {
  if (typeof document === 'undefined') {
    return '';
  }

  const prefix = `${name}=`;
  const entry = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  return entry ? decodeURIComponent(entry.slice(prefix.length)) : '';
}

export function writeCookie(name: string, value: string) {
  if (typeof document === 'undefined') {
    return;
  }

  // biome-ignore lint/suspicious/noDocumentCookie: lightweight client preference storage
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

export function deleteCookie(name: string) {
  if (typeof document === 'undefined') {
    return;
  }

  // biome-ignore lint/suspicious/noDocumentCookie: lightweight client preference storage
  document.cookie = `${name}=; path=/; max-age=0; samesite=lax`;
}

export function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export const DRILL_OPPONENT_DELAY_MS = 200;
export const LINES_LINE_PREVIEW_DELAY_MS = 300;
export const LINES_ROOT_PREVIEW_MOVE_DELAY_MS = 85;

export { isLinesBoardPlayAllowed } from './lines-board-guards';

export function parseJsonResponse<T>(response: Response, bodyText: string): T {
  if (!bodyText.trim()) {
    throw new Error(`Empty response from ${response.url || 'API'} (HTTP ${response.status}).`);
  }

  try {
    return JSON.parse(bodyText) as T;
  } catch {
    throw new Error(`Invalid JSON from ${response.url || 'API'} (HTTP ${response.status}).`);
  }
}

export async function readJsonResponse<T>(response: Response) {
  return parseJsonResponse<T>(response, await response.text());
}

export type OpeningTreesPayload = {
  trees?: OpeningTreeSummary[];
  tree?: OpeningTreeDetail;
  imported?: number;
  nodes?: number;
  edges?: number;
  nodeId?: string;
  masteryScore?: number;
  error?: string;
};

export type OpeningTreesFullPayload = Omit<OpeningTreesPayload, 'trees'> & {
  trees?: OpeningTreeDetail[];
};

export type CachedTimelineAnalysis = {
  quality: 'refined';
  version?: string;
  profileKey?: string;
  preMoveAnalyses: AnalysisResult[];
  timelineAnalyses: AnalysisResult[];
  updatedAt?: string;
};
export const recentGameAnalysisMemoryCache = new Map<string, CachedTimelineAnalysis>();
export const recentGameAnalysisInFlightCache = new Map<string, Promise<CachedTimelineAnalysis | null>>();
const RECENT_GAME_MEMORY_CACHE_LIMIT = 6;

export function rememberRecentGameAnalysis(cacheKey: string, analysis: CachedTimelineAnalysis) {
  lruMapSet(recentGameAnalysisMemoryCache, cacheKey, analysis, RECENT_GAME_MEMORY_CACHE_LIMIT);
}

export function readRecentGameAnalysis(cacheKey: string) {
  return lruMapGet(recentGameAnalysisMemoryCache, cacheKey);
}
export function formatRecentGameLogLabel(game: ChessComRecentGameSummary) {
  const player = game.playerUsername ?? 'You';
  const opponent = game.opponentUsername ?? 'opponent';
  return game.playerColor === 'black' ? `${opponent} vs ${player}` : `${player} vs ${opponent}`;
}

export function getPgnHash(pgn: string) {
  let hash = 0;
  for (let i = 0; i < pgn.length; i++) {
    hash = (hash << 5) - hash + pgn.charCodeAt(i);
    hash |= 0;
  }
  return hash.toString(36);
}

export function logRecentGamePreload(status: string, detail: string) {
  console.info(`[preload:game] ${status} ${detail}`);
}

export function getRecentGameCacheKey(game: ChessComRecentGameSummary) {
  return `chesscom:v${GAME_ANALYSIS_CACHE_VERSION}:${game.link || game.url}`;
}

export async function loadCachedTimelineAnalysis(
  cacheKey: string,
  { includeInFlight = true }: { includeInFlight?: boolean } = {},
): Promise<CachedTimelineAnalysis | null> {
  const memoryHit = readRecentGameAnalysis(cacheKey);

  if (memoryHit?.version === GAME_ANALYSIS_CACHE_VERSION && memoryHit.profileKey === TIMELINE_ANALYSIS_PROFILE_KEY) {
    return memoryHit;
  }

  const inFlightHit = recentGameAnalysisInFlightCache.get(cacheKey);

  if (includeInFlight && inFlightHit) {
    const analysis = await inFlightHit;
    return analysis?.version === GAME_ANALYSIS_CACHE_VERSION && analysis.profileKey === TIMELINE_ANALYSIS_PROFILE_KEY
      ? analysis
      : null;
  }

  try {
    const response = await fetch(`/api/game-analysis-cache?key=${encodeURIComponent(cacheKey)}`, {
      credentials: 'same-origin',
    });
    const payload = (await response.json()) as { analysis?: CachedTimelineAnalysis | null };
    const analysis = payload.analysis;

    if (
      response.ok &&
      analysis &&
      analysis.quality === 'refined' &&
      analysis.version === GAME_ANALYSIS_CACHE_VERSION &&
      analysis.profileKey === TIMELINE_ANALYSIS_PROFILE_KEY &&
      Array.isArray(analysis.preMoveAnalyses) &&
      Array.isArray(analysis.timelineAnalyses)
    ) {
      rememberRecentGameAnalysis(cacheKey, analysis);
      return analysis;
    }
  } catch {
    // Analysis cache is an optimization; misses should not affect review.
  }

  return null;
}

export async function saveCachedTimelineAnalysis({
  cacheKey,
  gameLink,
  pgn,
  preMoveAnalyses,
  timelineAnalyses,
}: {
  cacheKey: string;
  gameLink?: string | null;
  pgn?: string | null;
  preMoveAnalyses: AnalysisResult[];
  timelineAnalyses: AnalysisResult[];
}) {
  rememberRecentGameAnalysis(cacheKey, {
    quality: 'refined',
    version: GAME_ANALYSIS_CACHE_VERSION,
    profileKey: TIMELINE_ANALYSIS_PROFILE_KEY,
    preMoveAnalyses,
    timelineAnalyses,
    updatedAt: new Date().toISOString(),
  });

  try {
    await fetch('/api/game-analysis-cache', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        key: cacheKey,
        gameLink,
        pgnHash: pgn ? getPgnHash(pgn) : null,
        analysis: {
          quality: 'refined',
          version: GAME_ANALYSIS_CACHE_VERSION,
          profileKey: TIMELINE_ANALYSIS_PROFILE_KEY,
          preMoveAnalyses,
          timelineAnalyses,
        },
      }),
    });
  } catch {
    // Best-effort persistence only.
  }
}

export function isUsableCachedTimelineAnalysis(
  analysis: CachedTimelineAnalysis | null | undefined,
  moveCount: number,
): analysis is CachedTimelineAnalysis {
  if (
    !analysis ||
    analysis.version !== GAME_ANALYSIS_CACHE_VERSION ||
    analysis.profileKey !== TIMELINE_ANALYSIS_PROFILE_KEY
  ) {
    return false;
  }

  const analyzedPlies = analysis.timelineAnalyses.length;
  return analyzedPlies > 0 && analyzedPlies === moveCount && analysis.preMoveAnalyses.length === analyzedPlies;
}

export function getReviewMoveStyle(category: ReviewCategory | null | undefined): CSSProperties {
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

export function getBoardSquareCenter(square: string, orientation: 'white' | 'black', boardWidth: number) {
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

export type BoardPlayerSummary = {
  color: 'white' | 'black';
  name: string;
  elo: string;
  avatarUrl: string | null;
  captured: string[];
  materialAdvantage: number;
};
