/**
 * POST /api/merchant-sync/apply   body: { rows: string[][], merchantIds: string[] }
 *
 * Re-computes the diff server-side (never trusts a client-calculated diff)
 * and applies only the selected, actionable rows. Creates/updates are written
 * to the STAGED endpoint (not published) — publishing is a separate manual
 * step via PublishControls, same contract as Benefits sync.
 *
 * Deletes are a two-step cascade: the "Tiendas" landing page(s) referencing
 * the merchant must be removed before the Merchant item itself, or Webflow
 * refuses the delete. If the Tiendas removal fails, the Merchant is left
 * alone rather than deleting it and orphaning nothing — that row is reported
 * as failed instead.
 *
 * Every Webflow call goes through `withRetry` (see `@lib/merchant-sync/webflow`):
 * a batch with many Baja rows can burn through Webflow's per-minute rate
 * limit (each cascade delete costs up to 5 calls), and without a retry a
 * whole block of rows made during the resulting 429 window would silently
 * fail instead of just waiting it out. All of them share one `deadlineAt`,
 * so a 429 whose Retry-After exceeds the remaining budget is surfaced as a
 * failed row instead of sleeping the request into a 504.
 *
 * Rows execute grouped by action (create, then update, then delete) rather
 * than CSV order, so the cheap 1-call rows land before the expensive cascade
 * deletes exhaust the rate limit. Purely an execution-order detail — every
 * requested merchantId is still processed exactly once.
 */
import type { APIRoute } from "astro";
import { isAdmin } from "@lib/authz";
import { MERCHANT_SYNC } from "@lib/config/sites";
import { getWebflow, WebflowApiError } from "@lib/webflow";
import {
  computeMerchantDiff,
  hasDeleteRows,
  type ExistingItem,
  type MerchantEntry,
} from "@lib/merchant-sync/sync";
import {
  listAllItems,
  bySlug,
  byMerchantId,
  tiendasByMerchantId,
  withRetry,
  requestDeadline,
} from "@lib/merchant-sync/webflow";
import { logAudit } from "@lib/audit";
import { webflowErrorResponse } from "@lib/webflow/error-response";
import { BULK_ITEM_LIMIT } from "@lib/webflow/collections";

export const prerender = false;

interface ApplyResult {
  merchantId: string;
  name: string;
  action: "create" | "update" | "delete";
  ok: boolean;
  error?: string;
  /**
   * The row failed for a transient reason (rate limit / out of budget), not a
   * bad row — nothing was written, so the client can safely re-send it once
   * Webflow's per-minute quota resets.
   */
  retryable?: boolean;
}

const OUT_OF_TIME = new Error("Sin tiempo en este lote; se reintentará.");

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const CONFLICT_HINT =
  " — otro item de Webflow todavía lo referencia (p. ej. una landing de Tiendas sin merchant-id o un Comercio destacado). Quita esa referencia y vuelve a aplicar.";

function isConflict(err: unknown): boolean {
  return err instanceof WebflowApiError && err.status === 409;
}

function errorMessage(err: unknown): string {
  if (err instanceof WebflowApiError) {
    return err.status === 429
      ? "Rate limit de Webflow; reintenta en un momento."
      : err.message;
  }
  return err instanceof Error ? err.message : "Error desconocido.";
}

/**
 * Only a 429 is safe to replay blindly: the request never reached the item,
 * so re-sending the row cannot duplicate or double-delete anything.
 */
function isRetryable(err: unknown): boolean {
  return err instanceof WebflowApiError && err.status === 429;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user;
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(user)) return new Response("Forbidden", { status: 403 });

  const body = (await request.json().catch(() => null)) as {
    rows?: unknown;
    merchantIds?: unknown;
  } | null;
  const rows = Array.isArray(body?.rows) ? (body!.rows as string[][]) : null;
  const merchantIds = Array.isArray(body?.merchantIds)
    ? (body!.merchantIds as string[])
    : [];
  if (!rows) return Response.json({ error: "Falta rows." }, { status: 400 });
  if (merchantIds.length === 0) {
    return Response.json(
      { error: "No se seleccionaron merchants." },
      { status: 400 },
    );
  }

  const env = locals.runtime.env;
  const { merchantsCollectionId, tiendasCollectionId, siteId, workspace } =
    MERCHANT_SYNC;
  const wf = getWebflow(env, workspace);

  // Every Webflow call in this request shares one deadline, so a rate-limit
  // wait is only taken when it still fits — see `withRetry`.
  const retry = { deadlineAt: requestDeadline() };

  let entriesById: Map<string, MerchantEntry>;
  let merchantByItemId = new Map<string, ExistingItem>();
  let existingTiendas: Map<string, ExistingItem[]>;
  try {
    // Tiendas (~4.8k items, ~48 calls) is only needed for the cascade delete.
    const needsTiendas = hasDeleteRows(rows);
    const [categoryItems, channelItems, merchantItems, tiendaItems] =
      await Promise.all([
        listAllItems(wf, MERCHANT_SYNC.categoryCollectionId, retry),
        listAllItems(wf, MERCHANT_SYNC.channelCollectionId, retry),
        listAllItems(wf, merchantsCollectionId, retry),
        needsTiendas
          ? listAllItems(wf, tiendasCollectionId, retry)
          : Promise.resolve([] as ExistingItem[]),
      ]);
    existingTiendas = tiendasByMerchantId(tiendaItems);
    merchantByItemId = new Map(merchantItems.map((m) => [m.id, m]));
    const report = computeMerchantDiff(
      rows,
      byMerchantId(merchantItems),
      existingTiendas,
      bySlug(categoryItems),
      bySlug(channelItems),
    );
    if (report.headerError) {
      return Response.json({ error: report.headerError }, { status: 400 });
    }
    entriesById = new Map(report.entries.map((e) => [e.merchantId, e]));
  } catch (err) {
    return webflowErrorResponse(err);
  }

  const tiendaById = new Map<string, ExistingItem>();
  for (const list of existingTiendas.values()) {
    for (const t of list) tiendaById.set(t.id, t);
  }

  // Process cheap rows (1 Webflow call) before expensive cascade deletes (up
  // to 5 calls each) — a CSV with many consecutive Baja rows would otherwise
  // front-load the priciest calls and hit the rate limit before touching any
  // Alta/Actualización. `sort` is stable, so this only reorders merchantIds —
  // every id from the request is still processed exactly once, just grouped.
  const EXECUTION_ORDER: Record<"create" | "update" | "delete", number> = {
    create: 0,
    update: 1,
    delete: 2,
  };
  const orderedMerchantIds = [...merchantIds].sort((a, b) => {
    const statusA = entriesById.get(a)?.status;
    const statusB = entriesById.get(b)?.status;
    const rankA =
      statusA && statusA !== "error" ? EXECUTION_ORDER[statusA] : 99;
    const rankB =
      statusB && statusB !== "error" ? EXECUTION_ORDER[statusB] : 99;
    return rankA - rankB;
  });

  const results: ApplyResult[] = [];
  const deleteEntries: MerchantEntry[] = [];

  for (const merchantId of orderedMerchantIds) {
    const entry = entriesById.get(merchantId);
    if (!entry || entry.status === "error") continue;
    const action = entry.status;
    // Bajas are applied in bulk after this loop (see applyDeletesInBulk).
    if (action === "delete") {
      deleteEntries.push(entry);
      continue;
    }

    // Out of budget: report the rest as not attempted and answer 200 rather
    // than letting the gateway kill the request — a 504 loses the whole
    // batch, including the rows already written above.
    if (Date.now() >= retry.deadlineAt) {
      results.push({
        merchantId,
        name: entry.name,
        action,
        ok: false,
        error: "Sin tiempo en este lote; se reintentará.",
        retryable: true,
      });
      continue;
    }

    try {
      let itemId = entry.itemId;

      if (action === "create") {
        const created = await withRetry(
          () =>
            wf.collections.create(
              merchantsCollectionId,
              entry.fieldData as { name: string; slug: string },
            ),
          retry,
        );
        itemId = created.id;
      } else if (action === "update") {
        await withRetry(
          () =>
            wf.collections.update(
              merchantsCollectionId,
              entry.itemId!,
              entry.fieldData,
            ),
          retry,
        );
      }

      await logAudit(env, {
        userId: user.id,
        userEmail: user.email,
        action,
        siteId,
        collectionId: merchantsCollectionId,
        itemId,
        itemSlug: entry.merchantId,
        diff: {
          source: "merchant-sync",
          status: entry.status,
          changes: entry.changes,
        },
      });
      results.push({ merchantId, name: entry.name, action, ok: true });
    } catch (err) {
      results.push({
        merchantId,
        name: entry.name,
        action,
        ok: false,
        error: errorMessage(err),
        // A create that failed after the item was written would be replayed as
        // a duplicate, so only pre-write failures (429) are marked retryable.
        retryable: isRetryable(err),
      });
    }
  }

  // ── Bulk Bajas ────────────────────────────────────────────────────────────
  // One-by-one cascade deletes cost up to 5 calls per merchant (≈9k calls for
  // 1.8k merchants). Webflow's bulk endpoints take up to 100 items, so a chunk
  // of 100 merchants costs ~4 calls: unpublish+remove Tiendas, then
  // unpublish+remove Merchants. Published state comes from the listing above,
  // so no per-item GET is needed.
  //
  // A bulk call is all-or-nothing: one merchant still referenced elsewhere
  // makes Webflow reject the whole chunk with a 409. When that happens the
  // chunk is split in halves until the offending row is isolated, so only it fails.
  // Steps that already succeeded are tracked so the fallback never repeats them.
  const unpublished = new Set<string>();
  const removed = new Set<string>();
  const published = (ids: string[], lookup: Map<string, ExistingItem>) =>
    ids.filter((id) => {
      const it = lookup.get(id);
      return !unpublished.has(id) && it && !it.isDraft && it.lastPublished;
    });

  const deleteChunk = async (chunk: MerchantEntry[]): Promise<void> => {
    const fail = (err: unknown, prefix = "") =>
      chunk.forEach((e) =>
        results.push({
          merchantId: e.merchantId,
          name: e.name,
          action: "delete",
          ok: false,
          error:
            prefix + errorMessage(err) + (isConflict(err) ? CONFLICT_HINT : ""),
          // Safe to replay: the next request recomputes the diff, so Tiendas
          // already removed are simply skipped.
          retryable: isRetryable(err) || err === OUT_OF_TIME,
        }),
      );
    // Bulk rejected because of a referenced item: split in halves until the
    // offender is alone (~2·log2(100) ≈ 14 bulk calls per bad merchant, versus
    // hundreds of calls retrying all 100 one by one).
    const isolate = async (err: unknown, prefix: string) => {
      if (isConflict(err) && chunk.length > 1) {
        const mid = Math.ceil(chunk.length / 2);
        await deleteChunk(chunk.slice(0, mid));
        await deleteChunk(chunk.slice(mid));
      } else {
        fail(err, prefix);
      }
    };
    if (Date.now() >= retry.deadlineAt) {
      fail(OUT_OF_TIME);
      return;
    }

    const tiendaIds = chunk
      .flatMap((e) => e.tiendaItemIds ?? [])
      .filter((id) => !removed.has(id));
    const merchantIds = chunk.map((e) => e.itemId!);
    try {
      // tiendaIds may exceed 100 when merchants have several landing pages.
      for (const ids of chunks(
        published(tiendaIds, tiendaById),
        BULK_ITEM_LIMIT,
      )) {
        await withRetry(
          () => wf.collections.unpublishMany(tiendasCollectionId, ids),
          retry,
        );
        ids.forEach((id) => unpublished.add(id));
      }
      for (const ids of chunks(tiendaIds, BULK_ITEM_LIMIT)) {
        await withRetry(
          () => wf.collections.removeMany(tiendasCollectionId, ids),
          retry,
        );
        ids.forEach((id) => removed.add(id));
      }
    } catch (err) {
      await isolate(err, "Tiendas: ");
      return;
    }
    try {
      const pub = published(merchantIds, merchantByItemId);
      if (pub.length) {
        await withRetry(
          () => wf.collections.unpublishMany(merchantsCollectionId, pub),
          retry,
        );
        pub.forEach((id) => unpublished.add(id));
      }
      await withRetry(
        () => wf.collections.removeMany(merchantsCollectionId, merchantIds),
        retry,
      );
    } catch (err) {
      await isolate(err, "");
      return;
    }
    for (const entry of chunk) {
      await logAudit(env, {
        userId: user.id,
        userEmail: user.email,
        action: "delete",
        siteId,
        collectionId: merchantsCollectionId,
        itemId: entry.itemId,
        itemSlug: entry.merchantId,
        diff: {
          source: "merchant-sync",
          status: entry.status,
          changes: entry.changes,
        },
      }).catch(() => undefined);
      results.push({
        merchantId: entry.merchantId,
        name: entry.name,
        action: "delete",
        ok: true,
      });
    }
  };

  for (let i = 0; i < deleteEntries.length; i += BULK_ITEM_LIMIT) {
    await deleteChunk(deleteEntries.slice(i, i + BULK_ITEM_LIMIT));
  }

  const applied = results.filter((r) => r.ok).length;
  const failed = results.length - applied;
  return Response.json({ applied, failed, results });
};
