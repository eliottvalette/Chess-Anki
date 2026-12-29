import { NextResponse } from 'next/server';
import { PROBLEM_DIFFICULTIES, PROBLEM_THEMES, parseProblem } from '@/lib/problems';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const difficulty = search.get('difficulty') ?? 'normal';
  const theme = search.get('theme') ?? 'mix';
  if (!PROBLEM_DIFFICULTIES.some((entry) => entry === difficulty)) {
    return NextResponse.json({ error: `Unsupported problem difficulty: ${difficulty}.` }, { status: 400 });
  }
  if (!PROBLEM_THEMES.some((entry) => entry.id === theme)) {
    return NextResponse.json({ error: `Unsupported problem theme: ${theme}.` }, { status: 400 });
  }

  const upstreamUrl = new URL('https://lichess.org/api/puzzle/next');
  upstreamUrl.searchParams.set('difficulty', difficulty);
  if (theme !== 'mix') upstreamUrl.searchParams.set('angle', theme);

  try {
    const response = await fetch(upstreamUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'ChessLab-Problems/1.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status === 429) {
      return NextResponse.json(
        { error: 'Lichess is rate limiting puzzle requests. Wait a minute and try again.' },
        { status: 429 },
      );
    }
    if (!response.ok) {
      return NextResponse.json({ error: `Lichess puzzle request failed (${response.status}).` }, { status: 502 });
    }
    const problem = parseProblem(await response.json());
    return NextResponse.json({ problem }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown puzzle request error.';
    return NextResponse.json({ error: `Unable to load a Lichess puzzle: ${message}` }, { status: 502 });
  }
}
