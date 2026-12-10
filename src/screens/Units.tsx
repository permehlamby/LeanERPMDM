import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import { cell, columnsOf, matches, type Row } from "../app/master-view";

/** Units of measure (reference data of the platform): read only. */
export function Units() {
  const { reads } = useServices();
  const [q, setQ] = useState("");
  const list = useAsync(() => reads.units(), [reads]);
  const rows = useMemo(() => (list.data ?? []) as Row[], [list.data]);
  const cols = useMemo(() => columnsOf(rows), [rows]);
  const shown = rows.filter((r) => matches(r, q));
  return (
    <section>
      <h2>Enheder</h2>
      <div className="bar"><label>Søg<input value={q} onChange={(e) => setQ(e.target.value)} /></label><span className="muted small">{shown.length} af {rows.length}</span></div>
      <Loading on={list.loading} />
      <Problem error={list.error} />
      {!list.loading && !list.error && rows.length === 0 && <Empty>Ingen enheder.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{shown.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{cell(r[c])}</td>)}</tr>)}</tbody>
        </table>
      )}
    </section>
  );
}
