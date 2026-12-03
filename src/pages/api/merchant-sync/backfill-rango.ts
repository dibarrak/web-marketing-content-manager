/**
 * POST /api/merchant-sync/backfill-rango   body: { dryRun?: boolean }
 *
 * Fills the derived "Rango" field on Merchants items that have no value.
 *
 * Retroactive counterpart to the sync, which from now on writes Rango on
 * every Alta and reconciles it on every Actualización. Deliberately only
 * touches items whose Rango is EMPTY: a handful of items carry a
 * hand-entered value that disagrees with the rule (see `@lib/merchant-sync/rango`),
 * and overwriting someone's manual filing is not this route's call.
 *
 * Writes to the STAGED endpoint, like the rest of the sync — the site still
 * has to be published afterwards.
 *
 * One request cannot finish the job: listing the ~5.4k-item collection alone
 * costs ~54 of Webflow's 150 calls/min, so the route patches what fits in its
 * budget and reports `remaining`. The client calls it again until that is 0.
 */
import type { APIRoute } from 'astro';
import { isAdmin } from '@lib/authz';
import { MERCHANT_SYNC } from '@lib/config/sites';
import { getWebflow, WebflowApiError } from '@lib/webflow';
import { rangoFor, RANGO_FIELD } from '@lib/merchant-sync/rango';
import { listAllItems, withRetry, requestDeadline } from '@lib/merchant-sync/webflow';
import { logAudit } from '@lib/audit';
import { webflowErrorResponse } from '@lib/webflow/error-response';

export const prerender = false;

/** Patches run a few at a time: ~90 sequential PATCHes would not fit the budget. */
const WRITE_CONCURRENCY = 5;
/** Kept under Webflow's per-minute quota once the ~54 listing calls are paid. */
const MAX_WRITES_PER_REQUEST = 80;

interface Patched {
  itemId: string;
  merchantId: string;
  name: string;
  rango: string;
  ok: boolean;
  error?: string;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user;
  if (!user) return new Response('Unauthorized', { status: 401 });
  if (!isAdmin(user)) return new Response('Forbidden', { status: 403 });

  const body = (await request.json().catch(() => null)) as { dryRun?: unknown } | null;
  const dryRun = body?.dryRun === true;

  const env = locals.runtime.env;
  const { merchantsCollectionId, siteId, workspace } = MERCHANT_SYNC;
  const wf = getWebflow(env, workspace);
  const retry = { deadlineAt: requestDeadline() };

  let candidates: { itemId: string; merchantId: string; name: string; rango: string }[];
  let total: number;
  let unnamed = 0;
  try {
    const items = await listAllItems(wf, merchantsCollectionId, retry);
    total = items.length;
    candidates = [];
    for (const it of items) {
      if (String(it.fieldData[RANGO_FIELD] ?? '').trim() !== '') continue;
      const name = String(it.fieldData.name ?? '');
      const rango = rangoFor(name);
      // A blank name has no bucket; counted and skipped rather than guessed.
      if (!rango) {
        unnamed++;
        continue;
      }
      candidates.push({
        itemId: it.id,
        merchantId: String(it.fieldData[MERCHANT_SYNC.merchantIdFieldSlug] ?? ''),
        name,
        rango,
      });
    }
  } catch (err) {
    return webflowErrorResponse(err);
  }

  if (dryRun) {
    return Response.json({
      total,
      missing: candidates.length,
      unnamed,
      updated: 0,
      remaining: candidates.length,
      results: candidates.slice(0, 200),
    });
  }

  const batch = candidates.slice(0, MAX_WRITES_PER_REQUEST);
  const results: Patched[] = [];

  for (let i = 0; i < batch.length; i += WRITE_CONCURRENCY) {
    // Stop cleanly instead of being killed by the gateway — whatever is left
    // is reported as `remaining` and picked up by the next call.
    if (Date.now() >= retry.deadlineAt) break;
    const slice = batch.slice(i, i + WRITE_CONCURRENCY);
    const settled = await Promise.all(
      slice.map(async (c): Promise<Patched> => {
        try {
          await withRetry(
            () => wf.collections.update(merchantsCollectionId, c.itemId, { [RANGO_FIELD]: c.rango }),
            retry,
          );
          return { ...c, ok: true };
        } catch (err) {
          const message =
            err instanceof WebflowApiError
              ? err.status === 429
                ? 'Rate limit de Webflow; se reintentará.'
                : err.message
              : err instanceof Error
                ? err.message
                : 'Error desconocido.';
          return { ...c, ok: false, error: message };
        }
      }),
    );
    results.push(...settled);
  }

  const updated = results.filter((r) => r.ok);
  if (updated.length > 0) {
    // One journal entry for the whole pass, not 80: this is a bulk maintenance
    // action on a derived field, and 80 D1 inserts would not fit the budget.
    await logAudit(env, {
      userId: user.id,
      userEmail: user.email,
      action: 'update',
      siteId,
      collectionId: merchantsCollectionId,
      diff: {
        source: 'merchant-sync/backfill-rango',
        field: RANGO_FIELD,
        count: updated.length,
        items: updated.map((r) => ({ merchantId: r.merchantId, name: r.name, rango: r.rango })),
      },
    });
  }

  return Response.json({
    total,
    missing: candidates.length,
    unnamed,
    updated: updated.length,
    remaining: candidates.length - updated.length,
    results: results.filter((r) => !r.ok),
  });
};
