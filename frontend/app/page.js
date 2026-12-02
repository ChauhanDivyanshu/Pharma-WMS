"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BatchesExpiryView from "../components/BatchesExpiryView";
import { DashboardView } from "../components/DashboardView";
import { InwardGRNView } from "../components/InwardGRNView";
import MaskInvoiceOCRView from "../components/MaskInvoiceOCRView";
import { OrderAllocationView } from "../components/OrderAllocationView";
import { PutawayView } from "../components/PutawayView";
import Sidebar from "../components/Sidebar";
import { StockLedgerView } from "../components/StockLedgerView";
import { apiFetch } from "../lib/api";
import InventoryStockView from "../views/InventoryStockView";

const SCREEN_META = {
  dashboard: {
    title: "Centralized Operations Dashboard",
    subtitle: "Warehouse inventory and batch visibility",
  },
  inward: {
    title: "Supplier Inward, GRN & RFID Tagging",
    subtitle: "Review invoice data before physical verification and stock posting",
  },
  ocr: {
    title: "Mask Invoice OCR & Batch Allocation",
    subtitle: "Review extracted text and inspect eligible FEFO stock",
  },
  picking: {
    title: "Batch-Locked Picking & Open Cartons",
    subtitle: "Record picks against the challan batch and available stock",
  },
  dispatch: {
    title: "Dispatch Verification & Ledger Post",
    subtitle: "Check packing readiness before dispatch confirmation",
  },
  inventory: {
    title: "Live Stock Register",
    subtitle: "Search the current stock ledger by product, batch, or location",
  },
  batches: {
    title: "Batch & Expiry",
    subtitle: "Review batch status and FEFO information",
  },
  audit: {
    title: "Audit Ledger",
    subtitle: "Append-only operational history",
  },
};

const HOME_TAB_BY_ROLE = {
  picker: "picking",
  packer: "picking",
  dispatcher: "dispatch",
  operator: "inward",
  admin: "dashboard",
  superadmin: "dashboard",
};

export default function HomePage() {
  const [user, setUser] = useState(null);
  const [userRole, setUserRole] = useState("admin");
  const [activeTab, setActiveTab] = useState("dashboard");
  const [authReady, setAuthReady] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const token = window.sessionStorage.getItem("pharma-wms-access-token");
    const userJson = window.sessionStorage.getItem("pharma-wms-user");
    if (!token || !userJson) {
      router.replace("/login");
      setAuthReady(true);
      return;
    }

    try {
      const savedUser = JSON.parse(userJson);
      if (!["picker", "packer", "dispatcher", "operator", "admin", "superadmin"].includes(savedUser.role)) {
        throw new Error("Invalid session role");
      }
      setUser(savedUser);
      setUserRole(savedUser.role);
      setActiveTab(HOME_TAB_BY_ROLE[savedUser.role]);
    } catch (error) {
      console.error("Invalid saved session:", error);
      window.sessionStorage.removeItem("pharma-wms-access-token");
      window.sessionStorage.removeItem("pharma-wms-user");
      router.replace("/login");
    } finally {
      setAuthReady(true);
    }
  }, [router]);

  const handleLogout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch (error) {
      console.error("Could not close the server session:", error);
    } finally {
      window.sessionStorage.removeItem("pharma-wms-access-token");
      window.sessionStorage.removeItem("pharma-wms-user");
      router.replace("/login");
    }
  };

  if (!authReady || !user) {
    return null;
  }

  const screen = SCREEN_META[activeTab] || SCREEN_META.dashboard;
  const displayName = user.full_name || user.username;
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <main className="min-h-screen bg-light-surface">
      <div className="min-h-screen lg:flex">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          userRole={userRole}
          userName={displayName}
          onLogout={handleLogout}
        />
        <section className="min-w-0 flex-1">
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant bg-light-surface-container-lowest px-5 py-4 sm:px-6">
            <div>
              <h1 className="font-headline text-headline-md text-light-on-surface">
                {screen.title}
              </h1>
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                {screen.subtitle}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-2 rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2 sm:flex">
                <span
                  className="material-symbols-outlined text-light-primary"
                  aria-hidden="true"
                >
                  warehouse
                </span>
                <span className="font-label text-label-sm text-light-on-surface">
                  {user.facility || "Assigned facility"}
                </span>
              </div>
              <div className="flex items-center gap-2 border-l border-light-outline-variant pl-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-light-primary font-label text-label-md text-light-on-primary">
                  {initials}
                </div>
                <div className="hidden sm:block">
                  <p className="font-label text-label-md text-light-on-surface">
                    {displayName}
                  </p>
                  <p className="font-body text-body-sm capitalize text-light-on-surface-variant">
                    {userRole}
                  </p>
                </div>
              </div>
            </div>
          </header>

          <div className="mx-auto w-full max-w-[1440px] p-4 sm:p-6">
            {activeTab === "dashboard" && (
              <DashboardView userRole={userRole} onNavigate={setActiveTab} />
            )}
            {activeTab === "inward" && <InwardGRNView userRole={userRole} />}
            {activeTab === "ocr" && <MaskInvoiceOCRView />}
            {activeTab === "picking" && (
              <OrderAllocationView userRole={userRole} />
            )}
            {activeTab === "dispatch" && <PutawayView userRole={userRole} />}
            {activeTab === "inventory" && <InventoryStockView />}
            {activeTab === "batches" && <BatchesExpiryView />}
            {activeTab === "audit" && <StockLedgerView userRole={userRole} />}
          </div>
        </section>
      </div>
    </main>
  );
}
