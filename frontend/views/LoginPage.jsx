"use client";

import { useEffect, useState } from "react";
import { apiFetch, apiJson } from "../lib/api";

export default function LoginPage({ onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [selectedRole, setSelectedRole] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (new URLSearchParams(window.location.search).get("expired")) setError("Your session expired. Sign in again and open your receipt by ID."); }, []);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          selected_role: selectedRole,
        }),
      });
      const data = await apiJson(res);
      if (data.status === "success" && data.access_token && data.role) {
        onLoginSuccess(data);
      } else {
        throw new Error("Authentication response is missing session details");
      }
    } catch (err) {
      setError(err.message || "Failed to reach backend server");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-light-surface text-light-on-surface lg:grid lg:grid-cols-12">
      <aside className="flex flex-col justify-between gap-10 bg-light-primary p-7 text-light-on-primary sm:p-10 lg:col-span-5 lg:min-h-screen lg:p-12">
        <div className="space-y-12">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded border border-light-inverse-primary bg-light-primary-container">
              <span className="material-symbols-outlined" aria-hidden="true">
                medication_liquid
              </span>
            </div>
            <div>
              <p className="font-title text-title-md">MMG Healthcare</p>
              <p className="font-label text-label-sm uppercase text-light-inverse-primary">
                  Smart Pharma WMS · v1.0
              </p>
            </div>
          </div>
          <div className="max-w-md space-y-4">
            <h1 className="font-headline text-display-lg">
              Batch-locked pharmaceutical warehouse control
            </h1>
            <p className="font-body text-body-lg text-light-inverse-primary">
              Centralized RFID carton tracking, invoice review, and FEFO
              batch-compliant warehouse operations.
            </p>
          </div>
        </div>

        <div className="space-y-4 border-t border-light-primary-container pt-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-md bg-light-primary-container p-4">
              <span className="material-symbols-outlined" aria-hidden="true">
                contactless
              </span>
              <p className="mt-2 font-label text-label-md">              UHF RFID + Barcode</p>
              <p className="mt-1 font-body text-body-sm text-light-on-primary-container">
                Reader availability depends on configured site hardware.
              </p>
            </div>
            <div className="rounded-md bg-light-primary-container p-4">
              <span className="material-symbols-outlined" aria-hidden="true">
                verified_user
              </span>
              <p className="mt-2 font-label text-label-md">              User-wise audit trail</p>
              <p className="mt-1 font-body text-body-sm text-light-on-primary-container">
                Every stock transaction is tied to an individual account.
              </p>
            </div>
          </div>
          <p className="font-body text-body-sm text-light-inverse-primary">
            Warehouse and permissions are assigned to your account.
          </p>
        </div>
      </aside>

      <section className="flex items-center justify-center bg-light-surface-container-low p-5 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md space-y-6 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-6 shadow-sm sm:p-8">
          <header>
            <h2 className="font-headline text-headline-md">Operator sign in</h2>
            <p className="mt-2 font-body text-body-md text-light-on-surface-variant">
              Select your assigned role and sign in with your individual account.
            </p>
          </header>

          {error && (
            <div
              role="alert"
              className="rounded border border-light-error bg-light-error-container p-3 font-body text-body-sm text-light-on-error-container"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block font-label text-label-md">
                Assigned role
              </span>
              <select
                value={selectedRole}
                onChange={(event) => setSelectedRole(event.target.value)}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2.5 font-body text-body-md text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                required
              >
                <option value="" disabled>
                  Choose the role assigned to your account
                </option>
                <option value="superadmin">Superadmin</option>
                <option value="admin">Admin</option>
                <option value="picker">Picker</option>
                <option value="packer">Packer</option>
                <option value="dispatcher">Dispatcher</option>
                <option value="operator">Inward operator</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1.5 block font-label text-label-md">
                Employee ID or email
              </span>
              <span className="relative flex items-center">
                <span
                  className="material-symbols-outlined absolute left-3 text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  badge
                </span>
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="employee@company.com"
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest py-2.5 pl-10 pr-3 font-body text-body-md text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  required
                />
              </span>
            </label>

            <label className="block">
              <span className="mb-1.5 block font-label text-label-md">
                Password
              </span>
              <span className="relative flex items-center">
                <span
                  className="material-symbols-outlined absolute left-3 text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  lock
                </span>
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest py-2.5 pl-10 pr-12 font-body text-body-md text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-3 text-light-on-surface-variant hover:text-light-on-surface"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {showPassword ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </span>
            </label>

            <div className="flex items-start gap-2 rounded border border-light-outline-variant bg-light-surface-container-low p-3">
              <span className="material-symbols-outlined text-light-primary" aria-hidden="true">
                security
              </span>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                The backend verifies your account role and assigned facility.
                Shared accounts are disabled so every action has an auditable
                employee identity.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded bg-light-primary px-4 py-3 font-label text-label-lg text-light-on-primary transition-colors hover:bg-light-primary-container disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                login
              </span>
              {loading ? "Signing in..." : "Sign in to Pharma WMS"}
            </button>
          </form>

          <footer className="flex flex-wrap justify-between gap-2 border-t border-light-surface-container pt-4 font-mono text-mono-sm text-light-on-surface-variant">
            <span>Individual employee session</span>
            <span>MMG Pharma WMS</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
