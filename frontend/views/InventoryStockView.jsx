"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

function MetricCard({ label, value, icon }) {
  return (
    <article className="flex items-center justify-between gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5">
      <div>
        <p className="font-label text-label-sm text-light-on-surface-variant">
          {label}
        </p>
        <p className="mt-2 font-headline text-headline-md tabular-nums text-light-on-surface">
          {value == null ? "—" : Number(value).toLocaleString()}
        </p>
      </div>
      <span
        className="material-symbols-outlined text-headline-md text-light-primary"
        aria-hidden="true"
      >
        {icon}
      </span>
    </article>
  );
}

export default function InventoryStockView() {
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterType, setFilterType] = useState("ALL");

  const fetchInventory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const query = search
        ? `?search=${encodeURIComponent(search)}`
        : "";
      const [itemsResponse, statsResponse] = await Promise.all([
        apiFetch(`/api/inventory/items${query}`),
        apiFetch("/api/inventory/stats"),
      ]);
      const [itemsData, statsData] = await Promise.all([
        apiJson(itemsResponse),
        apiJson(statsResponse),
      ]);
      if (!Array.isArray(itemsData)) {
        throw new Error("Inventory endpoint returned an unexpected response");
      }
      setItems(itemsData);
      setStats(statsData);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    fetchInventory();
  }, [fetchInventory]);

  const locationCounts = useMemo(() => {
    const basement = items.filter((item) =>
      (item.location || "").startsWith("BASEMENT"),
    ).length;
    const groundFloor = items.filter((item) =>
      (item.location || "").startsWith("GF"),
    ).length;
    return { basement, groundFloor };
  }, [items]);

  const filteredItems = items.filter((item) => {
    const location = item.location || "";
    if (filterType === "BASEMENT") return location.startsWith("BASEMENT");
    if (filterType === "GROUND_FLOOR") return location.startsWith("GF");
    return true;
  });

  const locationFilters = [
    { value: "ALL", label: `All locations (${items.length})` },
    { value: "BASEMENT", label: `Basement (${locationCounts.basement})` },
    {
      value: "GROUND_FLOOR",
      label: `Ground floor (${locationCounts.groundFloor})`,
    },
  ];

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded border border-light-error bg-light-error-container px-4 py-3 font-body text-body-sm text-light-on-error-container"
        >
          Inventory could not be loaded: {error}
        </div>
      )}

      <section
        aria-label="Inventory metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricCard
          label="Available cartons"
          value={stats?.total_cartons}
          icon="inventory_2"
        />
        <MetricCard
          label="Units in stock"
          value={stats?.total_units}
          icon="vaccines"
        />
        <MetricCard
          label="Sealed cartons"
          value={stats?.sealed_cartons}
          icon="package_2"
        />
        <MetricCard
          label="Loose cartons"
          value={stats?.loose_cartons}
          icon="shelves"
        />
      </section>

      <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-surface-container p-4">
          <label className="min-w-[220px] flex-1 font-label text-label-sm text-light-on-surface-variant">
            Search product or batch
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Product name or batch number"
              className="mt-1 block w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface"
            />
          </label>
          <button
            type="button"
            onClick={fetchInventory}
            disabled={loading}
            className="rounded border border-light-outline-variant px-3 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </header>

        <div className="flex gap-2 overflow-x-auto border-b border-light-surface-container px-4 py-3">
          {locationFilters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setFilterType(filter.value)}
              aria-pressed={filterType === filter.value}
              className={`shrink-0 rounded px-3 py-2 font-label text-label-sm ${
                filterType === filter.value
                  ? "bg-light-primary text-light-on-primary"
                  : "border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead className="bg-light-surface-container-low">
              <tr>
                {[
                  "Product & pack",
                  "HSN",
                  "Batch & expiry",
                  "Stock units",
                  "Location",
                  "Package state",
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
                    Loading inventory records...
                  </td>
                </tr>
              ) : filteredItems.length ? (
                filteredItems.map((item) => (
                  <tr key={item.carton_id}>
                    <td className="px-4 py-3">
                      <p className="font-title text-title-sm text-light-on-surface">
                        {item.product_name}
                      </p>
                      <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                        {item.category || "Uncategorized"} · Pack{" "}
                        {item.pack_size || "Not recorded"}
                      </p>
                      {item.epc && (
                        <p className="mt-1 font-mono text-mono-sm text-light-on-surface-variant">
                          EPC: {item.epc}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface">
                      {item.hsn_code || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-mono-sm text-light-primary">
                        {item.batch_number}
                      </p>
                      <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                        Expires {item.expiry_date || "not recorded"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-mono-md tabular-nums text-light-on-surface">
                      {Number(item.current_quantity || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface">
                      {item.location || "Not assigned"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-sm bg-light-secondary-container px-2 py-1 font-label text-label-sm text-light-on-secondary-container">
                        {item.is_sealed ? "Sealed" : "Open"}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center font-body text-body-sm text-light-on-surface-variant"
                  >
                    No inventory records match the selected search and location.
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
