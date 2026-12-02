"use client";

import { useState } from "react";
import { apiFetch, apiJson } from "../lib/api";
import InwardReceiptWorkflow from "./InwardReceiptWorkflow";

const emptyLine = () => ({ product_name: "", batch_number: "", declared_quantity: "", hsn_code: "", mfg_date: "", expiry_date: "", carton_count: "", location: "", rate: "", mrp: "", pack_size: "" });

const inwardSteps = [
  "Supplier invoice",
  "Physical verification",
  "RFID carton tagging",
  "Rack putaway",
];

function WorkflowSteps({ currentStep }) {
  return (
    <ol className="grid gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-4 sm:grid-cols-2 xl:grid-cols-4">
      {inwardSteps.map((step, index) => {
        const complete = index < currentStep;
        const active = index === currentStep;
        return (
          <li key={step} className="flex items-center gap-3">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-label text-label-sm ${
                complete
                  ? "bg-success-container text-on-success-container"
                  : active
                    ? "bg-light-primary text-light-on-primary"
                    : "bg-light-surface-container-high text-light-on-surface-variant"
              }`}
            >
              {complete ? "✓" : index + 1}
            </span>
            <span
              className={`font-label text-label-sm ${
                active ? "text-light-primary" : "text-light-on-surface"
              }`}
            >
              {step}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function InwardGRNView({ userRole }) {
  const [invoice, setInvoice] = useState(null);
  const [lines, setLines] = useState([]);
  const [reviewResult, setReviewResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openReceipt, setOpenReceipt] = useState("");
  const [receiptInput, setReceiptInput] = useState("");

  const handleUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setBusy(true);
    setError("");
    setInvoice(null);
    setLines([]);
    setReviewResult(null);
    setOpenReceipt("");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await apiFetch("/api/inward/upload-invoice", {
        method: "POST",
        body,
      });
      const data = await apiJson(response);
      setInvoice(data);
      setLines(
        (data.inventory_items || []).map((item) => ({
          product_name: item.product_name || "",
          batch_number: item.batch_number || "",
          declared_quantity: item.declared_strips ?? "",
          hsn_code: item.hsn_code || "",
          mfg_date: item.mfg_date || "",
          expiry_date: item.expiry_date || "",
          carton_count: item.case_count ?? "",
          location: item.allocated_space || "",
          rate: item.rate ?? "",
          mrp: item.mrp ?? "",
          pack_size: item.pack_size || "",
        })),
      );
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  };

  const updateLine = (index, key, value) => {
    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, [key]: value } : line,
      ),
    );
  };

  const reviewInvoice = async () => {
    if (!invoice?.receipt_id || !lines.length) return;
    setBusy(true);
    setError("");
    try {
      const reviewedLines = lines.map((line) => ({
        ...line,
        declared_quantity: Number(line.declared_quantity),
        carton_count: line.carton_count ? Number(line.carton_count) : null,
        rate: line.rate ? Number(line.rate) : null,
        mrp: line.mrp ? Number(line.mrp) : null,
      }));
      const response = await apiFetch(
        `/api/inward/${invoice.receipt_id}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: reviewedLines }),
        },
      );
      const reviewed = await apiJson(response);
      setReviewResult(reviewed);
      setOpenReceipt(String(reviewed.receipt_id));
      setReceiptInput(String(reviewed.receipt_id));
    } catch (reviewError) {
      setError(reviewError.message);
    } finally {
      setBusy(false);
    }
  };

  const canReview =
    lines.length > 0 &&
    lines.every(
      (line) =>
        line.product_name.trim() &&
        line.batch_number.trim() &&
        Number.isInteger(Number(line.declared_quantity)) &&
        Number(line.declared_quantity) > 0,
    );

  return (
    <div className="space-y-6">
      <WorkflowSteps currentStep={reviewResult ? 1 : 0} />
      <div className="flex flex-wrap items-end gap-2 rounded border bg-white p-4"><label className="text-sm">Resume reviewed receipt by ID<input className="ml-2 rounded border px-3 py-2" type="number" min="1" value={receiptInput} onChange={e => setReceiptInput(e.target.value)} /></label><button className="rounded border px-3 py-2 text-sm" onClick={() => setOpenReceipt(receiptInput)} disabled={!/^[1-9]\d*$/.test(receiptInput)}>Open receipt</button><span className="text-sm text-slate-600">Use the receipt ID to continue after sign-in or refresh.</span></div>

      <section className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-light-surface-container pb-4">
          <div>
            <h2 className="font-title text-title-lg text-light-on-surface">
              Supplier invoice intake
            </h2>
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
              Images, PDFs, and Word documents are extracted into a draft only.
              Review candidates before any receiving workflow.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded bg-light-primary px-4 py-2.5 font-label text-label-md text-light-on-primary transition-colors hover:bg-light-primary-container">
            <span className="material-symbols-outlined" aria-hidden="true">
              upload_file
            </span>
            {busy ? "Processing invoice..." : "Upload supplier document"}
            <input
              type="file"
              accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,image/*"
              onChange={handleUpload}
              disabled={busy}
              className="sr-only"
            />
          </label>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded border border-light-error bg-light-error-container p-3 font-body text-body-sm text-light-on-error-container"
          >
            {error}
          </div>
        )}

        {invoice && (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-label text-label-md text-light-on-surface">
                  Draft receipt{" "}
                  <span className="font-mono text-light-primary">
                    #{invoice.receipt_id}
                  </span>
                </p>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  Invoice {invoice.invoice_number || "not detected"} ·{" "}
                  {invoice.consignee || "Supplier not detected"} ·{" "}
                  {invoice.raw_lines_found || 0} candidate lines
                </p>
              </div>
              <span className="rounded-sm bg-warning-container px-2 py-1 font-label text-label-sm text-on-warning-container">
                Human review required
              </span>
            </div>

            {lines.length > 0 ? (
              <div className="space-y-4">
                {lines.map((line, index) => (
                  <div
                    key={`${invoice.receipt_id}-${index}`}
                    className="grid gap-4 rounded border border-light-outline-variant bg-light-surface-container-low p-4 sm:grid-cols-2 xl:grid-cols-4"
                  >
                    {[
                      ["Product name", "product_name", "text"],
                      ["Batch number", "batch_number", "text"],
                      ["Declared units", "declared_quantity", "number"],
                      ["HSN code", "hsn_code", "text"],
                      ["Manufacturing date", "mfg_date", "text"],
                      ["Expiry date", "expiry_date", "text"],
                      ["Pack size", "pack_size", "text"],
                      ["Rate", "rate", "number"],
                      ["MRP", "mrp", "number"],
                    ].map(([label, key, type]) => (
                      <label key={key} className="block">
                        <span className="mb-1 block font-label text-label-sm text-light-on-surface-variant">
                          {label}
                        </span>
                        <input
                          type={type}
                          min={type === "number" ? "0" : undefined}
                          step={type === "number" ? "any" : undefined}
                          disabled={!!reviewResult}
                          value={line[key]}
                          onChange={(event) =>
                            updateLine(index, key, event.target.value)
                          }
                          className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        />
                      </label>
                    ))}
                    {!reviewResult && <div className="sm:col-span-2 xl:col-span-4 flex justify-end border-t pt-3"><button type="button" onClick={() => { if (window.confirm(`Remove ${line.product_name || "this invoice line"}? This cannot be undone.`)) setLines((current) => current.filter((_, i) => i !== index)); }} className="rounded border border-red-300 px-3 py-1 text-sm text-red-700">Remove this line…</button></div>}
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    OCR candidates must be checked against the source invoice.
                  </p>
                  <button
                    type="button"
                    onClick={reviewInvoice}
                    disabled={busy || !canReview || reviewResult}
                    className="rounded bg-light-primary px-4 py-2.5 font-label text-label-md text-light-on-primary hover:bg-light-primary-container disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {reviewResult ? "Invoice line reviewed" : "Save reviewed invoice line"}
                  </button>
                </div>
              </div>
            ) : (
              <p className="rounded border border-warning bg-warning-container p-3 font-body text-body-sm text-on-warning-container">
                No stock line could be confidently extracted. This draft needs
                manual review; no inventory was created.
              </p>
            )}
            {!reviewResult && <button type="button" onClick={() => setLines((current) => [...current, emptyLine()])} className="rounded border border-light-primary px-4 py-2 text-sm text-light-primary">+ Add invoice line manually</button>}
            {(invoice.filtered_non_stock_lines || []).length > 0 && <div className="rounded border border-warning p-3 text-sm"><strong>Excluded candidates — check against invoice</strong><ul>{invoice.filtered_non_stock_lines.map((item, i) => <li key={i}>{item.description} · HSN {item.hsn || "unknown"} · amount {item.amount ?? "unknown"}</li>)}</ul></div>}
          </div>
        )}
      </section>

      {reviewResult && (
        <div className="rounded border border-success bg-success-container p-4 text-on-success-container">
          <p className="font-label text-label-md">Draft review saved</p>
          <p className="mt-1 font-body text-body-sm">
            Receipt {reviewResult.receipt_id} is now{" "}
            {reviewResult.receipt_status}. Stock remains unposted until the
            receiving count, independent check, and GRN posting are complete.
          </p>
        </div>
      )}

      {openReceipt && <InwardReceiptWorkflow receiptId={openReceipt} userRole={userRole} />}

      <section className="flex items-start gap-3 rounded-md border border-warning bg-warning-container p-4 text-on-warning-container">
        <span className="material-symbols-outlined" aria-hidden="true">
          info
        </span>
        <div>
          <p className="font-label text-label-md">RFID and putaway status</p>
          <p className="mt-1 font-body text-body-sm">
            QR labels use your browser print dialog; scan each printed label and physically confirm putaway. RFID encoding and hardware readback are not implemented.
          </p>
        </div>
      </section>
    </div>
  );
}
