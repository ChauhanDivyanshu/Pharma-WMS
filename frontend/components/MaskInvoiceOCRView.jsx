"use client";

import { useEffect, useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

export default function MaskInvoiceOCRView() {
  const [fileName, setFileName] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewType, setPreviewType] = useState("");
  const [invoice, setInvoice] = useState(null);
  const [lines, setLines] = useState([]);
  const [reviewResult, setReviewResult] = useState(null);
  const [extractionMeta, setExtractionMeta] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [fefoStock, setFefoStock] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!previewUrl) return undefined;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const processDocument = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setBusy(true);
    setError("");
    setInvoice(null);
    setLines([]);
    setReviewResult(null);
    setExtractionMeta("");
    setFileName(file.name);
    setPreviewUrl(URL.createObjectURL(file));
    setPreviewType(
      file.type.startsWith("image/")
        ? "image"
        : file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
          ? "pdf"
          : "document",
    );

    try {
      const body = new FormData();
      body.append("file", file);
      const response = await apiFetch("/api/inward/upload-invoice", {
        method: "POST",
        body,
      });
      const result = await apiJson(response);
      setInvoice(result);
      setLines(
        (result.inventory_items || []).map((item) => ({
          product_name: item.product_name || "",
          hsn_code: item.hsn_code || "",
          batch_number: item.batch_number || "",
          mfg_date: item.mfg_date || "",
          expiry_date: item.expiry_date || "",
          pack_size: item.pack_size || "",
          declared_quantity: item.declared_strips ?? "",
          mrp: item.mrp ?? "",
          rate: item.rate ?? "",
        })),
      );
      const processing = result.document_processing || {};
      setExtractionMeta(
        `${processing.method || "document extraction"} · ${processing.pages || 1} page(s)`,
      );
    } catch (ocrError) {
      setError(ocrError.message);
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

  const canReview =
    lines.length > 0 &&
    lines.every(
      (line) =>
        line.product_name.trim() &&
        line.batch_number.trim() &&
        Number.isInteger(Number(line.declared_quantity)) &&
        Number(line.declared_quantity) > 0,
    );

  const reviewInvoice = async () => {
    if (!invoice?.receipt_id || !canReview) return;
    setBusy(true);
    setError("");
    try {
      const reviewedLines = lines.map((line) => ({
        ...line,
        declared_quantity: Number(line.declared_quantity),
        rate: line.rate === "" ? null : Number(line.rate),
        mrp: line.mrp === "" ? null : Number(line.mrp),
      }));
      const response = await apiFetch(
        `/api/inward/${invoice.receipt_id}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: reviewedLines }),
        },
      );
      setReviewResult(await apiJson(response));
    } catch (reviewError) {
      setError(reviewError.message);
    } finally {
      setBusy(false);
    }
  };

  const loadFefoStock = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/batches/fefo-allocate", {
        method: "POST",
      });
      const result = await apiJson(response);
      setFefoStock(
        (result.fefo_order || []).filter(
          (item) =>
            !batchFilter ||
            item.batch_number.toLowerCase().includes(batchFilter.toLowerCase()),
        ),
      );
    } catch (stockError) {
      setError(stockError.message);
    } finally {
      setBusy(false);
    }
  };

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

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-4">
        <div className="flex items-start gap-3">
          <span className="material-symbols-outlined text-success" aria-hidden="true">
            verified_user
          </span>
          <div>
            <p className="font-label text-label-md text-light-on-surface">
              Invoice review draft
            </p>
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
              Extract and review invoice rows from images, PDFs, and modern
              Word documents. Upload creates a draft; saving a review does not
              post stock.
            </p>
          </div>
        </div>
        <span className="rounded-sm bg-warning-container px-2 py-1 font-label text-label-sm text-on-warning-container">
          No stock reserved
        </span>
      </section>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest xl:col-span-5">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant bg-light-surface-container-low px-4 py-3">
            <h2 className="font-label text-label-md text-light-on-surface">
              Source invoice document
            </h2>
            <span className="font-mono text-mono-sm text-light-on-surface-variant">
              {fileName || "No file selected"}
            </span>
          </header>
          <div className="flex min-h-[360px] items-center justify-center bg-light-surface-container p-5">
            {previewUrl && previewType === "image" ? (
              <img
                src={previewUrl}
                alt="Uploaded invoice image preview"
                className="max-h-[560px] max-w-full rounded border border-light-outline-variant object-contain shadow-sm"
              />
            ) : previewUrl && previewType === "pdf" ? (
              <iframe
                src={previewUrl}
                title="Uploaded invoice PDF preview"
                className="h-[560px] w-full rounded border border-light-outline-variant bg-white"
              />
            ) : previewUrl ? (
              <div className="text-center">
                <span className="material-symbols-outlined text-5xl text-light-primary" aria-hidden="true">
                  description
                </span>
                <p className="mt-2 font-label text-label-md text-light-on-surface">
                  Word document selected
                </p>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  Text and embedded images will be extracted.
                </p>
              </div>
            ) : (
              <label className="flex min-h-[300px] w-full cursor-pointer flex-col items-center justify-center rounded border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-6 text-center">
                <span className="material-symbols-outlined text-4xl text-light-primary" aria-hidden="true">
                  upload_file
                </span>
                <span className="mt-3 font-label text-label-md text-light-on-surface">
                  Select an invoice document
                </span>
                <span className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  PNG, JPG, PDF, or Word (.docx)
                </span>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx"
                  onChange={processDocument}
                  disabled={busy}
                  className="sr-only"
                />
              </label>
            )}
          </div>
          {previewUrl && (
            <div className="border-t border-light-surface-container p-4">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded border border-light-outline-variant px-3 py-2 font-label text-label-sm text-light-primary hover:bg-light-surface-container-low">
                <span className="material-symbols-outlined" aria-hidden="true">
                  upload_file
                </span>
                {busy ? "Reading document..." : "Choose another document"}
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx"
                  onChange={processDocument}
                  disabled={busy}
                  className="sr-only"
                />
              </label>
            </div>
          )}
        </section>

        <section className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5 xl:col-span-7">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-light-surface-container pb-3">
            <div>
              <h2 className="font-title text-title-md text-light-on-surface">
                Parsed invoice items
              </h2>
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                Verify every candidate against the source before saving the
                invoice review.
              </p>
              {extractionMeta && (
                <p className="mt-1 font-mono text-mono-sm text-light-on-surface-variant">
                  {extractionMeta}
                </p>
              )}
            </div>
            <span className="rounded-sm bg-light-secondary-container px-2 py-1 font-label text-label-sm text-light-on-secondary-container">
              {invoice ? `${lines.length} candidate row(s)` : "Awaiting document"}
            </span>
          </header>
          {invoice && (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-x-6 gap-y-2 rounded border border-light-outline-variant bg-light-surface-container-low p-3 font-body text-body-sm text-light-on-surface">
                <span>
                  Invoice: <strong>{invoice.invoice_number || "Not detected"}</strong>
                </span>
                <span>
                  Party: <strong>{invoice.consignee || "Not detected"}</strong>
                </span>
                <span>
                  Draft: <strong>#{invoice.receipt_id}</strong>
                </span>
              </div>

              {lines.length > 0 ? (
                <>
                  <div className="overflow-x-auto rounded border border-light-outline-variant">
                    <table className="w-full min-w-[1250px] border-collapse text-left">
                      <thead className="bg-light-surface-container-low">
                        <tr>
                          {[
                            "Line",
                            "Product",
                            "HSN",
                            "Batch",
                            "Mfg",
                            "Expiry",
                            "Pack",
                            "Qty",
                            "MRP",
                            "Rate",
                            "Review",
                          ].map((label) => (
                            <th
                              key={label}
                              className="px-3 py-3 font-label text-label-sm text-light-on-surface-variant"
                            >
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-surface-container">
                        {lines.map((line, index) => (
                          <tr key={`${invoice.receipt_id}-${index}`}>
                            <td className="px-3 py-3 font-mono text-mono-sm">
                              {index + 1}
                            </td>
                            {[
                              ["product_name", "text"],
                              ["hsn_code", "text"],
                              ["batch_number", "text"],
                              ["mfg_date", "text"],
                              ["expiry_date", "text"],
                              ["pack_size", "text"],
                              ["declared_quantity", "number"],
                              ["mrp", "number"],
                              ["rate", "number"],
                            ].map(([key, type]) => (
                              <td key={key} className="px-2 py-2">
                                <input
                                  aria-label={`${key.replaceAll("_", " ")} line ${index + 1}`}
                                  type={type}
                                  min={type === "number" ? "0" : undefined}
                                  step={type === "number" ? "any" : undefined}
                                  value={line[key]}
                                  disabled={busy || Boolean(reviewResult)}
                                  onChange={(event) =>
                                    updateLine(index, key, event.target.value)
                                  }
                                  className="w-full min-w-20 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-2 font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary disabled:cursor-not-allowed disabled:opacity-70"
                                />
                              </td>
                            ))}
                            <td className="px-3 py-3">
                              <span className="rounded-sm bg-warning-container px-2 py-1 font-label text-label-sm text-on-warning-container">
                                {reviewResult ? "Reviewed" : "Check"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      OCR values are suggestions. Check product, batch, and
                      quantity against the invoice.
                    </p>
                    <button
                      type="button"
                      onClick={reviewInvoice}
                      disabled={busy || !canReview || Boolean(reviewResult)}
                      className="rounded bg-light-primary px-4 py-2.5 font-label text-label-md text-light-on-primary hover:bg-light-primary-container disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {reviewResult
                        ? "Invoice review saved"
                        : busy
                          ? "Saving review..."
                          : "Save reviewed rows"}
                    </button>
                  </div>
                </>
              ) : (
                <p className="rounded border border-warning bg-warning-container p-3 font-body text-body-sm text-on-warning-container">
                  No medicine rows could be confidently extracted. Review the
                  source invoice manually; no inventory was created.
                </p>
              )}

              {invoice.filtered_non_stock_lines?.length > 0 && (
                <div className="rounded border border-light-outline-variant p-3">
                  <h3 className="font-label text-label-md text-light-on-surface">
                    Non-stock invoice charges
                  </h3>
                  <ul className="mt-2 space-y-1 font-body text-body-sm text-light-on-surface-variant">
                    {invoice.filtered_non_stock_lines.map((item, index) => (
                      <li key={`${item.description}-${index}`}>
                        {item.description} · {item.amount ?? "Amount not detected"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {reviewResult && (
        <section className="rounded-md border border-success bg-success-container p-4 text-on-success-container">
          <h2 className="font-label text-label-md">Invoice review saved</h2>
          <p className="mt-1 font-body text-body-sm">
            Receipt {reviewResult.receipt_id} is reviewed; stock has not been
            posted. Physical counting, independent verification, and GRN posting
            are separate steps.
          </p>
        </section>
      )}

      <section className="rounded-md border border-warning bg-warning-container p-4 text-on-warning-container">
        <h2 className="font-label text-label-md">RFID and QR next steps</h2>
        <p className="mt-1 font-body text-body-sm">
          This table lets you verify invoice rows, but it does not write RFID
          tags or print labels. GRN creates a carton QR identifier; actual QR
          printing and RFID encoding need a configured printer and compatible
          RFID reader/encoder, plus a verified read-back.
        </p>
      </section>

      <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-light-surface-container px-5 py-4">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">
              FEFO stock candidates
            </h2>
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
              Read-only eligibility list; allocation requires a supported
              challan workflow.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="batch-filter">
              Filter by batch number
            </label>
            <input
              id="batch-filter"
              value={batchFilter}
              onChange={(event) => setBatchFilter(event.target.value)}
              placeholder="Filter batch number"
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-mono-sm"
            />
            <button
              type="button"
              onClick={loadFefoStock}
              disabled={busy}
              className="rounded bg-light-primary px-4 py-2 font-label text-label-sm text-light-on-primary hover:bg-light-primary-container disabled:opacity-50"
            >
              Load FEFO candidates
            </button>
          </div>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead className="bg-light-surface-container-low">
              <tr>
                {["Product", "Batch", "Expiry", "Available", "Location"].map(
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
              {fefoStock.map((stock) => (
                <tr key={stock.carton_id}>
                  <td className="px-4 py-3 font-title text-title-sm text-light-on-surface">
                    {stock.product_name}
                  </td>
                  <td className="px-4 py-3 font-mono text-mono-sm text-light-primary">
                    {stock.batch_number}
                  </td>
                  <td className="px-4 py-3 font-mono text-mono-sm">
                    {stock.expiry_date}
                  </td>
                  <td className="px-4 py-3 font-mono text-mono-sm tabular-nums">
                    {Number(stock.available_qty).toLocaleString()} units
                  </td>
                  <td className="px-4 py-3 font-mono text-mono-sm">
                    {stock.location}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!fefoStock.length && (
          <p className="px-5 py-4 font-body text-body-sm text-light-on-surface-variant">
            Load stock candidates to view available batches. No allocation is
            performed by this screen.
          </p>
        )}
      </section>
    </div>
  );
}
