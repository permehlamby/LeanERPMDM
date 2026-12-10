import { describe, it, expect } from "vitest";
import { checkCandidate, describeCycle, findConflicts, formatFrac, parseDecimal, type Edge } from "../src/core/consistency";

const e = (id: string, from: string, to: string, factor: string): Edge => ({ id, from, to, factor });
// 1 T = 1000 KG, 1 KG = 1000 G
const base = [e("1", "TNE", "KGM", "1000"), e("2", "KGM", "GRM", "1000")];

describe("candidate against existing conversions", () => {
  it("refuses 1 T = 10 G when 1 T = 1000 KG and 1 KG = 1000 G", () => {
    const r = checkCandidate(base, { from: "TNE", to: "GRM", factor: "10" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(formatFrac(r.implied)).toBe("1000000");
      expect(r.path).toEqual(["TNE", "KGM", "GRM"]);
    }
  });
  it("accepts the consistent value, in either direction and in other notations", () => {
    expect(checkCandidate(base, { from: "TNE", to: "GRM", factor: "1000000" }).ok).toBe(true);
    expect(checkCandidate(base, { from: "TNE", to: "GRM", factor: "1000000.0000" }).ok).toBe(true);
    expect(checkCandidate(base, { from: "GRM", to: "TNE", factor: "0.000001" }).ok).toBe(true);
    expect(checkCandidate(base, { from: "GRM", to: "TNE", factor: "0.00001" }).ok).toBe(false);
  });
  it("works whichever way the existing rows point", () => {
    const rows = [e("1", "KGM", "TNE", "0.001"), e("2", "GRM", "KGM", "0.001")];
    expect(checkCandidate(rows, { from: "TNE", to: "GRM", factor: "1000000" }).ok).toBe(true);
    expect(checkCandidate(rows, { from: "TNE", to: "GRM", factor: "10" }).ok).toBe(false);
  });
  it("does not judge units that are not connected yet", () => {
    expect(checkCandidate(base, { from: "LTR", to: "MLT", factor: "1000" }).ok).toBe(true);
    expect(checkCandidate(base, { from: "TNE", to: "LTR", factor: "5" }).ok).toBe(true);
    expect(checkCandidate([], { from: "TNE", to: "GRM", factor: "10" }).ok).toBe(true);
  });
  it("is exact: a third is not 0.3333333333", () => {
    const rows = [e("1", "AAA", "BBB", "3")];
    expect(checkCandidate(rows, { from: "BBB", to: "AAA", factor: "0.3333333333" }).ok).toBe(false);
  });
});

describe("contradictions already in the data", () => {
  it("finds the row that disagrees", () => {
    const c = findConflicts([...base, e("3", "TNE", "GRM", "10")]);
    expect(c.length).toBe(1);
    // the data alone does not say which of the three rows is wrong: all three are reported
    expect(c[0].cycle.map((x) => x.id).sort()).toEqual(["1", "2", "3"]);
    expect(describeCycle(c[0])).toMatch(/kan ikke alle passe/);
    // the figure belongs to the row that is reported (here 1 TNE = 1000 KGM, which the other two make 0.01 KGM)
    expect(c[0].cycle[0]).toBe(c[0].edge);
    expect(formatFrac(c[0].implied)).not.toBe(c[0].edge.factor);
  });
  it("finds nothing in a consistent set, also with a cycle", () => {
    expect(findConflicts([...base, e("3", "TNE", "GRM", "1000000")])).toEqual([]);
    expect(findConflicts([e("1", "A", "B", "2"), e("2", "B", "C", "3"), e("3", "A", "C", "6")])).toEqual([]);
    expect(findConflicts([e("1", "A", "B", "2"), e("2", "B", "C", "3"), e("3", "C", "A", "0.1666666667")]).length).toBeGreaterThan(0);
  });
  it("ignores unreadable factors and rows from a unit to itself", () => {
    expect(findConflicts([e("1", "A", "A", "2"), e("2", "A", "B", "x"), e("3", "A", "B", "2")])).toEqual([]);
  });
});

describe("the standard set that apply-core creates is consistent", () => {
  const standard: [string, string, string][] = [
    ["GRM", "KGM", "0.001"], ["GRM", "TNE", "0.000001"], ["KGM", "TNE", "0.001"],
    ["MLT", "LTR", "0.001"], ["MLT", "MTQ", "0.000001"], ["LTR", "MTQ", "0.001"],
    ["MMT", "CMT", "0.1"], ["MMT", "MTR", "0.001"], ["MMT", "KMT", "0.000001"],
    ["CMT", "MTR", "0.01"], ["CMT", "KMT", "0.00001"], ["MTR", "KMT", "0.001"],
  ];
  it("has no contradiction", () => {
    expect(findConflicts(standard.map(([f, t, x], i) => e(String(i), f, t, x)))).toEqual([]);
  });
});

describe("fractions", () => {
  it("parses and formats exactly", () => {
    expect(formatFrac(parseDecimal("0.0100000000")!)).toBe("0.01");
    expect(formatFrac(parseDecimal("1000")!)).toBe("1000");
    expect(formatFrac(parseDecimal("0.000001")!)).toBe("0.000001");
    expect(parseDecimal("0")).toBeNull();
    expect(parseDecimal("-1")).toBeNull();
    expect(parseDecimal("1e3")).toBeNull();
  });
});
