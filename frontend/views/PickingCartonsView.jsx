"use client";

import { useEffect, useState } from "react";

export default function PickingCartonsView() {
  const [challan, setChallan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [scanInputs, setScanInputs] = useState({
    locationBarcode: "",
    cartonRfid: "",
    pickQuantity: "",
  });
  const [scanResults, setScanResults] = useState({
    locationVerified: false,
    cartonVerified: false,
    wrongBatchAlert: false,
  });
  const [pickedItems, setPickedItems] = useState({});

  const fetchChallan = async () => {
    try {
      setLoading(true);
      const res = await fetch(
        "http://127.0.0.1:8000/api/orders/challan/CA017643",
      );
      if (res.ok) {
        const data = await res.json();
        setChallan(data);
      }
    } catch (err) {
      console.error("Error fetching challan:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchChallan();
  }, []);

  const handleLocationScan = () => {
    const validLocation = "WH01-Z01-RACK-A01-S02-B03";
    setScanResults((prev) => ({
      ...prev,
      locationVerified: scanInputs.locationBarcode === validLocation,
    }));
  };

  const handleCartonScan = () => {
    const validCarton = "CTN-003 (EPC ...9A1B0003)";
    const isCorrectBatch = scanInputs.cartonRfid.includes("CTN-003") || scanInputs.cartonRfid.includes("CTN-004");
    setScanResults((prev) => ({
      ...prev,
      cartonVerified: isCorrectBatch,
      wrongBatchAlert: !isCorrectBatch && scanInputs.cartonRfid.length > 0,
    }));
  };

  const handlePickConfirm = async (item) => {
    const qty = pickedItems[item.id] || item.required_qty - item.picked_qty;
    try {
      const res = await fetch("http://127.0.0.1:8000/api/orders/scan-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challan_number: challan?.challan_number,
          item_id: item.id,
          scanned_code: scanInputs.cartonRfid || "RFID_VERIFIED",
          picked_quantity: qty,
          operator_role: "picker",
        }),
      });
      if (res.ok) {
        fetchChallan();
        setPickedItems((prev) => ({ ...prev, [item.id]: 0 }));
      }
    } catch (err) {
      console.error("Error submitting pick:", err);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-light-on-surface-variant">Loading Challan items...</div>
      </div>
    );
  }

  if (!challan) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-light-on-surface-variant">No Challan record found.</div>
      </div>
    );
  }

  // Determine batch lock from first item
  const batchLock = challan.items[0]?.batch_number || "26EJ31B";
  const requiredUnits = challan.items.reduce((sum, item) => sum + item.required_qty, 0);

  return (
    <div className="space-y-6 bg-light-surface min-h-[calc(100vh-4rem)] p-6">
      {/* Active Pick Task Header */}
      <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-title text-title-lg text-light-on-surface">Pick Task #PK-2026-892</h2>
              <span className="px-2 py-0.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm">Batch Lock: {batchLock}</span>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
              Invoice: <span className="font-mono">MSK-2026-4418</span> · Customer: Apollo Pharmacy South Ex · Required: <strong className="text-light-on-surface">{requiredUnits} Units</strong>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setScanResults((prev) => ({ ...prev, wrongBatchAlert: true }))}
              className="px-3.5 py-2 rounded border border-light-error text-light-error font-label text-label-md hover:bg-light-error-container transition-colors duration-state-change"
            >
              Simulate Wrong Batch Scan
            </button>
            <button
              type="button"
              disabled={!scanResults.locationVerified || !scanResults.cartonVerified}
              className="px-4 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors duration-state-change disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Complete Pick & Send to Dispatch
            </button>
          </div>
        </div>

        {/* Wrong Batch Block Alert */}
        {scanResults.wrongBatchAlert && (
          <div className="rounded-md p-4 bg-light-error-container text-light-on-error-container border border-light-error flex items-start justify-between gap-3 animate-fade-in">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-headline-md shrink-0" aria-hidden="true">block</span>
              <div>
                <p className="font-title text-title-sm">PICK BLOCKED: Batch Mismatch Detected</p>
                <p className="font-body text-body-sm">
                  Scanned Carton <span className="font-mono font-semibold">CTN-009</span> contains Batch <span className="font-mono font-semibold">26EJ14A</span>. Order requires locked Batch <span className="font-mono font-semibold">{batchLock}</span>. Silent substitution is prohibited.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setScanResults((prev) => ({ ...prev, wrongBatchAlert: false }))}
              className="font-label text-label-sm underline shrink-0"
            >
              Acknowledge
            </button>
          </div>
        )}

        {/* Scan Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-light-surface-container">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-light-on-surface">1. Location Barcode Scan</span>
            <div className="relative flex items-center">
              <span className="material-symbols-outlined absolute left-3 text-success text-title-md" aria-hidden="true">qr_code_scanner</span>
              <input
                type="text"
                value={scanInputs.locationBarcode}
                onChange={(e) => setScanInputs((prev) => ({ ...prev, locationBarcode: e.target.value }))}
                placeholder="Scan location barcode..."
                className={`w-full pl-10 pr-24 py-2 rounded border ${scanResults.locationVerified ? 'border-success bg-light-surface-container-lowest' : 'border-light-outline-variant bg-light-surface'} font-mono text-mono-md text-light-on-surface`}
              />
              <span className="absolute right-3 font-label text-label-sm text-success">
                {scanResults.locationVerified ? "Verified ✓" : "Scan to verify"}
              </span>
            </div>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md text-light-on-surface">2. Carton RFID EPC / Medicine Barcode</span>
            <div className="relative flex items-center">
              <span className="material-symbols-outlined absolute left-3 text-light-primary text-title-md" aria-hidden="true">contactless</span>
              <input
                type="text"
                value={scanInputs.cartonRfid}
                onChange={(e) => setScanInputs((prev) => ({ ...prev, cartonRfid: e.target.value }))}
                placeholder="Scan carton RFID tag..."
                className={`w-full pl-10 pr-24 py-2 rounded border ${scanResults.cartonVerified ? 'border-light-primary bg-light-surface-container-lowest' : scanResults.wrongBatchAlert ? 'border-light-error' : 'border-light-outline-variant bg-light-surface'} font-mono text-mono-md text-light-on-surface`}
              />
              <span className="absolute right-3 font-label text-label-sm text-light-primary">
                {scanResults.cartonVerified ? "Batch OK ✓" : scanResults.wrongBatchAlert ? "WRONG BATCH" : "Scan to verify"}
              </span>
            </div>
          </label>
        </div>
      </section>

      {/* Pick List & Open-Carton Remaining Quantity Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Pick Lines Table */}
        <section className="xl:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
          <header className="px-5 py-4 border-b border-light-surface-container flex items-center justify-between">
            <h2 className="font-title text-title-md text-light-on-surface">Allocated Carton Pick Lines</h2>
            <span className="font-mono text-mono-sm text-light-on-surface-variant">{challan.items.length} Cartons · Batch {batchLock} · Exp 09/28</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
                <tr>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant">Carton & State</th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant">Location</th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant text-right">Pick Qty</th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant text-right">Confirm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-surface-container">
                {challan.items.map((item, index) => (
                  <tr key={item.id} className={index % 2 === 1 ? "bg-light-surface-container-low" : ""}>
                    <td className="px-4 py-3.5">
                      <p className="font-mono text-mono-md text-light-primary font-semibold">{item.product_name.substring(0, 12)}</p>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                        SEALED · {item.required_qty} Avail
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-mono-sm text-light-on-surface">{item.source_location}</td>
                    <td className="px-4 py-3.5 text-right">
                      {item.is_completed ? (
                        <span className="font-mono text-mono-md text-light-on-surface tabular-nums">{item.required_qty} Units</span>
                      ) : (
                        <input
                          type="number"
                          value={pickedItems[item.id] || item.required_qty}
                          onChange={(e) => setPickedItems((prev) => ({ ...prev, [item.id]: parseInt(e.target.value) || 0 }))}
                          className="w-24 px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest text-right font-mono text-mono-md tabular-nums"
                          min="1"
                          max={item.required_qty}
                        />
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {item.is_completed ? (
                        <span className="px-2.5 py-1 rounded bg-success-container text-on-success-container font-label text-label-sm">Picked ✓</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePickConfirm(item)}
                          disabled={!scanResults.locationVerified || !scanResults.cartonVerified}
                          className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container transition-colors duration-state-change disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Confirm Pick
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Open-Carton Remaining Quantity Ledger Card */}
        <section className="xl:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
          <header className="flex items-center justify-between">
            <h2 className="font-title text-title-md text-light-on-surface">Open-Carton Ledger</h2>
            <span className="px-2 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">PARTIAL</span>
          </header>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            RFID cannot count loose units inside an opened carton. Remaining balance is updated via transaction ledger.
          </p>
          <div className="bg-light-surface-container-low rounded p-3.5 flex flex-col gap-2 font-mono text-mono-sm">
            <div className="flex justify-between"><span className="text-light-on-surface-variant">Carton ID:</span><span className="font-semibold text-light-primary">CTN-004</span></div>
            <div className="flex justify-between"><span className="text-light-on-surface-variant">Product:</span><span>TIMODAY-5ML</span></div>
            <div className="flex justify-between"><span className="text-light-on-surface-variant">Batch:</span><span>{batchLock}</span></div>
            <div className="flex justify-between border-t border-light-outline-variant pt-2"><span className="text-light-on-surface-variant">Original Qty:</span><span className="tabular-nums">20 Units</span></div>
            <div className="flex justify-between"><span className="text-light-on-surface-variant">Issued Now:</span><span className="tabular-nums text-light-error">-10 Units</span></div>
            <div className="flex justify-between border-t border-light-outline-variant pt-2 font-semibold"><span className="text-light-on-surface">Remaining Balance:</span><span className="tabular-nums text-light-primary">10 Units</span></div>
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Status transitions automatically from <span className="font-mono">SEALED</span> → <span className="font-mono">PARTIAL</span> upon confirmation.
          </p>
        </section>
      </div>
    </div>
  );
}