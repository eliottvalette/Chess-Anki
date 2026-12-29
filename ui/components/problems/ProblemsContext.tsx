'use client';

import { Chess } from 'chess.js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  assessProblemMove,
  createProblemStats,
  getProblemDifficulty,
  PROBLEM_STORAGE_KEY,
  type Problem,
  type ProblemAttempt,
  type ProblemThemeFilter,
  readProblemStats,
  recordProblemAttempt,
  scoreProblemAttempt,
} from '@/lib/problems';

type ProblemStatus = 'idle' | 'loading' | 'playing' | 'opponent' | 'solved' | 'failed';

function moveUci(game: Chess, uci: string) {
  return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function useProblemsController(active: boolean) {
  const [stats, setStats] = useState(createProblemStats);
  const statsRef = useRef(stats);
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [theme, setTheme] = useState<ProblemThemeFilter>('mix');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [fen, setFen] = useState<string | null>(null);
  const [status, setStatus] = useState<ProblemStatus>('idle');
  const [error, setError] = useState('');
  const [solutionIndex, setSolutionIndex] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lastAttempt, setLastAttempt] = useState<ProblemAttempt | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [wrongMove, setWrongMove] = useState(false);
  const [solutionShown, setSolutionShown] = useState(false);
  const [solutionSan, setSolutionSan] = useState<string[]>([]);
  const requestRef = useRef<AbortController | null>(null);
  const opponentTimerRef = useRef<number | null>(null);
  const gameRef = useRef<Chess | null>(null);
  const problemRef = useRef<Problem | null>(null);
  const indexRef = useRef(0);
  const lockedRef = useRef(true);
  const finishedRef = useRef(false);
  const mistakesRef = useRef(0);
  const elapsedBaseRef = useRef(0);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      for (const key of [
        'chess_training_user',
        'chess_training_pass',
        'chess_training_progress',
        'chess_last_training_deck',
      ]) {
        localStorage.removeItem(key);
      }
      for (const name of ['chess_training_user', 'chess_training_pass']) {
        // biome-ignore lint/suspicious/noDocumentCookie: removes obsolete Train preferences
        document.cookie = `${name}=; path=/; max-age=0; samesite=lax`;
      }
      const saved = readProblemStats(localStorage.getItem(PROBLEM_STORAGE_KEY));
      statsRef.current = saved;
      setStats(saved);
      setStorageReady(true);
    } catch (cause) {
      setStorageError(cause instanceof Error ? cause.message : 'Unable to read saved problem progress.');
    }
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(PROBLEM_STORAGE_KEY, JSON.stringify(stats));
      setStorageError('');
    } catch (cause) {
      setStorageError(
        cause instanceof Error
          ? `Unable to save problem progress: ${cause.message}`
          : 'Unable to save problem progress.',
      );
    }
  }, [stats, storageReady]);

  const stopOpponent = useCallback(() => {
    if (opponentTimerRef.current !== null) {
      window.clearTimeout(opponentTimerRef.current);
      opponentTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      requestRef.current?.abort();
      stopOpponent();
    },
    [stopOpponent],
  );

  const pauseTimer = useCallback(() => {
    if (startedAtRef.current !== null) {
      elapsedBaseRef.current += performance.now() - startedAtRef.current;
      startedAtRef.current = null;
    }
    setElapsedMs(elapsedBaseRef.current);
  }, []);

  const getElapsedMs = useCallback(
    () => elapsedBaseRef.current + (startedAtRef.current === null ? 0 : performance.now() - startedAtRef.current),
    [],
  );

  useEffect(() => {
    const shouldRun = active && status === 'playing' && !document.hidden;
    if (shouldRun && startedAtRef.current === null) startedAtRef.current = performance.now();
    if (!shouldRun) pauseTimer();
    if (!shouldRun) return;
    const interval = window.setInterval(() => setElapsedMs(getElapsedMs()), 200);
    return () => window.clearInterval(interval);
  }, [active, status, getElapsedMs, pauseTimer]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) pauseTimer();
      else if (active && status === 'playing' && startedAtRef.current === null)
        startedAtRef.current = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [active, status, pauseTimer]);

  const finish = useCallback(
    (correct: boolean) => {
      const current = problemRef.current;
      if (!current || finishedRef.current || (status !== 'playing' && status !== 'opponent')) return;
      finishedRef.current = true;
      lockedRef.current = true;
      const responseMs = Math.round(getElapsedMs());
      pauseTimer();
      const { points, ratingDelta } = scoreProblemAttempt(
        statsRef.current.rating,
        current.rating,
        correct,
        responseMs,
        mistakesRef.current,
      );
      const attempt: ProblemAttempt = {
        id: crypto.randomUUID(),
        problemId: current.id,
        rating: current.rating,
        themes: current.themes,
        correct,
        mistakes: mistakesRef.current,
        responseMs,
        points,
        ratingDelta,
        at: new Date().toISOString(),
      };
      const next = recordProblemAttempt(statsRef.current, attempt);
      statsRef.current = next;
      setStats(next);
      setLastAttempt(attempt);
      setStatus(correct ? 'solved' : 'failed');
    },
    [getElapsedMs, pauseTimer, status],
  );

  const loadNext = useCallback(async () => {
    if (!storageReady || requestRef.current) return;
    stopOpponent();
    lockedRef.current = true;
    const request = new AbortController();
    requestRef.current = request;
    setStatus('loading');
    setError('');
    setLastAttempt(null);
    setMistakes(0);
    setWrongMove(false);
    setSolutionShown(false);
    setSolutionSan([]);
    setProblem(null);
    setFen(null);
    setSolutionIndex(0);
    elapsedBaseRef.current = 0;
    startedAtRef.current = null;
    setElapsedMs(0);
    mistakesRef.current = 0;
    finishedRef.current = false;
    const params = new URLSearchParams({ difficulty: getProblemDifficulty(statsRef.current.rating), theme });
    try {
      const response = await fetch(`/api/problems/next?${params}`, { signal: request.signal, cache: 'no-store' });
      const body = await response.json();
      if (!response.ok)
        throw new Error(typeof body.error === 'string' ? body.error : `Problem request failed (${response.status}).`);
      if (!body.problem || typeof body.problem.fen !== 'string')
        throw new Error('The problem response has no position.');
      const next = body.problem as Problem;
      const nextGame = new Chess(next.fen);
      problemRef.current = next;
      gameRef.current = nextGame;
      indexRef.current = 0;
      setProblem(next);
      setFen(nextGame.fen());
      setStatus('playing');
      lockedRef.current = false;
    } catch (cause) {
      if (request.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : 'Unable to load a problem.');
      setStatus('idle');
    } finally {
      if (requestRef.current === request) requestRef.current = null;
    }
  }, [storageReady, stopOpponent, theme]);

  useEffect(() => {
    if (active && storageReady && status === 'idle' && !problem && !error) void loadNext();
  }, [active, storageReady, status, problem, error, loadNext]);

  const tryMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const current = problemRef.current;
      const game = gameRef.current;
      if (!current || !game || lockedRef.current || status !== 'playing' || !active) return false;
      const expectedUci = current.solution[indexRef.current];
      const result = assessProblemMove(game, expectedUci, from, to, promotion);
      if (result === 'illegal') return false;
      if (result === 'incorrect') {
        mistakesRef.current += 1;
        setMistakes(mistakesRef.current);
        setWrongMove(true);
        return false;
      }
      setWrongMove(false);
      lockedRef.current = true;
      moveUci(game, expectedUci);
      indexRef.current += 1;
      setSolutionIndex(indexRef.current);
      setFen(game.fen());
      if (indexRef.current >= current.solution.length) {
        finish(true);
        return true;
      }
      pauseTimer();
      setStatus('opponent');
      opponentTimerRef.current = window.setTimeout(() => {
        opponentTimerRef.current = null;
        const opponentUci = current.solution[indexRef.current];
        moveUci(game, opponentUci);
        indexRef.current += 1;
        setSolutionIndex(indexRef.current);
        setFen(game.fen());
        if (indexRef.current >= current.solution.length) {
          finish(true);
        } else {
          setStatus('playing');
          lockedRef.current = false;
        }
      }, 420);
      return true;
    },
    [active, finish, pauseTimer, status],
  );

  const skip = useCallback(() => {
    if (status !== 'playing' || lockedRef.current) return;
    finish(false);
  }, [finish, status]);

  const showSolution = useCallback(() => {
    if (!problem || status === 'opponent' || status === 'loading' || status === 'idle') return;
    if (status === 'playing') {
      if (lockedRef.current) return;
      finish(false);
    }
    const replay = new Chess(problem.fen);
    const san = problem.solution.map((uci) => moveUci(replay, uci).san);
    setSolutionSan(san);
    setSolutionShown(true);
    setFen(replay.fen());
  }, [finish, problem, status]);

  const resetSavedProgress = useCallback(() => {
    const empty = createProblemStats();
    try {
      localStorage.setItem(PROBLEM_STORAGE_KEY, JSON.stringify(empty));
      statsRef.current = empty;
      setStats(empty);
      setStorageError('');
      setStorageReady(true);
    } catch (cause) {
      setStorageError(
        cause instanceof Error
          ? `Unable to reset problem progress: ${cause.message}`
          : 'Unable to reset problem progress.',
      );
    }
  }, []);

  return {
    active,
    stats,
    storageReady,
    storageError,
    resetSavedProgress,
    theme,
    setTheme,
    problem,
    fen,
    status,
    error,
    solutionIndex,
    elapsedMs,
    lastAttempt,
    mistakes,
    wrongMove,
    solutionShown,
    solutionSan,
    loadNext,
    tryMove,
    skip,
    showSolution,
  };
}

type ProblemsContextValue = ReturnType<typeof useProblemsController>;
const ProblemsContext = createContext<ProblemsContextValue | null>(null);

export function ProblemsProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const value = useProblemsController(active);
  return <ProblemsContext.Provider value={value}>{children}</ProblemsContext.Provider>;
}

export function useProblems() {
  const context = useContext(ProblemsContext);
  if (!context) throw new Error('useProblems must be used within ProblemsProvider.');
  return context;
}
