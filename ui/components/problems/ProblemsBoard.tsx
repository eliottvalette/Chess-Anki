'use client';

import { Chess, type Square } from 'chess.js';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoardPlayerBar } from '@/components/lab/board/BoardPlayerBar';
import { FlipIcon } from '@/components/lab/lab-icons';
import { PanelActionButton } from '@/components/lab/sidebar/PanelControls';
import { DEFAULT_LAST_MOVE_STYLE, getLegalMoveSquareStyles } from '@/lib/board-move-highlights';
import { type BoardPlayerSummary, getBoardSquareCenter } from '@/lib/lab-helpers';
import { getProblemBoardMove } from '@/lib/problems';
import { useProblems } from './ProblemsContext';

const Chessboard = dynamic(() => import('@/components/chessboard-client'), { ssr: false });
const EMPTY_BOARD_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

export function ProblemsBoard() {
  const {
    problem,
    problemNumber,
    fen,
    status,
    elapsedMs,
    solutionIndex,
    solutionShown,
    solutionHintStage,
    feedback,
    tryMove,
  } = useProblems();
  const [orientationChoice, setOrientationChoice] = useState<{
    problemNumber: number;
    orientation: 'white' | 'black';
  } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [boardWidth, setBoardWidth] = useState(600);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!problem) return;
    setSelectedSquare(null);
    setPromotion(null);
  }, [problem]);

  useEffect(() => {
    if (status !== 'playing') setSelectedSquare(null);
  }, [status]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => {
      const availableWidth = stage.clientWidth - 24;
      const availableHeight = window.innerWidth > 980 ? stage.clientHeight - 80 : window.innerHeight - 190;
      setBoardWidth(Math.max(240, Math.min(640, availableWidth, availableHeight)));
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const game = useMemo(() => new Chess(fen ?? undefined), [fen]);
  const legalMoveStyles = useMemo(
    () => (status === 'playing' && selectedSquare ? getLegalMoveSquareStyles(game, selectedSquare as Square) : {}),
    [game, selectedSquare, status],
  );
  const hintMove =
    problem && !solutionShown && (solutionHintStage === 'piece' || solutionHintStage === 'arrow')
      ? (problem.solution[solutionIndex] ?? null)
      : null;
  const squareStyles = useMemo(() => {
    if (!problem) return legalMoveStyles;
    const lastMove = getProblemBoardMove(problem, solutionIndex, solutionShown);
    const feedbackStyle = feedback
      ? feedback.kind === 'correct'
        ? {
            backgroundColor: 'color-mix(in srgb, var(--positive) 82%, transparent)',
            boxShadow: 'inset 0 0 0 2px var(--positive)',
          }
        : {
            backgroundColor: 'color-mix(in srgb, var(--danger) 38%, transparent)',
            boxShadow: 'inset 0 0 0 2px color-mix(in srgb, var(--danger) 58%, transparent)',
          }
      : null;
    const styles = {
      [feedback ? feedback.move.slice(0, 2) : lastMove.slice(0, 2)]: feedbackStyle ?? DEFAULT_LAST_MOVE_STYLE,
      [feedback ? feedback.move.slice(2, 4) : lastMove.slice(2, 4)]: feedbackStyle ?? DEFAULT_LAST_MOVE_STYLE,
      ...legalMoveStyles,
    };
    if (hintMove) {
      styles[hintMove.slice(0, 2)] = {
        backgroundColor: 'color-mix(in srgb, var(--accent) 32%, transparent)',
        boxShadow: 'inset 0 0 0 3px var(--accent)',
      };
    }
    return styles;
  }, [feedback, hintMove, legalMoveStyles, problem, solutionIndex, solutionShown]);
  const solverColor = problem && new Chess(problem.fen).turn() === 'b' ? 'black' : 'white';
  const orientation = orientationChoice?.problemNumber === problemNumber ? orientationChoice.orientation : solverColor;
  const feedbackPlacement = feedback ? getBoardSquareCenter(feedback.move.slice(2, 4), orientation, boardWidth) : null;
  const topColor = orientation === 'white' ? 'black' : 'white';
  const player = useCallback(
    (color: 'white' | 'black'): BoardPlayerSummary => ({
      color,
      name: color === solverColor ? 'You' : 'Puzzle opponent',
      elo: color === solverColor ? '' : problem ? String(problem.rating) : '',
      avatarUrl: null,
      captured: [],
      materialAdvantage: 0,
    }),
    [problem, solverColor],
  );

  const submitMove = useCallback(
    (from: string, to: string) => {
      if (status !== 'playing') return false;
      const piece = game.get(from as Square);
      if (
        piece?.type === 'p' &&
        game.moves({ square: from as Square, verbose: true }).some((move) => move.to === to && move.promotion)
      ) {
        setPromotion({ from, to });
        setSelectedSquare(null);
        return false;
      }
      const accepted = tryMove(from, to);
      setSelectedSquare(null);
      return accepted;
    },
    [game, status, tryMove],
  );

  const onSquareClick = useCallback(
    ({ square }: { square: string }) => {
      if (status !== 'playing') return;
      if (selectedSquare) {
        if (square === selectedSquare) {
          setSelectedSquare(null);
          return;
        }
        if (submitMove(selectedSquare, square)) return;
      }
      const piece = game.get(square as Square);
      setSelectedSquare(piece?.color === game.turn() ? square : null);
    },
    [game, selectedSquare, status, submitMove],
  );

  const boardOptions = useMemo(
    () => ({
      id: 'problems-board',
      position: fen ?? EMPTY_BOARD_FEN,
      boardOrientation: orientation,
      boardStyle: { width: `${boardWidth}px`, height: `${boardWidth}px`, borderRadius: '2px' },
      onPieceDrop: ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) =>
        targetSquare ? submitMove(sourceSquare, targetSquare) : false,
      onSquareClick,
      squareStyles,
      arrows:
        solutionHintStage === 'arrow' && hintMove
          ? [{ startSquare: hintMove.slice(0, 2), endSquare: hintMove.slice(2, 4), color: 'var(--accent)' }]
          : [],
      lightSquareStyle: { backgroundColor: 'var(--board-light)' },
      darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
      animationDurationInMs: 180,
      showNotation: true,
    }),
    [boardWidth, fen, hintMove, onSquareClick, orientation, solutionHintStage, squareStyles, submitMove],
  );

  return (
    <section className="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-hidden rounded-xl px-2 pb-4 pt-3.5 max-[980px]:min-h-[min(820px,calc(100svh-36px))] max-[720px]:min-h-0 max-[720px]:p-3.5">
      <div className="relative flex min-h-0 flex-1 items-center justify-center" ref={stageRef}>
        <div className="flex max-w-full flex-col gap-2" style={{ width: boardWidth }}>
          <div className="flex items-center justify-between gap-2">
            <BoardPlayerBar player={player(topColor)} />
            <button
              aria-label="Flip puzzle board"
              className="flex h-8 w-8 flex-none items-center justify-center rounded-md text-(--text-soft) hover:bg-(--accent-bg) hover:text-(--accent) focus-visible:outline-2 focus-visible:outline-(--accent) disabled:cursor-default disabled:opacity-40"
              disabled={!problem || status === 'loading' || status === 'idle'}
              onClick={() =>
                setOrientationChoice({
                  problemNumber,
                  orientation: orientation === 'white' ? 'black' : 'white',
                })
              }
              title="Flip board"
              type="button"
            >
              <FlipIcon />
            </button>
          </div>
          <div className="relative" style={{ width: boardWidth, height: boardWidth }}>
            {problem && fen ? (
              <div data-problems-board>
                <Chessboard key={problemNumber} options={boardOptions} />
              </div>
            ) : (
              <div className="absolute inset-0 rounded-sm bg-(--surface)" />
            )}
            {feedback && feedbackPlacement && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute z-10 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full shadow-[0_3px_10px_rgba(0,0,0,0.35)] ${feedback.kind === 'correct' ? 'bg-(--positive)' : 'bg-(--danger)'}`}
                style={{
                  left: feedbackPlacement.left,
                  top: feedbackPlacement.top,
                  width: Math.max(28, feedbackPlacement.squareSize * 0.4),
                  height: Math.max(28, feedbackPlacement.squareSize * 0.4),
                }}
              >
                {feedback.kind === 'correct' ? (
                  <svg aria-hidden="true" className="h-3/5 w-3/5" fill="none" viewBox="0 0 24 24">
                    <path
                      d="m4 12 5 5L20 6"
                      stroke="var(--on-accent)"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="3"
                    />
                  </svg>
                ) : (
                  <svg aria-hidden="true" className="h-3/5 w-3/5" fill="none" viewBox="0 0 24 24">
                    <path d="M5 5 19 19M19 5 5 19" stroke="var(--on-accent)" strokeLinecap="round" strokeWidth="3" />
                  </svg>
                )}
              </span>
            )}
            {!problem && (
              <div className="absolute inset-0 flex items-center justify-center bg-(--scrim) text-sm text-(--text-soft)">
                {status === 'loading' ? 'Loading problem…' : null}
              </div>
            )}
            {problem && (status === 'loading' || status === 'idle') && (
              <div aria-hidden="true" className="absolute inset-0 z-10 cursor-wait" />
            )}
            {promotion && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-(--scrim)">
                <div className="rounded-xl border border-(--border) bg-(--surface-strong) p-4 shadow-xl">
                  <p className="mb-3 text-center text-sm text-(--text)">Choose promotion</p>
                  <div className="flex gap-2">
                    {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                      <button
                        aria-label={`Promote to ${{ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[piece]}`}
                        className="flex h-12 w-12 items-center justify-center rounded-lg border border-(--border) bg-(--surface) text-3xl text-(--text) hover:border-(--accent) focus-visible:outline-2 focus-visible:outline-(--accent)"
                        key={piece}
                        onClick={() => {
                          tryMove(promotion.from, promotion.to, piece);
                          setPromotion(null);
                        }}
                        type="button"
                      >
                        {solverColor === 'white'
                          ? ({ q: '♕', r: '♖', b: '♗', n: '♘' } as const)[piece]
                          : ({ q: '♛', r: '♜', b: '♝', n: '♞' } as const)[piece]}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3">
                    <PanelActionButton onClick={() => setPromotion(null)}>Cancel</PanelActionButton>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <BoardPlayerBar player={player(orientation)} />
            <span
              className="shrink-0 font-mono text-xs tabular-nums text-(--text-soft)"
              role="timer"
              aria-label="Thinking time"
            >
              {Math.floor(elapsedMs / 60_000)
                .toString()
                .padStart(2, '0')}
              :
              {Math.floor((elapsedMs / 1000) % 60)
                .toString()
                .padStart(2, '0')}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
