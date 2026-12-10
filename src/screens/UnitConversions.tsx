import { useMemo, useRef, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import { rowOf, type Row } from "../app/master-view";
import { requireVersion, versionOf } from "../app/version";
import { checkFactor, trimDecimal } from "../core/decimal";
import { checkCandidate, describeConflict, describeCycle, findConflicts, type Edge } from "../core/consistency";

interface Unit {
  code: string;
  name: string;
  dimension: string;
}
interface Conversion {
  id: string;
  from: string;
  to: string;
  factor: string;
  active: boolean;
}

const asUnit = (r: Row): Unit => ({ code: String(r.unit_code ?? ""), name: String(r.name ?? ""), dimension: String(r.dimension ?? "") });
const asConversion = (r: Row): Conversion => ({
  id: String(r.unit_conversion_id ?? r.id ?? ""),
  from: String(r.from_unit ?? ""),
  to: String(r.to_unit ?? ""),
  factor: trimDecimal(r.factor),
  active: r.active !== false,
});

type Editing = { kind: "new" } | { kind: "factor"; row: Conversion } | null;

/** Unit conversions: read for everyone with read.config, create / change factor / deactivate for users whose token holds write.config. The core decides on every call. */
export function UnitConversions() {
  const { reads, unitConversionWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("unit-conversions", inactive), [reads, inactive]);
  const unitList = useAsync(() => reads.units(), [reads]);
  const units = useMemo(() => ((unitList.data ?? []) as Row[]).map(asUnit).filter((u) => u.code), [unitList.data]);
  const dimOf = useMemo(() => new Map(units.map((u) => [u.code, u.dimension])), [units]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asConversion), [list.data]);
  // Only active rows count: they are the ones the core uses. A contradiction among them is shown, and a new row that would add one is refused.
  const edges = useMemo<Edge[]>(() => rows.filter((r) => r.active).map((r) => ({ id: r.id, from: r.from, to: r.to, factor: r.factor })), [rows]);
  const conflicts = useMemo(() => findConflicts(edges), [edges]);
  const shown = rows.filter((r) => !q.trim() || `${r.from} ${r.to} ${dimOf.get(r.from) ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));

  const label = (code: string) => {
    const u = units.find((x) => x.code === code);
    return u ? `${code} ${u.name}` : code;
  };
  const done = (msg: string) => {
    setSaved(msg);
    setEditing(null);
    list.reload();
  };

  // Deactivate / reactivate: a fresh read for the row version first, one idempotency key per click.
  const toggle = async (row: Conversion) => {
    setBusyId(row.id);
    setActionError(undefined);
    setSaved("");
    try {
      if (!row.active) {
        const c = checkCandidate(edges.filter((e) => e.id !== row.id), row);
        if (!c.ok) throw new Error(describeConflict(row.from, row.to, row.factor, c.implied, c.path) + ' Ret de øvrige omregninger først.');
      }
      const version = requireVersion(versionOf(await reads.master("unit-conversions", row.id)), "Omregningen");
      const key = crypto.randomUUID();
      if (row.active) await writes.deactivate(row.id, version, "OBSOLETE", key);
      else await writes.reactivate(row.id, version, "REACTIVATED", key);
      done(`${row.from} til ${row.to} er ${row.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Enhedsomregninger</h2>
      <p className="muted">
        Generelle omregninger mellem enheder af samme art. Kernen bruger også den omvendte række og kæder ikke omregninger, så hvert par der skal kunne omregnes, skal findes i én retning.
        {canWrite ? " Du kan oprette og vedligeholde dem her." : " De kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Enhed eller art" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny omregning</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      {conflicts.length > 0 && (
        <div className="notice bad" role="alert">
          <strong>Omregningerne strider mod hinanden</strong>
          <ul>{conflicts.map((c) => <li key={c.edge.id}>{describeCycle(c)}</li>)}</ul>
          <p className="small">Kernen kontrollerer ikke dette. Ret eller deaktivér den af rækkerne, der er forkert.</p>
        </div>
      )}
      <Problem error={actionError} />
      {editing && (
        <ConversionForm
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          units={units}
          existing={rows}
          edges={edges}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error ?? unitList.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen omregninger. Standardsættet oprettes af apply-core; ellers kan de oprettes her.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Fra</th><th>Til</th><th>Art</th><th className="num">Faktor</th><th>Betyder</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>{label(r.from)}</td>
                <td>{label(r.to)}</td>
                <td>{dimOf.get(r.from) ?? ""}</td>
                <td className="num">{r.factor}</td>
                <td className="muted small">1 {r.from} = {r.factor} {r.to}</td>
                <td>{r.active ? "aktiv" : "inaktiv"}</td>
                {canWrite && (
                  <td className="num">
                    {r.active && <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "factor", row: r }); }}>Ret faktor</button>}{" "}
                    <button className="link" disabled={busyId === r.id} onClick={() => void toggle(r)}>{r.active ? "Deaktivér" : "Aktivér"}</button>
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

function ConversionForm({ editing, units, existing, edges, onCancel, onSaved }: {
  editing: NonNullable<Editing>;
  units: Unit[];
  existing: Conversion[];
  edges: Edge[];
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const { reads, unitConversionWrites: writes } = useServices();
  const isNew = editing.kind === "new";
  const row = editing.kind === "factor" ? editing.row : null;
  const [from, setFrom] = useState(row?.from ?? "");
  const [to, setTo] = useState(row?.to ?? "");
  const [factor, setFactor] = useState(row?.factor ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  // One key per submitted form: a retry after a lost answer reuses it. A changed form is a new submit and gets a new key.
  const keyRef = useRef<{ sig: string; key: string } | null>(null);

  const dimension = units.find((u) => u.code === from)?.dimension;
  const toChoices = units.filter((u) => u.code !== from && (!dimension || u.dimension === dimension));
  const check = checkFactor(factor);
  const pairExists = isNew && from && to ? existing.find((r) => (r.from === from && r.to === to) || (r.from === to && r.to === from)) : undefined;
  const same = row !== null && check.ok && check.text === row.factor;
  const others = edges.filter((e) => e.id !== row?.id);
  const consistency = check.ok && (isNew ? from && to && from !== to : true) ? checkCandidate(others, { from: isNew ? from : row!.from, to: isNew ? to : row!.to, factor: check.text }) : ({ ok: true } as const);
  const valid = check.ok && consistency.ok && (!isNew || (from !== "" && to !== "" && from !== to && !pairExists)) && !same;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !check.ok) return;
    setBusy(true);
    setError(undefined);
    const sig = JSON.stringify([isNew, from, to, check.text, row?.id]);
    if (keyRef.current?.sig !== sig) keyRef.current = { sig, key: crypto.randomUUID() };
    try {
      if (row) {
        const version = requireVersion(versionOf(await reads.master("unit-conversions", row.id)), "Omregningen");
        await writes.updateFactor(row.id, version, check.text, keyRef.current.key);
        onSaved(`Faktoren for ${row.from} til ${row.to} er ændret til ${check.text}.`);
      } else {
        await writes.create(from, to, check.text, keyRef.current.key);
        onSaved(`Omregningen ${from} til ${to} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Ny omregning" : `Ret faktor: ${row!.from} til ${row!.to}`}</h3>
      <div className="bar">
        {isNew && (
          <>
            <label>Fra
              <select value={from} onChange={(e) => { setFrom(e.target.value); setTo(""); }} required>
                <option value="">Vælg enhed</option>
                {units.map((u) => <option key={u.code} value={u.code}>{u.code} {u.name} ({u.dimension})</option>)}
              </select>
            </label>
            <label>Til
              <select value={to} onChange={(e) => setTo(e.target.value)} required disabled={!from}>
                <option value="">{from ? "Vælg enhed" : "Vælg Fra først"}</option>
                {toChoices.map((u) => <option key={u.code} value={u.code}>{u.code} {u.name}</option>)}
              </select>
            </label>
          </>
        )}
        <label>Faktor
          <input className="num" inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} required aria-invalid={factor !== "" && !check.ok} />
        </label>
        <button className="primary" disabled={!valid || busy}>{isNew ? "Opret" : "Gem"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {check.ok && (isNew ? from && to : true) && (
        <p className="muted small">1 {isNew ? from : row!.from} = {check.text} {isNew ? to : row!.to}</p>
      )}
      {factor !== "" && !check.ok && <p className="small" style={{ color: "var(--danger)" }}>{check.reason}</p>}
      {pairExists && <p className="small" style={{ color: "var(--danger)" }}>Parret findes allerede ({pairExists.from} til {pairExists.to}{pairExists.active ? "" : ", inaktiv"}): kernen bruger også den omvendte række. Ret eller aktivér den i stedet.</p>}
      {!consistency.ok && check.ok && (
        <p className="small" style={{ color: "var(--danger)" }} role="alert">{describeConflict(isNew ? from : row!.from, isNew ? to : row!.to, check.text, consistency.implied, consistency.path)}</p>
      )}
      {same && <p className="muted small">Faktoren er uændret.</p>}
      <Problem error={error} />
    </form>
  );
}
