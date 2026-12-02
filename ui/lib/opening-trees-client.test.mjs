import assert from 'node:assert/strict';
import test from 'node:test';

import {
  invalidateOpeningTreesClientCache,
  requestOpeningTreesJson,
  saveOpeningAttempt,
} from './opening-trees-client.ts';

test('requestOpeningTreesJson deduplicates concurrent GET requests', async (context) => {
  invalidateOpeningTreesClientCache();
  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    fetchCount += 1;
    await Promise.resolve();
    return new Response(JSON.stringify({ trees: ['cached'] }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    });
  };

  const [first, second] = await Promise.all([
    requestOpeningTreesJson('/api/opening-trees?browsePly=4'),
    requestOpeningTreesJson('/api/opening-trees?browsePly=4'),
  ]);

  assert.equal(fetchCount, 1);
  assert.deepEqual(first, { trees: ['cached'] });
  assert.deepEqual(second, first);
});

test('requestOpeningTreesJson retries after an HTTP failure', async (context) => {
  invalidateOpeningTreesClientCache();
  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify(fetchCount === 1 ? { error: 'temporary' } : { tree: { id: 'ok' } }), {
      headers: { 'content-type': 'application/json' },
      status: fetchCount === 1 ? 503 : 200,
    });
  };

  await assert.rejects(requestOpeningTreesJson('/api/opening-trees?treeId=test'), /temporary/);
  assert.deepEqual(await requestOpeningTreesJson('/api/opening-trees?treeId=test'), { tree: { id: 'ok' } });
  assert.equal(fetchCount, 2);
});

test('public Lines can complete after 12 seconds while the response body is still loading', async (context) => {
  invalidateOpeningTreesClientCache();
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let finish;
  context.mock.method(globalThis, 'fetch', async (_url, { signal }) => ({
    ok: true,
    json: () =>
      new Promise((resolve, reject) => {
        finish = resolve;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
  }));

  const first = requestOpeningTreesJson('/api/opening-trees?username=player&browsePly=4');
  await Promise.resolve();
  context.mock.timers.tick(13_000);
  finish({ trees: [] });
  assert.deepEqual(await first, { trees: [] });

  const retry = requestOpeningTreesJson('/api/opening-trees?username=player&browsePly=5');
  const timeout = assert.rejects(retry, /timed out after 55s/);
  await Promise.resolve();
  context.mock.timers.tick(55_000);
  await timeout;
});

test('attempts invalidate cached mastery only after a valid confirmation', async (context) => {
  invalidateOpeningTreesClientCache();
  const attempt = { nodeId: 'castle', attemptId: 'a1', correct: true };
  let reads = 0;
  let confirmation;
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method !== 'POST') return Response.json(++reads);
    assert.deepEqual(JSON.parse(options.body), { action: 'attempt', ...attempt });
    return confirmation;
  });
  const url = '/api/opening-trees?treeId=test';
  assert.equal(await requestOpeningTreesJson(url), 1);
  confirmation = Response.json({ error: 'Database unavailable' }, { status: 503 });
  await assert.rejects(saveOpeningAttempt(attempt), /Database unavailable/);
  confirmation = Response.json({ nodeId: 'castle', masteryScore: null, applied: true });
  await assert.rejects(saveOpeningAttempt(attempt), /Invalid opening attempt confirmation/);
  assert.equal(await requestOpeningTreesJson(url), 1);
  for (const applied of [true, false]) {
    const result = { nodeId: 'castle', masteryScore: 18, applied };
    confirmation = Response.json(result);
    assert.deepEqual(await saveOpeningAttempt(attempt), result);
  }
  assert.equal(await requestOpeningTreesJson(url), 2);
});
