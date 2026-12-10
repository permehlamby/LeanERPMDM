// Master rows (items, warehouses, payment terms ...) are untyped JSON in the contract. Rather than guess field names,
// the screens derive their columns from the rows the core returns.
export type Row = Record<string, unknown>;

const HIDDEN = /(^|_)(id|uuid|row_version|created_at|updated_at|created_by|updated_by|tenant_id)$/;
const FIRST = [/_code$/, /_no$/, /^code$/, /^name$/, /^description$/, /^status$/, /^active$/];

export const isScalar = (v: unknown): v is string | number | boolean | null => v === null || ["string", "number", "boolean"].includes(typeof v);

/** Up to `max` scalar columns: code-like and name-like first, technical ids and audit fields last (or left out). */
export function columnsOf(rows: Row[], max = 8): string[] {
  const keys = new Set<string>();
  const nested = new Set<string>(); // a key that holds an object or list in any row is not a column
  for (const r of rows.slice(0, 50)) for (const [k, v] of Object.entries(r)) (isScalar(v) ? keys : nested).add(k);
  const all = [...keys].filter((k) => !nested.has(k));
  const rank = (k: string) => {
    const i = FIRST.findIndex((re) => re.test(k));
    return i >= 0 ? i : HIDDEN.test(k) ? 100 : 50;
  };
  return all
    .filter((k) => rank(k) < 100)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, max);
}

export const cell = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "ja" : "nej") : String(v));

/** Free-text filter over every scalar field of a row. */
export const matches = (row: Row, q: string): boolean => {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return Object.values(row).some((v) => isScalar(v) && cell(v).toLowerCase().includes(needle));
};

/** The row's own id: the first key ending in _id whose values are strings and unique across the rows. */
export function idKeyOf(rows: Row[]): string | undefined {
  const first = rows[0];
  if (!first) return undefined;
  return Object.keys(first).find((k) => k.endsWith("_id") && rows.every((r) => typeof r[k] === "string") && new Set(rows.map((r) => r[k])).size === rows.length);
}

/** The row of a single read, whichever wrapper the core put it in. */
export const rowOf = (fresh: unknown): Row => {
  const o = fresh as Record<string, unknown>;
  return (o.row ?? o.result ?? o) as Row;
};
