import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import {
  createOpeningSessionToken,
  hashOpeningPassword,
  hashOpeningSessionToken,
  normalizeOpeningUsername,
  OPENING_SESSION_COOKIE,
  parseOpeningSessionCookie,
  verifyOpeningPassword,
} from '@/lib/opening-profile';
import { createAdminClient } from '@/utils/supabase/admin';

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export async function GET() {
  const profile = await getOpeningProfileFromCookie();

  if (!profile) {
    return NextResponse.json({ profile: null });
  }

  return NextResponse.json({ profile: { id: profile.id, username: profile.username } });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { username?: unknown; password?: unknown };
  const username = normalizeOpeningUsername(body.username);
  const password = String(body.password ?? '');

  if (username.length < 3 || password.length < 4) {
    return NextResponse.json({ error: 'Username must be 3+ chars and password 4+ chars.' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: existing, error: readError } = await supabase
    .from('opening_profiles')
    .select('id,username,password_hash')
    .eq('username', username)
    .maybeSingle();

  if (readError) {
    return NextResponse.json({ error: readError.message }, { status: 500 });
  }

  let profile = existing;

  if (profile) {
    if (!verifyOpeningPassword(password, String(profile.password_hash))) {
      return NextResponse.json({ error: 'Wrong opening password.' }, { status: 401 });
    }
  } else {
    const { data: created, error: createError } = await supabase
      .from('opening_profiles')
      .insert({ username, password_hash: hashOpeningPassword(password) })
      .select('id,username,password_hash')
      .single();

    if (createError) {
      return NextResponse.json({ error: createError.message }, { status: 500 });
    }

    profile = created;
  }

  const token = createOpeningSessionToken();
  const tokenHash = hashOpeningSessionToken(token);
  const { error: sessionError } = await supabase
    .from('opening_profiles')
    .update({ session_token_hash: tokenHash, session_created_at: new Date().toISOString() })
    .eq('id', profile.id);

  if (sessionError) {
    return NextResponse.json({ error: sessionError.message }, { status: 500 });
  }

  const response = NextResponse.json({ profile: { id: profile.id, username: profile.username } });
  response.cookies.set(OPENING_SESSION_COOKIE, `${profile.id}.${token}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: COOKIE_MAX_AGE,
  });

  return response;
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(OPENING_SESSION_COOKIE);
  return NextResponse.json({ profile: null });
}

async function getOpeningProfileFromCookie() {
  const cookieStore = await cookies();
  const parsed = parseOpeningSessionCookie(cookieStore.get(OPENING_SESSION_COOKIE)?.value);

  if (!parsed) {
    return null;
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('opening_profiles')
    .select('id,username,session_token_hash')
    .eq('id', parsed.profileId)
    .maybeSingle();

  if (error) throw new Error(`Unable to load opening profile: ${error.message}`);
  if (!data?.session_token_hash) {
    return null;
  }

  return hashOpeningSessionToken(parsed.token) === data.session_token_hash ? data : null;
}
