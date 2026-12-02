"use client";

const MENU_ITEMS = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: "dashboard",
    roles: ["admin", "superadmin"],
  },
  {
    id: "inward",
    label: "Supplier inward & GRN",
    icon: "move_to_inbox",
    roles: ["operator", "admin", "superadmin"],
  },
  {
    id: "ocr",
    label: "Mask invoice OCR",
    icon: "document_scanner",
    roles: ["operator", "admin", "superadmin"],
  },
  {
    id: "picking",
    label: "Batch-locked picking",
    icon: "qr_code_scanner",
    roles: ["picker", "packer", "admin", "superadmin"],
  },
  {
    id: "dispatch",
    label: "Dispatch verification",
    icon: "local_shipping",
    roles: ["dispatcher", "admin", "superadmin"],
  },
  {
    id: "inventory",
    label: "Stock register",
    icon: "inventory_2",
    roles: ["admin", "superadmin"],
  },
  {
    id: "batches",
    label: "Batches & expiry",
    icon: "event",
    roles: ["admin", "superadmin"],
  },
  {
    id: "audit",
    label: "Audit ledger",
    icon: "history",
    roles: ["superadmin"],
  },
];

export default function Sidebar({
  activeTab,
  setActiveTab,
  userRole = "admin",
  userName = "",
  onLogout,
}) {
  const visibleItems = MENU_ITEMS.filter((item) =>
    item.roles.includes(userRole),
  );

  return (
    <aside className="w-full shrink-0 border-b border-light-outline-variant bg-light-surface-container-lowest lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[248px] lg:flex-col lg:justify-between lg:border-b-0 lg:border-r">
      <div className="min-w-0">
        <div className="flex items-center gap-3 border-b border-light-surface-container px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-light-primary text-light-on-primary">
            <span className="material-symbols-outlined" aria-hidden="true">
              medication_liquid
            </span>
          </div>
          <div className="min-w-0">
            <p className="truncate font-title text-title-sm text-light-on-surface">
              MMG Pharma WMS
            </p>
            <p className="truncate font-mono text-mono-sm text-light-on-surface-variant">
              {userName || userRole} · Warehouse operations
            </p>
          </div>
        </div>
        <nav
          aria-label="Main navigation"
          className="flex gap-1 overflow-x-auto p-3 lg:flex-col"
        >
          {visibleItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex shrink-0 items-center gap-3 whitespace-nowrap rounded px-3 py-2.5 text-left font-label text-label-md transition-colors lg:w-full ${
                  isActive
                    ? "bg-light-secondary-container text-light-on-secondary-container"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="hidden border-t border-light-outline-variant p-4 lg:block">
        <div className="mb-3 rounded border border-light-outline-variant bg-light-surface-container-low p-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-warning" />
            <span className="font-label text-label-sm text-light-on-surface">
              RFID reader not configured
            </span>
          </div>
          <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
            Manual workflows remain available.
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-left font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
        >
          <span className="material-symbols-outlined mr-2 align-middle" aria-hidden="true">
            logout
          </span>
          Sign out
        </button>
      </div>
    </aside>
  );
}
