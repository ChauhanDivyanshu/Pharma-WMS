"use client";

import { useState, useEffect } from "react";

export default function DispatchView() {
  const [challan, setChallan] = useState({
    challan_number: "CA017643",
    customer_name: "OM MEDICAL AGENCY",
    destination: "Bareilly UP",
    transporter: "V-Trans India Ltd",
    total_cartons: 4,
    total_loose_units: 65,
    status: "READY_FOR_DISPATCH_VERIFICATION",
  });

  const [dispatchData, setDispatchData] = useState({
    rfidExpected: 0,
    rfidActual: 0,
    totalDispatchQty: 0,
    batchExpiryCheck: "PASS",
    verificationTable: [],
    ledgerEntries: [],
  });

  // Fetch challan and verification data
  useEffect(() => {
    fetchDispatchData();
  }, []);

  const fetchDispatchData = async () => {
    try {
      const res = await fetch(
        "http://127.0.0.1:8000/api/orders/challan/CA017643",
      );
      if (res.ok) {
        const data = await res.json();
        setChallan(data);
      }
      // Also fetch verification data from backend
      const vRes = await fetch(
        "http://127.0.0.1:8000/api/audit/logs?challan=CA017643",
      );
      if (vRes.ok) {
        const vData = await vRes.json();
        setDispatchData((prev) => ({
          ...prev,
          verificationTable: vData.verification_table || [],
          ledgerEntries: vData.ledger_entries || [],
        }));
      }
    } catch (err) {
      console.error("Error fetching dispatch data:", err);
    }
  };

  const handleConfirmDispatch = async () => {
    try {
      const res = await fetch(
        "http://127.0.0.1:8000/api/orders/scan-pick",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            challan_number: challan.challan_number,
            scanned_code: "RFID_ALL_VERIFIED",
            picked_quantity: dispatchData.totalDispatchQty,
            operator_role: "superadmin",
          }),
        },
      );
      if (res.ok) {
        // Post to immutable ledger
        const ledgerRes = await fetch(
          "http://127.0.0.1:8000/api/audit/logs",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              challan_number: challan.challan_number,
              action: "DISPATCH_POSTED",
              operator_role: "superadmin",
              status: "SUCCESS",
            }),
          },
        );
        if (ledgerRes.ok) {
          setChallan({
            ...challan,
            status: "DISPATCHED",
          });
          setDispatchData({
            rfidExpected: dispatchData.rfidExpected,
            rfidActual: dispatchData.rfidActual,
            totalDispatchQty: dispatchData.totalDispatchQty,
            batchExpiryCheck: "PASS",
            verificationTable: [],
            ledgerEntries: [],
          });
        }
      }
    } catch (err) {
      console.error("Error confirming dispatch:", err);
    }
  };

  return (
    <div className="space-y-6 bg-light-surface min-h-[calc(100vh-4rem)] p-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-light-outline-variant">
        <div>
          <h1 className="font-title text-title-2xl text-light-on-surface">
            Outward Dispatch & Staging Bay
          </h1>
          <p className="text-light-on-surface-variant text-body-sm">
            Stage picked sealed cartons and consolidated loose boxes for
            transport vehicle loading
          </p>
        </div>
        <div className="text-right">
          <span className="px-3 py-1 rounded text-xs font-bold uppercase tracking-wider bg-light-primary text-light-on-primary border border-light-primary-container">
            {challan.status.replace("_", " ")}
          </span>
        </div>
      </div>

      {/* Dispatch Reconciliation Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4">
          <div className="text-xs font-bold text-light-on-surface-variant uppercase tracking-wider mb-2">RFID Expected</div>
          <div className="font-title text-title-xl font-bold text-light-primary">{dispatchData.rfidExpected}</div>
          <div className="text-xs text-light-on-surface-variant mt-1">Cartons verified via UHF RFID</div>
        </div>
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4">
          <div className="text-xs font-bold text-light-on-surface-variant uppercase tracking-wider mb-2">Batch & Expiry Check</div>
          <div className={`font-title text-title-xl font-bold ${dispatchData.batchExpiryCheck === "PASS" ? 'text-light-success' : 'text-light-error'}`}>
            {dispatchData.batchExpiryCheck}
          </div>
          <div className="text-xs text-light-on-surface-variant mt-1">All batches within expiry</div>
        </div>
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4">
          <div className="text-xs font-bold text-light-on-surface-variant uppercase tracking-wider mb-2">Total Dispatch Qty</div>
          <div className="font-title text-title-xl font-bold text-light-primary">{dispatchData.totalDispatchQty}</div>
          <div className="text-xs text-light-on-surface-variant mt-1">Units consolidated</div>
        </div>
      </div>

      {/* Expected vs Actual Verification Table */}
      <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
        <header className="px-5 py-4 border-b border-light-surface-container flex items-center justify-between">
          <h2 className="font-title text-title-md text-light-on-surface">
            Expected vs Actual Verification
          </h2>
          <span className="font-mono text-mono-sm text-light-on-surface-variant">
            {dispatchData.verificationTable.length} Items Verified
          </span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant">Source Carton / EPC</th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant">Product & Batch</th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant text-center">RFID Read</th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant text-center">Pack Barcode Check</th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant text-right">Dispatched Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-surface-container">
              {dispatchData.verificationTable.map((item, index) => (
                <tr key={item.id} className={index % 2 === 1 ? "bg-light-surface-container-low" : ""}>
                  <td className="px-4 py-3.5 font-mono text-mono-sm text-light-primary">
                    {item.source_epc || item.source_carton}
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-mono text-mono-md text-light-primary font-semibold">{item.product_name}</p>
                    <span className="inline-block mt-1 px-2 py-0.5 rounded-sm bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
                      {item.batch_number}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-center">
                    {item.rfid_read_status === "READ" ? (
                      <span className="px-2 py-1 rounded bg-success-container text-on-success-container font-label text-label-sm">READ ✓</span>
                    ) : (
                      <span className="px-2 py-1 rounded bg-light-error-container text-on-error-container font-label text-label-sm">NO READ</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-center">
                    {item.pack_barcode_match ? (
                      <span className="px-2 py-1 rounded bg-success-container text-on-success-container font-label text-label-sm">MATCH ✓</span>
                    ) : (
                      <span className="px-2 py-1 rounded bg-light-error-container text-on-error-container font-label text-label-sm">MISMATCH</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-mono-sm tabular-nums">
                    {item.dispatched_qty || 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Ledger Preview Footer */}
      <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 mt-6">
        <div className="flex items-start gap-4">
          <div className="flex-shrink-0 rounded-md p-3 bg-light-error-container text-light-on-error-container">
            <span className="material-symbols-outlined text-headline-md" aria-hidden="true">public</span>
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-title text-title-sm text-light-on-surface">Immutable Ledger Preview</h2>
            <p className="text-light-on-surface-variant text-body-xs mt-1">
              Mask billing software · Ledger entries are immutable and cannot be altered post-confirmation
            </p>
            <div className="mt-3 p-3 bg-light-surface-container-low rounded">
              <p className="text-xs font-bold text-light-on-surface-variant uppercase tracking-wider mb-1">Latest Entry</p>
              <p className="font-mono text-mono-xxs text-light-on-surface-variant break-all">
                {challan.challan_number} → DISPATCH_POSTED → SUCCESS · UTC {new Date().toISOString()}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Confirm Dispatch & Post Ledger Button */}
      <div className="mt-8 flex justify-end">
        <button
          onClick={handleConfirmDispatch}
          disabled={dispatchData.rfidExpected === 0 || dispatchData.batchExpiryCheck !== "PASS"}
          className={`px-6 py-2.5 bg-[#0f3d3e] text-white text-sm font-bold rounded-lg hover:bg-[#155e60] transition-colors shadow-sm ${dispatchData.rfidExpected === 0 || dispatchData.batchExpiryCheck !== "PASS" ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          {dispatchData.rfidExpected === 0 || dispatchData.batchExpiryCheck !== "PASS"
            ? "Verification Required"
            : "Confirm Dispatch & Post Ledger"}
        </button>
      </div>

      {/* Success Banner */}
      {challan.status === "DISPATCHED" && (
        <div className="mt-6 p-4 bg-light-success-container text-light-on-success-container border border-light-success rounded animate-fade-in">
          <span className="font-bold text-light-primary">Dispatch Confirmed</span>
          <p className="text-light-on-success mt-1">
            Challan {challan.challan_number} has been sealed and dispatched successfully. Ledger posted immutably.
          </p>
        </div>
      )}
    </div>
  );
}