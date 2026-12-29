'use client';

import { Chess, type Square } from 'chess.js';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoardPlayerBar } from '@/components/lab/board/BoardPlayerBar';
import { FlipIcon } from '@/components/lab/lab-icons';
import { PanelActionButton } from '@/components/lab/sidebar/PanelControls';
import { DEFAULT_LAST_MOVE_STYLE, getLegalMoveSquareStyles } from '@/lib/board-move-highlights';
import type { BoardPlayerSummary } from '@/lib/lab-helpers';
import { getProblemBoardMove } from '@/lib/problems';
import { useProblems } from './ProblemsContext';

const Chessboard = dynamic(() => import('@/components/chessboard-client'), { ssr: false });

export function ProblemsBoard() {
  const { problem, fen, status, elapsedMs, solutionIndex, solutionShown, tryMove } = useProblems();
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [boardWidth, setBoardWidth] = useState(600);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!problem) return;
    setOrientation(new Chess(problem.fen).turn() === 'w' ? 'white' : 'black');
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
  const squareStyles = useMemo(() => {
    if (!problem) return legalMoveStyles;
    const lastMove = getProblemBoardMove(problem, solutionIndex, solutionShown);
    return {
      [lastMove.slice(0, 2)]: DEFAULT_LAST_MOVE_STYLE,
      [lastMove.slice(2, 4)]: DEFAULT_LAST_MOVE_STYLE,
      ...legalMoveStyles,
    };
  }, [legalMoveStyles, problem, solutionIndex, solutionShown]);
  const solverColor = problem && new Chess(problem.fen).turn() === 'b' ? 'black' : 'white';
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
      position: fen ?? new Chess().fen(),
      boardOrientation: orientation,
      boardStyle: { width: `${boardWidth}px`, height: `${boardWidth}px`, borderRadius: '2px' },
      onPieceDrop: ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) =>
        targetSquare ? submitMove(sourceSquare, targetSquare) : false,
      onSquareClick,
      squareStyles,
      lightSquareStyle: { backgroundColor: '#B8C8AA' },
      darkSquareStyle: { backgroundColor: '#173126' },
      animationDurationInMs: 180,
      showNotation: true,
    }),
    [boardWidth, fen, onSquareClick, orientation, squareStyles, submitMove],
  );

  return (
    <section className="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-hidden rounded-xl px-2 pb-4 pt-3.5 max-[980px]:min-h-[min(820px,calc(100svh-36px))] max-[720px]:min-h-0 max-[720px]:p-3.5">
      <div className="relative flex min-h-0 flex-1 items-center justify-center" ref={stageRef}>
        <div className="flex max-w-full flex-col gap-2" style={{ width: boardWidth }}>
          <div className="flex items-center justify-between gap-2">
            <BoardPlayerBar player={player(topColor)} />
            <button
              aria-label="Flip puzzle board"
              className="flex h-8 w-8 flex-none items-center justify-center rounded-md text-(--text-soft) hover:bg-(--accent-bg) hover:text-(--accent) focus-visible:outline-2 focus-visible:outline-(--accent)"
              onClick={() => setOrientation((current) => (current === 'white' ? 'black' : 'white'))}
              title="Flip board"
              type="button"
            >
              <FlipIcon />
            </button>
          </div>
          <div className="relative" style={{ width: boardWidth, height: boardWidth }}>
            <Chessboard options={boardOptions} />
            {!problem && (
              <div className="absolute inset-0 flex items-center justify-center bg-[rgba(5,12,9,0.74)] text-sm text-(--text-soft)">
                {status === 'loading' ? 'Loading problem…' : null}
              </div>
            )}
            {promotion && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-[rgba(5,12,9,0.78)]">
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
