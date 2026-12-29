'use client';

import { useMemo } from 'react';
import { getProblemThemeLabel, PROBLEM_THEMES } from '@/lib/problems';
import { useProblems } from './ProblemsContext';

function formatSeconds(ms: number) {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

export function ProblemsPanel() {
  const {
    stats,
    storageReady,
    storageError,
    resetSavedProgress,
    theme,
    setTheme,
    problem,
    status,
    error,
    solutionIndex,
    lastAttempt,
    mistakes,
    wrongMove,
    solutionShown,
    solutionSan,
    loadNext,
    skip,
    showSolution,
  } = useProblems();
  const finished = status === 'solved' || status === 'failed';
  const themeRows = useMemo(
    () =>
      Object.entries(stats.themes)
        .filter(
          ([name]) => !['oneMove', 'short', 'long', 'veryLong', 'crushing', 'advantage', 'equality'].includes(name),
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
      <header className="border-b border-(--border-soft) pb-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[19px] font-semibold tracking-tight text-(--text)">Problems</h1>
          </div>
          <span className="rounded-md border border-(--border) px-2 py-1 text-[11px] text-(--text-soft)">
            Lichess puzzles
          </span>
        </div>
      </header>

      <section
        aria-label="Problem progress"
        className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-(--border-soft) pb-5"
      >
        <div>
          <p className="text-[11px] uppercase tracking-[0.12em] text-(--text-muted)">Puzzle rating</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums text-(--text)">{stats.rating}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.12em] text-(--text-muted)">Points</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums text-(--accent)">{stats.points}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.12em] text-(--text-muted)">Solved</p>
          <p className="mt-1 text-sm tabular-nums text-(--text)">
            {stats.solved} / {stats.attempted}
            {stats.attempted > 0 ? ` · ${Math.round((100 * stats.solved) / stats.attempted)}%` : ''}
          </p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.12em] text-(--text-muted)">Streak</p>
          <p className="mt-1 text-sm tabular-nums text-(--text)">
            {stats.streak} <span className="text-(--text-muted)">· best {stats.bestStreak}</span>
          </p>
        </div>
      </section>

      {storageError && (
        <div
          role="alert"
          className="rounded-lg border border-[rgba(225,120,120,0.35)] bg-[rgba(225,120,120,0.08)] p-3 text-[13px] leading-5 text-(--danger)"
        >
          {storageError}
          {!storageReady && (
            <button className="mt-2 block underline focus-visible:outline-2" onClick={resetSavedProgress} type="button">
              Reset saved progress
            </button>
          )}
        </div>
      )}

      <section aria-label="Current problem" className="flex flex-col gap-3 border-b border-(--border-soft) pb-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-medium text-(--text)">Current problem</h2>
          {problem && <span className="font-mono text-[12px] text-(--text-muted)">#{problem.id}</span>}
        </div>
        <label className="flex flex-col gap-1.5 text-[12px] text-(--text-soft)" htmlFor="problem-theme">
          Next category
          <select
            className="h-10 w-full rounded-lg border border-(--border) bg-(--surface) px-3 text-[13px] text-(--text) focus-visible:outline-2 focus-visible:outline-(--accent)"
            id="problem-theme"
            onChange={(event) => setTheme(event.target.value as typeof theme)}
            value={theme}
          >
            {['All', 'Tactics', 'Mate', 'Game phase'].map((group) => (
              <optgroup key={group} label={group}>
                {PROBLEM_THEMES.filter((entry) => entry.group === group).map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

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
        {status === 'idle' && error && (
          <button
            className="h-10 rounded-lg bg-(--accent) px-4 text-sm font-medium text-[#050B08] hover:bg-(--accent-strong) focus-visible:outline-2 focus-visible:outline-(--text)"
            onClick={() => void loadNext()}
            type="button"
          >
            Try again
          </button>
        )}

        {problem && !finished && (
          <>
            <div className="flex items-center justify-between text-[13px] text-(--text-soft)" role="status">
              <span className={wrongMove ? 'text-(--danger)' : undefined}>
                {status === 'opponent' ? 'Opponent is moving…' : wrongMove ? 'Wrong move · Retry' : 'Your move'}
              </span>
              <span className="tabular-nums">
                {Math.floor(solutionIndex / 2) + 1} / {Math.ceil(problem.solution.length / 2)} moves
              </span>
            </div>
            <p className="text-[12px] text-(--text-muted)">
              Rating {problem.rating} · {problem.fen.split(' ')[1] === 'b' ? 'Black' : 'White'} to move
              {mistakes > 0 ? ` · ${mistakes} ${mistakes === 1 ? 'retry' : 'retries'}` : ''}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <button
                className="text-[12px] text-(--text-muted) underline-offset-2 hover:text-(--text-soft) hover:underline focus-visible:outline-2 focus-visible:outline-(--accent) disabled:opacity-40"
                disabled={status !== 'playing'}
                onClick={skip}
                type="button"
              >
                Skip
              </button>
              <button
                className="text-[12px] text-(--text-muted) underline-offset-2 hover:text-(--text-soft) hover:underline focus-visible:outline-2 focus-visible:outline-(--accent) disabled:opacity-40"
                disabled={status !== 'playing'}
                onClick={showSolution}
                type="button"
              >
                Show solution
              </button>
            </div>
          </>
        )}

        {finished && problem && lastAttempt && (
          <>
            <div
              role="status"
              className={`rounded-lg border p-3 text-[13px] ${lastAttempt.correct ? 'border-[rgba(138,227,193,0.25)] bg-[rgba(138,227,193,0.07)] text-(--positive)' : 'border-[rgba(225,120,120,0.25)] bg-[rgba(225,120,120,0.07)] text-(--danger)'}`}
            >
              <p className="font-medium">
                {lastAttempt.correct ? 'Solved' : 'Missed'}
                {lastAttempt.mistakes
                  ? ` · ${lastAttempt.mistakes} ${lastAttempt.mistakes === 1 ? 'retry' : 'retries'}`
                  : ''}
              </p>
              <p className="mt-1 tabular-nums">
                {lastAttempt.points > 0 ? `+${lastAttempt.points} points · ` : ''}
                {lastAttempt.ratingDelta >= 0 ? '+' : ''}
                {lastAttempt.ratingDelta} rating · {formatSeconds(lastAttempt.responseMs)}
              </p>
            </div>
            <button
              className="h-10 rounded-lg bg-(--accent) px-4 text-sm font-medium text-[#050B08] hover:bg-(--accent-strong) focus-visible:outline-2 focus-visible:outline-(--text)"
              onClick={() => void loadNext()}
              type="button"
            >
              Next problem
            </button>
            <button
              className="self-start text-[13px] text-(--text-soft) underline-offset-2 hover:text-(--text) hover:underline focus-visible:outline-2 focus-visible:outline-(--accent)"
              onClick={showSolution}
              type="button"
            >
              {solutionShown ? 'Solution shown on board' : 'Show solution on board'}
            </button>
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
            <a
              className="self-start text-[12px] text-(--text-muted) underline-offset-2 hover:text-(--text) hover:underline"
              href={problem.sourceUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              View source on Lichess ↗
            </a>
          </>
        )}
      </section>

      {established.length >= 2 && (
        <section aria-label="Strengths and weaknesses" className="border-b border-(--border-soft) pb-5">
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
          <div className="mt-3 divide-y divide-(--border-soft)">
            {themeRows.map((row) => (
              <div className="flex items-center justify-between gap-3 py-2.5 text-[12px]" key={row.name}>
                <span className="min-w-0 truncate text-(--text-soft)" title={getProblemThemeLabel(row.name)}>
                  {getProblemThemeLabel(row.name)}
                </span>
                <span className="shrink-0 tabular-nums text-(--text-muted)">
                  {row.solved}/{row.attempts} · {Math.round(row.accuracy * 100)}% ·{' '}
                  {formatSeconds(row.totalResponseMs / row.attempts)}
                </span>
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
      <div className="mt-2 space-y-2">
        {rows.map((row) => (
          <p className="text-[12px] text-(--text-soft)" key={row.name}>
            {getProblemThemeLabel(row.name)}{' '}
            <span className="text-(--text-muted)">
              {Math.round(row.accuracy * 100)}% · {row.attempts}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}
