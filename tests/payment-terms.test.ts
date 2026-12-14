import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { WRITE_COMMANDS } from "../src/core/allowlist";
import { createPaymentTermWrites, changedFields } from "../src/core/writes";
import { checkDays, checkDiscount, checkTermCode, checkTermDescription } from "../src/core/payment-term-rules";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("payment term writes", () => {
  it("are exactly create, update, deactivate and reactivate, and need write.config", () => {
    const own = [...WRITE_COMMANDS].filter((c) => c.startsWith("payment-terms:")).sort();
    expect(own).toEqual(["payment-terms:create", "payment-terms:deactivate", "payment-terms:reactivate", "payment-terms:update"]);
    for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
  });

  const record = () => {
    const calls: Array<{ command: string; body: unknown; key?: string }> = [];
    const call = (async (command: string, body: unknown, key?: string) => { calls.push({ command, body, key }); return { status: "OK", result: { entity_id: "x", row_version: 2, changed_fields: [] } }; }) as unknown as CoreCall;
    return { calls, writes: createPaymentTermWrites(call) };
  };

  it("update addresses the row by payment_terms_id, deactivate and reactivate by id", async () => {
    const { calls, writes } = record();
    await writes.update("p1", 3, { net_days: 45 }, "k1");
    await writes.deactivate("p1", 4, "OBSOLETE", "k2");
    await writes.reactivate("p1", 5, "REACTIVATED", "k3");
    expect(calls.map((c) => c.body)).toEqual([
      { payment_terms_id: "p1", expected_version: 3, fields: { net_days: 45 } },
      { id: "p1", expected_version: 4, reason_code: "OBSOLETE" },
      { id: "p1", expected_version: 5, reason_code: "REACTIVATED" },
    ]);
  });
  it("sends the discount percentage as an exact JSON number and days as numbers", async () => {
    const { calls, writes } = record();
    await writes.create({ code: "N30", description: "30 dage", baseline_rule: "DOCUMENT_DATE", net_days: 30, discount_days: 10, discount_pct: 2.5 }, "k");
    const text = JSON.stringify(calls[0].body);
    expect(text).toContain('"discount_pct":2.5');
    expect(text).toContain('"net_days":30');
    expect(text).not.toContain('"2.5"');
  });
  it("compares the percentage the core returns with the one typed", () => {
    const current = { net_days: 30, discount_days: 10, discount_pct: "2.5000000000" };
    expect(changedFields(current, { net_days: 30, discount_days: 10, discount_pct: 2.5 })).toEqual({});
    expect(changedFields(current, { net_days: 30, discount_days: 10, discount_pct: 3 })).toEqual({ discount_pct: 3 });
  });
});

describe("payment term rules", () => {
  it("code and description are required, with the core's maxima", () => {
    expect(checkTermCode(" N30 ")).toEqual({ ok: true, value: "N30" });
    expect(checkTermCode("x".repeat(51)).ok).toBe(false);
    expect(checkTermDescription("x".repeat(100)).ok).toBe(true);
    expect(checkTermDescription("x".repeat(101)).ok).toBe(false);
    expect(checkTermDescription("").ok).toBe(false);
  });
  it("days are whole numbers from 0 to 32767", () => {
    expect(checkDays("Dage", "30")).toEqual({ ok: true, value: 30 });
    expect(checkDays("Dage", "0").ok).toBe(true);
    expect(checkDays("Dage", "32768").ok).toBe(false);
    expect(checkDays("Dage", "-1").ok).toBe(false);
    expect(checkDays("Dage", "1,5").ok).toBe(false);
    expect(checkDays("Dage", "").ok).toBe(false);
  });
  it("discount: both days and percentage, or neither; percentage above 0 and at most 100", () => {
    expect(checkDiscount("", "")).toEqual({ ok: true, days: null, pct: null });
    expect(checkDiscount("10", "2,5")).toEqual({ ok: true, days: 10, pct: 2.5 });
    expect(checkDiscount("10", "").ok).toBe(false);
    expect(checkDiscount("", "2").ok).toBe(false);
    expect(checkDiscount("10", "0").ok).toBe(false);
    expect(checkDiscount("10", "100.1").ok).toBe(false);
    expect(checkDiscount("10", "100").ok).toBe(true);
    expect(checkDiscount("10", "1.12345678901").ok).toBe(false);
  });
});
