"use client";

import { useEffect, useState } from "react";

export default function DashboardView({ onNavigate }) {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    fetch("http://127.0.0.1:8000/api/inventory/stats")
      .then((res) => res.json())
      .then((data) => setStats(data))
      .catch((err) => console.error("Error fetching stats:", err));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
            Operations Dashboard
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Care Formulation Labs &bull; Real-time Warehouse Ledger & Allocation
            Engine
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Total Cartons In-Stock
          </div>
          <div className="text-3xl font-black text-gray-900 mt-1">
            {stats?.total_cartons ?? 0}
          </div>
          <div className="flex items-center text-xs text-teal-700 font-medium mt-2">
            <span className="w-2 h-2 rounded-full bg-teal-500 mr-1.5" />
            100% UHF RFID Encoded
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Total Inventory Units
          </div>
          <div className="text-3xl font-black text-[#0f3d3e] mt-1">
            {stats?.total_units?.toLocaleString() ?? 0}
          </div>
          <div className="text-xs text-gray-500 mt-2">
            Strips / Units Stored
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Active Approved Batches
          </div>
          <div className="text-3xl font-black text-indigo-700 mt-1">
            {stats?.active_batches ?? 0}
          </div>
          <div className="text-xs text-indigo-600 mt-2">
            QC Released & Certificate on File
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Pending Outward Orders
          </div>
          <div className="text-3xl font-black text-amber-700 mt-1">1</div>
          <div className="text-xs text-amber-600 mt-2">
            Challan CA017643 Pending
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-700 bg-teal-50 px-2.5 py-1 rounded border border-teal-200">
                Stage 1 &bull; Inward
              </span>
              <span className="text-xs text-gray-400">
                Basement Open Floor (A-Z)
              </span>
            </div>
            <h3 className="text-lg font-bold text-gray-900 mt-3">
              GST Invoice Inward & Thermal Tagging
            </h3>
            <p className="text-sm text-gray-600 mt-1">
              Extract medicine line items from incoming GST tax invoices, verify
              physical counts, allocate open floor space, and print 4"x3" Zebra
              RFID QR labels.
            </p>
          </div>
          <button
            onClick={() => onNavigate("inward")}
            className="mt-5 w-full py-2.5 bg-[#0f3d3e] text-white rounded-lg text-sm font-bold hover:bg-[#155e60] transition-colors shadow-sm"
          >
            Launch Inward & GRN Module &rarr;
          </button>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700 bg-amber-50 px-2.5 py-1 rounded border border-amber-200">
                Stage 2 &bull; Outward
              </span>
              <span className="text-xs text-gray-400">
                Ground Floor Loose Racks + Basement
              </span>
            </div>
            <h3 className="text-lg font-bold text-gray-900 mt-3">
              Challan Loose Picking & Carton Staging
            </h3>
            <p className="text-sm text-gray-600 mt-1">
              Dispatch orders against Challan CA017643 for Om Medical Agency.
              Pick loose units from Ground Floor alphabetical racks and sealed
              cartons from the Basement.
            </p>
          </div>
          <button
            onClick={() => onNavigate("picking")}
            className="mt-5 w-full py-2.5 bg-[#0f3d3e] text-white rounded-lg text-sm font-bold hover:bg-[#155e60] transition-colors shadow-sm"
          >
            Launch Picking & Staging Module &rarr;
          </button>
        </div>
      </div>
    </div>
  );
}
