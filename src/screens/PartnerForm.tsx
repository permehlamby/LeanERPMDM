import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { str, useSubmitKey } from "../app/master-actions";
import { partnerOf, requireVersion } from "../app/version";
import { changedFields } from "../core/writes";
import { checkPartnerCode, checkPii, OPTIONAL_PII, PARTNER_KINDS, RELATION_STATUSES, isPartnerKind, relationChanges, relationRowOf, emptyRelation, type CurrentRelation, type RelationRow } from "../core/partner-rules";

export type PartnerEditing = { kind: "new" } | { kind: "edit"; id: string; code: string };

const err = { color: "var(--danger)" };

/**
 * Create or change a partner (write.master). On change the partner is read again first (row version, current values); only changed fields are sent. Personal data
 * (names, addresses) can be read and changed only with read.pii: without it the form changes the flags only. Relations to one or more companies can be added on create
 * and on change. The contract has no read of relations, so a relation sent for a company that already has one overwrites its flags, status and terms (the core creates
 * the row when it is missing and changes it otherwise).
 */
export function PartnerForm({ editing, onCancel, onSaved }: { editing: PartnerEditing; onCancel: () => void; onSaved: (msg: string) => void }) {
  const { reads, permissions } = useServices();
  const pii = permissions.includes("read.pii");
  const id = editing.kind === "edit" ? editing.id : null;
  const detail = useAsync(() => reads.partner(id!, pii, true), [reads, id, pii], id !== null);
  if (id === null) return <Inner editing={editing} initial={null} onCancel={onCancel} onSaved={onSaved} />;
  if (detail.loading) return <Loading on />;
  if (detail.error || detail.data === undefined) return <Problem error={detail.error} />;
  return <Inner editing={editing} initial={partnerOf<Row>(detail.data).row} onCancel={onCancel} onSaved={onSaved} />;
}

function Inner({ editing, initial, onCancel, onSaved }: { editing: PartnerEditing; initial: Row | null; onCancel: () => void; onSaved: (msg: string) => void }) {
  const { reads, partnerWrites: writes, permissions } = useServices();
  const canPii = permissions.includes("read.pii");
  const isNew = editing.kind === "new";
  const keyFor = useSubmitKey();
  const startPii = (initial?.pii ?? null) as Row | null;
  const [code, setCode] = useState(str(initial?.partner_code));
  const [kind, setKind] = useState(str(initial?.partner_kind) || "ORGANISATION");
  const [isCustomer, setCustomer] = useState(initial?.is_customer === true);
  const [isSupplier, setSupplier] = useState(initial?.is_supplier === true);
  const [piiValues, setPii] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = { legal_name: str(startPii?.legal_name), country_code: str(startPii?.country_code) };
    for (const f of OPTIONAL_PII) v[f.key] = str(startPii?.[f.key]);
    return v;
  });
  const [rels, setRels] = useState<RelationRow[]>(() => ((initial?.relations ?? []) as CurrentRelation[]).map(relationRowOf));
  const existing = useMemo(() => new Set(((initial?.relations ?? []) as CurrentRelation[]).map((r) => r.company_id)), [initial]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const companyList = useAsync(() => reads.companies(), [reads]);
  const termsList = useAsync(() => reads.allMaster("payment-terms", false), [reads]);
  const companies = useMemo(() => ((companyList.data ?? []) as Row[]).map((r) => ({ id: str(r.company_id), code: str(r.company_code), name: str(r.legal_name) })).filter((c) => c.id), [companyList.data]);
  const terms = useMemo(() => ((termsList.data ?? []) as Row[]).map((r) => ({ id: str(r.payment_terms_id), code: str(r.code), text: str(r.description) })).filter((t) => t.id), [termsList.data]);

  const showPii = isNew || canPii;
  const chCode = checkPartnerCode(code);
  const chPii = showPii ? checkPii(piiValues) : null;
  const chRels = relationChanges(rels, (initial?.relations ?? []) as CurrentRelation[]);
  const flagsOk = isCustomer || isSupplier;
  const valid = (!isNew || (chCode.ok && isPartnerKind(kind))) && (chPii === null || chPii.ok) && chRels.ok && (flagsOk || !isNew);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(undefined);
    try {
      if (isNew) {
        if (!chCode.ok || !chPii?.ok) return;
        const partner = { partner_code: chCode.value, partner_kind: kind, is_customer: isCustomer, is_supplier: isSupplier };
        const relations = chRels.ok ? chRels.relations : [];
        await writes.create(partner, chPii.fields, relations, keyFor([partner, chPii.fields, relations]));
        onSaved(`Partneren ${chCode.value} er oprettet.`);
        return;
      }
      const id = (editing as { id: string }).id;
      const fresh = await reads.partner(id, canPii, true);
      const { row, version: v } = partnerOf<Row>(fresh);
      const version = requireVersion(v, "Partneren");
      const partner: Record<string, boolean> = {};
      if ((row.is_customer === true) !== isCustomer) partner.is_customer = isCustomer;
      if ((row.is_supplier === true) !== isSupplier) partner.is_supplier = isSupplier;
      let piiChanges: Record<string, string | null> | null = null;
      if (canPii && chPii?.ok) {
        const c = changedFields((row.pii ?? {}) as Record<string, string | null | undefined>, chPii.fields);
        if (Object.keys(c).length > 0) piiChanges = c as Record<string, string | null>;
      }
      const current = (row.relations ?? []) as CurrentRelation[];
      const rc = relationChanges(rels, current);
      if (!rc.ok) { setError(new Error(rc.reason)); return; }
      const relations = rc.relations;
      if (Object.keys(partner).length === 0 && piiChanges === null && relations.length === 0) { setError(new Error("Intet er ændret.")); return; }
      await writes.update(id, version, partner, piiChanges, relations, keyFor([id, version, partner, piiChanges, relations]));
      onSaved(`Partneren ${(editing as { code: string }).code} er rettet.`);
    } catch (e2) {
      setError(e2);
    } finally {
      setBusy(false);
    }
  };

  const setP = (k: string, v: string) => setPii((p) => ({ ...p, [k]: v }));

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Ny partner" : `Ret partner ${(editing as { code: string }).code}`}</h3>
      <div className="bar">
        <label>Kode<input value={code} onChange={(e) => setCode(e.target.value)} disabled={!isNew} maxLength={60} /></label>
        <label>Type
          <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={!isNew}>
            {PARTNER_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="small"><span><input type="checkbox" checked={isCustomer} onChange={(e) => setCustomer(e.target.checked)} /> Kunde</span></label>
        <label className="small"><span><input type="checkbox" checked={isSupplier} onChange={(e) => setSupplier(e.target.checked)} /> Leverandør</span></label>
      </div>
      {!flagsOk && <p className="small" style={err}>Partneren skal være kunde, leverandør eller begge.</p>}
      {isNew && code !== "" && !chCode.ok && <p className="small" style={err}>{chCode.reason}</p>}

      {showPii ? (
        <>
          <h4>Personoplysninger</h4>
          <div className="bar">
            <label>Juridisk navn<input value={piiValues.legal_name} onChange={(e) => setP("legal_name", e.target.value)} maxLength={220} /></label>
            <label>Land<input value={piiValues.country_code} onChange={(e) => setP("country_code", e.target.value)} maxLength={2} style={{ width: "4rem" }} /></label>
          </div>
          <div className="bar">
            {OPTIONAL_PII.map((f) => (
              <label key={f.key}>{f.label}<input value={piiValues[f.key]} onChange={(e) => setP(f.key, e.target.value)} maxLength={f.max + 10} /></label>
            ))}
          </div>
          {chPii && !chPii.ok && (piiValues.legal_name !== "" || piiValues.country_code !== "") && <p className="small" style={err}>{chPii.reason}</p>}
        </>
      ) : (
        <p className="muted small">Navne og adresser kan kun ses og rettes med read.pii. Her ændres kun kunde- og leverandørflag.</p>
      )}

      <h4>Relationer til selskaber</h4>
      {!isNew && <p className="muted small">Eksisterende relationer vises herunder; kun det, du ændrer, sendes. En relation kan ikke slettes, men kan spærres (BLOCKED).</p>}
      {rels.map((r, i) => {
        const set = (patch: Partial<RelationRow>) => setRels(rels.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        const locked = existing.has(r.companyId);
        const taken = new Set(rels.filter((_, j) => j !== i).map((x) => x.companyId));
        return (
          <div className="bar" key={i}>
            <label>Selskab
              <select value={r.companyId} disabled={locked} onChange={(e) => set({ companyId: e.target.value })}>
                <option value="">Vælg selskab</option>
                {(locked && !companies.some((c) => c.id === r.companyId) ? [{ id: r.companyId, code: r.companyId.slice(0, 8), name: "" }] : []).concat(companies.filter((c) => !taken.has(c.id))).map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
              </select>
            </label>
            <label className="small"><span><input type="checkbox" checked={r.customer} onChange={(e) => set({ customer: e.target.checked })} /> Kunde</span></label>
            <label className="small"><span><input type="checkbox" checked={r.supplier} onChange={(e) => set({ supplier: e.target.checked })} /> Leverandør</span></label>
            <label>Betalingsbetingelse
              <select value={r.terms} onChange={(e) => set({ terms: e.target.value })}>
                <option value="">Ingen</option>
                {terms.map((t) => <option key={t.id} value={t.id}>{t.code} {t.text}</option>)}
              </select>
            </label>
            <label>Status
              <select value={r.status} onChange={(e) => set({ status: e.target.value })}>
                {RELATION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            {!locked && <button type="button" className="link" onClick={() => setRels(rels.filter((_, j) => j !== i))}>Fjern</button>}
          </div>
        );
      })}
      <div className="bar"><button type="button" className="secondary" onClick={() => setRels([...rels, emptyRelation()])}>Tilføj relation</button></div>
      {rels.length > 0 && !chRels.ok && <p className="small" style={err}>{chRels.reason}</p>}

      <div className="bar">
        <button className="primary" disabled={!valid || busy}>{isNew ? "Opret" : "Gem"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      <Problem error={error} />
    </form>
  );
}
