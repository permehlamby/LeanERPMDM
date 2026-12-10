import { useEffect, useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useAsync } from "../app/hooks";
import { usePages } from "../app/pages";
import { Empty, Loading, Problem } from "../app/ui";
import { cell, type Row } from "../app/master-view";
import { Fields } from "./MasterList";
import { PartnerForm, type PartnerEditing } from "./PartnerForm";
import { partnerOf, requireVersion } from "../app/version";

type Kind = "ALL" | "CUSTOMER" | "SUPPLIER";

/** Partners: codes and flags for everyone with read.config; names and addresses only when the token also carries read.pii. */
export function Partners() {
  const { reads, partnerWrites, permissions } = useServices();
  const canWrite = permissions.includes("write.master");
  const pii = permissions.includes("read.pii");
  const [prefix, setPrefix] = useState("");
  const [debounced, setDebounced] = useState("");
  const [kind, setKind] = useState<Kind>("ALL");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<PartnerEditing | null>(null);
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(prefix.trim()), 300);
    return () => clearTimeout(t);
  }, [prefix]);

  const pages = usePages<Row>(
    (cursor) =>
      reads.partners({
        code_prefix: debounced || null,
        is_customer: kind === "CUSTOMER" ? true : null,
        is_supplier: kind === "SUPPLIER" ? true : null,
        status: status || null,
        include_pii: pii,
        include_extensions: false,
        limit: 100,
        cursor,
      }) as unknown as Promise<{ items: Row[]; page: { next_cursor?: string | null } }>,
    [reads, debounced, kind, status, pii],
  );
  const detail = useAsync(() => reads.partner(selected!, pii), [reads, selected, pii], selected !== null);
  const rows = useMemo(() => pages.items, [pages.items]);
  const done = (msg: string) => { setSaved(msg); setEditing(null); pages.reload(); };
  const toggle = async (id: string, code: string, active: boolean) => {
    setBusyId(id);
    setActionError(undefined);
    setSaved("");
    try {
      const version = requireVersion(partnerOf(await reads.partner(id, false)).version, "Partneren");
      const key = crypto.randomUUID();
      if (active) await partnerWrites.deactivate(id, version, "OBSOLETE", key);
      else await partnerWrites.reactivate(id, version, "REACTIVATED", key);
      done(`Partneren ${code} er ${active ? "deaktiveret" : "aktiveret"}.`);
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h2>Partnere</h2>
      {!pii && <div className="notice">Navne og adresser vises ikke: din bruger har ikke read.pii. Kun kode, type og status læses.</div>}
      <div className="bar">
        <label>Kode starter med<input value={prefix} onChange={(e) => setPrefix(e.target.value)} /></label>
        <label>Type
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="ALL">Alle</option><option value="CUSTOMER">Kunder</option><option value="SUPPLIER">Leverandører</option>
          </select>
        </label>
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Alle</option><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option>
          </select>
        </label>
        <button className="secondary" onClick={pages.reload}>Opdatér</button>
        {canWrite && editing === null && <button className="primary" onClick={() => { setSaved(""); setEditing({ kind: "new" }); }}>Ny partner</button>}
      </div>
      {saved && <div className="notice" role="status">{saved}</div>}
      <Problem error={actionError} />
      {editing && <PartnerForm key={editing.kind === "new" ? "new" : editing.id} editing={editing} onCancel={() => setEditing(null)} onSaved={done} />}
      <Loading on={pages.loading} />
      <Problem error={pages.error} />
      {!pages.loading && !pages.error && rows.length === 0 && <Empty>Ingen partnere.</Empty>}
      {rows.length > 0 && (
        <div className="split" style={{ gridTemplateColumns: selected ? "minmax(0, 1fr) 380px" : "1fr" }}>
          <div>
            <table>
              <thead>
                <tr><th>Kode</th>{pii && <th>Navn</th>}{pii && <th>Land</th>}<th>Type</th><th>Kunde</th><th>Leverandør</th><th>Status</th><th>Begrænsning</th>{canWrite && <th />}</tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const id = String(p.partner_id);
                  const info = (p.pii ?? null) as Row | null;
                  return (
                    <tr key={id} className="click" onClick={() => setSelected(id === selected ? null : id)}>
                      <td>{cell(p.partner_code)}</td>
                      {pii && <td>{cell(info?.legal_name)}</td>}
                      {pii && <td>{cell(info?.country_code)}</td>}
                      <td>{cell(p.partner_kind)}</td>
                      <td>{cell(p.is_customer)}</td>
                      <td>{cell(p.is_supplier)}</td>
                      <td>{cell(p.status)}</td>
                      <td>{cell(p.restriction_status)}</td>
                      {canWrite && (
                        <td className="num" onClick={(e) => e.stopPropagation()}>
                          <button className="link" onClick={() => { setSaved(""); setEditing({ kind: "edit", id, code: String(p.partner_code) }); }}>Ret</button>{" "}
                          <button className="link" disabled={busyId === id} onClick={() => void toggle(id, String(p.partner_code), p.status === "ACTIVE")}>{p.status === "ACTIVE" ? "Deaktivér" : "Aktivér"}</button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {pages.hasMore && <p><button className="secondary" onClick={pages.more} disabled={pages.moreBusy}>Hent flere</button></p>}
          </div>
          {selected && (
            <aside>
              <h3>Detaljer</h3>
              <Loading on={detail.loading} />
              <Problem error={detail.error} />
              {detail.data !== undefined && <PartnerFields data={partnerOf<Row>(detail.data).row} />}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}

function PartnerFields({ data }: { data: Row }) {
  const { pii, ...rest } = data as Row & { pii?: Row | null };
  return (
    <>
      <Fields row={rest} />
      {pii && (<><h3 style={{ marginTop: "1rem" }}>Personoplysninger</h3><Fields row={pii} /></>)}
    </>
  );
}
