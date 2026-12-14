import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import { VALUATION_LABEL, VALUATION_METHODS } from "../core/stock-rules";

interface Company { id: string; code: string; name: string }
interface Item { id: string; no: string; name: string }
interface Warehouse { id: string; companyId: string; code: string; name: string; active: boolean }
interface ItemCompany { id: string; companyId: string; itemId: string; method: string; warehouseId: string; active: boolean }

const asCompany = (r: Row): Company => ({ id: str(r.company_id), code: str(r.company_code), name: str(r.legal_name) });
const asItem = (r: Row): Item => ({ id: str(r.item_id), no: str(r.item_no), name: str(r.name) });
const asWarehouse = (r: Row): Warehouse => ({ id: str(r.warehouse_id), companyId: str(r.company_id), code: str(r.code), name: str(r.name), active: r.active !== false });
const asRow = (r: Row): ItemCompany => ({
  id: str(r.item_company_id), companyId: str(r.company_id), itemId: str(r.item_id), method: str(r.valuation_method), warehouseId: str(r.default_warehouse_id), active: r.active !== false,
});

type Editing = { kind: "new" } | { kind: "edit"; row: ItemCompany } | null;
const bad = { color: "var(--danger)" };

/**
 * Item per company: a company must activate an item before it can be stocked there, and chooses its valuation method and default warehouse. Read for everyone with read.config;
 * create, change and (de)activate with write.config. The valuation method cannot change once the item has a stock document in the company: the core refuses it.
 */
export function ItemCompanies() {
  const { reads, itemCompanyWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [companyFilter, setCompanyFilter] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("item-companies", inactive), [reads, inactive]);
  const companyList = useAsync(() => reads.companies(), [reads]);
  const itemList = useAsync(() => reads.allMaster("items", false), [reads]);
  const whList = useAsync(() => reads.allMaster("warehouses", true), [reads]);
  const companies = useMemo(() => ((companyList.data ?? []) as Row[]).map(asCompany).filter((c) => c.id), [companyList.data]);
  const items = useMemo(() => ((itemList.data ?? []) as Row[]).map(asItem).filter((i) => i.id), [itemList.data]);
  const warehouses = useMemo(() => ((whList.data ?? []) as Row[]).map(asWarehouse).filter((w) => w.id), [whList.data]);
  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const whById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asRow), [list.data]);
  const shown = rows.filter((r) => {
    const it = itemById.get(r.itemId);
    return (!companyFilter || r.companyId === companyFilter) && (!q.trim() || `${it?.no ?? ""} ${it?.name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  });

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (r: ItemCompany) => {
    setBusyId(r.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "item-companies", r.id, r.active);
      done(`Varen er ${r.active ? "deaktiveret" : "aktiveret"} i selskabet.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Vare pr. selskab</h2>
      <p className="muted">
        Et selskab skal aktivere en vare, før den kan lagerføres dér. Her vælges værdiansættelsesmetode og standardlager.
        {canWrite ? " Du kan oprette og vedligeholde det her." : " Det kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Selskab
          <select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)}>
            <option value="">Alle</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
          </select>
        </label>
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Varenummer eller navn" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Aktivér vare i selskab</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">Varen kan først deaktiveres i selskabet, når dens aktive lagerindstillinger er deaktiveret.</p>}
      {editing && (
        <Form
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          companies={companies}
          items={items}
          warehouses={warehouses}
          existing={rows}
          presetCompany={companyFilter}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error ?? companyList.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen varer er aktiveret i et selskab.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Selskab</th><th>Vare</th><th>Værdiansættelse</th><th>Standardlager</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((r) => {
              const it = itemById.get(r.itemId);
              return (
                <tr key={r.id}>
                  <td>{companyById.get(r.companyId)?.code ?? r.companyId.slice(0, 8)}</td>
                  <td>{it ? `${it.no} ${it.name}` : r.itemId.slice(0, 8)}</td>
                  <td>{VALUATION_LABEL[r.method] ?? r.method}</td>
                  <td>{r.warehouseId ? whById.get(r.warehouseId)?.code ?? r.warehouseId.slice(0, 8) : ""}</td>
                  <td>{r.active ? "aktiv" : "inaktiv"}</td>
                  {canWrite && (
                    <td className="num">
                      <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", row: r }); }}>Ret</button>{" "}
                      <button className="link" disabled={busyId === r.id} onClick={() => void toggle(r)}>{r.active ? "Deaktivér" : "Aktivér"}</button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Form({ editing, companies, items, warehouses, existing, presetCompany, onCancel, onSaved }: {
  editing: NonNullable<Editing>; companies: Company[]; items: Item[]; warehouses: Warehouse[]; existing: ItemCompany[]; presetCompany: string; onCancel: () => void; onSaved: (msg: string) => void;
}) {
  const { reads, itemCompanyWrites: writes } = useServices();
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [companyId, setCompanyId] = useState(row?.companyId ?? presetCompany);
  const [itemId, setItemId] = useState(row?.itemId ?? "");
  const [method, setMethod] = useState(row?.method || "MOVING_AVERAGE");
  const [warehouseId, setWarehouseId] = useState(row?.warehouseId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const taken = existing.some((r) => r.companyId === companyId && r.itemId === itemId && r.id !== row?.id);
  const valid = companyId !== "" && itemId !== "" && !taken;
  const whChoices = warehouses.filter((w) => w.companyId === companyId && (w.active || w.id === row?.warehouseId));
  const itemLabel = (id: string) => { const i = items.find((x) => x.id === id); return i ? `${i.no} ${i.name}` : id; };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(undefined);
    const next: MasterFieldsInput = { valuation_method: method, default_warehouse_id: warehouseId || null };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "item-companies", row.id);
        const changes = changedFields(fresh, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved("Varen i selskabet er rettet.");
      } else {
        const fields: MasterFieldsInput = { company_id: companyId, item_id: itemId, valuation_method: method };
        if (warehouseId) fields.default_warehouse_id = warehouseId;
        await writes.create(fields, keyFor(fields));
        onSaved("Varen er aktiveret i selskabet.");
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{row ? `Ret ${itemLabel(row.itemId)}` : "Aktivér vare i selskab"}</h3>
      <div className="bar">
        <label>Selskab
          {row ? <input value={companies.find((c) => c.id === companyId)?.code ?? companyId} disabled /> : (
            <select value={companyId} onChange={(e) => { setCompanyId(e.target.value); setWarehouseId(""); }}>
              <option value="">Vælg selskab</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
            </select>
          )}
        </label>
        <label>Vare
          {row ? <input value={itemLabel(itemId)} disabled /> : (
            <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Vælg vare</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.no} {i.name}</option>)}
            </select>
          )}
        </label>
        <label>Værdiansættelse
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {VALUATION_METHODS.map((m) => <option key={m} value={m}>{VALUATION_LABEL[m]}</option>)}
          </select>
        </label>
        <label>Standardlager
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={!companyId}>
            <option value="">Ingen</option>
            {whChoices.map((w) => <option key={w.id} value={w.id}>{w.code} {w.name}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!valid || busy}>{row ? "Gem" : "Aktivér"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {taken && <p className="small" style={bad}>Varen er allerede aktiveret i selskabet.</p>}
      <p className="muted small">Metoden kan ikke ændres, når varen har haft lagerbevægelser i selskabet. Den ignoreres for ydelser og ikke-lagerførte varer.</p>
      <Problem error={error} />
    </form>
  );
}
