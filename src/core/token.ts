/** The claims the core reads from the user's token. Decoded for display and for hiding buttons only: the core decides on every call. */
export interface TokenClaims {
  app_code?: string;
  tenant_id?: string;
  permissions: string[];
}

export function claimsOf(token: string | null | undefined): TokenClaims {
  try {
    const part = token?.split(".")[1];
    if (!part) return { permissions: [] };
    const json = decodeURIComponent(
      atob(part.replace(/-/g, "+").replace(/_/g, "/"))
        .split("")
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join(""),
    );
    const o = JSON.parse(json) as { app_code?: unknown; tenant_id?: unknown; permissions?: unknown };
    return {
      app_code: typeof o.app_code === "string" ? o.app_code : undefined,
      tenant_id: typeof o.tenant_id === "string" ? o.tenant_id : undefined,
      permissions: Array.isArray(o.permissions) ? o.permissions.filter((p): p is string => typeof p === "string") : [],
    };
  } catch {
    return { permissions: [] };
  }
}
