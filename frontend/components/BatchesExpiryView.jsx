"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

export default function BatchesExpiryView() {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchBatches = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/api/inventory/batches");
      setBatches(await apiJson(response));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBatches();
  }, [fetchBatches]);

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded border border-light-error bg-light-error-container px-4 py-3 font-body text-body-sm text-light-on-error-container"
        >
          Batch information could not be loaded: {error}
        </div>
      )}

      <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-surface-container px-5 py-4">
          <div>
            <h2 className="font-title text-title-lg text-light-on-surface">
              Batch &amp; expiry governance
            </h2>
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
              Quality status and expiry dates from the inventory service
            </p>
          </div>
          <button
            type="button"
            onClick={fetchBatches}
            disabled={loading}
            className="rounded border border-light-outline-variant px-3 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </header>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead className="bg-light-surface-container-low">
              <tr>
                {[
                  "Batch number",
                  "Product",
                  "Manufactured",
                  "Expiry",
                  "QC status",
                  "MRP",
                ].map((label) => (
                  <th
                    key={label}
                    className="px-4 py-3 font-label text-label-sm text-light-on-surface-variant"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-light-surface-container">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center font-body text-body-sm text-light-on-surface-variant"
                  >
                    Loading batch records...
                  </td>
                </tr>
              ) : batches.length ? (
                batches.map((batch) => (
                  <tr key={batch.id}>
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-primary">
                      {batch.batch_number}
                    </td>
                    <td className="px-4 py-3 font-title text-title-sm text-light-on-surface">
                      {batch.product_name}
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface">
                      {batch.mfg_date || "Not recorded"}
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface">
                      {batch.expiry_date || "Not recorded"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-sm bg-light-secondary-container px-2 py-1 font-label text-label-sm text-light-on-secondary-container">
                        {batch.qc_status || "Not recorded"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm tabular-nums text-light-on-surface">
                      {batch.mrp == null
                        ? "Not recorded"
                        : Number(batch.mrp).toLocaleString()}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center font-body text-body-sm text-light-on-surface-variant"
                  >
                    No batch records are available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
