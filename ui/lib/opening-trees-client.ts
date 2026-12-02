'use client';

import { AsyncTtlCache } from './async-ttl-cache.ts';

const openingTreesRequestCache = new AsyncTtlCache<string, unknown>({ maxEntries: 32, ttlMs: 15_000 });
const OPENING_TREES_REQUEST_TIMEOUT_MS = 12_000;
const PUBLIC_OPENING_TREES_REQUEST_TIMEOUT_MS = 55_000;

export async function requestOpeningTreesJson<Payload>(url: string): Promise<Payload> {
  const result = await openingTreesRequestCache.get(url, async () => {
    const username = new URLSearchParams(url.split('?')[1]).get('username')?.trim();
    const timeoutMs = username ? PUBLIC_OPENING_TREES_REQUEST_TIMEOUT_MS : OPENING_TREES_REQUEST_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? `Opening trees request failed: HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`Opening trees request timed out after ${timeoutMs / 1000}s.`);
      }

      throw error;
    } finally {
      globalThis.clearTimeout(timer);
    }
  });

  return result.value as Payload;
}

export function invalidateOpeningTreesClientCache(): void {
  openingTreesRequestCache.clear();
}

export type SavedOpeningAttempt = {
  treeId: string;
  nodeId: string;
  correct: boolean;
  masteryScore: number;
  applied: boolean;
};

export async function saveOpeningAttempt(attempt: { attemptId: string; nodeId: string; correct: boolean }) {
  const response = await fetch('/api/opening-trees', {
    method: 'POST',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(OPENING_TREES_REQUEST_TIMEOUT_MS),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'attempt', ...attempt }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error ?? `Opening attempt failed: HTTP ${response.status}`);
  }
  const payload = await response.json();
  if (
    payload?.nodeId !== attempt.nodeId ||
    !Number.isInteger(payload.masteryScore) ||
    payload.masteryScore < 0 ||
    payload.masteryScore > 100 ||
    typeof payload.applied !== 'boolean'
  ) {
    throw new Error('Invalid opening attempt confirmation.');
  }
  invalidateOpeningTreesClientCache();
  return { nodeId: attempt.nodeId, masteryScore: payload.masteryScore as number, applied: payload.applied as boolean };
}
