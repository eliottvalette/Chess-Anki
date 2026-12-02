import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchRecentGames, fetchRecentGamesAcrossTimeClasses, toGameSummary } from './chesscom.ts';

test('recent game summaries retain both Chess.com accuracies in board order', () => {
  const game = {
    url: 'https://www.chess.com/game/live/123',
    pgn: '[Result "0-1"]',
    white: { username: 'opponent', result: 'resigned' },
    black: { username: 'player', result: 'win' },
    accuracies: { white: 82.36, black: 91.47 },
  };
  const summary = toGameSummary(game, 'player');
  assert.deepEqual(summary.accuracies, { white: 82.36, black: 91.47 });
  assert.equal(summary.playerColor, 'black');
  assert.equal(summary.outcome, 'win');
  assert.deepEqual(toGameSummary({ ...game, accuracies: null }, 'player').accuracies, { white: null, black: null });
});

test('monthly Chess.com archives bypass the Next.js data cache and use the bounded memory cache', async (t) => {
  const originalFetch = globalThis.fetch;
  const archiveUrl = 'https://api.chess.com/pub/player/cache-test/games/2099/12';
  const requests = [];

  globalThis.fetch = async (url, options) => {
    requests.push({ options, url: String(url) });
    return new Response(JSON.stringify({ games: [] }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const input = {
    archives: [archiveUrl],
    count: 10,
    timeClass: 'blitz',
    username: 'cache-test',
  };

  await fetchRecentGames(input);
  await fetchRecentGames(input);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(requests[0].options.next, undefined);
});

test('the Lines sample takes the newest distinct bullet and blitz games together without per-class quotas', async (t) => {
  const index = 'https://api.chess.com/pub/player/lines-test/games/archives';
  const months = ['09', '10', '11', '12'].map((month) => index.replace('archives', `2099/${month}`));
  const game = (id, end_time, time_class) => ({
    url: `https://www.chess.com/game/live/${id}`,
    end_time,
    time_class,
    white: { username: 'lines-test' },
  });
  const bullet = game('b1', 12, 'bullet');
  const blitz = game('z1', 11, 'blitz');
  const responses = new Map([
    [index, { archives: months }],
    [months[3], { games: [blitz, game('b2', 13, 'bullet'), game('r1', 14, 'rapid'), bullet] }],
    [months[2], { games: [bullet, game('b3', 10, 'bullet'), blitz, game('z2', 9, 'blitz')] }],
  ]);
  const requests = [];
  let active = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    assert.equal(++active, 1);
    await Promise.resolve();
    active -= 1;
    assert.ok(responses.has(url));
    return Response.json(responses.get(url));
  });

  const games = await fetchRecentGamesAcrossTimeClasses({
    username: 'lines-test',
    timeClasses: ['bullet', 'blitz'],
    count: 4,
    signal: new AbortController().signal,
  });
  assert.deepEqual(requests, [index, months[3], months[2]]);
  assert.deepEqual(
    games.map((game) => game.url.split('/').at(-1)),
    ['b2', 'b1', 'z1', 'b3'],
  );
});

test('a stalled Chess.com archive response body reports the failing archive and frees it for retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const archive = 'https://api.chess.com/pub/player/slow-body/games/2099/12';
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    if (++requests > 1) return Response.json({ games: [] });
    return {
      ok: true,
      json: () =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    };
  });
  const input = { archives: [archive], count: 1, timeClass: 'blitz', username: 'slow-body' };
  const failure = assert.rejects(fetchRecentGames(input), { message: `Chess.com request timed out for ${archive}` });
  await Promise.resolve();
  t.mock.timers.tick(8_000);
  await failure;
  assert.deepEqual((await fetchRecentGames(input)).games, []);
  assert.equal(requests, 2);
});
