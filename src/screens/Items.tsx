import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import type { Row } from "../app/master-view";
import { freshRow, isReferencedError, str, toggleActive, useSubmitKey } from "../app/master-actions";
import { changedFields, type MasterFieldsInput } from "../core/writes";
import {
  checkAmount, checkBaseUnit, checkCommodityCode, checkDescription, checkIdentifier, checkItemName, checkItemNo, checkScale, checkScheme, identifierProblem,
  ITEM_STATUSES, ITEM_TYPES, ITEM_TYPE_LABEL, TRACKING_LABEL, TRACKING_MODES, trackingProblem,
} from "../core/item-rules";

interface Item {
  id: string; no: string; name: string; description: string; type: string; unit: string; scale: string; groupId: string; taxClassId: string; tracking: string; expiry: boolean;
  weight: string; volume: string; length: string; width: string; height: string; identifier: string; scheme: string; commodity: string; status: string; active: boolean;
}
interface Option { id: string; label: string }

const asItem = (r: Row): Item => ({
  id: str(r.item_id), no: str(r.item_no), name: str(r.name), description: str(r.description), type: str(r.item_type), unit: str(r.base_unit), scale: str(r.quantity_scale),
  groupId: str(r.item_group_id), taxClassId: str(r.tax_class_id), tracking: str(r.tracking_mode) || "NONE", expiry: r.expiry_tracked === true, weight: str(r.weight_kg), volume: str(r.volume_m3),
  length: str(r.length_cm), width: str(r.width_cm), height: str(r.height_cm),
  identifier: str(r.standard_identifier), scheme: str(r.standard_identifier_scheme), commodity: str(r.commodity_code), status: str(r.status) || "ACTIVE", active: r.active !== false,
});

type Editing = { kind: "new" } | { kind: "edit"; row: Item } | null;

/** Items: read for everyone with read.config; create, change and (de)activate with write.config. Fields that cannot change once the item is used are refused by the core. */
export function Items() {
  const { reads, itemWrites: writes, permissions } = useServices();
  const canWrite = permissions.includes("write.config");
  const [inactive, setInactive] = useState(false);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  const list = useAsync(() => reads.allMaster("items", inactive), [reads, inactive]);
  const groupList = useAsync(() => reads.allMaster("item-groups", false), [reads]);
  const unitList = useAsync(() => reads.units(), [reads], canWrite);
  const taxList = useAsync(() => reads.taxClasses(), [reads], canWrite);

  const groups = useMemo<Option[]>(() => ((groupList.data ?? []) as Row[]).map((r) => ({ id: str(r.item_group_id), label: `${str(r.code)} ${str(r.name)}` })).filter((g) => g.id), [groupList.data]);
  const groupLabel = useMemo(() => new Map(groups.map((g) => [g.id, g.label])), [groups]);
  const units = useMemo(() => ((unitList.data ?? []) as Row[]).map((r) => ({ code: str(r.unit_code ?? r.code), name: str(r.name ?? r.description) })).filter((u) => u.code), [unitList.data]);
  const taxClasses = useMemo<Option[]>(() => ((taxList.data ?? []) as Row[]).map((r) => ({ id: str(r.tax_class_id), label: `${str(r.code)} ${str(r.name ?? r.description)}`.trim() })).filter((t) => t.id), [taxList.data]);
  const rows = useMemo(() => ((list.data ?? []) as Row[]).map(asItem), [list.data]);
  const shown = rows.filter(
    (r) => (!type || r.type === type) && (!groupFilter || r.groupId === groupFilter) && (!q.trim() || `${r.no} ${r.name} ${r.unit}`.toLowerCase().includes(q.trim().toLowerCase())),
  );

  const done = (msg: string) => { setSaved(msg); setEditing(null); list.reload(); };
  const toggle = async (it: Item) => {
    setBusyId(it.id);
    setActionError(undefined);
    setSaved("");
    try {
      await toggleActive(reads, writes, "items", it.id, it.active);
      done(`Varen ${it.no} er ${it.active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Varer</h2>
      <p className="muted">
        {canWrite ? "Du kan oprette og vedligeholde varer her." : "Varer kan ikke ændres her (du har ikke tilladelsen write.config)."} Type, basisenhed, decimaler og sporing kan ikke ændres, når varen er brugt i en bogført transaktion.
      </p>
      {saved && <div className="notice" role="status">{saved}</div>}
      <div className="bar">
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Varenummer, navn eller enhed" /></label>
        <label>Type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Alle</option>
            {ITEM_TYPES.map((t) => <option key={t} value={t}>{ITEM_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label>Varegruppe
          <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
            <option value="">Alle</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny vare</button>}
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Problem error={actionError} />
      {actionError !== undefined && isReferencedError(actionError) && <p className="small muted">En vare kan først deaktiveres, når dens aktive selskabsopsætninger er deaktiveret.</p>}
      {editing && (
        <ItemForm
          key={editing.kind === "new" ? "new" : editing.row.id}
          editing={editing}
          groups={groups}
          units={units}
          taxClasses={taxClasses}
          existing={rows}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
      <Loading on={list.loading} />
      <Problem error={list.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen varer.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Varenr.</th><th>Navn</th><th>Type</th><th>Enhed</th><th>Varegruppe</th><th>Sporing</th><th>Status</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {shown.map((it) => (
              <tr key={it.id}>
                <td>{it.no}</td>
                <td>{it.name}</td>
                <td>{ITEM_TYPE_LABEL[it.type] ?? it.type}</td>
                <td>{it.unit}</td>
                <td>{groupLabel.get(it.groupId) ?? it.groupId.slice(0, 8)}</td>
                <td>{TRACKING_LABEL[it.tracking] ?? it.tracking}{it.expiry ? " (udløb)" : ""}</td>
                <td>{it.active ? (it.status === "BLOCKED" ? "spærret" : "aktiv") : "inaktiv"}</td>
                {canWrite && (
                  <td className="num">
                    <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", row: it }); }}>Ret</button>{" "}
                    <button className="link" disabled={busyId === it.id} onClick={() => void toggle(it)}>{it.active ? "Deaktivér" : "Aktivér"}</button>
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

const bad = { color: "var(--danger)" };

function ItemForm({ editing, groups, units, taxClasses, existing, onCancel, onSaved }: {
  editing: NonNullable<Editing>; groups: Option[]; units: Array<{ code: string; name: string }>; taxClasses: Option[]; existing: Item[]; onCancel: () => void; onSaved: (msg: string) => void;
}) {
  const { reads, itemWrites: writes } = useServices();
  const isNew = editing.kind === "new";
  const row = editing.kind === "edit" ? editing.row : null;
  const keyFor = useSubmitKey();
  const [f, setF] = useState({
    no: row?.no ?? "", name: row?.name ?? "", description: row?.description ?? "", type: row?.type ?? "GOODS", unit: row?.unit ?? "", scale: row?.scale ?? "0",
    groupId: row?.groupId ?? "", taxClassId: row?.taxClassId ?? "", tracking: row?.tracking ?? "NONE", expiry: row?.expiry ?? false, weight: row?.weight ?? "", volume: row?.volume ?? "", length: row?.length ?? "", width: row?.width ?? "", height: row?.height ?? "",
    identifier: row?.identifier ?? "", scheme: row?.scheme ?? "", commodity: row?.commodity ?? "", status: row?.status ?? "ACTIVE",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const set = (patch: Partial<typeof f>) => setF((x) => {
    const next = { ...x, ...patch };
    if (next.type !== "GOODS") { next.tracking = "NONE"; next.expiry = false; }
    if (next.tracking !== "LOT") next.expiry = false;
    return next;
  });

  const chNo = checkItemNo(f.no), chName = checkItemName(f.name), chDesc = checkDescription(f.description), chUnit = checkBaseUnit(f.unit, units.map((u) => u.code));
  const chScale = checkScale(f.scale), chWeight = checkAmount("Vægt", f.weight), chVolume = checkAmount("Rumfang", f.volume);
  const chLength = checkAmount("Længde", f.length), chWidth = checkAmount("Bredde", f.width), chHeight = checkAmount("Højde", f.height);
  const chId = checkIdentifier(f.identifier), chScheme = checkScheme(f.scheme), chCommodity = checkCommodityCode(f.commodity);
  const track = trackingProblem(f.type, f.tracking, f.expiry), idProblem = identifierProblem(f.identifier, f.scheme);
  const duplicate = chNo.ok && existing.some((i) => i.no === chNo.value && i.id !== row?.id);
  const valid = chNo.ok && chName.ok && chDesc.ok && chUnit.ok && chScale.ok && f.groupId !== "" && chWeight.ok && chVolume.ok && chLength.ok && chWidth.ok && chHeight.ok && chId.ok && chScheme.ok && chCommodity.ok && !track && !idProblem && !duplicate;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !chNo.ok || !chName.ok || !chDesc.ok || !chUnit.ok || !chScale.ok || !chWeight.ok || !chVolume.ok || !chLength.ok || !chWidth.ok || !chHeight.ok || !chId.ok || !chScheme.ok || !chCommodity.ok) return;
    setBusy(true);
    setError(undefined);
    const next: MasterFieldsInput = {
      item_no: chNo.value, name: chName.value, description: chDesc.value, item_type: f.type, base_unit: chUnit.value, quantity_scale: chScale.value, item_group_id: f.groupId,
      tax_class_id: f.taxClassId || null, tracking_mode: f.tracking, expiry_tracked: f.expiry, weight_kg: chWeight.value, volume_m3: chVolume.value, length_cm: chLength.value, width_cm: chWidth.value, height_cm: chHeight.value,
      standard_identifier: chId.value, standard_identifier_scheme: chScheme.value, commodity_code: chCommodity.value, status: f.status,
    };
    try {
      if (row) {
        const { row: fresh, version } = await freshRow(reads, "items", row.id);
        const changes = changedFields(fresh, next);
        if (Object.keys(changes).length === 0) { setError(new Error("Intet er ændret.")); return; }
        await writes.update(row.id, version, changes, keyFor([row.id, version, changes]));
        onSaved(`Varen ${row.no} er rettet.`);
      } else {
        const fields: MasterFieldsInput = {};
        for (const [k, v] of Object.entries(next)) if (v !== null) fields[k] = v;
        await writes.create(fields, keyFor(fields));
        onSaved(`Varen ${chNo.value} er oprettet.`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const showErr = (shown: boolean, reason: string | undefined) => shown && reason ? <p className="small" style={bad}>{reason}</p> : null;

  return (
    <form onSubmit={submit} className="notice" style={{ background: "#fff", border: "1px solid var(--blue-green-60)" }}>
      <h3>{isNew ? "Ny vare" : `Ret vare ${row!.no}`}</h3>
      <div className="bar">
        <label>Varenummer<input value={f.no} onChange={(e) => set({ no: e.target.value })} maxLength={60} /></label>
        <label style={{ flex: 1 }}>Navn<input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={220} /></label>
        <label>Varegruppe
          <select value={f.groupId} onChange={(e) => set({ groupId: e.target.value })}>
            <option value="">Vælg varegruppe</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
      </div>
      <div className="bar">
        <label style={{ flex: 1 }}>Beskrivelse<textarea value={f.description} onChange={(e) => set({ description: e.target.value })} rows={2} /></label>
      </div>
      <div className="bar">
        <label>Type
          <select value={f.type} onChange={(e) => set({ type: e.target.value })}>
            {ITEM_TYPES.map((t) => <option key={t} value={t}>{ITEM_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label>Basisenhed
          <select value={f.unit} onChange={(e) => set({ unit: e.target.value })}>
            <option value="">Vælg enhed</option>
            {units.map((u) => <option key={u.code} value={u.code}>{u.code} {u.name}</option>)}
            {f.unit !== "" && !units.some((u) => u.code === f.unit) && <option value={f.unit}>{f.unit}</option>}
          </select>
        </label>
        <label>Decimaler<input value={f.scale} onChange={(e) => set({ scale: e.target.value })} maxLength={1} style={{ width: "4rem" }} /></label>
        <label>Momsklasse
          <select value={f.taxClassId} onChange={(e) => set({ taxClassId: e.target.value })}>
            <option value="">Ingen</option>
            {taxClasses.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label>Status
          <select value={f.status} onChange={(e) => set({ status: e.target.value })}>
            {ITEM_STATUSES.map((s) => <option key={s} value={s}>{s === "BLOCKED" ? "Spærret" : "Aktiv"}</option>)}
          </select>
        </label>
      </div>
      <div className="bar">
        <label>Sporing
          <select value={f.tracking} onChange={(e) => set({ tracking: e.target.value })} disabled={f.type !== "GOODS"}>
            {TRACKING_MODES.map((t) => <option key={t} value={t}>{TRACKING_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="small"><span><input type="checkbox" checked={f.expiry} disabled={f.tracking !== "LOT"} onChange={(e) => set({ expiry: e.target.checked })} /> Udløbsdato</span></label>
        <label>Vægt (kg)<input value={f.weight} onChange={(e) => set({ weight: e.target.value })} style={{ width: "7rem" }} /></label>
        <label>Rumfang (m³)<input value={f.volume} onChange={(e) => set({ volume: e.target.value })} style={{ width: "7rem" }} /></label>
        <label>Længde (cm)<input value={f.length} onChange={(e) => set({ length: e.target.value })} style={{ width: "6rem" }} /></label>
        <label>Bredde (cm)<input value={f.width} onChange={(e) => set({ width: e.target.value })} style={{ width: "6rem" }} /></label>
        <label>Højde (cm)<input value={f.height} onChange={(e) => set({ height: e.target.value })} style={{ width: "6rem" }} /></label>
        <label>Varekode (told)<input value={f.commodity} onChange={(e) => set({ commodity: e.target.value })} maxLength={25} style={{ width: "9rem" }} /></label>
      </div>
      <div className="bar">
        <label>Identifikator (fx GTIN)<input value={f.identifier} onChange={(e) => set({ identifier: e.target.value })} maxLength={55} /></label>
        <label>Skema<input value={f.scheme} onChange={(e) => set({ scheme: e.target.value })} maxLength={55} style={{ width: "8rem" }} /></label>
        <button className="primary" disabled={!valid || busy}>{isNew ? "Opret" : "Gem"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annullér</button>
      </div>
      {showErr(f.no !== "" && !chNo.ok, !chNo.ok ? chNo.reason : undefined)}
      {showErr(f.name !== "" && !chName.ok, !chName.ok ? chName.reason : undefined)}
      {showErr(!chDesc.ok, !chDesc.ok ? chDesc.reason : undefined)}
      {showErr(f.unit !== "" && !chUnit.ok, !chUnit.ok ? chUnit.reason : undefined)}
      {showErr(!chScale.ok, !chScale.ok ? chScale.reason : undefined)}
      {showErr(!chWeight.ok, !chWeight.ok ? chWeight.reason : undefined)}
      {showErr(!chVolume.ok, !chVolume.ok ? chVolume.reason : undefined)}
      {showErr(!chLength.ok, !chLength.ok ? chLength.reason : undefined)}
      {showErr(!chWidth.ok, !chWidth.ok ? chWidth.reason : undefined)}
      {showErr(!chHeight.ok, !chHeight.ok ? chHeight.reason : undefined)}
      {showErr(!chCommodity.ok, !chCommodity.ok ? chCommodity.reason : undefined)}
      {showErr(true, track ?? idProblem ?? undefined)}
      {showErr(duplicate, "Der findes allerede en vare med det varenummer.")}
      <Problem error={error} />
    </form>
  );
}
