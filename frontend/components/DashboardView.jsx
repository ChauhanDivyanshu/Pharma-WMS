"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

const metricCards = [
  { key: "total_cartons", label: "Available cartons", icon: "inventory_2" },
  { key: "total_units", label: "Units in stock", icon: "vaccines" },
  { key: "sealed_cartons", label: "Sealed cartons", icon: "package_2" },
  { key: "active_batches", label: "Active batches", icon: "category" },
];

function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

function Panel({ children, className = "" }) {
  return (
    <section
      className={`overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest ${className}`}
    >
      {children}
    </section>
  );
}

export function DashboardView({ userRole, onNavigate }) {
  const [inventoryStats, setInventoryStats] = useState(null);
  const [recentLogs, setRecentLogs] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      const response = await apiFetch("/api/inventory/stats");
      const data = await apiJson(response);
      setInventoryStats(data);
      setLoadError("");

      if (userRole === "superadmin") {
        const logsResponse = await apiFetch("/api/audit/logs?limit=8");
        setRecentLogs(await apiJson(logsResponse));
      }
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, [userRole]);

  useEffect(() => {
    fetchDashboard();
    const interval = setInterval(fetchDashboard, 30000);
    return () => clearInterval(interval);
  }, [fetchDashboard]);

  const shortcuts = [
    { id: "inward", label: "Receive supplier goods", icon: "move_to_inbox" },
    { id: "ocr", label: "Review Mask invoice OCR", icon: "document_scanner" },
    { id: "picking", label: "Open a pick task", icon: "qr_code_scanner" },
    { id: "dispatch", label: "Verify dispatch", icon: "local_shipping" },
  ].filter((item) => {
    if (userRole === "operator") return ["inward", "ocr"].includes(item.id);
    if (userRole === "picker" || userRole === "packer")
      return ["picking"].includes(item.id);
    if (userRole === "dispatcher") return ["dispatch"].includes(item.id);
    return true;
  });

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="rounded border border-light-error bg-light-error-container px-4 py-3 font-body text-body-sm text-light-on-error-container"
        >
          Dashboard could not load: {loadError}
        </div>
      )}

      <section
        aria-label="Key warehouse metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {metricCards.map((metric) => (
          <article
            key={metric.key}
            className="flex min-h-36 flex-col justify-between gap-5 rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5"
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <p className="font-label text-label-md text-light-on-surface-variant">
                  {metric.label}
                </p>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  Current warehouse view
                </p>
              </div>
              <span
                className="material-symbols-outlined text-headline-md text-light-primary"
                aria-hidden="true"
              >
                {metric.icon}
              </span>
            </header>
            <div className="flex items-end justify-between">
              <p className="font-headline text-headline-lg tabular-nums text-light-on-surface">
                {loading && !inventoryStats
                  ? "—"
                  : formatNumber(inventoryStats?.[metric.key])}
              </p>
              <span className="font-mono text-mono-sm text-light-on-surface-variant">
                {inventoryStats ? "LIVE DATA" : "NO DATA"}
              </span>
            </div>
          </article>
        ))}
      </section>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-surface-container px-5 py-4">
            <div>
              <h2 className="font-title text-title-lg text-light-on-surface">
                Batch & expiry watch
              </h2>
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                FEFO candidates returned by the inventory service
              </p>
            </div>
            <span className="rounded-sm bg-light-secondary-container px-2 py-1 font-label text-label-sm text-light-on-secondary-container">
              Compliance: {inventoryStats?.compliance_status || "NOT ASSESSED"}
            </span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead className="bg-light-surface-container-low">
                <tr>
                  {["Product", "Batch", "Expiry", "Days left", "Status"].map(
                    (label) => (
                      <th
                        key={label}
                        className="px-4 py-3 font-label text-label-sm text-light-on-surface-variant"
                      >
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-light-surface-container">
                {(inventoryStats?.fefo_ranking || []).map((batch, index) => {
                  const expiring =
                    typeof batch.days_to_expiry === "number" &&
                    batch.days_to_expiry <= 90;
                  return (
                    <tr key={`${batch.batch_number}-${index}`}>
                      <td className="px-4 py-3 font-title text-title-sm text-light-on-surface">
                        {batch.product_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm text-light-primary">
                        {batch.batch_number}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface">
                        {batch.expiry_date || "Not recorded"}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm tabular-nums text-light-on-surface">
                        {batch.days_to_expiry ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-sm px-2 py-1 font-label text-label-sm ${
                            batch.is_locked
                              ? "bg-light-error-container text-light-on-error-container"
                              : expiring
                                ? "bg-warning-container text-on-warning-container"
                                : "bg-success-container text-on-success-container"
                          }`}
                        >
                          {batch.is_locked
                            ? "LOCKED"
                            : expiring
                              ? "EXPIRY WATCH"
                              : batch.qc_status || "RELEASED"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!loading && !inventoryStats?.fefo_ranking?.length && (
            <p className="px-5 py-6 font-body text-body-sm text-light-on-surface-variant">
              No batch expiry records are available.
            </p>
          )}
        </Panel>

        <Panel className="xl:col-span-4">
          <header className="border-b border-light-surface-container px-5 py-4">
            <h2 className="font-title text-title-md text-light-on-surface">
              Operational shortcuts
            </h2>
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
              Go to an available warehouse workflow
            </p>
          </header>
          <div className="space-y-2 p-3">
            {shortcuts.map((shortcut) => (
              <button
                key={shortcut.id}
                type="button"
                onClick={() => onNavigate(shortcut.id)}
                className="flex w-full items-center gap-3 rounded px-3 py-3 text-left font-label text-label-md text-light-on-surface transition-colors hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-light-primary" aria-hidden="true">
                  {shortcut.icon}
                </span>
                {shortcut.label}
                <span className="material-symbols-outlined ml-auto text-light-on-surface-variant" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            ))}
          </div>
        </Panel>
      </div>

      {userRole === "superadmin" && (
        <Panel>
          <header className="border-b border-light-surface-container px-5 py-4">
            <h2 className="font-title text-title-md text-light-on-surface">
              Recent audit activity
            </h2>
          </header>
          <div className="divide-y divide-light-surface-container">
            {recentLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              >
                <div>
                  <p className="font-label text-label-md text-light-on-surface">
                    {log.action}
                  </p>
                  <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                    {log.notes || log.reference_id || "No additional details"}
                  </p>
                </div>
                <span className="font-mono text-mono-sm text-light-on-surface-variant">
                  {log.operator || "System"}
                </span>
              </div>
            ))}
            {!recentLogs.length && (
              <p className="px-5 py-4 font-body text-body-sm text-light-on-surface-variant">
                No audit activity is available.
              </p>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
