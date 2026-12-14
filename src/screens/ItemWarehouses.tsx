import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import { checkQuantity } from "../core/stock-rules";
import { trimDecimal } from "../core/decimal";

interface Company { id: string; code: string; name: string }
interface Item { id: string; no: string; name: string; baseUnit: string }
interface Warehouse { id: string; companyId: string; code: string; name: string; active: boolean }
interface ItemWarehouse { id: string; companyId: string; warehouseId: string; itemId: string; negative: boolean; min: string; reorder: string; active: boolean }

const asCompany = (r: Row): Company => ({ id: str(r.company_id), code: str(r.company_code), name: str(r.legal_name) });
const asItem = (r: Row): Item => ({ id: str(r.item_id), no: str(r.item_no), name: str(r.name), baseUnit: str(r.base_unit) });
const asWarehouse = (r: Row): Warehouse => ({ id: str(r.warehouse_id), companyId: str(r.company_id), code: str(r.code), name: str(r.name), active: r.active !== false });
const asRow = (r: Row): ItemWarehouse => ({
  id: str(r.item_warehouse_id), companyId: str(r.company_id), warehouseId: str(r.warehouse_id), itemId: str(r.item_id), negative: r.allow_negative_stock === true,
  min: r.min_quantity == null ? "" : trimDecimal(r.min_quantity), reorder: r.reorder_quantity == null ? "" : trimDecimal(r.reorder_quantity), active: r.active !== false,
});

type Editing = { kind: "new" } | { kind: "edit"; row: ItemWarehouse } | null;
const bad = { color: "var(--danger)" };

/**
 * Item per warehouse: whether the stock of the item in the warehouse may go negative, and the informational minimum and reorder quantities (in the item's base unit). Read for
 * everyone with read.config; create, change and (de)activate with write.config. The warehouse belongs to one company, and so does the row.
 */
export function ItemWarehouses() {
  const { reads, itemWarehouseWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("item-warehouses", inactive), [reads, inactive]);
  const companyList = useAsync(() => reads.companies(), [reads]);
  const itemList = useAsync(() => reads.allMaster("items", false), [reads]);
  const whList = useAsync(() => reads.allMaster("warehouses", true), [reads]);
  const companies = useMemo(() => ((companyList.data ?? []) as Row[]).map(asCompany).filter((c) => c.id), [companyList.data]);
  const items = useMemo(() => ((itemList.data ?? []) as Row[]).map(asItem).filter((i) => i.id), [itemList.data]);
  const warehouses = useMemo(() => ((whList.data ?? []) as Row[]).map(asWarehouse).filter((w) => w.id), [whList.data]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const whById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asRow), [list.data]);
  const shown = rows.filter((r) => {
    const it = itemById.get(r.itemId);
    return (!warehouseFilter || r.warehouseId === warehouseFilter) && (!q.trim() || `${it?.no ?? ""} ${it?.name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  });

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (r: ItemWarehouse) => {
    setBusyId(r.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "item-warehouses", r.id, r.active);
      done(`Lagerindstillingen er ${r.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Vare pr. lager</h2>
      <p className="muted">
        Om lageret må blive negativt, og vejledende minimums- og genbestillingsmængder i varens basisenhed.
        {canWrite ? " Du kan oprette og vedligeholde det her." : " Det kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Lager
          <select value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)}>
            <option value="">Alle</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} {w.name}</option>)}
          </select>
        </label>
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Varenummer eller navn" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny lagerindstilling</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">Indstillingen bruges stadig og kan ikke deaktiveres endnu.</p>}
      {editing && (
        <Form
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          companies={companies}
          items={items}
          warehouses={warehouses}
          existing={rows}
          presetWarehouse={warehouseFilter}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error ?? companyList.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen lagerindstillinger.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Lager</th><th>Vare</th><th>Negativt lager</th><th className="num">Minimum</th><th className="num">Genbestil</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((r) => {
              const it = itemById.get(r.itemId);
              return (
                <tr key={r.id}>
                  <td>{whById.get(r.warehouseId)?.code ?? r.warehouseId.slice(0, 8)}</td>
                  <td>{it ? `${it.no} ${it.name}` : r.itemId.slice(0, 8)}</td>
                  <td>{r.negative ? "tilladt" : "nej"}</td>
                  <td className="num">{r.min}{r.min && it ? ` ${it.baseUnit}` : ""}</td>
                  <td className="num">{r.reorder}{r.reorder && it ? ` ${it.baseUnit}` : ""}</td>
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

function Form({ editing, companies, items, warehouses, existing, presetWarehouse, onCancel, onSaved }: {
  editing: NonNullable<Editing>; companies: Company[]; items: Item[]; warehouses: Warehouse[]; existing: ItemWarehouse[]; presetWarehouse: string; onCancel: () => void; onSaved: (msg: string) => void;
}) {
  const { reads, itemWarehouseWrites: writes } = useServices();
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [warehouseId, setWarehouseId] = useState(row?.warehouseId ?? presetWarehouse);
  const [itemId, setItemId] = useState(row?.itemId ?? "");
  const [negative, setNegative] = useState(row?.negative ?? false);
  const [min, setMin] = useState(row?.min ?? "");
  const [reorder, setReorder] = useState(row?.reorder ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const warehouse = warehouses.find((w) => w.id === warehouseId);
  const item = items.find((i) => i.id === itemId);
  const chMin = checkQuantity("Minimum", min), chReorder = checkQuantity("Genbestilling", reorder);
  const taken = existing.some((r) => r.warehouseId === warehouseId && r.itemId === itemId && r.id !== row?.id);
  const valid = warehouse !== undefined && item !== undefined && chMin.ok && chReorder.ok && !taken;
  const companyCode = (id: string) => companies.find((c) => c.id === id)?.code ?? "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !chMin.ok || !chReorder.ok) return;
    setBusy(true);
    setError(undefined);
    // quantities go as numbers (the core stores four decimals): a typed 5 and a stored 5.0000 are the same
    const next: MasterFieldsInput = {
      allow_negative_stock: negative, min_quantity: chMin.value === null ? null : Number(chMin.value), reorder_quantity: chReorder.value === null ? null : Number(chReorder.value),
    };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "item-warehouses", row.id);
        const changes = changedFields(fresh, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved("Lagerindstillingen er rettet.");
      } else {
        const fields: MasterFieldsInput = { company_id: warehouse!.companyId, warehouse_id: warehouse!.id, item_id: itemId, allow_negative_stock: negative };
        if (next.min_quantity !== null) fields.min_quantity = next.min_quantity;
        if (next.reorder_quantity !== null) fields.reorder_quantity = next.reorder_quantity;
        await writes.create(fields, keyFor(fields));
        onSaved("Lagerindstillingen er oprettet.");
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{row ? "Ret lagerindstilling" : "Ny lagerindstilling"}</h3>
      <div className="bar">
        <label>Lager
          {row ? <input value={warehouse ? `${warehouse.code} ${warehouse.name}` : warehouseId} disabled /> : (
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              <option value="">Vælg lager</option>
              {warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{companyCode(w.companyId)} {w.code} {w.name}</option>)}
            </select>
          )}
        </label>
        <label>Vare
          {row ? <input value={item ? `${item.no} ${item.name}` : itemId} disabled /> : (
            <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Vælg vare</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.no} {i.name}</option>)}
            </select>
          )}
        </label>
        <label className="small"><span><input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} /> Tillad negativt lager</span></label>
      </div>
      <div className="bar">
        <label>Minimum{item ? ` (${item.baseUnit})` : ""}<input value={min} onChange={(e) => setMin(e.target.value)} style={{ width: "8rem" }} /></label>
        <label>Genbestil{item ? ` (${item.baseUnit})` : ""}<input value={reorder} onChange={(e) => setReorder(e.target.value)} style={{ width: "8rem" }} /></label>
        <button className="primary" disabled={!valid || busy}>{row ? "Gem" : "Opret"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {!chMin.ok && <p className="small" style={bad}>{chMin.reason}</p>}
      {!chReorder.ok && <p className="small" style={bad}>{chReorder.reason}</p>}
      {taken && <p className="small" style={bad}>Varen har allerede en indstilling på lageret.</p>}
      <p className="muted small">Minimum og genbestilling er vejledende: kernen planlægger ikke på dem.</p>
      <Problem error={error} />
    </form>
  );
}
