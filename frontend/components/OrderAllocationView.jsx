"use client";

import { useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

export function OrderAllocationView({ userRole }) {
  const [challanNumber, setChallanNumber] = useState("");
  const [order, setOrder] = useState(null);
  const [quantities, setQuantities] = useState({});
  const [packQuantities, setPackQuantities] = useState({});
  const [checkerQuantities, setCheckerQuantities] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadOrder = async (event) => {
    if (event) event.preventDefault();
    const number = challanNumber.trim();
    if (!number) return;

    setBusy(true);
    setError("");
    setOrder(null);
    try {
      const response = await apiFetch(
        `/api/orders/challan/${encodeURIComponent(number)}`,
      );
      const data = await apiJson(response);
      setOrder(data);
      const picked = {};
      const packed = {};
      const confirmed = {};
      data.items.forEach((item) => {
        picked[item.id] = 0;
        packed[item.id] = Math.max(0, item.picked_qty - (item.packed_qty || 0));
        confirmed[item.id] = item.picked_qty || 0;
      });
      setQuantities(picked);
      setPackQuantities(packed);
      setCheckerQuantities(confirmed);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePick = async (item) => {
    const quantity = Number(quantities[item.id]);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError("Enter a positive whole-number pick quantity.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/orders/scan-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: item.id,
          picked_quantity: quantity,
          idempotency_key: crypto.randomUUID(),
        }),
      });
      await apiJson(response);
      await loadOrder();
    } catch (pickError) {
      setError(`${pickError.message} Reload the challan before retrying.`);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (item) => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/orders/pick-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: item.id,
          confirmed_quantity: Number(checkerQuantities[item.id]),
        }),
      });
      await apiJson(response);
      await loadOrder();
    } catch (confirmError) {
      setError(confirmError.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePack = async (item) => {
    const quantity = Number(packQuantities[item.id]);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError("Enter a positive whole-number packing quantity.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/packing/pack-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challan_number: order.challan_number,
          packed_items: [{ item_id: item.id, qty: quantity }],
        }),
      });
      await apiJson(response);
      await loadOrder();
    } catch (packError) {
      setError(packError.message);
    } finally {
      setBusy(false);
    }
  };

  const canPack = ["packer", "admin", "superadmin"].includes(userRole);

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded border border-light-error bg-light-error-container px-4 py-3 font-body text-body-sm text-light-on-error-container"
        >
          {error}
        </div>
      )}

      <section className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5">
        <form
          onSubmit={loadOrder}
          className="flex flex-wrap items-end justify-between gap-4"
        >
          <div className="min-w-[220px] flex-1">
            <label
              htmlFor="pick-challan"
              className="mb-1.5 block font-label text-label-md text-light-on-surface"
            >
              Challan number
            </label>
            <input
              id="pick-challan"
              value={challanNumber}
              onChange={(event) => setChallanNumber(event.target.value)}
              placeholder="Enter an existing challan number"
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2.5 font-mono text-mono-md text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              required
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-light-primary px-4 py-2.5 font-label text-label-md text-light-on-primary hover:bg-light-primary-container disabled:opacity-50"
          >
            {busy ? "Loading..." : "Load pick task"}
          </button>
        </form>
      </section>

      {order ? (
        <>
          <section className="space-y-4 rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5">
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-title text-title-lg text-light-on-surface">
                    Pick task · {order.challan_number}
                  </h2>
                  <span className="rounded-sm bg-light-primary px-2 py-1 font-label text-label-sm text-light-on-primary">
                    {order.status}
                  </span>
                </div>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  Customer: {order.customer_name || "Not recorded"} · Destination:{" "}
                  {order.destination || "Not recorded"}
                </p>
              </div>
              <div className="flex items-center gap-2 rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2">
                <span className="material-symbols-outlined text-light-primary" aria-hidden="true">
                  lock
                </span>
                <span className="font-label text-label-sm text-light-on-surface">
                  Batch lock is enforced by the API
                </span>
              </div>
            </header>

            <div className="overflow-x-auto rounded border border-light-outline-variant">
              <table className="w-full border-collapse text-left">
                <thead className="bg-light-surface-container-low">
                  <tr>
                    {[
                      "Product & batch",
                      "Source location",
                      "Required / picked",
                      "Check / packed",
                      "Pick quantity",
                      "Pick / pack",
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
                  {order.items.map((item) => {
                    const remaining = Math.max(
                      0,
                      item.required_qty - item.picked_qty,
                    );
                    return (
                      <tr key={item.id}>
                        <td className="px-4 py-3">
                          <p className="font-title text-title-sm text-light-on-surface">
                            {item.product_name}
                          </p>
                          <p className="mt-1 font-mono text-mono-sm text-light-primary">
                            Batch {item.batch_number}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface">
                          {item.source_location || "Not assigned"}
                        </td>
                        <td className="px-4 py-3 font-mono text-mono-sm tabular-nums text-light-on-surface">
                          {item.required_qty} / {item.picked_qty} units
                          <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                            {remaining} remaining
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-sm px-2 py-1 font-label text-label-sm ${
                              item.verification_status === "PASSED"
                                ? "bg-success-container text-on-success-container"
                                : "bg-warning-container text-on-warning-container"
                            }`}
                          >
                            {item.verification_status || "NOT CHECKED"}
                          </span>
                          <p className="mt-1 font-mono text-mono-sm text-light-on-surface-variant">
                            {item.packed_qty || 0} / {item.required_qty} packed
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="1"
                            max={remaining}
                            value={quantities[item.id] ?? ""}
                            onChange={(event) =>
                              setQuantities((current) => ({
                                ...current,
                                [item.id]: event.target.value,
                              }))
                            }
                            disabled={busy || remaining === 0}
                            aria-label={`Pick quantity for ${item.product_name}`}
                            className="w-28 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 text-right font-mono text-mono-md tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex min-w-36 flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => handlePick(item)}
                              disabled={busy || remaining === 0}
                              className="rounded bg-light-primary px-3 py-2 font-label text-label-sm text-light-on-primary hover:bg-light-primary-container disabled:opacity-50"
                            >
                              Record pick
                            </button>
                            {canPack && (
                              <div className="flex gap-1">
                                <input
                                  type="number"
                                  min="1"
                                  max={Math.max(
                                    0,
                                    item.picked_qty - (item.packed_qty || 0),
                                  )}
                                  value={packQuantities[item.id] ?? ""}
                                  onChange={(event) =>
                                    setPackQuantities((current) => ({
                                      ...current,
                                      [item.id]: event.target.value,
                                    }))
                                  }
                                  disabled={
                                    busy ||
                                    item.verification_status !== "PASSED" ||
                                    item.picked_qty <= (item.packed_qty || 0)
                                  }
                                  aria-label={`Pack quantity for ${item.product_name}`}
                                  className="w-16 rounded border border-light-outline-variant px-1 py-1 font-mono text-mono-sm"
                                />
                                <button
                                  type="button"
                                  onClick={() => handlePack(item)}
                                  disabled={
                                    busy ||
                                    item.verification_status !== "PASSED" ||
                                    item.picked_qty <= (item.packed_qty || 0)
                                  }
                                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
                                >
                                  Pack
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {userRole !== "picker" && (
            <section className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5">
            <header>
              <h2 className="font-title text-title-md text-light-on-surface">
                Independent checker confirmation
              </h2>
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                The API requires a different account from the picker.
              </p>
            </header>
            <div className="mt-4 divide-y divide-light-surface-container">
              {order.items
                .filter((item) => item.picked_qty > 0)
                .map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="font-label text-label-md text-light-on-surface">
                        {item.product_name}
                      </p>
                      <p className="font-mono text-mono-sm text-light-on-surface-variant">
                        {item.batch_number} · {item.picked_qty} picked
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        value={checkerQuantities[item.id] ?? item.picked_qty}
                        onChange={(event) =>
                          setCheckerQuantities((current) => ({
                            ...current,
                            [item.id]: event.target.value,
                          }))
                        }
                        aria-label={`Confirmed quantity for ${item.product_name}`}
                        className="w-24 rounded border border-light-outline-variant px-2 py-1.5 text-right font-mono text-mono-md"
                      />
                      <button
                        type="button"
                        onClick={() => handleConfirm(item)}
                        disabled={busy}
                        className="rounded border border-light-outline-variant px-3 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
                      >
                        Confirm count
                      </button>
                    </div>
                  </div>
                ))}
              {!order.items.some((item) => item.picked_qty > 0) && (
                <p className="py-4 font-body text-body-sm text-light-on-surface-variant">
                  Pick lines will appear here for independent confirmation.
                </p>
              )}
            </div>
            </section>
          )}
        </>
      ) : (
        <section className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-8 text-center">
          <span className="material-symbols-outlined text-3xl text-light-primary" aria-hidden="true">
            qr_code_scanner
          </span>
          <p className="mt-3 font-title text-title-md text-light-on-surface">
            Load an existing challan to begin
          </p>
          <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
            This screen uses the backend order and batch details; no sample
            pick task is preloaded.
          </p>
        </section>
      )}
    </div>
  );
}
