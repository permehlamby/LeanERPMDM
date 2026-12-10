import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { WRITE_COMMANDS } from "../src/core/allowlist";
import { createPartnerWrites } from "../src/core/writes";
import { checkPartnerCode, checkPii, isPartnerKind } from "../src/core/partner-rules";
import type { CoreCall } from "../src/core/reads";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));

describe("partner writes", () => {
  it("are exactly create, update, deactivate and reactivate, and need write.master", () => {
    const own = [...WRITE_COMMANDS].filter((c) => c.startsWith("business-partners:")).sort();
    expect(own).toEqual(["business-partners:create", "business-partners:deactivate", "business-partners:reactivate", "business-partners:update"]);
    for (const c of own) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.master");
  });

  const record = () => {
    const calls: Array<{ command: string; body: unknown; key?: string }> = [];
    const call = (async (command: string, body: unknown, key?: string) => {
      calls.push({ command, body, key });
      return { status: "OK", result: { entity_id: "x", row_version: 2, changed_fields: [] } };
    }) as unknown as CoreCall;
    return { calls, writes: createPartnerWrites(call) };
  };

  it("create sends partner, pii and relations in one command with the idempotency key", async () => {
    const { calls, writes } = record();
    await writes.create({ partner_code: "C1", partner_kind: "ORGANISATION", is_customer: true, is_supplier: false }, { legal_name: "A", country_code: "DK" }, [{ company_id: "c", fields: { status: "ACTIVE" } }], "k1");
    expect(calls[0]).toEqual({
      command: "business-partners:create",
      body: { partner: { partner_code: "C1", partner_kind: "ORGANISATION", is_customer: true, is_supplier: false }, pii: { legal_name: "A", country_code: "DK" }, relations: [{ company_id: "c", fields: { status: "ACTIVE" } }] },
      key: "k1",
    });
  });
  it("update addresses the partner by partner_id with the version, and sends pii null when untouched", async () => {
    const { calls, writes } = record();
    await writes.update("p1", 3, { is_customer: false }, null, [], "k2");
    expect(calls[0].command).toBe("business-partners:update");
    expect(calls[0].body).toEqual({ partner_id: "p1", expected_version: 3, partner: { is_customer: false }, pii: null, relations: [] });
  });
  it("deactivate and reactivate address the partner by id with a reason", async () => {
    const { calls, writes } = record();
    await writes.deactivate("p1", 3, "OBSOLETE", "k3");
    await writes.reactivate("p1", 4, "REACTIVATED", "k4");
    expect(calls.map((c) => c.body)).toEqual([
      { id: "p1", expected_version: 3, reason_code: "OBSOLETE" },
      { id: "p1", expected_version: 4, reason_code: "REACTIVATED" },
    ]);
  });
});

describe("partner input rules", () => {
  it("code: trimmed, required, at most 50", () => {
    expect(checkPartnerCode(" C1 ")).toEqual({ ok: true, value: "C1" });
    expect(checkPartnerCode("").ok).toBe(false);
    expect(checkPartnerCode("x".repeat(51)).ok).toBe(false);
  });
  it("kind is ORGANISATION or PERSON", () => {
    expect(isPartnerKind("PERSON")).toBe(true);
    expect(isPartnerKind("COMPANY")).toBe(false);
  });
  it("pii: legal name and country are required, optional fields are trimmed and empty becomes null", () => {
    const r = checkPii({ legal_name: " Acme ", country_code: "dk", city: " Aarhus ", email: "" });
    expect(r).toMatchObject({ ok: true, fields: { legal_name: "Acme", country_code: "DK", city: "Aarhus", email: null, phone: null } });
    expect(checkPii({ legal_name: "", country_code: "DK" }).ok).toBe(false);
    expect(checkPii({ legal_name: "A", country_code: "DNK" }).ok).toBe(false);
  });
  it("pii: field maxima from the core are enforced", () => {
    const base = { legal_name: "A", country_code: "DK" };
    expect(checkPii({ ...base, postal_code: "x".repeat(21) }).ok).toBe(false);
    expect(checkPii({ ...base, postal_code: "x".repeat(20) }).ok).toBe(true);
    expect(checkPii({ ...base, legal_name: "x".repeat(201) }).ok).toBe(false);
    expect(checkPii({ ...base, phone: "x".repeat(51) }).ok).toBe(false);
  });
});

import { partnerOf } from "../src/app/version";
describe("partner read", () => {
  it("takes the row and its version from result.partner", () => {
    const answer = { status: "OK", result: { partner: { partner_id: "p", partner_code: "C1", row_version: 4, pii: { legal_name: "A" } }, pii_omitted: false } };
    const { row, version } = partnerOf<{ partner_code: string; pii: { legal_name: string } }>(answer);
    expect(row.partner_code).toBe("C1");
    expect(row.pii.legal_name).toBe("A");
    expect(version).toBe(4);
  });
});

import { buildRelations, emptyRelation } from "../src/core/partner-rules";
describe("relations", () => {
  const row = (o: object) => ({ ...emptyRelation(), companyId: "c1", customer: true, ...o });
  it("none is fine; several companies each become one relation, terms only when chosen", () => {
    expect(buildRelations([])).toEqual({ ok: true, relations: [] });
    const r = buildRelations([row({}), row({ companyId: "c2", supplier: true, customer: false, terms: "t1", status: "BLOCKED" })]);
    expect(r).toEqual({
      ok: true,
      relations: [
        { company_id: "c1", fields: { is_customer: true, is_supplier: false, status: "ACTIVE" } },
        { company_id: "c2", fields: { is_customer: false, is_supplier: true, status: "BLOCKED", default_payment_terms_id: "t1" } },
      ],
    });
  });
  it("refuses a missing company, a duplicate company and a relation that is neither customer nor supplier", () => {
    expect(buildRelations([row({ companyId: "" })]).ok).toBe(false);
    expect(buildRelations([row({}), row({})]).ok).toBe(false);
    expect(buildRelations([row({ customer: false })]).ok).toBe(false);
  });
});

import { relationChanges, relationRowOf } from "../src/core/partner-rules";
describe("relation changes against the relations the core has", () => {
  const now = { company_id: "c1", is_customer: true, is_supplier: false, default_payment_terms_id: "t1", status: "ACTIVE" };
  it("an unchanged relation sends nothing", () => {
    expect(relationChanges([relationRowOf(now)], [now])).toEqual({ ok: true, relations: [] });
  });
  it("a changed relation sends only the changed fields, and cleared terms as null", () => {
    const row = { ...relationRowOf(now), supplier: true, terms: "", status: "BLOCKED" };
    expect(relationChanges([row], [now])).toEqual({
      ok: true,
      relations: [{ company_id: "c1", fields: { is_supplier: true, status: "BLOCKED", default_payment_terms_id: null } }],
    });
  });
  it("a company without a relation gets all fields", () => {
    const r = relationChanges([{ ...relationRowOf(now), companyId: "c2", terms: "" }], [now]);
    expect(r).toEqual({ ok: true, relations: [{ company_id: "c2", fields: { is_customer: true, is_supplier: false, status: "ACTIVE" } }] });
  });
});
