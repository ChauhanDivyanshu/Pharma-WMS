export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers);
  const token =
    typeof window !== "undefined"
      ? window.sessionStorage.getItem("pharma-wms-access-token")
      : null;

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(path, { ...options, headers });
  if (response.status === 401 && path !== "/api/auth/login" && typeof window !== "undefined") {
    window.sessionStorage.removeItem("pharma-wms-access-token");
    window.sessionStorage.removeItem("pharma-wms-user");
    window.location.assign("/login?expired=1");
  }
  return response;
}

export async function apiJson(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error(`API returned a non-JSON response (HTTP ${response.status})`);
  }

  const data = await response.json();
  if (!response.ok) {
    throw new Error(
      data.detail || data.error || `API request failed (HTTP ${response.status})`,
    );
  }

  return data;
}
