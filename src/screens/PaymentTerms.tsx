import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import { trimDecimal } from "../core/decimal";
import { BASELINE_LABEL, BASELINE_RULES, checkDays, checkDiscount, checkTermCode, checkTermDescription } from "../core/payment-term-rules";

interface Term { id: string; code: string; description: string; baseline: string; netDays: string; discountDays: string; discountPct: string; active: boolean }

const asTerm = (r: Row): Term => ({
  id: str(r.payment_terms_id), code: str(r.code), description: str(r.description), baseline: str(r.baseline_rule), netDays: str(r.net_days),
  discountDays: str(r.discount_days), discountPct: r.discount_pct == null ? "" : trimDecimal(r.discount_pct), active: r.active !== false,
});

type Editing = { kind: "new" } | { kind: "edit"; row: Term } | null;

const bad = { color: "var(--danger)" };

/** Payment terms (tenant level): read for everyone with read.config; create, change and (de)activate with write.config. They are informational for the core: due dates come from the caller. */
export function PaymentTerms() {
  const { reads, paymentTermWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("payment-terms", inactive), [reads, inactive]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asTerm), [list.data]);
  const shown = rows.filter((r) => !q.trim() || `${r.code} ${r.description}`.toLowerCase().includes(q.trim().toLowerCase()));

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (t: Term) => {
    setBusyId(t.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "payment-terms", t.id, t.active);
      done(`Betalingsbetingelsen ${t.code} er ${t.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Betalingsbetingelser</h2>
      <p className="muted">
        Betingelser er vejledende: kernen får forfaldsdatoen fra afsenderen, og en ændring påvirker aldrig bogførte poster.
        {canWrite ? " Du kan oprette og vedligeholde dem her." : " De kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode eller beskrivelse" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny betingelse</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">Betingelsen bruges stadig og kan ikke deaktiveres endnu.</p>}
      {editing && <TermForm key={editing.kind === "new" ? "new" : editing.row.id} editing={editing} existing={rows} onCancel={() => setEditing(null)} onSaved={done} />}
      <Loading on={list.loading} />
      <Problem error={list.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen betalingsbetingelser.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Kode</th><th>Beskrivelse</th><th>Regnes fra</th><th className="num">Netto-dage</th><th>Kontantrabat</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.id}>
                <td>{t.code}</td>
                <td>{t.description}</td>
                <td>{BASELINE_LABEL[t.baseline] ?? t.baseline}</td>
                <td className="num">{t.netDays}</td>
                <td>{t.discountDays ? `${t.discountPct} % inden ${t.discountDays} dage` : ""}</td>
                <td>{t.active ? "aktiv" : "inaktiv"}</td>
                {canWrite && (
                  <td className="num">
                    <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", row: t }); }}>Ret</button>{" "}
                    <button className="link" disabled={busyId === t.id} onClick={() => void toggle(t)}>{t.active ? "Deaktivér" : "Aktivér"}</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function TermForm({ editing, existing, onCancel, onSaved }: { editing: NonNullable<Editing>; existing: Term[]; onCancel: () => void; onSaved: (msg: string) => void }) {
  const { reads, paymentTermWrites: writes } = useServices();
  const isNew = editing.kind === "new";
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [code, setCode] = useState(row?.code ?? "");
  const [description, setDescription] = useState(row?.description ?? "");
  const [baseline, setBaseline] = useState(row?.baseline ?? "DOCUMENT_DATE");
  const [netDays, setNetDays] = useState(row?.netDays ?? "30");
  const [discountDays, setDiscountDays] = useState(row?.discountDays ?? "");
  const [discountPct, setDiscountPct] = useState(row?.discountPct ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const chCode = checkTermCode(code), chDesc = checkTermDescription(description), chNet = checkDays("Netto-dage", netDays), chDisc = checkDiscount(discountDays, discountPct);
  const duplicate = chCode.ok && existing.some((t) => t.code === chCode.value && t.id !== row?.id);
  const discountBeyondNet = chNet.ok && chDisc.ok && chDisc.days !== null && chDisc.days > chNet.value;
  const valid = chCode.ok && chDesc.ok && chNet.ok && chDisc.ok && !duplicate;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !chCode.ok || !chDesc.ok || !chNet.ok || !chDisc.ok) return;
    setBusy(true);
    setError(undefined);
    const next: MasterFieldsInput = {
      code: chCode.value, description: chDesc.value, baseline_rule: baseline, net_days: chNet.value, discount_days: chDisc.days, discount_pct: chDisc.pct,
    };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "payment-terms", row.id);
        const changes = changedFields(fresh, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        // the core checks days and percentage together: send both when either changes
        if ("discount_days" in changes || "discount_pct" in changes) { changes.discount_days = next.discount_days; changes.discount_pct = next.discount_pct; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved(`Betalingsbetingelsen ${row.code} er rettet.`);
      } else {
        const fields: MasterFieldsInput = {};
        for (const [k, v] of Object.entries(next)) if (v !== null) fields[k] = v;
        await writes.create(fields, keyFor(fields));
        onSaved(`Betalingsbetingelsen ${chCode.value} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Ny betalingsbetingelse" : `Ret betalingsbetingelse ${row!.code}`}</h3>
      <div className="bar">
        <label>Kode<input value={code} onChange={(e) => setCode(e.target.value)} maxLength={60} /></label>
        <label style={{ flex: 1 }}>Beskrivelse<input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={110} /></label>
      </div>
      <div className="bar">
        <label>Regnes fra
          <select value={baseline} onChange={(e) => setBaseline(e.target.value)}>
            {BASELINE_RULES.map((b) => <option key={b} value={b}>{BASELINE_LABEL[b]}</option>)}
          </select>
        </label>
        <label>Netto-dage<input value={netDays} onChange={(e) => setNetDays(e.target.value)} maxLength={5} style={{ width: "5rem" }} /></label>
        <label>Rabatdage<input value={discountDays} onChange={(e) => setDiscountDays(e.target.value)} maxLength={5} style={{ width: "5rem" }} /></label>
        <label>Rabat (%)<input value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} style={{ width: "5rem" }} /></label>
        <button className="primary" disabled={!valid || busy}>{isNew ? "Opret" : "Gem"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {code !== "" && !chCode.ok && <p className="small" style={bad}>{chCode.reason}</p>}
      {description !== "" && !chDesc.ok && <p className="small" style={bad}>{chDesc.reason}</p>}
      {!chNet.ok && <p className="small" style={bad}>{chNet.reason}</p>}
      {!chDisc.ok && <p className="small" style={bad}>{chDisc.reason}</p>}
      {discountBeyondNet && <p className="small muted">Rabatdagene er flere end netto-dagene. Kernen tillader det, men det er sjældent meningen.</p>}
      {duplicate && <p className="small" style={bad}>Der findes allerede en betingelse med den kode.</p>}
      <p className="muted small">Eksempel: 30 dage netto med 2 % rabat inden 10 dage. Rabatdage og rabat udfyldes begge eller ingen af dem.</p>
      <Problem error={error} />
    </form>
  );
}
