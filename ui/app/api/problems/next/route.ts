import { NextResponse } from 'next/server';
import { PROBLEM_DIFFICULTIES, PROBLEM_THEMES } from '@/lib/problems';

export function GET(request: Request) {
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
  return NextResponse.redirect(upstreamUrl, { status: 307, headers: { 'Cache-Control': 'no-store' } });
}
