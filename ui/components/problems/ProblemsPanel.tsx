'use client';

import { useEffect, useMemo, useState } from 'react';
import { PanelActionButton, PanelProgressBar } from '@/components/lab/sidebar/PanelControls';
import { getProblemTargetSeconds, getProblemThemeLabel } from '@/lib/problems';
import { useProblems } from './ProblemsContext';

function formatSeconds(ms: number) {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function formatClock(ms: number) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function RetryProblemButton({ retryAt, onClick }: { retryAt: number | null; onClick: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  const seconds = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;
  return (
    <PanelActionButton disabled={seconds > 0} onClick={onClick} variant="primary">
      {seconds > 0 ? `Try again in ${formatClock(seconds * 1000)}` : 'Try again'}
    </PanelActionButton>
  );
}

export function ProblemsPanel() {
  const {
    stats,
    storageReady,
    storageError,
    resetSavedProgress,
    problem,
    status,
    error,
    retryAt,
    solutionIndex,
    elapsedMs,
    lastAttempt,
    startingRating,
    mistakes,
    solutionShown,
    solutionSan,
    solutionHintStage,
    solutionStartedFromIncorrect,
    loadNext,
    redo,
    skip,
    showSolution,
  } = useProblems();
  const finished = status === 'solved' || status === 'failed';
  const solutionActionLabel =
    solutionHintStage === 'piece' ? 'Show arrow' : solutionHintStage === 'arrow' ? 'Play move' : 'Show solution';
  const solvedPercent = stats.attempted > 0 ? (stats.solved / stats.attempted) * 100 : 0;
  const totalMoves = problem ? Math.ceil(problem.solution.length / 2) : 0;
  const completedMoves = Math.ceil(solutionIndex / 2);
  const themeRows = useMemo(
    () =>
      Object.entries(stats.themes)
        .filter(
          ([name, value]) =>
            value.attempts > 0 &&
            !['oneMove', 'short', 'long', 'veryLong', 'crushing', 'advantage', 'equality'].includes(name),
        )
        .map(([name, value]) => ({ name, ...value, accuracy: value.solved / value.attempts }))
        .sort((a, b) => b.attempts - a.attempts || a.name.localeCompare(b.name)),
    [stats.themes],
  );
  const established = themeRows.filter((row) => row.attempts >= 3);
  const insightCount = Math.min(3, Math.floor(established.length / 2));
  const strengths = [...established]
    .sort((a, b) => b.accuracy - a.accuracy || a.totalResponseMs / a.attempts - b.totalResponseMs / b.attempts)
    .slice(0, insightCount);
  const weaknesses = [...established]
    .sort((a, b) => a.accuracy - b.accuracy || b.totalResponseMs / b.attempts - a.totalResponseMs / a.attempts)
    .filter((row) => !strengths.some((strong) => strong.name === row.name))
    .slice(0, insightCount);

  return (
    <div className="flex flex-col gap-5 pb-2">
      <section aria-label="Problem progress">
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 py-0.5 text-[13px]">
            <span className="text-(--text-soft)">Puzzle rating</span>
            <span className="flex items-baseline gap-2">
              <strong className="text-[25px] font-semibold leading-none tabular-nums text-(--text)">
                {stats.rating}
              </strong>
              {lastAttempt && (
                <span
                  className={`text-[13px] font-semibold tabular-nums ${lastAttempt.ratingDelta < 0 ? 'text-(--danger)' : 'text-(--positive)'}`}
                >
                  {lastAttempt.ratingDelta > 0 ? '+' : ''}
                  {lastAttempt.ratingDelta}
                </span>
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-0.5 text-[13px]">
            <span className="text-(--text-soft)">Points</span>
            <strong className="font-medium tabular-nums text-(--accent)">{stats.points}</strong>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-0.5 text-[13px]">
            <span className="text-(--text-soft)">First try</span>
            <strong className="font-medium tabular-nums text-(--text)">
              {stats.solved}/{stats.attempted} · {Math.round(solvedPercent)}%
            </strong>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-0.5 text-[13px]">
            <span className="text-(--text-soft)">Streak</span>
            <strong className="font-medium tabular-nums text-(--text)">
              {stats.streak} <span className="font-normal text-(--text-muted)">· best {stats.bestStreak}</span>
            </strong>
          </div>
        </div>
        <div className="mt-2">
          <PanelProgressBar label="Problems solved" value={solvedPercent} />
        </div>
      </section>

      {storageError && (
        <div
          role="alert"
          className="rounded-lg border border-(--danger-border) bg-(--danger-bg) p-3 text-[13px] leading-5 text-(--danger)"
        >
          {storageError}
          {!storageReady && (
            <div className="mt-3">
              <PanelActionButton onClick={resetSavedProgress} variant="danger">
                Reset saved progress
              </PanelActionButton>
            </div>
          )}
        </div>
      )}

      {(status === 'loading' || error || problem) && (
        <section aria-label="Current problem" className="flex flex-col gap-3">
          {status === 'loading' && (
            <p role="status" className="text-[13px] text-(--text-soft)">
              Loading a problem…
            </p>
          )}
          {error && (
            <div role="alert" className="text-[13px] leading-5 text-(--danger)">
              {error}
            </div>
          )}
          {status === 'idle' && error && <RetryProblemButton onClick={() => void loadNext()} retryAt={retryAt} />}

          {problem && status !== 'loading' && status !== 'idle' && !finished && (
            <>
              <div className="flex items-center justify-between text-[13px] text-(--text-soft)" role="status">
                <span
                  className={
                    status === 'opponent' ? 'text-(--positive)' : status === 'incorrect' ? 'text-(--danger)' : undefined
                  }
                >
                  {status === 'opponent'
                    ? 'Correct'
                    : status === 'incorrect'
                      ? 'Incorrect'
                      : status === 'revealing'
                        ? 'Solution'
                        : 'Your move'}
                </span>
                <span className="tabular-nums">
                  {completedMoves}/{totalMoves} moves
                </span>
              </div>
              <PanelProgressBar label="Current problem moves completed" value={(completedMoves / totalMoves) * 100} />
              <div className="flex items-center justify-between gap-3 text-[12px] text-(--text-muted)">
                <span>Rating {problem.rating}</span>
                <span>{mistakes > 0 ? `${mistakes} ${mistakes === 1 ? 'retry' : 'retries'}` : null}</span>
              </div>
              {status === 'incorrect' && lastAttempt && (
                <div
                  className="rounded-lg border border-(--danger-border) bg-(--danger-bg) p-3 text-(--danger)"
                  role="status"
                >
                  <div className="flex items-center justify-between gap-3">
                    <strong className="text-[15px] font-semibold">Incorrect</strong>
                    <strong className="text-[19px] font-semibold tabular-nums">{lastAttempt.ratingDelta} rating</strong>
                  </div>
                  <div className="mt-1 text-[12px] tabular-nums text-(--text-soft)">
                    {formatClock(lastAttempt.responseMs)} · First attempt
                  </div>
                </div>
              )}
              {status === 'incorrect' || (status === 'revealing' && solutionStartedFromIncorrect) ? (
                <div className="grid grid-cols-2 gap-2">
                  {status === 'incorrect' ? (
                    <PanelActionButton onClick={redo} variant="danger">
                      Redo
                    </PanelActionButton>
                  ) : (
                    <PanelActionButton onClick={() => void loadNext()} variant="neutral">
                      Next problem
                    </PanelActionButton>
                  )}
                  <PanelActionButton
                    disabled={solutionHintStage === 'opponent'}
                    onClick={showSolution}
                    variant="accent"
                  >
                    {solutionActionLabel}
                  </PanelActionButton>
                </div>
              ) : (
                <div className="flex w-full flex-col gap-2">
                  <PanelActionButton
                    disabled={status === 'opponent' || solutionHintStage === 'opponent'}
                    onClick={showSolution}
                    variant="accent"
                  >
                    {solutionActionLabel}
                  </PanelActionButton>
                  {status === 'revealing' ? (
                    <PanelActionButton onClick={() => void loadNext()} variant="neutral">
                      Next problem
                    </PanelActionButton>
                  ) : (
                    <PanelActionButton disabled={status !== 'playing'} onClick={skip} variant="neutral">
                      Skip
                    </PanelActionButton>
                  )}
                </div>
              )}
            </>
          )}

          {finished && problem && lastAttempt && (
            <>
              <div
                role="status"
                className={`rounded-lg border p-3 ${status === 'solved' ? 'border-(--positive-border) bg-(--positive-bg)' : 'border-(--danger-border) bg-(--danger-bg)'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <strong
                    className={`text-[17px] font-semibold ${status === 'solved' ? 'text-(--positive)' : 'text-(--danger)'}`}
                  >
                    {status === 'solved' ? '✓ Solved' : '✕ Missed'}
                  </strong>
                  <strong
                    className={`text-[21px] font-semibold tabular-nums ${lastAttempt.ratingDelta < 0 ? 'text-(--danger)' : 'text-(--positive)'}`}
                  >
                    {lastAttempt.ratingDelta > 0 ? '+' : ''}
                    {lastAttempt.ratingDelta}
                  </strong>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
                  <span className="text-(--text-muted)">Puzzle rating</span>
                  <span className="text-right tabular-nums text-(--text)">{problem.rating}</span>
                  <span className="text-(--text-muted)">Target time</span>
                  <span className="text-right tabular-nums text-(--text)">
                    {formatClock(getProblemTargetSeconds(startingRating, problem.rating) * 1000)}
                  </span>
                  <span className="text-(--text-muted)">Thinking time</span>
                  <span className="text-right tabular-nums text-(--text)">
                    {formatClock(status === 'solved' && !lastAttempt.correct ? elapsedMs : lastAttempt.responseMs)}
                  </span>
                  <span className="text-(--text-muted)">Points</span>
                  <span className="text-right tabular-nums text-(--text)">
                    {lastAttempt.points > 0 ? '+' : ''}
                    {lastAttempt.points}
                  </span>
                </div>
              </div>
              <PanelActionButton onClick={() => void loadNext()} variant="primary">
                Next problem
              </PanelActionButton>
              {!solutionShown && (
                <PanelActionButton disabled={solutionHintStage === 'opponent'} onClick={showSolution} variant="accent">
                  {solutionActionLabel}
                </PanelActionButton>
              )}
              {solutionShown && (
                <p className="font-mono text-[12px] leading-6 text-(--text-soft)">{solutionSan.join(' · ')}</p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {problem.themes.map((name) => (
                  <span
                    className="rounded-md border border-(--border) px-2 py-1 text-[11px] text-(--text-soft)"
                    key={name}
                  >
                    {getProblemThemeLabel(name)}
                  </span>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {established.length >= 2 && (
        <section aria-label="Strengths and weaknesses">
          <h2 className="text-[15px] font-medium text-(--text)">Strengths and weaknesses</h2>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <ThemeList title="Strongest" rows={strengths} />
            <ThemeList title="To practice" rows={weaknesses} />
          </div>
        </section>
      )}

      {themeRows.length > 0 && (
        <section aria-label="Theme breakdown">
          <h2 className="text-[15px] font-medium text-(--text)">Category breakdown</h2>
          <div className="mt-3 flex flex-col gap-2">
            {themeRows.map((row) => (
              <div className="flex flex-col gap-1.5 py-2.5 text-[12px]" key={row.name}>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-(--text-soft)" title={getProblemThemeLabel(row.name)}>
                    {getProblemThemeLabel(row.name)}
                  </span>
                  <span className="shrink-0 tabular-nums text-(--text-muted)">
                    {row.solved}/{row.attempts} · {Math.round(row.accuracy * 100)}% ·{' '}
                    {formatSeconds(row.totalResponseMs / row.attempts)}
                  </span>
                </div>
                <PanelProgressBar label={`${getProblemThemeLabel(row.name)} accuracy`} value={row.accuracy * 100} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ThemeList({ title, rows }: { title: string; rows: { name: string; attempts: number; accuracy: number }[] }) {
  return (
    <div>
      <h3 className="text-[11px] uppercase tracking-[0.12em] text-(--text-muted)">{title}</h3>
      <div className="mt-2 space-y-3">
        {rows.map((row) => (
          <div className="flex flex-col gap-1.5" key={row.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
              <span className="text-(--text-soft)">{getProblemThemeLabel(row.name)}</span>
              <span className="tabular-nums text-(--text-muted)">
                {Math.round(row.accuracy * 100)}% · {row.attempts}
              </span>
            </div>
            <PanelProgressBar label={`${getProblemThemeLabel(row.name)} accuracy`} value={row.accuracy * 100} />
          </div>
        ))}
      </div>
    </div>
  );
}
