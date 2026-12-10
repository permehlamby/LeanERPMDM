import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import { checkAddress, checkCode, checkCountry, checkName } from "../core/warehouse-rules";

interface Company { id: string; code: string; name: string; country: string }
interface Warehouse { id: string; companyId: string; code: string; name: string; country: string; address: string; cost: string; profit: string; unit: string; active: boolean }
interface DimType { id: string; role: string }
interface DimValue { id: string; typeId: string; companyId: string | null; code: string; name: string }

const asCompany = (r: Row): Company => ({ id: str(r.company_id), code: str(r.company_code), name: str(r.legal_name), country: str(r.country_code) });
const asWarehouse = (r: Row): Warehouse => ({
  id: str(r.warehouse_id), companyId: str(r.company_id), code: str(r.code), name: str(r.name), country: str(r.country_code), address: str(r.address),
  cost: str(r.default_cost_center_id), profit: str(r.default_profit_center_id), unit: str(r.default_business_unit_id), active: r.active !== false,
});
const asType = (r: Row): DimType => ({ id: str(r.dimension_type_id), role: str(r.standard_role) });
const asValue = (r: Row): DimValue => ({ id: str(r.dimension_value_id), typeId: str(r.dimension_type_id), companyId: r.company_id ? str(r.company_id) : null, code: str(r.value_code), name: str(r.name) });

type Editing = { kind: "new" } | { kind: "edit"; row: Warehouse } | null;

/** Warehouses: read for everyone with read.config; create, change and (de)activate for users whose token holds write.config. The core decides on every call. */
export function Warehouses() {
  const { reads, warehouseWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("warehouses", inactive), [reads, inactive]);
  const companyList = useAsync(() => reads.companies(), [reads]);
  const typeList = useAsync(() => reads.dimensionTypes(), [reads], canWrite);
  const valueList = useAsync(() => reads.dimensionValues(), [reads], canWrite);

  const companies = useMemo(() => ((companyList.data ?? []) as Row[]).map(asCompany).filter((c) => c.id), [companyList.data]);
  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asWarehouse), [list.data]);
  const shown = rows.filter((r) => !q.trim() || `${r.code} ${r.name} ${r.country} ${companyById.get(r.companyId)?.code ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (w: Warehouse) => {
    setBusyId(w.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "warehouses", w.id, w.active);
      done(`Lageret ${w.code} er ${w.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Lagre</h2>
      <p className="muted">
        Et lager hører til ét selskab, og lager kan ikke flyttes mellem selskaber.
        {canWrite ? " Du kan oprette og vedligeholde lagre her." : " De kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode, navn eller selskab" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Nyt lager</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">Et lager kan først deaktiveres, når dets aktive lokationer og varelagre er deaktiveret.</p>}
      {editing && (
        <WarehouseForm
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          companies={companies}
          dimTypes={((typeList.data ?? []) as Row[]).map(asType)}
          dimValues={((valueList.data ?? []) as Row[]).map(asValue)}
          existing={rows}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error ?? companyList.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen lagre.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Selskab</th><th>Kode</th><th>Navn</th><th>Land</th><th>Adresse</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id}>
                <td>{companyById.get(w.companyId)?.code ?? w.companyId.slice(0, 8)}</td>
                <td>{w.code}</td>
                <td>{w.name}</td>
                <td>{w.country}</td>
                <td className="small">{w.address}</td>
                <td>{w.active ? "aktiv" : "inaktiv"}</td>
                {canWrite && (
                  <td className="num">
                    <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", row: w }); }}>Ret</button>{" "}
                    <button className="link" disabled={busyId === w.id} onClick={() => void toggle(w)}>{w.active ? "Deaktivér" : "Aktivér"}</button>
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

const ROLES = [
  ["cost", "COST_CENTER", "Standard-kostcenter"],
  ["profit", "PROFIT_CENTER", "Standard-profitcenter"],
  ["unit", "BUSINESS_UNIT", "Standard-forretningsenhed"],
] as const;

function WarehouseForm({ editing, companies, dimTypes, dimValues, existing, onCancel, onSaved }: {
  editing: NonNullable<Editing>;
  companies: Company[];
  dimTypes: DimType[];
  dimValues: DimValue[];
  existing: Warehouse[];
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const { reads, warehouseWrites: writes } = useServices();
  const isNew = editing.kind === "new";
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [companyId, setCompanyId] = useState(row?.companyId ?? "");
  const [code, setCode] = useState(row?.code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [country, setCountry] = useState(row?.country ?? "");
  const [address, setAddress] = useState(row?.address ?? "");
  const [defaults, setDefaults] = useState({ cost: row?.cost ?? "", profit: row?.profit ?? "", unit: row?.unit ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const chCode = checkCode(code), chName = checkName(name), chCountry = checkCountry(country), chAddress = checkAddress(address);
  const companyOk = !isNew || companyId !== "";
  const duplicate = companyId && chCode.ok && existing.some((w) => w.companyId === companyId && w.code === chCode.value && w.id !== row?.id);
  const valid = companyOk && chCode.ok && chName.ok && chCountry.ok && chAddress.ok && !duplicate;

  const valuesFor = (role: string) => {
    const typeIds = new Set(dimTypes.filter((t) => t.role === role).map((t) => t.id));
    return dimValues.filter((v) => typeIds.has(v.typeId) && (v.companyId === null || v.companyId === companyId));
  };

  const pickCompany = (id: string) => {
    setCompanyId(id);
    setDefaults({ cost: "", profit: "", unit: "" }); // values of another company's dimensions no longer fit
    const c = companies.find((x) => x.id === id);
    if (c && !country) setCountry(c.country);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !chCode.ok || !chName.ok || !chCountry.ok || !chAddress.ok) return;
    setBusy(true);
    setError(undefined);
    const next: MasterFieldsInput = {
      code: chCode.value, name: chName.value, country_code: chCountry.value, address: chAddress.value,
      default_cost_center_id: defaults.cost || null, default_profit_center_id: defaults.profit || null, default_business_unit_id: defaults.unit || null,
    };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "warehouses", row.id);
        const changes = changedFields(fresh as Record<string, string | null | undefined>, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved(`Lageret ${row.code} er rettet.`);
      } else {
        // a new warehouse carries the fields that are set; empty optional fields are left out
        const fields: MasterFieldsInput = { company_id: companyId };
        for (const [k, v] of Object.entries(next)) if (v !== null) fields[k] = v;
        await writes.create(fields, keyFor(fields));
        onSaved(`Lageret ${chCode.value} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Nyt lager" : `Ret lager ${row!.code}`}</h3>
      <div className="bar">
        <label>Selskab
          {isNew ? (
            <select value={companyId} onChange={(e) => pickCompany(e.target.value)} required>
              <option value="">Vælg selskab</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
            </select>
          ) : (
            <input value={companies.find((c) => c.id === companyId)?.code ?? companyId} disabled />
          )}
        </label>
        <label>Kode<input value={code} onChange={(e) => setCode(e.target.value)} required maxLength={60} /></label>
        <label>Navn<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={110} /></label>
        <label>Land (afsendelse)<input value={country} onChange={(e) => setCountry(e.target.value)} required maxLength={2} style={{ width: "4rem" }} /></label>
      </div>
      <div className="bar">
        <label style={{ flex: 1 }}>Adresse<textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} /></label>
      </div>
      <div className="bar">
        {ROLES.map(([k, role, label]) => (
          <label key={k}>{label}
            <select value={defaults[k]} onChange={(e) => setDefaults({ ...defaults, [k]: e.target.value })} disabled={!companyId}>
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
      {country !== "" && !chCountry.ok && <p className="small" style={{ color: "var(--danger)" }}>{chCountry.reason}</p>}
      {!chAddress.ok && <p className="small" style={{ color: "var(--danger)" }}>{chAddress.reason}</p>}
      {duplicate && <p className="small" style={{ color: "var(--danger)" }}>Selskabet har allerede et lager med den kode.</p>}
      <p className="muted small">Landet er det land, varerne sendes fra, og er standard for oprindelsesland ved momsbestemmelse af salg fra lageret.</p>
      <Problem error={error} />
    </form>
  );
}
