import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import { checkCode, checkName, isLocationType, LOCATION_TYPES, LOCATION_TYPE_LABEL, type LocationType } from "../core/warehouse-rules";

interface Warehouse { id: string; companyId: string; code: string; name: string; active: boolean }
interface Location { id: string; companyId: string; warehouseId: string; code: string; name: string; type: string; active: boolean }

const asWarehouse = (r: Row): Warehouse => ({ id: str(r.warehouse_id), companyId: str(r.company_id), code: str(r.code), name: str(r.name), active: r.active !== false });
const asLocation = (r: Row): Location => ({
  id: str(r.location_id), companyId: str(r.company_id), warehouseId: str(r.warehouse_id), code: str(r.location_code), name: str(r.name), type: str(r.location_type), active: r.active !== false,
});

type Editing = { kind: "new" } | { kind: "edit"; row: Location } | null;

/** Warehouse locations: read for everyone with read.config; create, change and (de)activate for users whose token holds write.config. */
export function Locations() {
  const { reads, locationWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("warehouse-locations", inactive), [reads, inactive]);
  const whList = useAsync(() => reads.allMaster("warehouses", true), [reads]);
  const warehouses = useMemo(() => ((whList.data ?? []) as Row[]).map(asWarehouse).filter((w) => w.id), [whList.data]);
  const warehouseById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asLocation), [list.data]);
  const shown = rows.filter(
    (r) => (!warehouseFilter || r.warehouseId === warehouseFilter) && (!q.trim() || `${r.code} ${r.name} ${r.type}`.toLowerCase().includes(q.trim().toLowerCase())),
  );

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (l: Location) => {
    setBusyId(l.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "warehouse-locations", l.id, l.active);
      done(`Lokationen ${l.code} er ${l.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Lagerlokationer</h2>
      <p className="muted">
        Lokationer deler et lager op. Transit og karantæne modtager overførsler, statusændringer og reguleringer, men ikke varemodtagelser eller afsendelser.
        {canWrite ? " Du kan oprette og vedligeholde lokationer her." : " De kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Lager
          <select value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)}>
            <option value="">Alle</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} {w.name}</option>)}
          </select>
        </label>
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode, navn eller type" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny lokation</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">Lokationen bruges stadig og kan ikke deaktiveres endnu.</p>}
      {editing && (
        <LocationForm
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          warehouses={warehouses.filter((w) => w.active || (editing.kind === "edit" && editing.row.warehouseId === w.id))}
          existing={rows}
          presetWarehouse={warehouseFilter}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error ?? whList.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen lokationer.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Lager</th><th>Kode</th><th>Navn</th><th>Type</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id}>
                <td>{warehouseById.get(l.warehouseId)?.code ?? l.warehouseId.slice(0, 8)}</td>
                <td>{l.code}</td>
                <td>{l.name}</td>
                <td>{isLocationType(l.type) ? LOCATION_TYPE_LABEL[l.type] : l.type}</td>
                <td>{l.active ? "aktiv" : "inaktiv"}</td>
                {canWrite && (
                  <td className="num">
                    <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", row: l }); }}>Ret</button>{" "}
                    <button className="link" disabled={busyId === l.id} onClick={() => void toggle(l)}>{l.active ? "Deaktivér" : "Aktivér"}</button>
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

function LocationForm({ editing, warehouses, existing, presetWarehouse, onCancel, onSaved }: {
  editing: NonNullable<Editing>;
  warehouses: Warehouse[];
  existing: Location[];
  presetWarehouse: string;
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const { reads, locationWrites: writes } = useServices();
  const isNew = editing.kind === "new";
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [warehouseId, setWarehouseId] = useState(row?.warehouseId ?? presetWarehouse);
  const [code, setCode] = useState(row?.code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [type, setType] = useState<string>(row?.type ?? "STANDARD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const warehouse = warehouses.find((w) => w.id === warehouseId);
  const chCode = checkCode(code), chName = checkName(name);
  const duplicate = warehouseId && chCode.ok && existing.some((l) => l.warehouseId === warehouseId && l.code === chCode.value && l.id !== row?.id);
  const valid = (!isNew || warehouse !== undefined) && chCode.ok && chName.ok && isLocationType(type) && !duplicate;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !chCode.ok || !chName.ok || !isLocationType(type)) return;
    setBusy(true);
    setError(undefined);
    const next: MasterFieldsInput = { location_code: chCode.value, name: chName.value, location_type: type };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "warehouse-locations", row.id);
        const changes = changedFields(fresh as Record<string, string | null | undefined>, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved(`Lokationen ${row.code} er rettet.`);
      } else {
        // the company of a location is the company of its warehouse
        const fields: MasterFieldsInput = { company_id: warehouse!.companyId, warehouse_id: warehouse!.id, ...next };
        await writes.create(fields, keyFor(fields));
        onSaved(`Lokationen ${chCode.value} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Ny lokation" : `Ret lokation ${row!.code}`}</h3>
      <div className="bar">
        <label>Lager
          {isNew ? (
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
              <option value="">Vælg lager</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} {w.name}</option>)}
            </select>
          ) : (
            <input value={warehouses.find((w) => w.id === warehouseId)?.code ?? warehouseId} disabled />
          )}
        </label>
        <label>Kode<input value={code} onChange={(e) => setCode(e.target.value)} required maxLength={60} /></label>
        <label>Navn<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={110} /></label>
        <label>Type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {LOCATION_TYPES.map((t: LocationType) => <option key={t} value={t}>{LOCATION_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!valid || busy}>{isNew ? "Opret" : "Gem"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {code !== "" && !chCode.ok && <p className="small" style={{ color: "var(--danger)" }}>{chCode.reason}</p>}
      {name !== "" && !chName.ok && <p className="small" style={{ color: "var(--danger)" }}>{chName.reason}</p>}
      {duplicate && <p className="small" style={{ color: "var(--danger)" }}>Lageret har allerede en lokation med den kode.</p>}
      {!isNew && <p className="muted small">Typen bør ikke ændres, når varer har bevæget sig på lokationen. Kernen kontrollerer det endnu ikke.</p>}
      <Problem error={error} />
    </form>
  );
}
