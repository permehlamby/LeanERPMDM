import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { READ_COMMANDS, WRITE_COMMANDS } from "../src/core/allowlist";
import { changedFields, createMasterWrites } from "../src/core/writes";
import { checkQuantity, VALUATION_METHODS } from "../src/core/stock-rules";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("item per company and item per warehouse writes", () => {
  it("are exactly create, update, deactivate and reactivate of both resources, and need write.config", () => {
    for (const resource of ["item-companies", "item-warehouses"]) {
      const own = [...WRITE_COMMANDS].filter((c) => c.startsWith(resource + ":")).sort();
      expect(own).toEqual([`${resource}:create`, `${resource}:deactivate`, `${resource}:reactivate`, `${resource}:update`]);
      for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
      for (const c of [`${resource}:list`, `${resource}:get`]) {
        expect(READ_COMMANDS as readonly string[]).toContain(c);
        expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("read.config");
      }
    }
  });
  it("create sends the ids, the flag as a boolean and the quantities as numbers", async () => {
    const seen: Array<{ command: string; body: unknown }> = [];
    const call = (async (command: string, body: unknown) => { seen.push({ command, body }); return { status: "OK", result: { entity_id: "x", row_version: 1, changed_fields: [] } }; }) as unknown as CoreCall;
    await createMasterWrites(call, "item-warehouses").create({ company_id: "c", warehouse_id: "w", item_id: "i", allow_negative_stock: false, min_quantity: 5 }, "k");
    expect(seen[0]).toEqual({ command: "item-warehouses:create", body: { fields: { company_id: "c", warehouse_id: "w", item_id: "i", allow_negative_stock: false, min_quantity: 5 } } });
  });
  it("a typed 5 equals the stored 5.0000, and a cleared quantity is a change", () => {
    const current = { allow_negative_stock: false, min_quantity: "5.0000", reorder_quantity: null };
    expect(changedFields(current, { allow_negative_stock: false, min_quantity: 5, reorder_quantity: null })).toEqual({});
    expect(changedFields(current, { allow_negative_stock: true, min_quantity: null, reorder_quantity: 10 })).toEqual({ allow_negative_stock: true, min_quantity: null, reorder_quantity: 10 });
  });
});

describe("stock input rules", () => {
  it("valuation methods are the core's two", () => {
    expect([...VALUATION_METHODS]).toEqual(["MOVING_AVERAGE", "FIFO"]);
  });
  it("quantities: empty, or zero or more with at most four decimals", () => {
    expect(checkQuantity("Minimum", "")).toEqual({ ok: true, value: null });
    expect(checkQuantity("Minimum", "2,5")).toEqual({ ok: true, value: "2.5" });
    expect(checkQuantity("Minimum", "0")).toEqual({ ok: true, value: "0" });
    expect(checkQuantity("Minimum", "1.23456").ok).toBe(false);
    expect(checkQuantity("Minimum", "-1").ok).toBe(false);
    expect(checkQuantity("Minimum", "abc").ok).toBe(false);
  });
});
