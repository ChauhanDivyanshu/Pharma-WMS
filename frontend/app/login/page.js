"use client";

import { useRouter } from "next/navigation";
import LoginPage from "../../views/LoginPage";

export default function LoginRoute() {
  const router = useRouter();

  const handleLoginSuccess = (session) => {
    window.sessionStorage.setItem(
      "pharma-wms-access-token",
      session.access_token,
    );
    window.sessionStorage.setItem(
      "pharma-wms-user",
      JSON.stringify({
        username: session.username,
        full_name: session.full_name,
        role: session.role,
        facility: session.facility,
        permissions: session.permissions,
      }),
    );
    router.replace("/");
  };

  return <LoginPage onLoginSuccess={handleLoginSuccess} />;
}
