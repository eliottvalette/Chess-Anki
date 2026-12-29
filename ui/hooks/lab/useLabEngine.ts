import { useCallback, useEffect, useRef } from 'react';
import { buildReviewAnalyzeRequest, REVIEW_ANALYSIS_PROFILE } from '@/lib/analysis-profile';
import type { AnalysisResult } from '@/lib/analysis-types';
import {
  analyzeGamePositions,
  analyzeSinglePosition,
  buildMoveUciHistory,
  buildTimelineSequencePositions,
  restoreGameFromHistory,
  type StoredMove,
} from '@/lib/chess-analysis-client';
import { getPositionCacheKey, getTimelinePositionCacheKey } from '@/lib/lab-helpers';
import { lruMapSet } from '@/lib/lru-map';
import { runTimelineAnalysisDedupe } from '@/lib/timeline-analysis-runner';
import type { LabState } from '../useLabState';

const TIMELINE_ANALYSIS_BATCH_SIZE = 4;
const PRELOAD_AHEAD = 3;
const POSITION_ANALYSIS_CACHE_LIMIT = 256;

export function useLabEngine(
  state: LabState,
  context: {
    currentFen: string;
    currentMoveList: string[];
    currentLineKey: string;
    skipLinesEngineAnalysis?: boolean;
  },
) {
  const {
    initialFen,
    moveHistory,
    historyIndex,
    mode,
    timelineLoading,
    setPositionAnalysis,
    setPositionLoading,
    setServerError,
  } = state;

  const { currentFen, currentMoveList, skipLinesEngineAnalysis = false } = context;

  const positionCacheRef = useRef<Map<string, AnalysisResult>>(new Map());
  const positionInFlightRef = useRef<Map<string, Promise<AnalysisResult>>>(new Map());
  const timelineBatchInFlightRef = useRef<Map<string, Promise<AnalysisResult[]>>>(new Map());
  const positionRequestIdRef = useRef(0);

  const clearEngineCache = useCallback(() => {
    positionCacheRef.current.clear();
  }, []);

  const fetchCachedPositionAnalysis = useCallback(
    (cacheKey: string, fen: string, moves: string[], requestInitialFen: string | null) => {
      const cachedAnalysis = positionCacheRef.current.get(cacheKey);

      if (cachedAnalysis) {
        return Promise.resolve(cachedAnalysis);
      }

      const inFlight = positionInFlightRef.current.get(cacheKey);

      if (inFlight) {
        return inFlight;
      }

      const request = analyzeSinglePosition(
        buildReviewAnalyzeRequest({
          fen,
          initialFen: requestInitialFen,
          moves,
        }),
      )
        .then((analysis) => {
          lruMapSet(positionCacheRef.current, cacheKey, analysis, POSITION_ANALYSIS_CACHE_LIMIT);
          return analysis;
        })
        .finally(() => {
          positionInFlightRef.current.delete(cacheKey);
        });

      positionInFlightRef.current.set(cacheKey, request);
      return request;
    },
    [],
  );

  const analyzeTimelineDeep = useCallback(
    async (
      moves: StoredMove[],
      requestInitialFen: string | null,
      onProgress?: (progress: number) => void,
      label = 'review',
      signal?: AbortSignal,
    ) => {
      const positions = buildTimelineSequencePositions(moves, requestInitialFen);

      return runTimelineAnalysisDedupe({
        label,
        positions,
        signal,
        cache: positionCacheRef.current,
        positionInFlight: positionInFlightRef.current,
        batchInFlight: timelineBatchInFlightRef.current,
        batchSize: TIMELINE_ANALYSIS_BATCH_SIZE,
        getCacheKey: (position) => getTimelinePositionCacheKey(requestInitialFen, position.moves ?? []),
        buildRequest: (position) =>
          buildReviewAnalyzeRequest({
            ...position,
            initialFen: requestInitialFen,
          }),
        analyzeBatch: async (batchPositions, batchSignal) => {
          const response = await analyzeGamePositions(
            {
              positions: batchPositions,
              depth: REVIEW_ANALYSIS_PROFILE.depth,
            },
            batchSignal,
          );
          return response.analyses ?? [];
        },
        onProgress,
      });
    },
    [],
  );

  // 1. Fetch current position analysis on history index / move change
  useEffect(() => {
    if (mode !== 'review') {
      positionRequestIdRef.current += 1;
      setPositionLoading(false);
      return undefined;
    }

    const requestId = ++positionRequestIdRef.current;
    const cacheKey = getPositionCacheKey(initialFen, currentMoveList);
    const cachedAnalysis = positionCacheRef.current.get(cacheKey);

    if (cachedAnalysis) {
      setPositionAnalysis(cachedAnalysis);
      setPositionLoading(false);
      setServerError('');
      return undefined;
    }

    setPositionLoading(true);
    setServerError('');
    setPositionAnalysis(null);

    fetchCachedPositionAnalysis(cacheKey, currentFen, currentMoveList, initialFen)
      .then((analysis) => {
        if (positionRequestIdRef.current === requestId) {
          setPositionAnalysis(analysis);
        }
      })
      .catch((error) => {
        if (positionRequestIdRef.current === requestId) {
          setPositionAnalysis(null);
          setServerError(error.message);
        }
      })
      .finally(() => {
        if (positionRequestIdRef.current === requestId) {
          setPositionLoading(false);
        }
      });

    return undefined;
  }, [
    currentFen,
    currentMoveList,
    fetchCachedPositionAnalysis,
    initialFen,
    mode,
    setPositionAnalysis,
    setPositionLoading,
    setServerError,
  ]);

  // Lines study uses opening-tree eval for the rail; engine analysis is optional and debounced.
  useEffect(() => {
    if (mode !== 'lines' || skipLinesEngineAnalysis) {
      return undefined;
    }

    const cacheKey = getPositionCacheKey(initialFen, currentMoveList);
    const cachedAnalysis = positionCacheRef.current.get(cacheKey);

    if (cachedAnalysis) {
      setPositionAnalysis(cachedAnalysis);
      return undefined;
    }

    setPositionAnalysis(null);

    const requestId = ++positionRequestIdRef.current;
    const timer = window.setTimeout(() => {
      void fetchCachedPositionAnalysis(cacheKey, currentFen, currentMoveList, initialFen)
        .then((analysis) => {
          if (positionRequestIdRef.current === requestId) {
            setPositionAnalysis(analysis);
          }
        })
        .catch(() => undefined);
    }, 400);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    currentFen,
    currentMoveList,
    fetchCachedPositionAnalysis,
    initialFen,
    mode,
    setPositionAnalysis,
    skipLinesEngineAnalysis,
  ]);

  // 4. Preload ahead slightly in review mode
  useEffect(() => {
    if (mode !== 'review' || timelineLoading || moveHistory.length === 0 || historyIndex >= moveHistory.length) {
      return;
    }

    const timer = window.setTimeout(() => {
      for (
        let index = historyIndex + 1;
        index <= Math.min(moveHistory.length, historyIndex + PRELOAD_AHEAD);
        index += 1
      ) {
        const moves = buildMoveUciHistory(moveHistory.slice(0, index));
        const cacheKey = getPositionCacheKey(initialFen, moves);

        if (positionCacheRef.current.has(cacheKey) || positionInFlightRef.current.has(cacheKey)) {
          continue;
        }

        const nextGame = restoreGameFromHistory(moveHistory, initialFen, index);
        void fetchCachedPositionAnalysis(cacheKey, nextGame.fen(), moves, initialFen).catch(() => undefined);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [fetchCachedPositionAnalysis, historyIndex, initialFen, mode, moveHistory, timelineLoading]);

  return {
    fetchCachedPositionAnalysis,
    analyzeTimelineDeep,
    clearEngineCache,
    positionCacheRef,
    positionInFlightRef,
    timelineBatchInFlightRef,
  };
}
