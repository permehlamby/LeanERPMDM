import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import { cell, columnsOf, idKeyOf, isScalar, matches, rowOf, type Row } from "../app/master-view";
import type { MasterResource } from "../core/reads";

/** Generic read screen for one master resource: filter, columns derived from the rows, and a detail panel from :get. */
export function MasterList({ resource, title }: { resource: MasterResource; title: string }) {
  const { reads } = useServices();
  const [inactive, setInactive] = useState(false);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const list = useAsync(() => reads.allMaster(resource, inactive), [reads, resource, inactive]);
  const rows = useMemo(() => (list.data ?? []) as Row[], [list.data]);
  const shown = useMemo(() => rows.filter((r) => matches(r, q)), [rows, q]);
  const cols = useMemo(() => columnsOf(rows), [rows]);
  const key = useMemo(() => idKeyOf(rows), [rows]);
  const detail = useAsync(() => reads.master(resource, selected!), [reads, resource, selected], selected !== null);

  return (
    <section>
      <h2>{title}</h2>
      <div className="bar">
        <label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode eller navn" /></label>
        <label className="small"><span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Vis inaktive</span></label>
        <button className="secondary" onClick={list.reload}>Opdatér</button>
        <span className="muted small">{shown.length} af {rows.length}</span>
      </div>
      <Loading on={list.loading} />
      <Problem error={list.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen rækker.</Empty>}
      {rows.length > 0 && (
        <div className="split" style={{ gridTemplateColumns: selected ? "minmax(0, 1fr) 360px" : "1fr" }}>
          <table>
            <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {shown.map((r, i) => {
                const id = key ? String(r[key]) : String(i);
                return (
                  <tr key={id} className={key ? "click" : undefined} onClick={() => key && setSelected(id === selected ? null : id)}>
                    {cols.map((c) => <td key={c}>{cell(r[c])}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {selected && (
            <aside>
              <h3>Detaljer</h3>
              <Loading on={detail.loading} />
              <Problem error={detail.error} />
              {detail.data !== undefined && <Fields row={rowOf(detail.data)} />}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}

export function Fields({ row }: { row: Row }) {
  return (
    <table>
      <tbody>
        {Object.entries(row).map(([k, v]) => (
          <tr key={k}>
            <td className="muted small">{k}</td>
            <td>{isScalar(v) ? cell(v) : <code className="small">{JSON.stringify(v)}</code>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
