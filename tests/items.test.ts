import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { READ_COMMANDS, WRITE_COMMANDS } from "../src/core/allowlist";
import { changedFields, createMasterWrites } from "../src/core/writes";
import {
  checkAmount, checkBaseUnit, checkDescription, checkGroupCode, checkGroupName, checkItemName, checkItemNo, checkScale, identifierProblem, trackingProblem,
} from "../src/core/item-rules";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("item and item group writes", () => {
  it("are exactly create, update, deactivate and reactivate of both resources, and need write.config", () => {
    for (const resource of ["items", "item-groups"]) {
      const own = [...WRITE_COMMANDS].filter((c) => c.startsWith(resource + ":")).sort();
      expect(own).toEqual([`${resource}:create`, `${resource}:deactivate`, `${resource}:reactivate`, `${resource}:update`]);
      for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
    }
  });
  it("the one added read (tax classes) is read.config", () => {
    expect(READ_COMMANDS as readonly string[]).toContain("tax-classes:list");
    expect(spec.paths["/v1/tax-classes:list"].post["x-permission"]).toBe("read.config");
  });
  it("create sends the fields, and numbers and flags keep their JSON type", async () => {
    const seen: Array<{ command: string; body: unknown; key?: string }> = [];
    const call = (async (command: string, body: unknown, key?: string) => { seen.push({ command, body, key }); return { status: "OK", result: { entity_id: "x", row_version: 1, changed_fields: [] } }; }) as unknown as CoreCall;
    await createMasterWrites(call, "items").create({ item_no: "A1", quantity_scale: 3, expiry_tracked: false }, "k");
    expect(seen[0]).toEqual({ command: "items:create", body: { fields: { item_no: "A1", quantity_scale: 3, expiry_tracked: false } }, key: "k" });
  });
});

describe("changed fields of an item", () => {
  it("compares numbers, flags and amounts as the core returns them", () => {
    const current = { quantity_scale: 3, expiry_tracked: false, weight_kg: 2.5, volume_m3: null, name: "A" };
    expect(changedFields(current, { quantity_scale: 3, expiry_tracked: false, weight_kg: "2.50", volume_m3: null, name: "A" })).toEqual({});
    expect(changedFields(current, { quantity_scale: 2, weight_kg: "3", volume_m3: "1", name: "B" })).toEqual({ quantity_scale: 2, weight_kg: "3", volume_m3: "1", name: "B" });
    expect(changedFields(current, { weight_kg: null })).toEqual({ weight_kg: null });
  });
});

describe("item input rules", () => {
  it("codes and names: required, with the core's maxima", () => {
    expect(checkGroupCode(" G1 ")).toEqual({ ok: true, value: "G1" });
    expect(checkGroupName("x".repeat(101)).ok).toBe(false);
    expect(checkItemNo("x".repeat(51)).ok).toBe(false);
    expect(checkItemName("x".repeat(200)).ok).toBe(true);
    expect(checkItemName("x".repeat(201)).ok).toBe(false);
    expect(checkDescription("x".repeat(1001)).ok).toBe(false);
    expect(checkDescription("  ")).toEqual({ ok: true, value: null });
  });
  it("base unit must be one of the known units, upper-cased", () => {
    expect(checkBaseUnit("kg", ["KG", "PCS"])).toEqual({ ok: true, value: "KG" });
    expect(checkBaseUnit("xx", ["KG"]).ok).toBe(false);
    expect(checkBaseUnit("", ["KG"]).ok).toBe(false);
  });
  it("decimals 0 to 6; weight and volume empty or a non-negative decimal", () => {
    expect(checkScale("3")).toEqual({ ok: true, value: 3 });
    expect(checkScale("7").ok).toBe(false);
    expect(checkScale("-1").ok).toBe(false);
    expect(checkScale("").ok).toBe(false);
    expect(checkAmount("Vægt", "")).toEqual({ ok: true, value: null });
    expect(checkAmount("Vægt", "2,5")).toEqual({ ok: true, value: "2.5" });
    expect(checkAmount("Vægt", "-1").ok).toBe(false);
    expect(checkAmount("Vægt", "abc").ok).toBe(false);
    expect(checkAmount("Længde", "30,5")).toEqual({ ok: true, value: "30.5" });
    expect(checkAmount("Højde", "-2").ok).toBe(false);
  });
  it("only goods are tracked, and only a lot has an expiry date", () => {
    expect(trackingProblem("GOODS", "LOT", true)).toBeNull();
    expect(trackingProblem("GOODS", "SERIAL", true)).not.toBeNull();
    expect(trackingProblem("SERVICE", "LOT", false)).not.toBeNull();
    expect(trackingProblem("NON_STOCK", "NONE", false)).toBeNull();
  });
  it("an identifier scheme needs the identifier", () => {
    expect(identifierProblem("", "GTIN")).not.toBeNull();
    expect(identifierProblem("123", "GTIN")).toBeNull();
    expect(identifierProblem("", "")).toBeNull();
  });
});
