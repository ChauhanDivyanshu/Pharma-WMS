"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch, apiJson } from "../lib/api";

const inputClass = "w-full rounded border border-slate-300 px-3 py-2 text-sm";
const buttonClass = "rounded bg-teal-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40";

export default function InwardReceiptWorkflow({ receiptId, userRole }) {
  const [receipt, setReceipt] = useState(null);
  const [locations, setLocations] = useState([]);
  const [forms, setForms] = useState({});
  const [label, setLabel] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState({ name: "", sku: "", hsn_code: "", pack_size: "", location: "" });

  const load = async () => {
    const data = await apiJson(await apiFetch(`/api/inward/${receiptId}`));
    setReceipt(data);
  };
  useEffect(() => {
    setReceipt(null); setForms({}); setLabel(null); setError("");
    load().catch(e => setError(e.message));
    apiFetch("/api/inward/locations").then(apiJson).then(setLocations).catch(e => setError(e.message));
  // Receipt reloads whenever the operator opens a different ID.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptId]);
  const change = (id, key, value) => setForms(prev => ({ ...prev, [id]: { ...prev[id], [key]: value } }));
  const call = async (path, body) => {
    setBusy(true); setError("");
    try {
      await apiJson(await apiFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }));
      await load();
      setLocations(await apiJson(await apiFetch("/api/inward/locations")));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const quantities = (value) => (value || "").split(/[,\n]/).map(x => x.trim()).map(x => /^\d+$/.test(x) ? Number(x) : 0);
  if (!receipt) return <div className="rounded border p-4">{error || "Loading receipt…"}</div>;
  return <section className="space-y-4 rounded-md border border-slate-300 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold">Reviewed invoice &amp; carton receiving</h2><p className="text-sm text-slate-600">Receipt #{receipt.receipt_id} · Invoice {receipt.invoice_number || "—"} · {receipt.receipt_status}</p></div><button className="rounded border px-3 py-2 text-sm" onClick={() => load().catch(e => setError(e.message))}>Refresh status</button></div>
    {error && <div role="alert" className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    <p className="text-sm text-slate-600">Invoice quantity and physical quantity are separate. Enter one quantity per master carton in the invoice's unit; do not enter invoice units as carton count. QR labels are draft until GRN is posted.</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-100"><tr>{["Product", "HSN", "Pack", "Batch", "Mfg / Exp", "Invoice qty", "Physical qty", "Cartons", "Location", "Rate / MRP"].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{receipt.lines.map(line => <tr className="border-b" key={line.id}><td className="p-2">{line.product_name}</td><td>{line.hsn_code || "—"}</td><td>{line.pack_size || "—"}</td><td>{line.batch_number}</td><td>{line.mfg_date || "—"} / {line.expiry_date || "—"}</td><td>{line.declared_quantity}</td><td>{line.counted_quantity ?? "—"}</td><td>{line.cartons.length || "—"}</td><td>{line.location || "—"}</td><td>{line.rate ?? "—"} / {line.mrp ?? "—"}</td></tr>)}</tbody></table></div>
    {(userRole === "admin" || userRole === "superadmin") && <details className="rounded border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-semibold">Administrator: configure missing product or basement location</summary><p className="my-2 text-xs text-slate-600">Only create approved master data after checking it is not already present. Product name must exactly match the reviewed invoice line. Do not invent a SKU or HSN.</p><div className="grid gap-2 md:grid-cols-4">{[["name", "Product name"], ["sku", "Approved SKU"], ["hsn_code", "HSN"], ["pack_size", "Pack size"]].map(([key, title]) => <label key={key} className="text-xs">{title}<input className={inputClass} value={setup[key]} onChange={e => setSetup({ ...setup, [key]: e.target.value })} /></label>)}<button className={buttonClass} disabled={busy || !setup.name || !setup.sku || !setup.hsn_code || !setup.pack_size} onClick={() => { if (window.confirm("Create this product master?")) call("/api/inward/master/product", setup); }}>Create product master</button></div><div className="mt-3 flex flex-wrap items-end gap-2"><label className="text-xs">Approved basement space<input className={inputClass} placeholder="BASEMENT-A" value={setup.location} onChange={e => setSetup({ ...setup, location: e.target.value.toUpperCase() })} /></label><button className={buttonClass} disabled={busy || !setup.location} onClick={() => { if (window.confirm("Create this basement location?")) call("/api/inward/master/location", { name: setup.location }); }}>Create location</button></div></details>}
    {receipt.lines.map(line => {
      const f = forms[line.id] || {};
      const count = quantities(f.count);
      const checker = quantities(f.check);
      return <div key={line.id} className="space-y-3 rounded border border-slate-200 p-4"><h3 className="font-semibold">{line.product_name} · {line.batch_number} <span className="text-sm font-normal text-slate-600">({line.review_status})</span></h3>
        {!line.cartons.length && receipt.receipt_status !== "POSTED" && <div className="grid gap-3 md:grid-cols-3">
          <label className="text-sm">Physical quantity in each carton, comma separated<input className={inputClass} placeholder="e.g. 1800, 1200" value={f.count || ""} onChange={e => change(line.id, "count", e.target.value)} /></label>
          <label className="text-sm">Configured storage location<select className={inputClass} value={f.location || ""} onChange={e => change(line.id, "location", e.target.value)}><option value="">Select location</option>{locations.filter(loc => loc.floor?.toLowerCase() === "basement").map(loc => <option key={loc.name} value={loc.name}>{loc.name} · {loc.floor}</option>)}</select></label>
          <label className="text-sm">Reason if physical total differs<input className={inputClass} value={f.reason || ""} onChange={e => change(line.id, "reason", e.target.value)} /></label>
          <div className="md:col-span-3 flex flex-wrap gap-3 items-center"><button className={buttonClass} disabled={busy || !f.location || count.some(x => !Number.isSafeInteger(x) || x <= 0)} onClick={() => call("/api/inward/verify-carton-item", { receipt_id: receipt.receipt_id, line_id: line.id, carton_quantities: count, allocated_space: f.location, discrepancy_reason: f.reason || "" })}>Save physical count &amp; create QR IDs</button><span className="text-sm text-slate-600">{locations.some(loc => loc.floor?.toLowerCase() === "basement") ? "QR IDs change if you reset the count; remove old printed labels." : "No active locations configured. Ask an administrator to configure a location."}</span></div>
        </div>}
        {line.cartons.length > 0 && <div className="flex flex-wrap gap-2">{line.cartons.map((carton, i) => <button key={carton.id} className="rounded border border-teal-700 px-3 py-2 text-sm text-teal-800" onClick={() => setLabel({ carton, line, index: i + 1 })}>Print QR · carton {i + 1} ({carton.quantity})</button>)}</div>}
        {line.cartons.length > 0 && line.verified_quantity == null && <button className="rounded border border-red-400 px-3 py-2 text-sm text-red-700" disabled={busy} onClick={() => { const reason = window.prompt("Reason for recount? Previously printed QR labels will become invalid and must be removed."); if (reason && reason.trim() && window.confirm("Invalidate all previous carton QR labels for this line? Remove them physically before printing replacements.")) call(`/api/inward/${receipt.receipt_id}/lines/${line.id}/recount`, { reason }); }}>Reset count / invalidate labels…</button>}
        {line.cartons.length > 0 && line.verified_quantity == null && <div className="flex flex-wrap items-end gap-3 rounded bg-amber-50 p-3"><label className="text-sm">Independent checker: re-enter each carton quantity<input className={inputClass} placeholder="e.g. 1800, 1200" value={f.check || ""} onChange={e => change(line.id, "check", e.target.value)} /></label><button className={buttonClass} disabled={busy || checker.some(x => !Number.isSafeInteger(x) || x <= 0)} onClick={() => call("/api/inward/physical-verification", { receipt_id: receipt.receipt_id, line_id: line.id, actual_quantity: checker.reduce((a,b) => a+b,0), carton_quantities: checker })}>Confirm independent check</button><p className="text-xs text-slate-600">A different authorized user must check. If counts differ, ask the receiving operator to reset the count and remove old labels before recounting.</p></div>}
        {line.approval && <div className="text-sm">Quantity variance approval: {line.approval.status} (#{line.approval.id}) {line.approval.status === "PENDING" && userRole === "superadmin" && <button className="ml-2 rounded border px-2 py-1" disabled={busy} onClick={() => { if (window.confirm("Approve this quantity variance after reviewing the invoice and physical count?")) call("/api/approvals/approve", { approval_id: line.approval.id, action: "approve" }); }}>Approve variance</button>}</div>}
      </div>;
    })}
    <div className="flex items-center gap-3"><button className={buttonClass} disabled={busy || receipt.receipt_status !== "PHYSICALLY_VERIFIED"} onClick={() => { if (window.confirm("Post independently checked cartons to inventory?")) call(`/api/inward/${receipt.receipt_id}/post-grn`); }}>Submit verified GRN to inventory</button><span className="text-sm text-slate-600">Only the independent checker can post. Variances require separate approval.</span></div>
    {receipt.receipt_status === "POSTED" && <p role="status" className="rounded bg-green-50 p-3 text-green-800">GRN posted to inventory. QR labels can be reprinted above; printing does not confirm physical attachment or RFID encoding.</p>}
    {label && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><div className="max-w-lg rounded bg-white p-5"><div id="inward-print-label" className="space-y-2 text-black"><strong>CARE FORMULATION LABS · CARTON</strong><div>{label.line.product_name}</div><div>Batch: {label.line.batch_number} · Mfg: {label.line.mfg_date || "—"} · Exp: {label.line.expiry_date || "—"}</div><div>Pack: {label.line.pack_size || "—"}</div><div>Qty: {label.carton.quantity} · {label.line.location}</div><div>Receipt #{receipt.receipt_id} · Carton {label.index} {receipt.receipt_status !== "POSTED" ? "· NOT POSTED" : ""}</div><QRCodeSVG value={label.carton.qr_code} size={180} level="M" marginSize={4} /><div className="break-all text-xs">{label.carton.qr_code}</div></div><p className="mt-3 text-xs">Select your installed printer in the browser print dialog. Scan the printed QR to confirm readability. RFID is not encoded.</p><div className="mt-4 flex gap-2"><button className={buttonClass} onClick={() => window.print()}>Print label</button><button className="rounded border px-3 py-2" onClick={() => setLabel(null)}>Close</button></div></div></div>}
  </section>;
}
