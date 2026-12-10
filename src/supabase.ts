import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_APP_SUPABASE_URL;
const key = import.meta.env.VITE_APP_SUPABASE_ANON_KEY;

/** The Supabase project for login and access (shared with finance-ui today). Never the core's database. */
export const supabase = createClient(url || "http://missing-config.invalid", key || "missing-config");
export const supabaseConfigured = Boolean(url && key);

/** The app code this app signs in as. The core sees it in the token (claim app_code) and in X-Source-System. */
export const APP_CODE = "mdm-ui";
