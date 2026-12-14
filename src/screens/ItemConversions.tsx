import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, str, useSubmitKey } from "../app/master-actions";
import { checkFactor, trimDecimal } from "../core/decimal";

interface Item { id: string; no: string; name: string; baseUnit: string }
interface Unit { code: string; name: string }
interface Conversion { id: string; itemId: string; unit: string; factor: string; active: boolean }

const asItem = (r: Row): Item => ({ id: str(r.item_id), no: str(r.item_no), name: str(r.name), baseUnit: str(r.base_unit) });
const asUnit = (r: Row): Unit => ({ code: str(r.unit_code ?? r.code), name: str(r.name) });
const asConversion = (r: Row): Conversion => ({ id: str(r.item_unit_conversion_id), itemId: str(r.item_id), unit: str(r.unit_code), factor: trimDecimal(r.factor_to_base), active: r.active !== false });

type Editing = { kind: "new" } | { kind: "factor"; row: Conversion } | null;
const bad = { color: "var(--danger)" };

/**
 * Item-specific unit conversions: one unit of an item (a pallet, a carton) in the item's base unit. They override the general conversions. Read for everyone with read.config;
 * create, change the factor and (de)activate with write.config. The pair item and unit is the identity of a row, so only the factor can change.
 */
export function ItemConversions() {
  const { reads, itemConversionWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [itemFilter, setItemFilter] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("item-unit-conversions", inactive), [reads, inactive]);
  const itemList = useAsync(() => reads.allMaster("items", false), [reads]);
  const unitList = useAsync(() => reads.units(), [reads]);
  const items = useMemo(() => ((itemList.data ?? []) as Row[]).map(asItem).filter((i) => i.id), [itemList.data]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const units = useMemo(() => ((unitList.data ?? []) as Row[]).map(asUnit).filter((u) => u.code), [unitList.data]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asConversion), [list.data]);
  const shown = rows.filter((r) => !itemFilter || r.itemId === itemFilter);

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (c: Conversion) => {
    setBusyId(c.id);
    setActionError(undefined);
    setSaved("");
    try {
      const { version } = await freshRow(reads, "item-unit-conversions", c.id);
      const key = crypto.randomUUID();
      if (c.active) await writes.deactivate(c.id, version, "OBSOLETE", key);
      else await writes.reactivate(c.id, version, "REACTIVATED", key);
      done(`Omregningen for ${c.unit} er ${c.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Vare-enhedsomregninger</h2>
      <p className="muted">
        En enhed på en bestemt vare (fx en palle eller en karton) omregnet til varens basisenhed. Den går forud for de generelle omregninger.
        {canWrite ? " Du kan oprette og vedligeholde dem her." : " De kan ikke ændres her (du har ikke tilladelsen write.config)."}
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Vare
          <select value={itemFilter} onChange={(e) => setItemFilter(e.target.value)}>
            <option value="">Alle</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.no} {i.name}</option>)}
          </select>
        </label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny omregning</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {editing && (
        <ConversionForm
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          items={items}
          units={units}
          existing={rows}
          presetItem={itemFilter}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error ?? itemList.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen vare-enhedsomregninger.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Vare</th><th>Enhed</th><th className="num">Faktor</th><th>Svarer til</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((c) => {
              const item = itemById.get(c.itemId);
              return (
                <tr key={c.id}>
                  <td>{item ? `${item.no} ${item.name}` : c.itemId.slice(0, 8)}</td>
                  <td>{c.unit}</td>
                  <td className="num">{c.factor}</td>
                  <td>1 {c.unit} = {c.factor} {item?.baseUnit ?? ""}</td>
                  <td>{c.active ? "aktiv" : "inaktiv"}</td>
                  {canWrite && (
                    <td className="num">
                      <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "factor", row: c }); }}>Ret faktor</button>{" "}
                      <button className="link" disabled={busyId === c.id} onClick={() => void toggle(c)}>{c.active ? "Deaktivér" : "Aktivér"}</button>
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

function ConversionForm({ editing, items, units, existing, presetItem, onCancel, onSaved }: {
  editing: NonNullable<Editing>; items: Item[]; units: Unit[]; existing: Conversion[]; presetItem: string; onCancel: () => void; onSaved: (msg: string) => void;
}) {
  const { reads, itemConversionWrites: writes } = useServices();
  const row = editing.kind === "factor" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [itemId, setItemId] = useState(row?.itemId ?? presetItem);
  const [unit, setUnit] = useState(row?.unit ?? "");
  const [factor, setFactor] = useState(row?.factor ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const item = items.find((i) => i.id === itemId);
  const chFactor = checkFactor(factor);
  const taken = existing.some((c) => c.itemId === itemId && c.unit === unit && c.id !== row?.id);
  const isBase = !!item && unit !== "" && unit === item.baseUnit;
  const valid = (row !== null || (item !== undefined && unit !== "")) && chFactor.ok && !taken && !isBase;
  const unitChoices = units.filter((u) => u.code !== item?.baseUnit && !existing.some((c) => c.itemId === itemId && c.unit === u.code));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !chFactor.ok) return;
    setBusy(true);
    setError(undefined);
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "item-unit-conversions", row.id);
        if (trimDecimal(fresh.factor_to_base) === chFactor.text) { setError(new Error("Intet er ændret.")); return; }
        await writes.updateFactor(row.id, version, chFactor.text, keyFor([row.id, version, chFactor.text]));
        onSaved(`Faktoren for ${row.unit} er rettet.`);
      } else {
        await writes.create(itemId, unit, chFactor.text, keyFor([itemId, unit, chFactor.text]));
        onSaved(`Omregningen for ${unit} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{row ? `Ret faktor for ${row.unit}` : "Ny vare-enhedsomregning"}</h3>
      <div className="bar">
        <label>Vare
          {row ? (
            <input value={item ? `${item.no} ${item.name}` : row.itemId} disabled />
          ) : (
            <select value={itemId} onChange={(e) => { setItemId(e.target.value); setUnit(""); }}>
              <option value="">Vælg vare</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.no} {i.name}</option>)}
            </select>
          )}
        </label>
        <label>Enhed
          {row ? (
            <input value={row.unit} disabled style={{ width: "6rem" }} />
          ) : (
            <select value={unit} onChange={(e) => setUnit(e.target.value)} disabled={!item}>
              <option value="">Vælg enhed</option>
              {unitChoices.map((u) => <option key={u.code} value={u.code}>{u.code} {u.name}</option>)}
            </select>
          )}
        </label>
        <label>Faktor{item ? ` (1 ${unit || "enhed"} = ? ${item.baseUnit})` : ""}<input value={factor} onChange={(e) => setFactor(e.target.value)} style={{ width: "9rem" }} /></label>
        <button className="primary" disabled={!valid || busy}>{row ? "Gem" : "Opret"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {factor !== "" && !chFactor.ok && <p className="small" style={bad}>{chFactor.reason}</p>}
      {taken && <p className="small" style={bad}>Varen har allerede en omregning for den enhed.</p>}
      {isBase && <p className="small" style={bad}>Basisenheden omregnes altid med faktor 1.</p>}
      {item && chFactor.ok && unit && <p className="muted small">1 {unit} = {chFactor.text} {item.baseUnit}</p>}
      <Problem error={error} />
    </form>
  );
}
