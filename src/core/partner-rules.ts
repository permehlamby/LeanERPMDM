// Input rules of the partner form, as the core states them (MasterFields.Partner, Pii and Relation). The core still decides: these only stop an obviously wrong entry
// before it is sent, and say why in plain words.
import type { Checked } from "./warehouse-rules";
import { checkCountry } from "./warehouse-rules";

export { checkCountry };
export type { Checked };

export const PARTNER_KINDS = ["ORGANISATION", "PERSON"] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];
export const RELATION_STATUSES = ["ACTIVE", "BLOCKED"] as const;

export const isPartnerKind = (v: string): v is PartnerKind => (PARTNER_KINDS as readonly string[]).includes(v);

const required = (label: string, input: string, max: number): Checked => {
  const v = input.trim();
  if (!v) return { ok: false, reason: `${label} skal udfyldes.` };
  if (v.length > max) return { ok: false, reason: `${label}: højst ${max} tegn.` };
  return { ok: true, value: v };
};

/** Optional text: empty means none (null clears the field). */
export function optional(label: string, input: string, max: number): { ok: true; value: string | null } | { ok: false; reason: string } {
  const v = input.trim();
  if (v.length > max) return { ok: false, reason: `${label}: højst ${max} tegn.` };
  return { ok: true, value: v || null };
}

export const checkPartnerCode = (input: string): Checked => required("Kode", input, 50);
export const checkLegalName = (input: string): Checked => required("Juridisk navn", input, 200);

/** The optional PII fields with their label and maximum length (the order of the form). */
export const OPTIONAL_PII: ReadonlyArray<{ key: string; label: string; max: number }> = [
  { key: "trade_name", label: "Handelsnavn", max: 200 },
  { key: "address_line_1", label: "Adresse 1", max: 200 },
  { key: "address_line_2", label: "Adresse 2", max: 200 },
  { key: "postal_code", label: "Postnummer", max: 20 },
  { key: "city", label: "By", max: 100 },
  { key: "email", label: "E-mail", max: 200 },
  { key: "phone", label: "Telefon", max: 50 },
  { key: "contact_person", label: "Kontaktperson", max: 200 },
  { key: "electronic_address", label: "Elektronisk adresse", max: 100 },
  { key: "electronic_address_scheme", label: "Adresseskema", max: 50 },
  { key: "legal_registration_id", label: "Registreringsnr.", max: 50 },
];

export type PiiResult = { ok: true; fields: Record<string, string | null> } | { ok: false; reason: string };

/** Checks every PII field of the form. Required: legal name and country. */
export function checkPii(values: Record<string, string>): PiiResult {
  const name = checkLegalName(values.legal_name ?? "");
  if (!name.ok) return name;
  const country = checkCountry(values.country_code ?? "");
  if (!country.ok) return country;
  const fields: Record<string, string | null> = { legal_name: name.value, country_code: country.value };
  for (const f of OPTIONAL_PII) {
    const r = optional(f.label, values[f.key] ?? "", f.max);
    if (!r.ok) return r;
    fields[f.key] = r.value;
  }
  return { ok: true, fields };
}

export interface RelationRow { companyId: string; customer: boolean; supplier: boolean; terms: string; status: string }
export const emptyRelation = (): RelationRow => ({ companyId: "", customer: false, supplier: false, terms: "", status: "ACTIVE" });

export type RelationsResult = { ok: true; relations: Array<{ company_id: string; fields: Record<string, string | boolean> }> } | { ok: false; reason: string };

/** The relations of the form: one row per company, each customer, supplier or both. No terms chosen means the field is left out (not cleared). */
export function buildRelations(rows: RelationRow[]): RelationsResult {
  const seen = new Set<string>();
  const relations: Array<{ company_id: string; fields: Record<string, string | boolean> }> = [];
  for (const r of rows) {
    if (!r.companyId) return { ok: false, reason: "Vælg selskab på hver relation, eller fjern rækken." };
    if (seen.has(r.companyId)) return { ok: false, reason: "Hvert selskab kan kun optræde én gang." };
    seen.add(r.companyId);
    if (!r.customer && !r.supplier) return { ok: false, reason: "En relation skal være kunde, leverandør eller begge." };
    if (!(RELATION_STATUSES as readonly string[]).includes(r.status)) return { ok: false, reason: "Ugyldig status på relation." };
    const fields: Record<string, string | boolean> = { is_customer: r.customer, is_supplier: r.supplier, status: r.status };
    if (r.terms) fields.default_payment_terms_id = r.terms;
    relations.push({ company_id: r.companyId, fields });
  }
  return { ok: true, relations };
}

/** A relation as business-partners:get returns it with include_relations. */
export interface CurrentRelation {
  company_id: string;
  is_customer: boolean;
  is_supplier: boolean;
  default_payment_terms_id?: string | null;
  status: string;
}

export const relationRowOf = (r: CurrentRelation): RelationRow => ({
  companyId: r.company_id, customer: r.is_customer, supplier: r.is_supplier, terms: r.default_payment_terms_id ?? "", status: r.status,
});

/**
 * What to send for the relations of the form, given the relations the core has now: a company without a relation gets all fields, a company that has one gets only the
 * fields that differ (terms cleared with null), and an unchanged relation is left out.
 */
export function relationChanges(rows: RelationRow[], current: CurrentRelation[]): RelationsResult {
  const built = buildRelations(rows);
  if (!built.ok) return built;
  const byCompany = new Map(current.map((c) => [c.company_id, c]));
  const out: Array<{ company_id: string; fields: Record<string, string | boolean | null> }> = [];
  for (const rel of built.relations) {
    const now = byCompany.get(rel.company_id);
    if (!now) { out.push(rel); continue; }
    const fields: Record<string, string | boolean | null> = {};
    if (rel.fields.is_customer !== now.is_customer) fields.is_customer = rel.fields.is_customer;
    if (rel.fields.is_supplier !== now.is_supplier) fields.is_supplier = rel.fields.is_supplier;
    if (rel.fields.status !== now.status) fields.status = rel.fields.status;
    const terms = (rel.fields.default_payment_terms_id as string | undefined) ?? null;
    if (terms !== (now.default_payment_terms_id ?? null)) fields.default_payment_terms_id = terms;
    if (Object.keys(fields).length > 0) out.push({ company_id: rel.company_id, fields });
  }
  return { ok: true, relations: out as Extract<RelationsResult, { ok: true }>["relations"] };
}
