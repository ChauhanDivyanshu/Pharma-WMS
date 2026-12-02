"use client";

import { useEffect, useState } from "react";

export default function AuditLogsView() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState("ALL");

  const fetchLogs = async () => {
    try {
      setLoading(true);
      const res = await fetch("http://127.0.0.1:8000/api/audit/logs");
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
      }
    } catch (err) {
      console.error("Error fetching audit logs:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const filteredLogs = logs.filter((log) => {
    if (filterAction === "ALL") return true;
    return log.action === filterAction;
  });

  const getActionBadge = (action) => {
    switch (action) {
      case "USER_LOGIN":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "USER_LOGOUT":
        return "bg-rose-50 text-rose-700 border-rose-200";
      case "INWARD_UNLOAD":
        return "bg-teal-50 text-[#0f3d3e] border-teal-200";
      case "PICK_COMPLETE":
      case "PICK_PARTIAL":
        return "bg-amber-50 text-amber-800 border-amber-200";
      default:
        return "bg-gray-50 text-gray-700 border-gray-200";
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
            Security & Compliance Audit Trail
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            21 CFR Part 11 compliant immutable event ledger for authentication,
            inward unloads, and picks
          </p>
        </div>
        <button
          onClick={fetchLogs}
          className="inline-flex items-center px-4 py-2 border border-gray-300 rounded-lg text-sm font-semibold text-gray-700 bg-white hover:bg-gray-50 transition-colors shadow-sm"
        >
          <svg
            className="w-4 h-4 mr-2 text-gray-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
          Refresh Ledger
        </button>
      </div>

      <div className="flex items-center space-x-2">
        {[
          "ALL",
          "USER_LOGIN",
          "USER_LOGOUT",
          "INWARD_UNLOAD",
          "PICK_COMPLETE",
        ].map((act) => (
          <button
            key={act}
            onClick={() => setFilterAction(act)}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
              filterAction === act
                ? "bg-[#0f3d3e] text-white border-[#0f3d3e]"
                : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
            }`}
          >
            {act.replace("_", " ")}
          </button>
        ))}
      </div>

      <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
            <thead className="bg-gray-50 text-gray-600 font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Timestamp (UTC)</th>
                <th className="px-4 py-3">Event Action</th>
                <th className="px-4 py-3">Operator</th>
                <th className="px-4 py-3">Source Location</th>
                <th className="px-4 py-3">Target Location</th>
                <th className="px-4 py-3 text-right">Quantity</th>
                <th className="px-4 py-3">Reference / Session ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-800 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-gray-500">
                    Loading compliance audit ledger...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-gray-500">
                    No audit records registered yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-gray-50/80 transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-gray-500 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold border uppercase tracking-wider whitespace-nowrap ${getActionBadge(log.action)}`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold text-gray-900 whitespace-nowrap">
                      {log.operator || "system"}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600 font-mono whitespace-nowrap">
                      {log.source_location || "N/A"}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600 font-mono whitespace-nowrap">
                      {log.destination_location || "N/A"}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-gray-900 whitespace-nowrap">
                      {log.quantity_changed !== 0
                        ? log.quantity_changed.toLocaleString()
                        : "-"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-500 truncate max-w-xs">
                      {log.reference_id || "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
