"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

export function StockLedgerView({ userRole }) {
  const [logs, setLogs] = useState([]);
  const [filters, setFilters] = useState({
    action: "",
    operator: "",
    startDate: "",
    endDate: "",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchAuditLogs = useCallback(async () => {
    setError("");
    try {
      const response = await apiFetch("/api/audit/logs?limit=50");
      setLogs(await apiJson(response));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuditLogs();
    const interval = setInterval(fetchAuditLogs, 15000);
    return () => clearInterval(interval);
  }, [fetchAuditLogs]);

  const columnDefs = useMemo(() => {
    const columns = [
      { key: "timestamp", label: "Timestamp" },
      { key: "action", label: "Action" },
      { key: "quantity_changed", label: "Qty changed" },
      { key: "balance_after", label: "Balance after" },
      { key: "source_location", label: "From" },
      { key: "destination_location", label: "To" },
      { key: "reference_id", label: "Reference" },
      { key: "operator", label: "Operator" },
    ];
    return userRole === "superadmin"
      ? columns
      : columns.filter((column) => column.key !== "reference_id");
  }, [userRole]);

  const filteredLogs = useMemo(
    () =>
      logs.filter((log) => {
        const actionMatch =
          !filters.action ||
          (log.action || "")
            .toLowerCase()
            .includes(filters.action.toLowerCase());
        const operatorMatch =
          !filters.operator ||
          (log.operator || "")
            .toLowerCase()
            .includes(filters.operator.toLowerCase());
        const date = log.timestamp ? new Date(log.timestamp) : null;
        const dateMatch =
          (!filters.startDate ||
            (date && date >= new Date(`${filters.startDate}T00:00:00`))) &&
          (!filters.endDate ||
            (date && date <= new Date(`${filters.endDate}T23:59:59.999`)));
        return actionMatch && operatorMatch && dateMatch;
      }),
    [logs, filters],
  );

  const handleFilterChange = (event) => {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  };

  return (
    <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-surface-container px-5 py-4">
        <div>
          <h2 className="font-title text-title-lg text-light-on-surface">
            Audit ledger
          </h2>
          <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
            Recent append-only operational history
          </p>
        </div>
        <button
          type="button"
          onClick={fetchAuditLogs}
          disabled={loading}
          className="rounded border border-light-outline-variant px-3 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </header>

      <div className="grid grid-cols-1 gap-3 border-b border-light-surface-container p-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { name: "action", label: "Action", type: "search" },
          { name: "operator", label: "Operator", type: "search" },
          { name: "startDate", label: "From date", type: "date" },
          { name: "endDate", label: "To date", type: "date" },
        ].map((field) => (
          <label
            key={field.name}
            className="font-label text-label-sm text-light-on-surface-variant"
          >
            {field.label}
            <input
              type={field.type}
              name={field.name}
              value={filters[field.name]}
              onChange={handleFilterChange}
              className="mt-1 block w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface"
            />
          </label>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="m-4 rounded border border-light-error bg-light-error-container px-4 py-3 font-body text-body-sm text-light-on-error-container"
        >
          Audit records could not be loaded: {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="bg-light-surface-container-low">
            <tr>
              {columnDefs.map((column) => (
                <th
                  key={column.key}
                  className="px-4 py-3 font-label text-label-sm text-light-on-surface-variant"
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-surface-container">
            {loading ? (
              <tr>
                <td
                  colSpan={columnDefs.length}
                  className="px-4 py-8 text-center font-body text-body-sm text-light-on-surface-variant"
                >
                  Loading audit records...
                </td>
              </tr>
            ) : filteredLogs.length ? (
              filteredLogs.map((log) => (
                <tr key={log.id}>
                  {columnDefs.map((column) => {
                    const value = log[column.key];
                    return (
                      <td
                        key={column.key}
                        className="px-4 py-3 font-body text-body-sm text-light-on-surface"
                      >
                        {column.key === "timestamp" && value
                          ? new Date(value).toLocaleString()
                          : value ?? "—"}
                      </td>
                    );
                  })}
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={columnDefs.length}
                  className="px-4 py-8 text-center font-body text-body-sm text-light-on-surface-variant"
                >
                  No audit records match the selected filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
