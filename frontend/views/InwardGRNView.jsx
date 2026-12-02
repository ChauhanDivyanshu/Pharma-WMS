"use client";

import { useState } from "react";

export default function InwardGRNView({ currentUser }) {
  const [invoiceData, setInvoiceData] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasParsed, setHasParsed] = useState(false);
  const [selectedLabel, setSelectedLabel] = useState(null);

  const handleParseInvoice = async () => {
    try {
      setLoading(true);
      const res = await fetch(
        "http://127.0.0.1:8000/api/inward/upload-invoice",
        {
          method: "POST",
        },
      );
      if (res.ok) {
        const data = await res.json();
        setInvoiceData(data);

        // Transform invoice items to match the view
        const transformedItems = data.inventory_items.map((item, idx) => ({
          id: idx + 1,
          item_name: item.product_name,
          hsn_code: item.hsn_code,
          batch_number: item.batch_number,
          mfg_date: item.mfg_date,
          expiry_date: item.expiry_date,
          invoiced_quantity: item.declared_strips,
          physical_quantity: item.declared_strips,
          status: "PENDING",
          allocated_location: null,
          epc: null,
          barcode: null,
          package_type: item.pack_size,
          cases_count: item.case_count,
        }));
        setItems(transformedItems);
        setHasParsed(true);
      }
    } catch (err) {
      console.error("Error parsing invoice:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleQuantityChange = (id, newQty) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, physical_quantity: parseInt(newQty) || 0 }
          : item,
      ),
    );
  };

  const handleItemSubmit = async (item) => {
    try {
      const res = await fetch(
        "http://127.0.0.1:8000/api/inward/verify-carton-item",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            invoice_number: invoiceData?.invoice_number || "CO2627/5611",
            product_name: item.item_name,
            hsn_code: item.hsn_code,
            batch_number: item.batch_number,
            mfg_date: item.mfg_date,
            expiry_date: item.expiry_date,
            total_quantity: item.physical_quantity,
            carton_count: Math.ceil(item.physical_quantity / 100), // 100 strips per carton
            rate: item.rate || 10,
            mrp: item.mrp || 150,
            allocated_space: "BASEMENT-SPACE-P",
            verified_by: currentUser?.username || "operator",
          }),
        },
      );

      if (res.ok) {
        const result = await res.json();
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? {
                  ...it,
                  status: "VERIFIED",
                  allocated_location: result.allocated_space || "BASEMENT-SPACE-P",
                  epc: result.cartons?.[0]?.epc || null,
                  barcode: result.cartons?.[0]?.barcode || null,
                }
              : it,
          ),
        );
      }
    } catch (err) {
      console.error("Verification failed:", err);
    }
  };

  const handlePrintLabel = (item) => {
    setSelectedLabel(item);
  };

  // Get filtered non-stock charges
  const filteredCharges = invoiceData?.filtered_non_stock_lines || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
            Stage 1: Inward Unloading & Physical Verification
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Basement Open Floor Allocation (A-Z) · Care Formulation Labs
            Pvt Ltd
          </p>
        </div>
      </div>

      {!hasParsed ? (
        <div className="bg-white border-2 border-dashed border-gray-300 rounded-2xl p-12 text-center max-w-2xl mx-auto my-8">
          <div className="w-14 h-14 bg-teal-50 text-[#0f3d3e] rounded-xl flex items-center justify-center mx-auto mb-4 border border-teal-200">
            <svg
              className="w-7 h-7"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
              />
            </svg>
          </div>
          <h3 className="text-lg font-bold text-gray-900">
            Upload & Parse Supplier GST Invoice
          </h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
            Extract medicine products from Tax Invoice {invoiceData?.invoice_number || "CO2627/5611"}. Non-stock accounting charges will be automatically filtered out.
          </p>
          <button
            onClick={handleParseInvoice}
            disabled={loading}
            className="mt-6 px-6 py-2.5 bg-[#0f3d3e] text-white text-sm font-bold rounded-lg hover:bg-[#155e60] transition-colors shadow-sm disabled:opacity-50"
          >
            {loading
              ? "Parsing Invoice..."
              : "Upload & Parse GST Invoice"}
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Invoice Header Card */}
          {invoiceData && (
            <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
              <div className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">
                Parsed Invoice Header
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-gray-500">Invoice Number:</span>
                  <div className="font-bold text-gray-900 mt-0.5">
                    {invoiceData.invoice_number}
                  </div>
                </div>
                <div>
                  <span className="text-gray-500">Invoice Date:</span>
                  <div className="font-bold text-gray-900 mt-0.5">
                    {invoiceData.invoice_date}
                  </div>
                </div>
                <div>
                  <span className="text-gray-500">Consignee:</span>
                  <div className="font-bold text-gray-900 mt-0.5">
                    {invoiceData.consignee}
                  </div>
                </div>
                <div>
                  <span className="text-gray-500">GSTIN:</span>
                  <div className="font-mono text-gray-800 mt-0.5">
                    {invoiceData.gstin}
                  </div>
                </div>
              </div>

              {/* Filtered Non-Stock Charges */}
              {filteredCharges.length > 0 && (
                <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <div className="text-xs font-bold text-amber-900 mb-2">
                    Filtered Non-Stock Charges:
                  </div>
                  <ul className="text-xs text-amber-800 space-y-1">
                    {filteredCharges.map((charge, idx) => (
                      <li key={idx}>• {charge.description} – {charge.amount} ({charge.reason})</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Items Verification Table */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
            <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
              <thead className="bg-gray-50 text-gray-600 font-bold uppercase text-[11px] tracking-wider">
                <tr>
                  <th className="px-4 py-3">Medicine Name</th>
                  <th className="px-4 py-3">HSN Code</th>
                  <th className="px-4 py-3">Batch & Expiry</th>
                  <th className="px-4 py-3 text-right">Invoiced Qty</th>
                  <th className="px-4 py-3 text-right">Physical Count</th>
                  <th className="px-4 py-3">Location Allocation</th>
                  <th className="px-4 py-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-800 font-medium">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-gray-50/80 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="font-bold text-gray-900">
                        {item.item_name}
                      </div>
                      <div className="text-xs text-gray-500 font-normal">
                        Pack: {item.package_type}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-600">
                      {item.hsn_code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold">{item.batch_number}</div>
                      <div className="text-xs text-gray-500">
                        Exp: {item.expiry_date}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-gray-700">
                      {item.invoiced_quantity.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.status === "VERIFIED" ? (
                        <span className="font-black text-gray-900">
                          {item.physical_quantity.toLocaleString()}
                        </span>
                      ) : (
                        <input
                          type="number"
                          value={item.physical_quantity}
                          onChange={(e) =>
                            handleQuantityChange(item.id, e.target.value)
                          }
                          className="w-24 px-2 py-1 border border-gray-300 rounded text-right font-bold text-gray-900 focus:outline-none focus:ring-1 focus:ring-[#0f3d3e]"
                        />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {item.allocated_location ? (
                        <span className="px-2.5 py-1 rounded text-xs font-mono font-bold bg-teal-50 text-[#0f3d3e] border border-teal-200">
                          {item.allocated_location}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400 italic">
                          Pending Verify
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {item.status === "VERIFIED" ? (
                        <button
                          onClick={() => handlePrintLabel(item)}
                          className="px-3 py-1 bg-teal-700 text-white text-xs font-bold rounded hover:bg-teal-800 transition-colors shadow-sm whitespace-nowrap"
                        >
                          Print RFID Label
                        </button>
                      ) : (
                        <button
                          onClick={() => handleItemSubmit(item)}
                          className="px-3 py-1 bg-[#0f3d3e] text-white text-xs font-bold rounded hover:bg-[#155e60] transition-colors shadow-sm whitespace-nowrap"
                        >
                          Verify Item
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4" x 3" Zebra Direct Thermal RFID Tag Modal */}
      {selectedLabel && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-gray-200">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200">
              <h3 className="text-base font-bold text-gray-900">
                4" x 3" Zebra RFID Label Preview
              </h3>
              <button
                onClick={() => setSelectedLabel(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <div className="my-4 p-4 border-2 border-black rounded bg-white text-black font-mono text-xs space-y-2">
              <div className="text-center font-bold text-sm tracking-tight border-b border-black pb-1">
                CARE FORMULATION LABS PVT. LTD.
              </div>
              <div className="flex justify-between font-bold text-sm">
                <span>{selectedLabel.item_name}</span>
                <span>{selectedLabel.package_type}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                <div>
                  BATCH: <strong>{selectedLabel.batch_number}</strong>
                </div>
                <div>
                  EXP: <strong>{selectedLabel.expiry_date}</strong>
                </div>
                <div>
                  QTY: <strong>{selectedLabel.physical_quantity} UNITS</strong>
                </div>
                <div>
                  LOC: <strong>{selectedLabel.allocated_location || "BASEMENT-SPACE-P"}</strong>
                </div>
              </div>
              <div className="border-t border-black pt-2 text-center text-[10px] break-all">
                EPC: <strong>{selectedLabel.epc || "E2801160600002049A1B0089"}</strong>
              </div>
            </div>

            <div className="flex justify-end space-x-3 pt-2">
              <button
                onClick={() => setSelectedLabel(null)}
                className="px-4 py-2 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
              <button
                onClick={() => {
                  window.print();
                }}
                className="px-4 py-2 bg-[#0f3d3e] text-white rounded-lg text-xs font-bold hover:bg-[#155e60]"
              >
                Send to Zebra Thermal Printer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}