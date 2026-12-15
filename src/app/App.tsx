import { Fragment, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "../supabase";
import { ServicesProvider, useServices } from "./services";
import { ensureAppSession, type AccessState } from "./access";
import { MasterList } from "../screens/MasterList";
import { Partners } from "../screens/Partners";
import { Units } from "../screens/Units";
import { UnitConversions } from "../screens/UnitConversions";
import { Warehouses } from "../screens/Warehouses";
import { Locations } from "../screens/Locations";
import { ThemeSwitch } from "./ThemeSwitch";
import { Items } from "../screens/Items";
import { ItemConversions } from "../screens/ItemConversions";
import { ItemCompanies } from "../screens/ItemCompanies";
import { ItemWarehouses } from "../screens/ItemWarehouses";
import { PaymentTerms } from "../screens/PaymentTerms";
import { ItemGroups } from "../screens/ItemGroups";

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [access, setAccess] = useState<AccessState>({ kind: "binding" });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Bind the session to this app. Keyed on the session's user and token app, so the token refresh it causes does not loop.
  const userId = session?.user.id;
  const sessionKey = session?.access_token;
  useEffect(() => {
    if (!session) return;
    let live = true;
    setAccess({ kind: "binding" });
    ensureAppSession(session).then((a) => live && setAccess(a));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, sessionKey === undefined]);

  if (!supabaseConfigured) {
    return <div className="login"><h1>Stamdata</h1><div className="notice bad">Mangler VITE_APP_SUPABASE_URL og VITE_APP_SUPABASE_ANON_KEY (se .env.example).</div></div>;
  }
  if (session === undefined) return null;
  if (!session) return <Login />;
  if (access.kind === "binding") return <div className="login"><p className="muted">Henter adgang...</p></div>;
  if (access.kind === "denied") {
    return (
      <div className="login">
        <h1>Stamdata<span style={{ color: "var(--blue-green)" }}>_</span></h1>
        <div className="notice bad" role="alert">{access.message}</div>
        <button className="secondary" onClick={() => supabase.auth.signOut()}>Log ud</button>
      </div>
    );
  }
  return (
    <ServicesProvider userEmail={access.session.user.email ?? access.session.user.id} accessToken={access.session.access_token}>
      <Shell />
    </ServicesProvider>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
      setBusy(false);
    }}>
      <h1>Stamdata<span style={{ color: "var(--blue-green)" }}>_</span></h1>
      <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
      <label>Adgangskode<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
      {error && <div className="notice bad" role="alert">{error}</div>}
      <button className="primary" disabled={busy}>Log ind</button>
    </form>
  );
}

const TABS = [
  ["partners", "Partnere"],
  ["items", "Varer"],
  ["item-companies", "Vare pr. selskab"],
  ["item-warehouses", "Vare pr. lager"],
  ["item-groups", "Varegrupper"],
  ["warehouses", "Lagre"],
  ["warehouse-locations", "Lagerlokationer"],
  ["payment-terms", "Betalingsbetingelser"],
  ["unit-conversions", "Enhedsomregninger"],
  ["item-unit-conversions", "Vare-enhedsomregninger"],
  ["units", "Enheder"],
] as const;
type Tab = (typeof TABS)[number][0];

/** The headings of the side navigation in the Fiori and F&O looks (hidden in the neutral one). */
const GROUP_START: Partial<Record<Tab, string>> = {
  partners: "Partnere",
  items: "Varer",
  warehouses: "Lager",
  "payment-terms": "Øvrigt",
  "unit-conversions": "Enheder",
};

function Shell() {
  const { userEmail } = useServices();
  const [tab, setTab] = useState<Tab>("partners");
  const title = TABS.find(([k]) => k === tab)![1];
  return (
    <>
      <header className="top">
        <span className="brand">Stamdata<i>_</i></span>
        <span className="spacer" />
        <ThemeSwitch />
        <span className="small muted">{userEmail}</span>
        <button className="secondary" onClick={() => supabase.auth.signOut()}>Log ud</button>
      </header>
      <div className="body">
        <nav className="nav" aria-label="Hovedmenu">
          {TABS.map(([k, label]) => (
            <Fragment key={k}>
              {GROUP_START[k] && <span className="nav-group">{GROUP_START[k]}</span>}
              <button aria-current={tab === k} onClick={() => setTab(k)}>{label}</button>
            </Fragment>
          ))}
        </nav>
        <main>
          {tab === "partners" && <Partners />}
          {tab === "units" && <Units />}
          {tab === "unit-conversions" && <UnitConversions />}
          {tab === "items" && <Items />}
          {tab === "item-companies" && <ItemCompanies />}
          {tab === "item-warehouses" && <ItemWarehouses />}
          {tab === "item-unit-conversions" && <ItemConversions />}
          {tab === "payment-terms" && <PaymentTerms />}
          {tab === "item-groups" && <ItemGroups />}
          {tab === "warehouses" && <Warehouses />}
          {tab === "warehouse-locations" && <Locations />}
          {tab !== "partners" && tab !== "items" && tab !== "item-companies" && tab !== "item-warehouses" && tab !== "item-unit-conversions" && tab !== "payment-terms" && tab !== "item-groups" && tab !== "units" && tab !== "unit-conversions" && tab !== "warehouses" && tab !== "warehouse-locations" && <MasterList key={tab} resource={tab} title={title} />}
        </main>
      </div>
    </>
  );
}
