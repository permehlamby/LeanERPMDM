import type { Session } from "@supabase/supabase-js";
import { APP_CODE, supabase } from "../supabase";
import { claimsOf } from "../core/token";

export type AccessState =
  | { kind: "ready"; session: Session }
  | { kind: "binding" }
  | { kind: "denied"; message: string };

/**
 * The login is shared with other apps on the same Supabase project, so a fresh session first carries the default app's claims.
 * This binds the session to this app (rpc bind_session_to_app, which checks the user has a grant for it) and refreshes the token,
 * so the token carries tenant_id, app_code = mdm-ui and the permissions granted for this app.
 */
export async function ensureAppSession(session: Session): Promise<AccessState> {
  if (claimsOf(session.access_token).app_code === APP_CODE) return { kind: "ready", session };
  const bound = await supabase.rpc("bind_session_to_app", { p_app_code: APP_CODE });
  if (bound.error) {
    const noGrant = bound.error.code === "42501";
    return { kind: "denied", message: noGrant ? "Din bruger har ikke adgang til Stamdata. Bed en administrator om at give adgang." : bound.error.message };
  }
  const refreshed = await supabase.auth.refreshSession();
  if (refreshed.error || !refreshed.data.session) return { kind: "denied", message: refreshed.error?.message ?? "Kunne ikke forny login." };
  if (claimsOf(refreshed.data.session.access_token).app_code !== APP_CODE) {
    return { kind: "denied", message: "Tokenet bærer ikke appens adgang efter fornyelse. Tjek at hook'en er slået til og migrationen er kørt (SETUP.md)." };
  }
  return { kind: "ready", session: refreshed.data.session };
}
