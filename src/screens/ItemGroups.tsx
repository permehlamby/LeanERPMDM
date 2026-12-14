import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import { checkGroupCode, checkGroupName } from "../core/item-rules";

interface Group { id: string; code: string; name: string; cost: string; profit: string; unit: string; active: boolean }
interface DimType { id: string; role: string }
interface DimValue { id: string; typeId: string; companyId: string | null; code: string; name: string }

const asGroup = (r: Row): Group => ({
  id: str(r.item_group_id), code: str(r.code), name: str(r.name), cost: str(r.default_cost_center_id), profit: str(r.default_profit_center_id), unit: str(r.default_business_unit_id), active: r.active !== false,
});
const asType = (r: Row): DimType => ({ id: str(r.dimension_type_id), role: str(r.standard_role) });
const asValue = (r: Row): DimValue => ({ id: str(r.dimension_value_id), typeId: str(r.dimension_type_id), companyId: r.company_id ? str(r.company_id) : null, code: str(r.value_code), name: str(r.name) });

type Editing = { kind: "new" } | { kind: "edit"; row: Group } | null;

const ROLES = [
  ["cost", "COST_CENTER", "Standard-kostcenter"],
  ["profit", "PROFIT_CENTER", "Standard-profitcenter"],
  ["unit", "BUSINESS_UNIT", "Standard-forretningsenhed"],
] as const;

/** Item groups (tenant level): read for everyone with read.config; create, change and (de)activate with write.config. The core decides on every call. */
export function ItemGroups() {
  const { reads, itemGroupWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("item-groups", inactive), [reads, inactive]);
  const typeList = useAsync(() => reads.dimensionTypes(), [reads], canWrite);
  const valueList = useAsync(() => reads.dimensionValues(), [reads], canWrite);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asGroup), [list.data]);
  const shown = rows.filter((r) => !q.trim() || `${r.code} ${r.name}`.toLowerCase().includes(q.trim().toLowerCase()));

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (g: Group) => {
    setBusyId(g.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "item-groups", g.id, g.active);
      done(`Varegruppen ${g.code} er ${g.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Varegrupper</h2>
      <p className="muted">
        En varegruppe samler varer og bestemmer standardkonteringen.
        {canWrite ? " Du kan oprette og vedligeholde varegrupper her." : " De kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode eller navn" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny varegruppe</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">En varegruppe kan først deaktiveres, når dens aktive varer er deaktiveret eller flyttet.</p>}
      {editing && (
        <GroupForm
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          dimTypes={((typeList.data ?? []) as Row[]).map(asType)}
          dimValues={((valueList.data ?? []) as Row[]).map(asValue)}
          existing={rows}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen varegrupper.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Kode</th><th>Navn</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((g) => (
              <tr key={g.id}>
                <td>{g.code}</td>
                <td>{g.name}</td>
                <td>{g.active ? "aktiv" : "inaktiv"}</td>
                {canWrite && (
                  <td className="num">
                    <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", row: g }); }}>Ret</button>{" "}
                    <button className="link" disabled={busyId === g.id} onClick={() => void toggle(g)}>{g.active ? "Deaktivér" : "Aktivér"}</button>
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

function GroupForm({ editing, dimTypes, dimValues, existing, onCancel, onSaved }: {
  editing: NonNullable<Editing>; dimTypes: DimType[]; dimValues: DimValue[]; existing: Group[]; onCancel: () => void; onSaved: (msg: string) => void;
}) {
  const { reads, itemGroupWrites: writes } = useServices();
  const isNew = editing.kind === "new";
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [code, setCode] = useState(row?.code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [defaults, setDefaults] = useState({ cost: row?.cost ?? "", profit: row?.profit ?? "", unit: row?.unit ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const chCode = checkGroupCode(code), chName = checkGroupName(name);
  const duplicate = chCode.ok && existing.some((g) => g.code === chCode.value && g.id !== row?.id);
  const valid = chCode.ok && chName.ok && !duplicate;
  // a group belongs to no company: only the dimension values of the whole tenant fit
  const valuesFor = (role: string) => {
    const typeIds = new Set(dimTypes.filter((t) => t.role === role).map((t) => t.id));
    return dimValues.filter((v) => typeIds.has(v.typeId) && v.companyId === null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chCode.ok || !chName.ok || duplicate) return;
    setBusy(true);
    setError(undefined);
    const next: MasterFieldsInput = {
      code: chCode.value, name: chName.value,
      default_cost_center_id: defaults.cost || null, default_profit_center_id: defaults.profit || null, default_business_unit_id: defaults.unit || null,
    };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "item-groups", row.id);
        const changes = changedFields(fresh, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved(`Varegruppen ${row.code} er rettet.`);
      } else {
        const fields: MasterFieldsInput = {};
        for (const [k, v] of Object.entries(next)) if (v !== null) fields[k] = v;
        await writes.create(fields, keyFor(fields));
        onSaved(`Varegruppen ${chCode.value} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Ny varegruppe" : `Ret varegruppe ${row!.code}`}</h3>
      <div className="bar">
        <label>Kode<input value={code} onChange={(e) => setCode(e.target.value)} maxLength={60} /></label>
        <label>Navn<input value={name} onChange={(e) => setName(e.target.value)} maxLength={110} /></label>
      </div>
      <div className="bar">
        {ROLES.map(([k, role, label]) => (
          <label key={k}>{label}
            <select value={defaults[k]} onChange={(e) => setDefaults({ ...defaults, [k]: e.target.value })}>
              <option value="">Ingen</option>
              {valuesFor(role).map((v) => <option key={v.id} value={v.id}>{v.code} {v.name}</option>)}
            </select>
          </label>
        ))}
        <button className="primary" disabled={!valid || busy}>{isNew ? "Opret" : "Gem"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {code !== "" && !chCode.ok && <p className="small" style={{ color: "var(--danger)" }}>{chCode.reason}</p>}
      {name !== "" && !chName.ok && <p className="small" style={{ color: "var(--danger)" }}>{chName.reason}</p>}
      {duplicate && <p className="small" style={{ color: "var(--danger)" }}>Der findes allerede en varegruppe med den kode.</p>}
      <Problem error={error} />
    </form>
  );
}
