import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { READ_COMMANDS, WRITE_COMMANDS } from "../src/core/allowlist";
import { createItemConversionWrites } from "../src/core/writes";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("item unit conversion writes", () => {
  it("are exactly create, update, deactivate and reactivate, and need write.config", () => {
    const own = [...WRITE_COMMANDS].filter((c) => c.startsWith("item-unit-conversions:")).sort();
    expect(own).toEqual(["item-unit-conversions:create", "item-unit-conversions:deactivate", "item-unit-conversions:reactivate", "item-unit-conversions:update"]);
    for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
  });
  it("reads are list and get, read.config", () => {
    for (const c of ["item-unit-conversions:list", "item-unit-conversions:get"]) {
      expect(READ_COMMANDS as readonly string[]).toContain(c);
      expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("read.config");
    }
  });

  const record = () => {
    const calls: Array<{ command: string; body: unknown; key?: string }> = [];
    const call = (async (command: string, body: unknown, key?: string) => { calls.push({ command, body, key }); return { status: "OK", result: { entity_id: "x", row_version: 2, changed_fields: [] } }; }) as unknown as CoreCall;
    return { calls, writes: createItemConversionWrites(call) };
  };

  it("create sends item, unit and the factor as an exact JSON number", async () => {
    const { calls, writes } = record();
    await writes.create("i1", "PAL", "480", "k1");
    expect(calls[0].command).toBe("item-unit-conversions:create");
    expect(JSON.stringify(calls[0].body)).toBe('{"fields":{"item_id":"i1","unit_code":"PAL","factor_to_base":480}}');
    expect(calls[0].key).toBe("k1");
  });
  it("only the factor changes on update; status changes address the row by id", async () => {
    const { calls, writes } = record();
    await writes.updateFactor("c1", 3, "0.0000001", "k2");
    await writes.deactivate("c1", 4, "OBSOLETE", "k3");
    await writes.reactivate("c1", 5, "REACTIVATED", "k4");
    expect(JSON.stringify(calls[0].body)).toBe('{"id":"c1","expected_version":3,"fields":{"factor_to_base":0.0000001}}');
    expect(calls[1].body).toEqual({ id: "c1", expected_version: 4, reason_code: "OBSOLETE" });
    expect(calls[2].body).toEqual({ id: "c1", expected_version: 5, reason_code: "REACTIVATED" });
  });
});
