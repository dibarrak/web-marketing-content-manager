/**
 * Webflow I/O helpers shared by the merchant-sync preview/apply routes.
 */
import { WebflowApiError, type getWebflow } from '@lib/webflow';
import { F, type ExistingItem, type SlugOption } from './sync';

const MAX_RETRIES = 5;
const DEFAULT_RETRY_SECONDS = 3;
const MAX_RETRY_SECONDS = 60;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RetryOpts {
  /** Hard cap on a single wait, regardless of what Webflow asked for. */
  maxWaitSeconds?: number;
  /**
   * Absolute deadline (`Date.now()` ms) for the whole request. A wait that
   * would run past it is never attempted — the 429 is surfaced instead.
   */
  deadlineAt?: number;
}

/** Shared request budget: a deadline a little inside the gateway timeout. */
export const REQUEST_BUDGET_MS = 17_000;

export function requestDeadline(startedAt = Date.now()): number {
  return startedAt + REQUEST_BUDGET_MS;
}

/**
 * Retries a Webflow call on a 429, waiting the amount of time Webflow asked
 * for (Retry-After) instead of failing immediately — but only when the wait
 * still fits inside the caller's request budget (`deadlineAt`).
 *
 * Without that budget check the retry itself caused the outage it was meant
 * to absorb: Webflow answers a 429 with `Retry-After: 35`, so every attempt
 * slept the (then) 30s cap, woke up 5s too early, got another 429, and slept
 * again — up to ~150s inside a single request that the gateway kills at
 * ~20s. The caller saw a 504 and lost every row of the batch, including the
 * ones already written. Surfacing the 429 instead lets the row be reported
 * as failed and retried by the operator.
 *
 * A batch with many Baja rows can easily burn through Webflow's per-minute
 * quota — each cascade delete costs up to 5 API calls (unpublish + remove on
 * Tiendas, then get + unpublish + remove on the Merchant). Without this,
 * every call made during the resulting penalty window fails instantly, and
 * a whole block of consecutive rows silently drops (confirmed in production:
 * a batch of ~84 rows lost the ~50 rows made during a ~16s rate-limit
 * window, recovering once it reset).
 */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOpts = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof WebflowApiError) || err.status !== 429 || attempt >= MAX_RETRIES) {
        throw err;
      }
      const waitSeconds = Math.min(
        err.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS,
        MAX_RETRY_SECONDS,
      );
      // Callers on a short request deadline would rather surface the 429 than
      // sleep past the gateway timeout.
      if (opts.maxWaitSeconds !== undefined && waitSeconds > opts.maxWaitSeconds) throw err;
      if (opts.deadlineAt !== undefined && Date.now() + waitSeconds * 1000 >= opts.deadlineAt) {
        throw err;
      }
      await sleep(waitSeconds * 1000);
    }
  }
}

const LIST_CONCURRENCY = 8;

/**
 * Lists every item of a collection. The first page reports `pagination.total`,
 * so the remaining pages are fetched concurrently (a few at a time) instead of
 * one after another — sequential paging of the big Merchants/Tiendas
 * collections alone exceeded the ~20s gateway timeout (504) in production.
 *
 * Merchants is ~5.4k items and Tiendas ~4.8k (Dec 2026), i.e. ~54 and ~48
 * pages: at concurrency 4 that was still ~14 sequential rounds (~8s) per
 * collection, most of the request budget before a single row was written.
 */
export async function listAllItems(
  wf: ReturnType<typeof getWebflow>,
  collectionId: string,
  retry: RetryOpts = {},
): Promise<ExistingItem[]> {
  const limit = 100;
  const toItem = (it: Awaited<ReturnType<typeof wf.collections.list>>['items'][number]): ExistingItem => ({
    id: it.id,
    isDraft: it.isDraft ?? false,
    lastPublished: it.lastPublished ?? null,
    fieldData: it.fieldData as Record<string, unknown>,
  });

  const first = await withRetry(() => wf.collections.list(collectionId, { limit, offset: 0 }), retry);
  const pages: ExistingItem[][] = [(first.items ?? []).map(toItem)];
  const total = first.pagination?.total ?? pages[0].length;

  const offsets: number[] = [];
  for (let o = limit; o < total; o += limit) offsets.push(o);

  for (let i = 0; i < offsets.length; i += LIST_CONCURRENCY) {
    const batch = offsets.slice(i, i + LIST_CONCURRENCY);
    const results = await Promise.all(
      batch.map((offset) => withRetry(() => wf.collections.list(collectionId, { limit, offset }), retry)),
    );
    for (const page of results) pages.push((page.items ?? []).map(toItem));
  }
  return pages.flat();
}

export function bySlug(items: ExistingItem[]): Map<string, SlugOption> {
  const map = new Map<string, SlugOption>();
  for (const it of items) {
    const slug = String(it.fieldData.slug ?? '').toLowerCase();
    if (slug) map.set(slug, { id: it.id, name: String(it.fieldData.name ?? slug) });
  }
  return map;
}

export function byMerchantId(items: ExistingItem[]): Map<string, ExistingItem> {
  const map = new Map<string, ExistingItem>();
  for (const it of items) {
    const id = String(it.fieldData[F.merchantId] ?? '').trim();
    if (id && !map.has(id)) map.set(id, it);
  }
  return map;
}

export function tiendasByMerchantId(items: ExistingItem[]): Map<string, ExistingItem[]> {
  const map = new Map<string, ExistingItem[]>();
  for (const it of items) {
    const id = String(it.fieldData[F.merchantId] ?? '').trim();
    if (!id) continue;
    const list = map.get(id) ?? [];
    list.push(it);
    map.set(id, list);
  }
  return map;
}
