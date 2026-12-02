"use client";

export default function TagModal({ tagModalData, onClose }) {
  if (!tagModalData) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-6">
      <div className="w-full max-w-2xl bg-[#041224] border border-cyan-500 rounded-2xl p-6 space-y-4 shadow-[0_0_60px_rgba(6,182,212,0.4)]">
        <div className="flex items-center justify-between border-b border-cyan-900/60 pb-3">
          <div>
            <h3 className="text-base font-bold text-cyan-300">
              Serialized GS1 UHF RFID Tags Generated
            </h3>
            <p className="text-xs text-slate-400">
              Cartons registered and tagged for Care Formulation Labs.
            </p>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-xs rounded-lg text-slate-300"
          >
            Close
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto space-y-2">
          {tagModalData.map((t) => (
            <div
              key={t.id}
              className="p-3 rounded-xl bg-[#020b18] border border-cyan-900/40 flex items-center justify-between text-xs font-mono"
            >
              <div>
                <span className="text-cyan-400 font-bold">{t.rfid_epc}</span>
                <span className="text-slate-400 ml-3">
                  Qty: {t.remaining_strips} strips
                </span>
              </div>
              <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[10px] border border-emerald-500/40">
                TAG WRITE CONFIRMED
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
