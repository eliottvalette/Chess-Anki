'use client';

import { Chess, type Move } from 'chess.js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLabAudio } from '@/hooks/lab/useLabAudio';
import { getMoveSoundSequence } from '@/lib/chess-sounds';
import { getProblemKeyboardAction, type ProblemStatus } from '@/lib/problem-keyboard';
import { chooseProblemAngle } from '@/lib/problem-sampling';
import { getSolutionRevealAction, type SolutionHintStage } from '@/lib/problem-solution-reveal';
import {
  createProblemStats,
  getProblemDifficulty,
  getProblemRetryAt,
  PROBLEM_STORAGE_KEY,
  type Problem,
  type ProblemAttempt,
  parseProblem,
  playProblemMove,
  readProblemStats,
  recordProblemAttempt,
  scoreProblemAttempt,
} from '@/lib/problems';

type ProblemFeedback = { kind: 'correct' | 'incorrect'; move: string };

const OPPONENT_MOVE_DELAY_MS = 325;
const FINAL_FEEDBACK_DURATION_MS = 1000;

function moveUci(game: Chess, uci: string) {
  return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function useProblemsController(active: boolean) {
  const { cancelSoundSequence, playSoundSequence } = useLabAudio();
  const [stats, setStats] = useState(createProblemStats);
  const statsRef = useRef(stats);
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [problemNumber, setProblemNumber] = useState(0);
  const [fen, setFen] = useState<string | null>(null);
  const [status, setStatus] = useState<ProblemStatus>('idle');
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [solutionIndex, setSolutionIndex] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lastAttempt, setLastAttempt] = useState<ProblemAttempt | null>(null);
  const [startingRating, setStartingRating] = useState(1500);
  const [mistakes, setMistakes] = useState(0);
  const [feedback, setFeedback] = useState<ProblemFeedback | null>(null);
  const [solutionShown, setSolutionShown] = useState(false);
  const [solutionSan, setSolutionSan] = useState<string[]>([]);
  const [solutionHintStage, setSolutionHintStage] = useState<SolutionHintStage>('none');
  const [solutionStartedFromIncorrect, setSolutionStartedFromIncorrect] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const retryAtRef = useRef<number | null>(null);
  const opponentTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const gameRef = useRef<Chess | null>(null);
  const problemRef = useRef<Problem | null>(null);
  const indexRef = useRef(0);
  const lockedRef = useRef(true);
  const finishedRef = useRef(false);
  const attemptRef = useRef<ProblemAttempt | null>(null);
  const startingRatingRef = useRef(1500);
  const activeRef = useRef(active);
  const mistakesRef = useRef(0);
  const elapsedBaseRef = useRef(0);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    activeRef.current = active;
    if (!active) cancelSoundSequence();
  }, [active, cancelSoundSequence]);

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
      for (const name of ['chess_training_user', 'chess_training_pass', 'chess_training_session']) {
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

  const stopFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      requestRef.current?.abort();
      stopOpponent();
      stopFeedbackTimer();
      cancelSoundSequence();
    },
    [cancelSoundSequence, stopFeedbackTimer, stopOpponent],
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

  const recordAttempt = useCallback(
    (correct: boolean) => {
      if (attemptRef.current) return attemptRef.current;
      const current = problemRef.current;
      if (!current) throw new Error('Cannot record a problem attempt without a loaded problem.');
      const responseMs = Math.round(getElapsedMs());
      const { points, ratingDelta } = scoreProblemAttempt(
        startingRatingRef.current,
        current.rating,
        correct,
        responseMs,
        mistakesRef.current,
      );
      const appliedRatingDelta =
        Math.max(100, Math.min(3000, statsRef.current.rating + ratingDelta)) - statsRef.current.rating;
      const attempt: ProblemAttempt = {
        id: crypto.randomUUID(),
        problemId: current.id,
        rating: current.rating,
        themes: current.themes,
        correct,
        mistakes: mistakesRef.current,
        responseMs,
        points,
        ratingDelta: appliedRatingDelta,
        at: new Date().toISOString(),
      };
      attemptRef.current = attempt;
      const next = recordProblemAttempt(statsRef.current, attempt);
      statsRef.current = next;
      setStats(next);
      setLastAttempt(attempt);
      return attempt;
    },
    [getElapsedMs],
  );

  const finish = useCallback(
    (completed: boolean) => {
      if (
        !problemRef.current ||
        finishedRef.current ||
        (status !== 'playing' && status !== 'opponent' && status !== 'incorrect')
      ) {
        return;
      }
      finishedRef.current = true;
      lockedRef.current = true;
      stopOpponent();
      pauseTimer();
      recordAttempt(completed && mistakesRef.current === 0);
      if (!completed) {
        stopFeedbackTimer();
        setFeedback(null);
      }
      setStatus(completed ? 'solved' : 'failed');
    },
    [pauseTimer, recordAttempt, status, stopFeedbackTimer, stopOpponent],
  );

  const loadNext = useCallback(async () => {
    if (!storageReady || requestRef.current) return;
    if (retryAtRef.current && Date.now() < retryAtRef.current) {
      setError('Lichess is rate limiting puzzle requests.');
      setStatus('idle');
      return;
    }
    retryAtRef.current = null;
    setRetryAt(null);
    stopOpponent();
    stopFeedbackTimer();
    cancelSoundSequence();
    lockedRef.current = true;
    const request = new AbortController();
    requestRef.current = request;
    setStatus('loading');
    setError('');
    setFeedback(null);
    setSolutionHintStage('none');
    setSolutionStartedFromIncorrect(false);
    startingRatingRef.current = statsRef.current.rating;
    const url = new URL('https://lichess.org/api/puzzle/next');
    url.searchParams.set('difficulty', getProblemDifficulty(statsRef.current.rating));
    const angle = chooseProblemAngle(statsRef.current);
    if (angle) url.searchParams.set('angle', angle);
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      request.abort();
    }, 12_000);
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        signal: request.signal,
        cache: 'no-store',
      });
      if (response.status === 429) {
        const until = getProblemRetryAt(response.headers.get('Retry-After'), Date.now());
        retryAtRef.current = until;
        setRetryAt(until);
        throw new Error('Lichess is rate limiting puzzle requests.');
      }
      if (!response.ok) throw new Error(`Lichess puzzle request failed (${response.status}).`);
      const next = parseProblem(await response.json());
      const nextGame = new Chess(next.fen);
      problemRef.current = next;
      gameRef.current = nextGame;
      indexRef.current = 0;
      mistakesRef.current = 0;
      finishedRef.current = false;
      attemptRef.current = null;
      elapsedBaseRef.current = 0;
      startedAtRef.current = null;
      setProblem(next);
      setProblemNumber((current) => current + 1);
      setFen(nextGame.fen());
      setSolutionIndex(0);
      setLastAttempt(null);
      setStartingRating(startingRatingRef.current);
      setMistakes(0);
      setSolutionShown(false);
      setSolutionSan([]);
      setSolutionHintStage('none');
      setSolutionStartedFromIncorrect(false);
      setElapsedMs(0);
      setStatus('playing');
      lockedRef.current = false;
    } catch (cause) {
      if (request.signal.aborted && !timedOut) return;
      setError(
        timedOut
          ? 'Lichess puzzle request timed out.'
          : cause instanceof Error
            ? cause.message
            : 'Unable to load a problem.',
      );
      setStatus('idle');
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === request) requestRef.current = null;
    }
  }, [cancelSoundSequence, stopFeedbackTimer, stopOpponent, storageReady]);

  useEffect(() => {
    if (active && storageReady && status === 'idle' && !problem && !error) void loadNext();
  }, [active, storageReady, status, problem, error, loadNext]);

  const tryMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const current = problemRef.current;
      const game = gameRef.current;
      if (!current || !game || lockedRef.current || status !== 'playing' || !active) return false;
      const expectedUci = current.solution[indexRef.current];
      const result = playProblemMove(game, expectedUci, from, to, promotion);
      if (result.kind === 'illegal') return false;
      if (result.kind === 'incorrect') {
        mistakesRef.current += 1;
        setMistakes(mistakesRef.current);
        lockedRef.current = true;
        pauseTimer();
        setFen(game.fen());
        setFeedback({ kind: 'incorrect', move: result.uci });
        setStatus('incorrect');
        recordAttempt(false);
        playSoundSequence([
          ...getMoveSoundSequence({
            move: result.move,
            isSelfMove: true,
            isCheck: game.isCheck(),
            isCheckmate: false,
            isGameOver: false,
          }),
          'puzzle-wrong',
        ]);
        return true;
      }
      lockedRef.current = true;
      indexRef.current += 1;
      setSolutionIndex(indexRef.current);
      setFen(game.fen());
      setFeedback({ kind: 'correct', move: result.uci });
      playSoundSequence(
        getMoveSoundSequence({
          move: result.move,
          isSelfMove: true,
          isCheck: game.isCheck(),
          isCheckmate: game.isCheckmate(),
          isGameOver: game.isGameOver(),
        }),
      );
      if (indexRef.current >= current.solution.length) {
        finish(true);
        stopFeedbackTimer();
        feedbackTimerRef.current = window.setTimeout(() => {
          feedbackTimerRef.current = null;
          setFeedback(null);
        }, FINAL_FEEDBACK_DURATION_MS);
        return true;
      }
      pauseTimer();
      setStatus('opponent');
      opponentTimerRef.current = window.setTimeout(() => {
        opponentTimerRef.current = null;
        setFeedback(null);
        const opponentUci = current.solution[indexRef.current];
        const opponentMove = moveUci(game, opponentUci);
        if (activeRef.current) {
          playSoundSequence(
            getMoveSoundSequence({
              move: opponentMove,
              isSelfMove: false,
              isCheck: game.isCheck(),
              isCheckmate: game.isCheckmate(),
              isGameOver: game.isGameOver(),
            }),
          );
        }
        indexRef.current += 1;
        setSolutionIndex(indexRef.current);
        setFen(game.fen());
        if (indexRef.current >= current.solution.length) {
          finish(true);
        } else {
          setStatus('playing');
          lockedRef.current = false;
        }
      }, OPPONENT_MOVE_DELAY_MS);
      return true;
    },
    [active, finish, pauseTimer, playSoundSequence, recordAttempt, status, stopFeedbackTimer],
  );

  const redo = useCallback(() => {
    if (status !== 'incorrect') return;
    const game = gameRef.current;
    if (!game?.undo()) {
      setError('Cannot undo the incorrect move for this problem.');
      return;
    }
    setFeedback(null);
    setFen(game.fen());
    setStatus('playing');
    lockedRef.current = false;
  }, [status]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const action = getProblemKeyboardAction({
        code: event.code,
        key: event.key,
        status,
        isEditable: Boolean(
          (target instanceof HTMLElement && target.isContentEditable) ||
            target?.tagName === 'INPUT' ||
            target?.tagName === 'TEXTAREA' ||
            target?.tagName === 'SELECT',
        ),
        isInteractive: Boolean(target?.closest('button, a, [role="button"]')),
        isBoardTarget: Boolean(target?.closest('[data-problems-board]')),
        hasModifier: event.altKey || event.ctrlKey || event.metaKey || event.shiftKey,
        repeat: event.repeat,
      });
      if (action === 'ignore') return;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'redo') redo();
      if (action === 'next') void loadNext();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, loadNext, redo, status]);

  const skip = useCallback(() => {
    if (status !== 'playing' || lockedRef.current) return;
    finish(false);
  }, [finish, status]);

  const completeSolutionReveal = useCallback((current: Problem, wasRevealing: boolean) => {
    const replay = new Chess(current.fen);
    setSolutionSan(current.solution.map((uci) => moveUci(replay, uci).san));
    setSolutionShown(true);
    setSolutionHintStage('none');
    if (wasRevealing) setStatus('failed');
  }, []);

  const showSolution = useCallback(() => {
    const current = problemRef.current;
    const game = gameRef.current;
    if (
      !current ||
      !game ||
      solutionShown ||
      solutionHintStage === 'opponent' ||
      opponentTimerRef.current !== null ||
      status === 'opponent' ||
      status === 'loading' ||
      status === 'idle'
    ) {
      return;
    }

    if (solutionHintStage === 'none' && status === 'solved') {
      const replay = new Chess(current.fen);
      gameRef.current = replay;
      indexRef.current = 0;
      setSolutionIndex(0);
      setFen(replay.fen());
    }
    let action: ReturnType<typeof getSolutionRevealAction>;
    try {
      action = getSolutionRevealAction(current.solution, indexRef.current, solutionHintStage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Cannot reveal this solution.');
      return;
    }
    if (action.kind === 'wait') return;
    if (action.kind === 'complete') {
      setError('No remaining solution move to show for this problem.');
      return;
    }

    if (action.kind === 'piece') {
      if (status === 'playing') {
        if (lockedRef.current) return;
        finish(false);
        setStatus('revealing');
      } else if (status === 'incorrect') {
        if (!game.undo()) {
          setError('Cannot undo the incorrect move before showing the solution.');
          return;
        }
        finish(false);
        setStatus('revealing');
        setSolutionStartedFromIncorrect(true);
        setFen(game.fen());
      }
      stopFeedbackTimer();
      setFeedback(null);
      setSolutionHintStage('piece');
      return;
    }

    if (action.kind === 'arrow') {
      setSolutionHintStage('arrow');
      return;
    }

    const replayGame = gameRef.current;
    const uci = action.move;
    if (!replayGame) {
      setError('Cannot play the next solution move for this problem.');
      return;
    }
    let solverMove: Move;
    try {
      solverMove = moveUci(replayGame, uci);
    } catch (cause) {
      setError(cause instanceof Error ? `Cannot play solution move: ${cause.message}` : 'Cannot play solution move.');
      return;
    }
    indexRef.current += 1;
    setSolutionIndex(indexRef.current);
    setFen(replayGame.fen());
    setFeedback({ kind: 'correct', move: uci });
    playSoundSequence(
      getMoveSoundSequence({
        move: solverMove,
        isSelfMove: true,
        isCheck: replayGame.isCheck(),
        isCheckmate: replayGame.isCheckmate(),
        isGameOver: replayGame.isGameOver(),
      }),
    );
    if (indexRef.current >= current.solution.length) {
      completeSolutionReveal(current, status === 'revealing');
      stopFeedbackTimer();
      feedbackTimerRef.current = window.setTimeout(() => {
        feedbackTimerRef.current = null;
        setFeedback(null);
      }, FINAL_FEEDBACK_DURATION_MS);
      return;
    }

    setSolutionHintStage('opponent');
    opponentTimerRef.current = window.setTimeout(() => {
      opponentTimerRef.current = null;
      setFeedback(null);
      const opponentUci = current.solution[indexRef.current];
      if (!opponentUci) {
        setError('Cannot find the next opponent move in this solution.');
        return;
      }
      let opponentMove: Move;
      try {
        opponentMove = moveUci(replayGame, opponentUci);
      } catch (cause) {
        setError(
          cause instanceof Error ? `Cannot play solution reply: ${cause.message}` : 'Cannot play solution reply.',
        );
        return;
      }
      if (activeRef.current) {
        playSoundSequence(
          getMoveSoundSequence({
            move: opponentMove,
            isSelfMove: false,
            isCheck: replayGame.isCheck(),
            isCheckmate: replayGame.isCheckmate(),
            isGameOver: replayGame.isGameOver(),
          }),
        );
      }
      indexRef.current += 1;
      setSolutionIndex(indexRef.current);
      setFen(replayGame.fen());
      if (indexRef.current >= current.solution.length) completeSolutionReveal(current, status === 'revealing');
      else setSolutionHintStage('none');
    }, OPPONENT_MOVE_DELAY_MS);
  }, [completeSolutionReveal, finish, playSoundSequence, solutionHintStage, solutionShown, status, stopFeedbackTimer]);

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
    problem,
    problemNumber,
    fen,
    status,
    error,
    retryAt,
    solutionIndex,
    elapsedMs,
    lastAttempt,
    startingRating,
    mistakes,
    feedback,
    solutionShown,
    solutionSan,
    solutionHintStage,
    solutionStartedFromIncorrect,
    loadNext,
    tryMove,
    redo,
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
