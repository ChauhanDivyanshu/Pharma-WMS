"use client";
import { useState } from "react";

export default function ScannerConsoleView({
  API_BASE,
  currentUser,
  orders,
  onScanSuccess,
}) {
  const [scannedEpcInput, setScannedEpcInput] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [scanResult, setScanResult] = useState(null);

  const pendingTasks = orders.flatMap((o) =>
    (o.pick_tasks || []).filter((t) => t.status === "PENDING"),
  );

  const handleSimulateScan = async () => {
    if (!selectedTaskId || !scannedEpcInput) {
      alert("Select a pick task and input an EPC to test");
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/orders/scan-pick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task_id: parseInt(selectedTaskId),
          scanned_rfid_epc: scannedEpcInput.trim(),
          operator_name: currentUser.name,
        }),
      });
      const data = await res.json();
      setScanResult({
        success: res.ok,
        message: res.ok ? data.message : data.detail,
      });
      if (res.ok) {
        onScanSuccess();
      }
    } catch {
      setScanResult({
        success: false,
        message: "Scan validation network failure",
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#05152a] border border-cyan-800/40 p-5">
        <h3 className="text-sm font-bold text-white mb-2">
          Handheld RFID Scanner Hardware Simulator
        </h3>
        <p className="text-xs text-slate-400 mb-4">
          Simulate physical scanning of an RFID tag at dispatch gate. If a
          mismatched or unallocated batch tag is scanned, the system will
          execute a Hard Block.
        </p>

        <div className="space-y-4 max-w-xl">
          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1">
              Target Pick Task
            </label>
            <select
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="w-full px-3 py-2 bg-[#020b17] border border-cyan-800/60 rounded-xl text-xs text-white font-mono"
            >
              <option value="">-- Select Pending Task --</option>
              {pendingTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  Task #{t.id} | Expected EPC: {t.allocated_rfid_epc} (
                  {t.strips_to_pick} strips)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1">
              Scanned EPC String
            </label>
            <input
              type="text"
              value={scannedEpcInput}
              onChange={(e) => setScannedEpcInput(e.target.value)}
              placeholder="e.g. EPC-9099-KC26176-0001"
              className="w-full px-3 py-2 bg-[#020b17] border border-cyan-800/60 rounded-xl text-xs text-white font-mono"
            />
          </div>

          <button
            onClick={handleSimulateScan}
            className="py-2 px-5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl"
          >
            Trigger Scanner Beam
          </button>

          {scanResult && (
            <div
              className={`p-3 rounded-lg text-xs font-mono border ${
                scanResult.success
                  ? "bg-emerald-950 border-emerald-500 text-emerald-300"
                  : "bg-rose-950 border-rose-500 text-rose-300"
              }`}
            >
              {scanResult.message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
