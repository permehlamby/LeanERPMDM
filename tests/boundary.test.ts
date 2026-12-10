import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { READ_COMMANDS, WRITE_COMMANDS } from "../src/core/allowlist";
import { claimsOf } from "../src/core/token";
import { columnsOf, idKeyOf, matches } from "../src/app/master-view";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? (n === "node_modules" ? [] : walk(p)) : [p];
  });

describe("boundary to the core", () => {
  it("every allowed command exists in the contract", () => {
    for (const c of [...READ_COMMANDS, ...WRITE_COMMANDS]) expect(spec.paths[`/v1/${c}`], c).toBeDefined();
  });

  it("read commands need read.*", () => {
    for (const c of READ_COMMANDS) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toMatch(/^read\./);
  });

  it("writes are limited to master data (write.master or write.config)", () => {
    for (const c of WRITE_COMMANDS) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toMatch(/^write\.(master|config)$/);
  });

  it("source has no database client or reference to the core repo", () => {
    const files = walk("src").filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith("schema.d.ts") && !f.endsWith("allowlist.ts"));
    const banned = [/from ["']pg["']/, /postgres(ql)?:\/\//i, /SERVICE_ROLE/i, /CORE_DB/i, /finance-core/i];
    for (const f of files) {
      const t = readFileSync(f, "utf8");
      for (const b of banned) expect(t, `${f} matches ${b}`).not.toMatch(b);
    }
  });

  it(".env.example holds no database credentials", () => {
    const live = readFileSync(".env.example", "utf8").split("\n").filter((l) => !l.startsWith("#")).join("\n");
    expect(live).not.toMatch(/DATABASE_URL|SERVICE_ROLE|postgres/i);
  });
});

describe("token claims", () => {
  const token = (o: object) => `x.${btoa(JSON.stringify(o))}.y`;
  it("reads app, tenant and permissions", () => {
    expect(claimsOf(token({ app_code: "mdm-ui", tenant_id: "t", permissions: ["read.config", 3] }))).toEqual({ app_code: "mdm-ui", tenant_id: "t", permissions: ["read.config"] });
    expect(claimsOf("garbage")).toEqual({ permissions: [] });
    expect(claimsOf(undefined)).toEqual({ permissions: [] });
  });
});

describe("generic master view", () => {
  const rows = [
    { item_id: "a", item_code: "X1", name: "Skrue", row_version: 1, active: true, extra: { n: 1 } },
    { item_id: "b", item_code: "X2", name: "Bolt", row_version: 2, active: false, extra: null },
  ];
  it("puts code and name first and leaves technical fields out", () => {
    const cols = columnsOf(rows);
    expect(cols.slice(0, 2)).toEqual(["item_code", "name"]);
    expect(cols).not.toContain("item_id");
    expect(cols).not.toContain("row_version");
    expect(cols).not.toContain("extra");
  });
  it("finds the unique id key and filters over every scalar", () => {
    expect(idKeyOf(rows)).toBe("item_id");
    expect(rows.filter((r) => matches(r, "bol")).length).toBe(1);
    expect(rows.filter((r) => matches(r, "  ")).length).toBe(2);
  });
});

describe("shared login migration", () => {
  const sql = readFileSync("supabase/migrations/mdm_0001_shared_access.sql", "utf8");
  it("keeps finance-ui as the default app and bounds mdm-ui permissions", () => {
    expect(sql).toMatch(/default 'finance-ui'/);
    expect(sql).toMatch(/app_code = 'mdm-ui' and permissions <@ array\['read\.config', 'read\.pii', 'write\.config', 'write\.master'\]/);
    expect(sql).not.toMatch(/mdm-ui' and permissions <@ array\[[^\]]*(journal|ledger|apps\.manage)/);
  });
});
