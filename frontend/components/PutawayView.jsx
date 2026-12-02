"use client";

import { useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

export function PutawayView() {
  const [challanNumber, setChallanNumber] = useState("");
  const [order, setOrder] = useState(null);
  const [preview, setPreview] = useState(null);
  const [dispatchStatus, setDispatchStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadOrder = async (event) => {
    if (event) event.preventDefault();
    const number = challanNumber.trim();
    if (!number) return;

    setBusy(true);
    setError("");
    setOrder(null);
    setPreview(null);
    setDispatchStatus("");
    try {
      const response = await apiFetch(
        `/api/orders/challan/${encodeURIComponent(number)}`,
      );
      const data = await apiJson(response);
      setOrder(data);
      setDispatchStatus(data.status);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setBusy(false);
    }
  };

  const checkReadiness = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch(
        `/api/dispatch/prepare-dispatch?challan_number=${encodeURIComponent(
          challanNumber,
        )}`,
      );
      setPreview(await apiJson(response));
    } catch (previewError) {
      setError(previewError.message);
    } finally {
      setBusy(false);
    }
  };

  const prepareDispatch = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/dispatch/prepare-dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challan_number: challanNumber }),
      });
      const result = await apiJson(response);
      setDispatchStatus(result.status || result.order_status);
      setPreview(result);
    } catch (prepareError) {
      setError(prepareError.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDispatch = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/dispatch/confirm-dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challan_number: challanNumber }),
      });
      const result = await apiJson(response);
      setDispatchStatus(result.order_status);
      setPreview((current) => ({ ...current, ...result }));
    } catch (confirmError) {
      setError(confirmError.message);
    } finally {
      setBusy(false);
    }
  };

  const downloadChallan = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/dispatch/generate-challan-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challan_number: challanNumber }),
      });
      const result = await apiJson(response);
      const binary = window.atob(result.pdf_base64);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/pdf" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `challan-${challanNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (pdfError) {
      setError(pdfError.message);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel =
    dispatchStatus || order?.status || "Awaiting order selection";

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
              htmlFor="dispatch-challan"
              className="mb-1.5 block font-label text-label-md text-light-on-surface"
            >
              Challan number
            </label>
            <input
              id="dispatch-challan"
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
            {busy ? "Loading..." : "Load dispatch"}
          </button>
        </form>
      </section>

      {order && (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              {
                label: "Order status",
                value: statusLabel,
                icon: "fact_check",
              },
              {
                label: "Order lines",
                value: order.items.length.toLocaleString(),
                icon: "inventory_2",
              },
              {
                label: "Readiness check",
                value: preview
                  ? preview.all_items_ready
                    ? "Ready"
                    : "Not ready"
                  : "Not checked",
                icon: "verified",
              },
            ].map((card) => (
              <article
                key={card.label}
                className="flex items-center justify-between gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5"
              >
                <div>
                  <p className="font-label text-label-sm text-light-on-surface-variant">
                    {card.label}
                  </p>
                  <p className="mt-2 font-headline text-headline-md text-light-on-surface">
                    {card.value}
                  </p>
                </div>
                <span className="material-symbols-outlined text-headline-md text-light-primary" aria-hidden="true">
                  {card.icon}
                </span>
              </article>
            ))}
          </section>

          <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-light-surface-container px-5 py-4">
              <div>
                <h2 className="font-title text-title-lg text-light-on-surface">
                  Dispatch · {order.challan_number}
                </h2>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  {order.customer_name || "Customer not recorded"} ·{" "}
                  {order.destination || "Destination not recorded"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={checkReadiness}
                  disabled={busy}
                  className="rounded border border-light-outline-variant px-3.5 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
                >
                  Check packing readiness
                </button>
                {preview?.all_items_ready &&
                  dispatchStatus !== "VERIFIED" &&
                  dispatchStatus !== "DISPATCHED" && (
                    <button
                      type="button"
                      onClick={prepareDispatch}
                      disabled={busy}
                      className="rounded bg-light-primary px-4 py-2 font-label text-label-sm text-light-on-primary hover:bg-light-primary-container disabled:opacity-50"
                    >
                      Prepare dispatch
                    </button>
                  )}
                {dispatchStatus === "VERIFIED" && (
                  <button
                    type="button"
                    onClick={confirmDispatch}
                    disabled={busy}
                    className="rounded bg-light-primary px-4 py-2 font-label text-label-sm text-light-on-primary hover:bg-light-primary-container disabled:opacity-50"
                  >
                    Confirm dispatch & post ledger
                  </button>
                )}
                {["VERIFIED", "DISPATCHED"].includes(dispatchStatus) && (
                  <button
                    type="button"
                    onClick={downloadChallan}
                    disabled={busy}
                    className="rounded border border-light-outline-variant px-3.5 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low disabled:opacity-50"
                  >
                    Download challan PDF
                  </button>
                )}
              </div>
            </header>

            {preview && (
              <div
                className={`m-4 rounded border p-4 font-body text-body-sm ${
                  preview.all_items_ready
                    ? "border-success bg-success-container text-on-success-container"
                    : "border-warning bg-warning-container text-on-warning-container"
                }`}
              >
                {preview.message}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="bg-light-surface-container-low">
                  <tr>
                    {[
                      "Product",
                      "Batch",
                      "Source location",
                      "Required",
                      "Picked",
                      "Packed",
                      "Pick type",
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
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-title text-title-sm text-light-on-surface">
                        {item.product_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm text-light-primary">
                        {item.batch_number}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm">
                        {item.source_location || "Not assigned"}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm tabular-nums">
                        {item.required_qty} units
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm tabular-nums">
                        {item.picked_qty} units
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm tabular-nums">
                        {item.packed_qty || 0} units
                      </td>
                      <td className="px-4 py-3 font-label text-label-sm">
                        {item.pack_type || "Not recorded"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="flex items-start gap-3 rounded-md border border-warning bg-warning-container p-4 text-on-warning-container">
            <span className="material-symbols-outlined" aria-hidden="true">
              info
            </span>
            <p className="font-body text-body-sm">
              The current API validates order packing readiness but does not
              expose RFID actual-versus-expected reads. This screen does not
              mark a carton as RFID-verified.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
