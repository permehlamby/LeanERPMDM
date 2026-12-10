type VersionHolder = { row_version?: number | string; row?: { row_version?: number | string }; result?: { row_version?: number | string } };

/** The row version of a master row as the core returns it (directly, or inside a wrapper on a single read). */
export const versionOf = (x: unknown): number | undefined => {
  const o = x as VersionHolder | null;
  const v = o?.row_version ?? o?.row?.row_version ?? o?.result?.row_version;
  return v === undefined ? undefined : Number(v);
};

/** The row of a single read, whichever wrapper the core put it in. */
export const rowOf = <T,>(fresh: unknown): T => {
  const o = fresh as Record<string, unknown>;
  return (o.row ?? o.result ?? o) as T;
};

/** The version the core must be checked against: refuse to send a change when it could not be read. */
export const requireVersion = (v: number | undefined, what: string): number => {
  if (v === undefined || Number.isNaN(v)) throw new Error(`${what}: rækkeversionen kunne ikke læses fra kernen`);
  return v;
};

/** The partner of a business-partners:get answer: { result: { partner, pii_omitted } } (the row and its version sit inside `partner`). */
export const partnerOf = <T,>(fresh: unknown): { row: T; version: number | undefined } => {
  const o = fresh as { result?: { partner?: unknown }; partner?: unknown };
  const row = (o.result?.partner ?? o.partner ?? rowOf<unknown>(fresh)) as T & { row_version?: number | string };
  return { row, version: versionOf(row) };
};
