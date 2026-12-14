import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { WRITE_COMMANDS } from "../src/core/allowlist";
import { createCoreClient } from "../src/core/client";
import { checkFactor, trimDecimal } from "../src/core/decimal";
import { createUnitConversionWrites } from "../src/core/writes";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("unit conversion writes (the first write slice)", () => {
  it("include create, update, deactivate and reactivate of unit-conversions, and need write.config", () => {
    const own = [...WRITE_COMMANDS].filter((c) => c.startsWith("unit-conversions:")).sort();
    expect(own).toEqual(["unit-conversions:create", "unit-conversions:deactivate", "unit-conversions:reactivate", "unit-conversions:update"]);
    for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
  });
});

describe("factor input", () => {
  it("accepts comma or point and normalises", () => {
    expect(checkFactor("0,01")).toEqual({ ok: true, text: "0.01" });
    expect(checkFactor(" 1000 ")).toEqual({ ok: true, text: "1000" });
    expect(checkFactor("0.0010000000")).toEqual({ ok: true, text: "0.001" });
    expect(checkFactor("0.0000000001")).toEqual({ ok: true, text: "0.0000000001" });
  });
  it("refuses zero, negative, text, too many decimals and too many integer digits", () => {
    for (const bad of ["", "0", "0,0", "-1", "abc", "1e3", "1.2.3", "0.00000000001", "1234567890"]) expect(checkFactor(bad).ok, bad).toBe(false);
    expect(checkFactor("123456789").ok).toBe(true);
  });
  it("shows the core's 10 decimals without trailing zeros", () => {
    expect(trimDecimal("0.0100000000")).toBe("0.01");
    expect(trimDecimal("1000.0000000000")).toBe("1000");
    expect(trimDecimal("5")).toBe("5");
    expect(trimDecimal(null)).toBe("");
  });
});

describe("what goes to the core", () => {
  const capture = () => {
    const seen: { url: string; headers: Record<string, string>; body: string }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
      return new Response(JSON.stringify({ status: "OK", result: { entity_id: "e", row_version: 1, changed_fields: [] } }), { status: 200 });
    }) as unknown as typeof fetch;
    const call = createCoreClient({ baseUrl: "/core", getToken: async () => "tok", fetchImpl }) as CoreCall;
    return { seen, writes: createUnitConversionWrites(call), call };
  };

  it("sends the factor as an exact JSON number, with the key and the source system", async () => {
    const { seen, writes } = capture();
    await writes.create("CMT", "MTR", "0.01", "key-1");
    expect(seen[0].url).toBe("/core/v1/unit-conversions:create");
    expect(seen[0].body).toBe('{"fields":{"from_unit":"CMT","to_unit":"MTR","factor":0.01}}');
    expect(seen[0].headers["Idempotency-Key"]).toBe("key-1");
    expect(seen[0].headers["X-Source-System"]).toBe("mdm-ui");
  });

  it("keeps digits a float would lose", async () => {
    const { seen, writes } = capture();
    await writes.updateFactor("id-1", 3, "0.0000001", "key-2");
    expect(seen[0].body).toBe('{"id":"id-1","expected_version":3,"fields":{"factor":0.0000001}}');
    expect(seen[0].body).not.toMatch(/e-/);
  });

  it("sends the row version and a reason on deactivate and reactivate", async () => {
    const { seen, writes } = capture();
    await writes.deactivate("id-1", 2, "OBSOLETE", "k3");
    await writes.reactivate("id-1", 3, "REACTIVATED", "k4");
    expect(JSON.parse(seen[0].body)).toEqual({ id: "id-1", expected_version: 2, reason_code: "OBSOLETE" });
    expect(JSON.parse(seen[1].body)).toEqual({ id: "id-1", expected_version: 3, reason_code: "REACTIVATED" });
  });

  it("refuses a write without an idempotency key and any command outside the allowlist", async () => {
    const { call } = capture();
    await expect(call("unit-conversions:create", { fields: {} })).rejects.toThrow(/idempotency/i);
    await expect(call("payment-terms:create" as never, {}, "k")).rejects.toThrow(/not allowed/i);
    await expect(call("payment-terms:update" as never, {}, "k")).rejects.toThrow(/not allowed/i);
  });
});
