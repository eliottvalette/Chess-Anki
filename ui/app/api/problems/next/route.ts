import { NextResponse } from 'next/server';
import { PROBLEM_DIFFICULTIES, PROBLEM_THEMES, parseProblem } from '@/lib/problems';

export const runtime = 'nodejs';

function problemResponse(body: object, status = 200) {
  const result = NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  result.cookies.set('chess_training_session', '', { path: '/', maxAge: 0 });
  return result;
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const difficulty = search.get('difficulty') ?? 'normal';
  const theme = search.get('theme') ?? 'mix';
  if (!PROBLEM_DIFFICULTIES.some((entry) => entry === difficulty)) {
    return problemResponse({ error: `Unsupported problem difficulty: ${difficulty}.` }, 400);
  }
  if (!PROBLEM_THEMES.some((entry) => entry.id === theme)) {
    return problemResponse({ error: `Unsupported problem theme: ${theme}.` }, 400);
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
      return problemResponse({ error: 'Lichess is rate limiting puzzle requests. Wait a minute and try again.' }, 429);
    }
    if (!response.ok) {
      return problemResponse({ error: `Lichess puzzle request failed (${response.status}).` }, 502);
    }
    const problem = parseProblem(await response.json());
    return problemResponse({ problem });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown puzzle request error.';
    return problemResponse({ error: `Unable to load a Lichess puzzle: ${message}` }, 502);
  }
}
