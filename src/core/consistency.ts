// Consistency of unit conversions. A row says: 1 `from` = `factor` `to`. If 1 T = 1000 KG and 1 KG = 1000 G, then 1 T = 1,000,000 G, and a row that says 1 T = 10 G contradicts them.
// The core only checks the dimension and duplicate pairs, and it does not chain conversions, so it never notices. This check works on exact fractions (BigInt), never on floats.
//
// Method: give every unit a size in a reference unit of its connected group (a spanning tree walk). A row is consistent when size(from) = factor * size(to).

export interface Frac {
  n: bigint;
  d: bigint;
}
const abs = (a: bigint) => (a < 0n ? -a : a);
const gcd = (a: bigint, b: bigint): bigint => {
  a = abs(a);
  b = abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};
export const frac = (n: bigint, d: bigint): Frac => {
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
};
const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
const div = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n);
export const eq = (a: Frac, b: Frac) => a.n === b.n && a.d === b.d;

/** A decimal as typed or returned by the core ("0.0100000000", "1000") as an exact fraction. Null if it is not a plain positive decimal. */
export function parseDecimal(text: string): Frac | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!m) return null;
  const f = frac(BigInt(m[1] + (m[2] ?? "")), 10n ** BigInt((m[2] ?? "").length));
  return f.n > 0n ? f : null;
}

/** An exact decimal when the fraction has one ("0.001", "1000000"), otherwise "n/d". */
export function formatFrac(f: Frac): string {
  let d = f.d;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) { d /= 2n; twos++; }
  while (d % 5n === 0n) { d /= 5n; fives++; }
  if (d !== 1n) return `${f.n}/${f.d}`;
  const k = Math.max(twos, fives);
  const digits = ((f.n * 10n ** BigInt(k)) / f.d).toString().padStart(k + 1, "0");
  const text = k === 0 ? digits : `${digits.slice(0, -k)}.${digits.slice(-k)}`;
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

export interface Edge {
  id: string;
  from: string;
  to: string;
  factor: string;
}
export interface Conflict {
  edge: Edge;
  /** What the other conversions say 1 `from` is worth in `to`. */
  implied: Frac;
  /** The units that connect `from` and `to` through the other conversions. */
  path: string[];
  /** The rows that contradict each other: this row and the rows along the path. Which of them is wrong is for a person to decide. */
  cycle: Edge[];
}

interface Solved {
  size: Map<string, Frac>;
  parent: Map<string, string | null>;
  /** The row that links a unit to its parent in the walk. */
  via: Map<string, Edge>;
}

/** Sizes of all units relative to one reference unit per connected group. Rows with an unreadable factor and rows from a unit to itself are ignored. */
function solve(edges: Edge[]): Solved {
  const adj = new Map<string, { unit: string; ratio: Frac; edge: Edge }[]>(); // size(unit) = size(this) * ratio
  for (const e of edges) {
    const f = parseDecimal(e.factor);
    if (!f || e.from === e.to) continue;
    // 1 from = f to  =>  size(from) = f * size(to)
    (adj.get(e.from) ?? adj.set(e.from, []).get(e.from)!).push({ unit: e.to, ratio: div(frac(1n, 1n), f), edge: e });
    (adj.get(e.to) ?? adj.set(e.to, []).get(e.to)!).push({ unit: e.from, ratio: f, edge: e });
  }
  const size = new Map<string, Frac>();
  const parent = new Map<string, string | null>();
  const via = new Map<string, Edge>();
  for (const root of [...adj.keys()].sort()) {
    if (size.has(root)) continue;
    size.set(root, frac(1n, 1n));
    parent.set(root, null);
    const queue = [root];
    while (queue.length) {
      const u = queue.shift()!;
      for (const { unit, ratio, edge } of adj.get(u) ?? []) {
        if (size.has(unit)) continue;
        via.set(unit, edge);
        size.set(unit, mul(size.get(u)!, ratio));
        parent.set(unit, u);
        queue.push(unit);
      }
    }
  }
  return { size, parent, via };
}

function pathBetween(parent: Map<string, string | null>, a: string, b: string): string[] {
  const chain = (u: string) => {
    const out: string[] = [];
    for (let x: string | null | undefined = u; x; x = parent.get(x)) out.push(x);
    return out;
  };
  const ca = chain(a);
  const cb = chain(b);
  const inB = new Set(cb);
  const lca = ca.find((u) => inB.has(u));
  if (!lca) return [a, b];
  return [...ca.slice(0, ca.indexOf(lca) + 1), ...cb.slice(0, cb.indexOf(lca)).reverse()];
}

/** Every row that contradicts the others. Pass the ACTIVE rows only. Which row of a contradicting set is the wrong one is for a person to decide: the report lists those that disagree with the rest. */
export function findConflicts(edges: Edge[]): Conflict[] {
  const { size, parent, via } = solve(edges);
  const out: Conflict[] = [];
  const seen = new Set<string>();
  for (const e of edges) {
    const f = parseDecimal(e.factor);
    if (!f || e.from === e.to) continue;
    const implied = div(size.get(e.from)!, size.get(e.to)!);
    if (eq(implied, f)) continue;
    const path = pathBetween(parent, e.from, e.to);
    const cycle = [e, ...path.slice(1).map((u, i) => (via.get(u)?.from === path[i] || via.get(u)?.to === path[i] ? via.get(u)! : via.get(path[i])!))];
    const key = cycle.map((x) => x.id).sort().join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ edge: e, implied, path, cycle });
  }
  return out;
}

/** Does a new or changed row agree with the existing rows? `existing` must not contain the row being changed. Not connected to anything yet: always fine. */
export function checkCandidate(existing: Edge[], cand: { from: string; to: string; factor: string }): { ok: true } | { ok: false; implied: Frac; path: string[] } {
  const f = parseDecimal(cand.factor);
  if (!f || cand.from === cand.to) return { ok: true };
  const { size, parent } = solve(existing);
  const a = size.get(cand.from);
  const b = size.get(cand.to);
  if (!a || !b) return { ok: true };
  // the two units are in one group only if the walk reached both from the same root
  const path = pathBetween(parent, cand.from, cand.to);
  const root = (u: string) => {
    let x = u;
    for (let p = parent.get(x); p; p = parent.get(x)) x = p;
    return x;
  };
  if (root(cand.from) !== root(cand.to)) return { ok: true };
  const implied = div(a, b);
  return eq(implied, f) ? { ok: true } : { ok: false, implied, path };
}

/** A set of rows that cannot all be true: "1 TNE = 1000 KGM, 1 KGM = 1000 GRM and 1 TNE = 10 GRM". */
export const describeCycle = (c: Conflict): string => {
  const rows = c.cycle.map((x) => `1 ${x.from} = ${trimZeros(x.factor)} ${x.to}`);
  return `${rows.slice(0, -1).join(", ")} og ${rows[rows.length - 1]} kan ikke alle passe.`;
};
const trimZeros = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/.$/, "") : s);

export const describeConflict = (from: string, to: string, factor: string, implied: Frac, path: string[]): string =>
  `1 ${from} = ${factor} ${to} strider mod de øvrige omregninger, som giver 1 ${from} = ${formatFrac(implied)} ${to} (via ${path.join(" → ")}).`;
