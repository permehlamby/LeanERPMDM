import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { READ_COMMANDS, WRITE_COMMANDS } from "../src/core/allowlist";
import { createCoreClient } from "../src/core/client";
import { changedFields, createMasterWrites } from "../src/core/writes";
import { checkAddress, checkCode, checkCountry, checkName, isLocationType } from "../src/core/warehouse-rules";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("warehouse and location writes", () => {
  it("are exactly create, update, deactivate and reactivate of the two resources, and need write.config", () => {
    for (const resource of ["warehouses", "warehouse-locations"]) {
      const own = [...WRITE_COMMANDS].filter((c) => c.startsWith(resource + ":")).sort();
      expect(own).toEqual([`${resource}:create`, `${resource}:deactivate`, `${resource}:reactivate`, `${resource}:update`]);
      for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
    }
  });
  it("add only the context reads the forms need, all read.config", () => {
    for (const c of ["companies:list", "dimension-types:list", "dimension-values:list"]) {
      expect(READ_COMMANDS as readonly string[]).toContain(c);
      expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("read.config");
    }
  });
  it("the writes of the app are exactly the ten resources", () => {
    const resources = new Set([...WRITE_COMMANDS].map((c) => c.split(":")[0]));
    expect([...resources].sort()).toEqual(["business-partners", "item-companies", "item-groups", "item-unit-conversions", "item-warehouses", "items", "payment-terms", "unit-conversions", "warehouse-locations", "warehouses"]);
  });
});

describe("input rules", () => {
  it("code and name: trimmed, required, at most 50 and 100 characters", () => {
    expect(checkCode("  W1 ")).toEqual({ ok: true, value: "W1" });
    expect(checkCode("   ").ok).toBe(false);
    expect(checkCode("x".repeat(51)).ok).toBe(false);
    expect(checkCode("x".repeat(50)).ok).toBe(true);
    expect(checkName("x".repeat(101)).ok).toBe(false);
    expect(checkName("Hovedlager")).toEqual({ ok: true, value: "Hovedlager" });
  });
  it("country: two letters, upper-cased", () => {
    expect(checkCountry("dk")).toEqual({ ok: true, value: "DK" });
    for (const bad of ["", "D", "DKK", "1A", "D K"]) expect(checkCountry(bad).ok, bad).toBe(false);
  });
  it("address is optional: empty becomes null, at most 500 characters", () => {
    expect(checkAddress("  ")).toEqual({ ok: true, value: null });
    expect(checkAddress("Vej 1")).toEqual({ ok: true, value: "Vej 1" });
    expect(checkAddress("x".repeat(501)).ok).toBe(false);
  });
  it("location types are the three the core knows", () => {
    expect(["STANDARD", "TRANSIT", "QUARANTINE"].every(isLocationType)).toBe(true);
    expect(isLocationType("RECEIVING")).toBe(false);
  });
});

describe("only changed fields are sent", () => {
  it("compares with the row as the core has it, and null clears", () => {
    const current = { code: "W1", name: "Hoved", address: "Vej 1", default_cost_center_id: "cc-1", country_code: "DK" };
    expect(changedFields(current, { code: "W1", name: "Hovedlager", address: null, default_cost_center_id: "cc-1", country_code: "DK" })).toEqual({ name: "Hovedlager", address: null });
    expect(changedFields(current, { code: "W1", name: "Hoved" })).toEqual({});
    expect(changedFields({ name: "A" }, { default_profit_center_id: null })).toEqual({});   // absent and null are the same: nothing to clear
  });
});

describe("what goes to the core", () => {
  const capture = () => {
    const seen: { url: string; headers: Record<string, string>; body: unknown }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ status: "OK", result: { entity_id: "e", row_version: 2, changed_fields: [] } }), { status: 200 });
    }) as unknown as typeof fetch;
    return { seen, call: createCoreClient({ baseUrl: "/core", getToken: async () => "tok", fetchImpl }) as CoreCall };
  };

  it("create, update, deactivate and reactivate address the right command and carry the key", async () => {
    const { seen, call } = capture();
    const w = createMasterWrites(call, "warehouses");
    await w.create({ company_id: "c1", code: "W1", name: "Hoved", country_code: "DK" }, "k1");
    await w.update("id-1", 3, { name: "Nyt" }, "k2");
    await w.deactivate("id-1", 4, "OBSOLETE", "k3");
    await w.reactivate("id-1", 5, "REACTIVATED", "k4");
    expect(seen.map((s) => s.url)).toEqual(["/core/v1/warehouses:create", "/core/v1/warehouses:update", "/core/v1/warehouses:deactivate", "/core/v1/warehouses:reactivate"]);
    expect(seen.map((s) => s.headers["Idempotency-Key"])).toEqual(["k1", "k2", "k3", "k4"]);
    expect(seen[0].body).toEqual({ fields: { company_id: "c1", code: "W1", name: "Hoved", country_code: "DK" } });
    expect(seen[1].body).toEqual({ id: "id-1", expected_version: 3, fields: { name: "Nyt" } });
    expect(seen[2].body).toEqual({ id: "id-1", expected_version: 4, reason_code: "OBSOLETE" });
    expect(seen[3].body).toEqual({ id: "id-1", expected_version: 5, reason_code: "REACTIVATED" });
  });

  it("locations use their own resource", async () => {
    const { seen, call } = capture();
    await createMasterWrites(call, "warehouse-locations").create({ company_id: "c1", warehouse_id: "w1", location_code: "A1", name: "Gang A", location_type: "STANDARD" }, "k");
    expect(seen[0].url).toBe("/core/v1/warehouse-locations:create");
  });

  it("a write without a key, and a command outside the allowlist, never leaves the app", async () => {
    const { call, seen } = capture();
    await expect(call("warehouses:create", { fields: {} })).rejects.toThrow(/idempotency/i);
    await expect(call("tax-classes:create" as never, {}, "k")).rejects.toThrow(/not allowed/i);
    await expect(call("warehouse-locations:delete" as never, {}, "k")).rejects.toThrow(/not allowed/i);
    expect(seen).toEqual([]);
  });
});
