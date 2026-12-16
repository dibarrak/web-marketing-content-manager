import { api } from "@lib/api-client";
import { AxiosError } from "axios";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  FileUp,
  RefreshCw,
  Wand2,
} from "lucide-react";
import Papa from "papaparse";
import { Fragment, useMemo, useRef, useState, type ChangeEvent } from "react";
import { toast, Toaster } from "sonner";
import { withBase } from "@lib/base-path";
import ConfirmDialog from "./ConfirmDialog";
import PublishControls from "./PublishControls";
import styles from "./merchantSync.module.scss";

type EntryStatus = "create" | "update" | "delete" | "error";

interface FieldChange {
  field: string;
  label: string;
  before: unknown;
  after: unknown;
}

interface MerchantEntry {
  row: number;
  merchantId: string;
  name: string;
  status: EntryStatus;
  itemId?: string;
  changes: FieldChange[];
  tiendaItemIds?: string[];
  errors?: string[];
  warnings?: string[];
  alreadyExists?: boolean;
}

interface MerchantDiffReport {
  entries: MerchantEntry[];
  counts: Record<EntryStatus, number>;
  /** Set when the header row is missing an expected column — entries is empty. */
  headerError?: string;
}

interface ApplyResultRow {
  merchantId: string;
  name: string;
  action: "create" | "update" | "delete";
  ok: boolean;
  error?: string;
  /** Transient failure (Webflow rate limit) — nothing was written. */
  retryable?: boolean;
}

interface BackfillResult {
  total: number;
  /** Items with no Rango at the start of this pass. */
  missing: number;
  /** Items whose name is blank, so no bucket can be derived. */
  unnamed: number;
  updated: number;
  remaining: number;
  results: { merchantId: string; name: string; error?: string }[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Webflow's quota is per minute, so a batch stopped by a 429 succeeds on a
 * later pass without any change to the CSV. Listing the ~5.4k-item Merchants
 * collection costs ~54 of the 150 calls/min on its own, so a CSV of more than
 * a couple of batches will hit the quota no matter how it is sliced.
 */
const RATE_LIMIT_COOLDOWN_MS = 65_000;
const MAX_RETRY_PASSES = 4;

const STATUS_LABEL: Record<EntryStatus, string> = {
  create: "Alta",
  update: "Actualización",
  delete: "Baja",
  error: "Error",
};

// Statuses the user can select and apply.
const ACTIONABLE: EntryStatus[] = ["create", "update", "delete"];
const ALL_STATUSES: EntryStatus[] = ["create", "update", "delete", "error"];

function fmt(v: unknown): string {
  if (v === true) return "Sí";
  if (v === false) return "No";
  if (v === undefined || v === null || v === "") return "—";
  return String(v);
}

function errMessage(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    return (
      (err.response?.data as { error?: string })?.error ??
      err.message ??
      fallback
    );
  }
  return err instanceof Error ? err.message : fallback;
}

interface Props {
  siteId: string;
}

export default function MerchantSync({ siteId }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][] | null>(null);
  const [report, setReport] = useState<MerchantDiffReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmApply, setConfirmApply] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [visibleStatuses, setVisibleStatuses] = useState<Set<EntryStatus>>(
    new Set(ALL_STATUSES),
  );
  const [lastFailures, setLastFailures] = useState<ApplyResultRow[]>([]);
  const [backfilling, setBackfilling] = useState(false);

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setReport(null);
    setSelected(new Set());
    setLastFailures([]);
    Papa.parse<string[]>(file, {
      header: false,
      skipEmptyLines: true,
      complete: (result) => setRows(result.data),
      error: (err) =>
        toast.error("Error al leer el CSV", { description: err.message }),
    });
  };

  const preview = async () => {
    if (!rows) return;
    setLoading(true);
    setReport(null);
    try {
      const res = await api.post<MerchantDiffReport>("/merchant-sync/preview", {
        rows,
      });
      setReport(res.data);
      setSelected(
        new Set(
          res.data.entries
            .filter((e) => ACTIONABLE.includes(e.status))
            .map((e) => e.merchantId),
        ),
      );
      setExpanded(new Set());
    } catch (err) {
      toast.error("Error al previsualizar", {
        description: errMessage(err, "Intenta de nuevo."),
      });
    } finally {
      setLoading(false);
    }
  };

  const displayEntries = useMemo(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    return report.entries.filter(
      (e) =>
        visibleStatuses.has(e.status) &&
        (!q ||
          e.name.toLowerCase().includes(q) ||
          e.merchantId.toLowerCase().includes(q)),
    );
  }, [report, query, visibleStatuses]);
  const actionableEntries = useMemo(
    () => displayEntries.filter((e) => ACTIONABLE.includes(e.status)),
    [displayEntries],
  );
  const alreadyExistsCount = useMemo(
    () => report?.entries.filter((e) => e.alreadyExists).length ?? 0,
    [report],
  );
  const selectedCounts = useMemo(() => {
    const counts = { create: 0, update: 0, delete: 0 };
    if (!report) return counts;
    for (const e of report.entries) {
      if (e.status !== "error" && selected.has(e.merchantId))
        counts[e.status]++;
    }
    return counts;
  }, [report, selected]);

  const apply = async () => {
    const merchantIds = [...selected];
    setApplying(true);
    setLastFailures([]);
    const toastId = toast.loading(`Aplicando ${merchantIds.length} cambios…`);
    // Sent in small batches: one request for the whole CSV exceeds the ~20s
    // gateway timeout (504) even though the server may keep working.
    const BATCH_SIZE = 25;
    let applied = 0;
    let failures: ApplyResultRow[] = [];
    let batchErrors = 0;

    const DELETE_BATCH_SIZE = 200;

    /**
     * A 429 on the request itself means the server failed while *reading*
     * Webflow, before writing anything — so the same batch is safe to resend
     * after the per-minute quota resets.
     */
    const postWithRateLimitRetry = async (
      batch: string[],
      label: string,
      done: number,
      total: number,
    ) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await api.post<{
            applied: number;
            failed: number;
            results: ApplyResultRow[];
          }>("/merchant-sync/apply", { rows, merchantIds: batch });
        } catch (err) {
          if (
            !(err instanceof AxiosError) ||
            err.response?.status !== 429 ||
            attempt >= 6
          )
            throw err;
          for (let left = RATE_LIMIT_COOLDOWN_MS; left > 0; left -= 5_000) {
            toast.loading(
              `${label} ${done}/${total} — rate limit de Webflow, continúo en ${Math.ceil(left / 1000)}s…`,
              { id: toastId },
            );
            await sleep(Math.min(5_000, left));
          }
        }
      }
    };

    /** Applies one pass over `ids`, returning the rows that did not land. */
    const runPass = async (
      ids: string[],
      label: string,
    ): Promise<ApplyResultRow[]> => {
      const passFailures: ApplyResultRow[] = [];
      // Every request re-lists Merchants+Tiendas (~105 of Webflow's per-minute
      // calls), so Bajas — applied server-side with bulk endpoints — go in
      // much bigger batches than Altas/Actualizaciones.
      const statusOf = (id: string) =>
        report?.entries.find((e) => e.merchantId === id)?.status;
      const deletes = ids.filter((id) => statusOf(id) === "delete");
      const others = ids.filter((id) => statusOf(id) !== "delete");
      const batches: string[][] = [];
      for (let i = 0; i < others.length; i += BATCH_SIZE)
        batches.push(others.slice(i, i + BATCH_SIZE));
      for (let i = 0; i < deletes.length; i += DELETE_BATCH_SIZE)
        batches.push(deletes.slice(i, i + DELETE_BATCH_SIZE));
      let done = 0;
      for (const batch of batches) {
        done += batch.length;
        toast.loading(`${label} ${done}/${ids.length}…`, { id: toastId });
        // A failing batch must not abort the rest: the previous version threw
        // out of the loop on the first 504, so every later merchant was never
        // attempted and the ones the dead request had already written in
        // Webflow showed up in neither the count nor the failure list.
        try {
          const res = await postWithRateLimitRetry(
            batch,
            label,
            done,
            ids.length,
          );
          applied += res.data.applied;
          passFailures.push(...res.data.results.filter((r) => !r.ok));
        } catch (err) {
          batchErrors++;
          const description = errMessage(err, "El lote no respondió.");
          for (const merchantId of batch) {
            const entry = report?.entries.find(
              (e) => e.merchantId === merchantId,
            );
            passFailures.push({
              merchantId,
              name: entry?.name ?? "",
              action: (entry?.status ?? "update") as ApplyResultRow["action"],
              ok: false,
              // Not marked retryable: a request that never answered may still
              // have written the row, so replaying it could duplicate an Alta.
              error: `Lote sin respuesta (${description}). Puede haberse aplicado parcialmente; vuelve a previsualizar.`,
            });
          }
        }
      }
      return passFailures;
    };

    try {
      failures = await runPass(merchantIds, "Aplicando");

      // Rows the server itself marked transient (429 / out of budget) wrote
      // nothing, so they are replayed once Webflow's per-minute quota resets.
      for (let pass = 1; pass <= MAX_RETRY_PASSES; pass++) {
        const retryable = failures.filter((r) => r.retryable);
        if (retryable.length === 0) break;
        for (let left = RATE_LIMIT_COOLDOWN_MS; left > 0; left -= 5_000) {
          toast.loading(
            `Rate limit de Webflow — ${retryable.length} pendiente(s), reintento en ${Math.ceil(left / 1000)}s…`,
            { id: toastId },
          );
          await sleep(Math.min(5_000, left));
        }
        const settled = failures.filter((r) => !r.retryable);
        failures = [
          ...settled,
          ...(await runPass(
            retryable.map((r) => r.merchantId),
            `Reintento ${pass}:`,
          )),
        ];
      }

      setLastFailures(failures);
      if (batchErrors > 0) {
        toast.error(
          `${applied} aplicados, ${batchErrors} lote(s) sin respuesta`,
          {
            id: toastId,
            description:
              "La previsualización se recargó: vuelve a aplicar lo que siga pendiente.",
          },
        );
      } else if (failures.length > 0) {
        toast.warning(`${applied} aplicados, ${failures.length} con error`, {
          id: toastId,
          description: "Revisa el detalle debajo de la barra de progreso.",
        });
      } else {
        toast.success(`${applied} cambios aplicados`, {
          id: toastId,
          description: "Publica el sitio para reflejarlos en vivo.",
        });
      }
    } finally {
      // Always re-read Webflow: after a batch that didn't answer, this is the
      // only way to tell what actually landed.
      await preview().catch(() => undefined);
      setApplying(false);
      setConfirmApply(false);
    }
  };

  /**
   * Fills the derived "Rango" on items that have none. The route can only do
   * ~80 per request (listing the collection eats most of Webflow's quota), so
   * it is called until it reports nothing remaining.
   */
  const backfillRango = async () => {
    setBackfilling(true);
    const toastId = toast.loading("Revisando Rango faltante…");
    let updated = 0;
    try {
      for (let pass = 1; ; pass++) {
        const res = await api.post<BackfillResult>(
          "/merchant-sync/backfill-rango",
          {},
        );
        updated += res.data.updated;
        if (res.data.missing === 0) {
          toast.success("Todos los merchants ya tienen Rango", { id: toastId });
          return;
        }
        if (res.data.remaining === 0) break;
        // No progress and nothing left to try: stop instead of looping forever.
        if (res.data.updated === 0) {
          toast.warning(
            `${updated} actualizados, ${res.data.remaining} pendientes`,
            {
              id: toastId,
              description:
                res.data.results[0]?.error ??
                "Espera un minuto (rate limit) y vuelve a intentar.",
            },
          );
          return;
        }
        for (let left = RATE_LIMIT_COOLDOWN_MS; left > 0; left -= 5_000) {
          toast.loading(
            `${updated} con Rango — ${res.data.remaining} pendientes, continúo en ${Math.ceil(left / 1000)}s…`,
            { id: toastId },
          );
          await sleep(Math.min(5_000, left));
        }
        if (pass >= MAX_RETRY_PASSES * 3) break;
      }
      toast.success(`${updated} merchants con Rango asignado`, {
        id: toastId,
        description: "Publica el sitio para reflejarlo en vivo.",
      });
    } catch (err) {
      toast.error(
        `Error al rellenar Rango (${updated} actualizados antes del fallo)`,
        {
          id: toastId,
          description: errMessage(err, "Intenta de nuevo."),
        },
      );
    } finally {
      setBackfilling(false);
    }
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const allSelected =
    actionableEntries.length > 0 && selected.size === actionableEntries.length;
  const toggleAll = () =>
    setSelected(
      allSelected
        ? new Set()
        : new Set(actionableEntries.map((e) => e.merchantId)),
    );

  return (
    <main className={styles.page}>
      <a href={withBase("dashboard")} className={styles.back}>
        <ArrowLeft size={16} /> Volver al dashboard
      </a>

      <header className={styles.toolbar}>
        <h1>Sincronización de Merchants</h1>
      </header>

      <section className={styles.controls}>
        <label className={styles.uploadField}>
          <span>CSV de solicitudes (Alta / Actualización / Baja)</span>
          <div className={styles.uploadRow}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => fileInputRef.current?.click()}
              disabled={loading || applying || backfilling}
            >
              <FileUp size={16} /> {fileName || "Elegir archivo…"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className={styles.hiddenInput}
              onChange={onFileChange}
            />
          </div>
        </label>
        <button
          type="button"
          className={styles.secondary}
          onClick={preview}
          disabled={!rows || loading || applying || backfilling}
        >
          <RefreshCw size={16} /> {loading ? "Cargando…" : "Previsualizar"}
        </button>
        <button
          type="button"
          className={styles.secondary}
          onClick={backfillRango}
          disabled={loading || applying || backfilling}
          title="Asigna el Rango (A-C, D-F, …) a los merchants que no lo tengan, a partir de su nombre"
        >
          <Wand2 size={16} />{" "}
          {backfilling ? "Rellenando Rango…" : "Rellenar Rango faltante"}
        </button>
        {report && !report.headerError && (
          <button
            type="button"
            className={styles.primary}
            onClick={() => setConfirmApply(true)}
            disabled={selected.size === 0 || applying || backfilling}
          >
            Aplicar seleccionados ({selected.size})
          </button>
        )}
      </section>

      {lastFailures.length > 0 && (
        <div className={styles.errorBanner}>
          <strong>{lastFailures.length} fila(s) fallaron al aplicar:</strong>
          <ul className={styles.failureList}>
            {lastFailures.map((r) => (
              <li key={r.merchantId}>
                <code>{r.merchantId}</code> {r.name} ({STATUS_LABEL[r.action]}):{" "}
                {r.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {report?.headerError && (
        <div className={styles.errorBanner}>
          ⚠ No se pudo leer el CSV: {report.headerError} Revisa que el archivo
          exportado desde el Sheet conserve la fila de encabezados.
        </div>
      )}

      {report && !report.headerError && (
        <>
          <div className={styles.filterBar}>
            <input
              className={styles.search}
              type="search"
              placeholder="Buscar por nombre o merchant_id…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className={styles.counts}>
              {ALL_STATUSES.map((s) => {
                const active = visibleStatuses.has(s);
                return (
                  <button
                    key={s}
                    type="button"
                    className={`${styles.countBadge} ${styles[s]} ${active ? styles.chipActive : styles.chipOff}`}
                    aria-pressed={active}
                    onClick={() =>
                      setVisibleStatuses((prev) => {
                        const next = new Set(prev);
                        next.has(s) ? next.delete(s) : next.add(s);
                        return next;
                      })
                    }
                  >
                    {report.counts[s]} {STATUS_LABEL[s].toLowerCase()}
                  </button>
                );
              })}
            </div>
          </div>

          {report.counts.error > 0 && (
            <div className={styles.warnBanner}>
              ⚠ {report.counts.error} fila(s) con error no se pueden aplicar
              {alreadyExistsCount > 0 && (
                <>
                  , de las cuales <strong>{alreadyExistsCount}</strong> ya están
                  dadas de alta en Webflow (probablemente de un lote anterior) y
                  no requieren acción
                </>
              )}
              {report.counts.error - alreadyExistsCount > 0 &&
                ` — corrige las ${report.counts.error - alreadyExistsCount} restantes en el Sheet y vuelve a subir el CSV.`}
            </div>
          )}

          {displayEntries.length === 0 ? (
            <p className={styles.empty}>
              No hay filas que mostrar con los filtros actuales.
            </p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                    />
                  </th>
                  <th>Acción</th>
                  <th>Merchant</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {displayEntries.map((e) => {
                  const isOpen = expanded.has(e.merchantId);
                  const selectable = ACTIONABLE.includes(e.status);
                  return (
                    <Fragment key={`${e.merchantId}-${e.row}`}>
                      <tr>
                        <td>
                          <input
                            type="checkbox"
                            checked={selected.has(e.merchantId)}
                            disabled={!selectable}
                            title={
                              selectable
                                ? undefined
                                : "Fila con error: no se puede aplicar"
                            }
                            onChange={() => selectable && toggle(e.merchantId)}
                          />
                        </td>
                        <td>
                          <span
                            className={`${styles.badge} ${styles[e.status]}`}
                          >
                            {STATUS_LABEL[e.status]}
                          </span>
                        </td>
                        <td>
                          <strong>{e.name || "(sin nombre)"}</strong>
                          <span className={styles.merchantId}>
                            ID: {e.merchantId}
                          </span>
                          {e.warnings?.map((w, i) => (
                            <span key={i} className={styles.warning}>
                              ⚠ {w}
                            </span>
                          ))}
                        </td>
                        <td>
                          {e.status === "error" ? (
                            <div className={styles.errorList}>
                              {e.errors?.map((err, i) => (
                                <div key={i}>⚠ {err}</div>
                              ))}
                            </div>
                          ) : e.status === "delete" ? (
                            <span className={styles.deleteNote}>
                              {(e.tiendaItemIds?.length ?? 0) > 0
                                ? `Elimina también ${e.tiendaItemIds!.length} landing page(s) en Tiendas`
                                : "Sin landing page en Tiendas"}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={styles.expandBtn}
                              onClick={() => toggleExpand(e.merchantId)}
                            >
                              {isOpen ? (
                                <ChevronDown size={14} />
                              ) : (
                                <ChevronRight size={14} />
                              )}
                              {e.changes.length} campo(s)
                            </button>
                          )}
                        </td>
                      </tr>
                      {isOpen && e.changes.length > 0 && (
                        <tr className={styles.detailRow}>
                          <td />
                          <td colSpan={3}>
                            <ul className={styles.changeList}>
                              {e.changes.map((c) => (
                                <li key={c.field}>
                                  <span className={styles.changeLabel}>
                                    {c.label}
                                  </span>
                                  <span className={styles.before}>
                                    {fmt(c.before)}
                                  </span>
                                  <span className={styles.arrow}>→</span>
                                  <span className={styles.after}>
                                    {fmt(c.after)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmApply}
        title="Aplicar sincronización"
        message={`Se aplicarán ${selectedCounts.create} alta(s), ${selectedCounts.update} actualización(es) y ${selectedCounts.delete} baja(s) en Webflow (en staging). Las bajas eliminan también su landing page en Tiendas y despublican los items. Después publica el sitio para reflejarlo en vivo.${
          selected.size > 25
            ? " Se aplicará por lotes y puede pausarse ~1 min entre ellos por el rate limit de Webflow: deja esta pestaña abierta."
            : ""
        } ¿Continuar?`}
        confirmLabel="Aplicar"
        cancelLabel="Cancelar"
        destructive={selectedCounts.delete > 0}
        busy={applying}
        onConfirm={apply}
        onCancel={() => setConfirmApply(false)}
      />

      <PublishControls siteId={siteId} />
      <Toaster richColors position="top-center" />
    </main>
  );
}
