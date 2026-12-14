import type { CoreCall } from "./reads";
import { DecimalLiteral, trimDecimal } from "./decimal";

export interface MasterResult {
  entity_id: string;
  row_version: number;
  changed_fields: string[];
}
interface Envelope<T> {
  status: "OK";
  result: T;
}

/**
 * Unit conversions (tenant level, write.config): general conversions between two units of one dimension. One idempotency key per submitted form, chosen by the
 * caller and kept for a retry, so a double click or a lost answer never creates the row twice. The factor is sent as an exact JSON number.
 */
export function createUnitConversionWrites(call: CoreCall) {
  const run = async (command: Parameters<CoreCall>[0], body: unknown, key: string) => (await call<Envelope<MasterResult>>(command, body, key)).result;
  return {
    create: (fromUnit: string, toUnit: string, factor: string, key: string) =>
      run("unit-conversions:create", { fields: { from_unit: fromUnit, to_unit: toUnit, factor: new DecimalLiteral(factor) } }, key),
    /** Only the factor can change; the pair is the identity of the row. */
    updateFactor: (id: string, expectedVersion: number, factor: string, key: string) =>
      run("unit-conversions:update", { id, expected_version: expectedVersion, fields: { factor: new DecimalLiteral(factor) } }, key),
    deactivate: (id: string, expectedVersion: number, reason: string, key: string) =>
      run("unit-conversions:deactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
    reactivate: (id: string, expectedVersion: number, reason: string, key: string) =>
      run("unit-conversions:reactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
  };
}
export type UnitConversionWrites = ReturnType<typeof createUnitConversionWrites>;

export type WritableResource = "warehouses" | "warehouse-locations" | "items" | "item-groups" | "item-companies" | "item-warehouses";
export type MasterFieldValue = string | number | boolean | null;
export type MasterFieldsInput = Record<string, MasterFieldValue>;

/**
 * The four writes of a master resource whose fields are text (warehouses, warehouse locations; write.config). A row is addressed by `id`. One idempotency key per
 * submitted form, chosen by the caller. Update sends the row version read just before and only the fields that changed.
 */
export function createMasterWrites(call: CoreCall, resource: WritableResource) {
  const run = async (verb: "create" | "update" | "deactivate" | "reactivate", body: unknown, key: string) =>
    (await call<Envelope<MasterResult>>(`${resource}:${verb}` as Parameters<CoreCall>[0], body, key)).result;
  return {
    create: (fields: MasterFieldsInput, key: string) => run("create", { fields }, key),
    update: (id: string, expectedVersion: number, fields: MasterFieldsInput, key: string) => run("update", { id, expected_version: expectedVersion, fields }, key),
    deactivate: (id: string, expectedVersion: number, reason: string, key: string) => run("deactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
    reactivate: (id: string, expectedVersion: number, reason: string, key: string) => run("reactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
  };
}
export type MasterWrites = ReturnType<typeof createMasterWrites>;

/** Only the fields that differ from the current row go to the core (it rejects an update that changes nothing). */
export function changedFields(current: Record<string, unknown>, next: MasterFieldsInput): MasterFieldsInput {
  const out: MasterFieldsInput = {};
  for (const [k, v] of Object.entries(next)) if (!sameValue(current[k] ?? null, v)) out[k] = v;
  return out;
}

export interface PartnerRelationInput {
  company_id: string;
  fields: Record<string, string | boolean | null>;
}

/**
 * Partners (write.master). Create sends partner, pii and the relations to companies in one command. Update sends the partner row version read just before and only
 * the parts that changed: `pii` is omitted when untouched (the app may lack read.pii and then cannot know the current values), and a relation is a patch that creates the
 * row when it does not exist. One idempotency key per submitted form, chosen by the caller.
 */
export function createPartnerWrites(call: CoreCall) {
  const run = async (verb: "create" | "update" | "deactivate" | "reactivate", body: unknown, key: string) =>
    (await call<Envelope<MasterResult>>(`business-partners:${verb}` as Parameters<CoreCall>[0], body, key)).result;
  return {
    create: (partner: Record<string, string | boolean | null>, pii: MasterFieldsInput, relations: PartnerRelationInput[], key: string) =>
      run("create", { partner, pii, relations }, key),
    update: (
      partnerId: string,
      expectedVersion: number,
      partner: Record<string, string | boolean | null>,
      pii: MasterFieldsInput | null,
      relations: PartnerRelationInput[],
      key: string,
    ) => run("update", { partner_id: partnerId, expected_version: expectedVersion, partner, pii, relations }, key),
    deactivate: (id: string, expectedVersion: number, reason: string, key: string) => run("deactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
    reactivate: (id: string, expectedVersion: number, reason: string, key: string) => run("reactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
  };
}
export type PartnerWrites = ReturnType<typeof createPartnerWrites>;

/** Equal as the core stores them: a number the core returns as 2 equals the amount "2.000" typed in a form. */
function sameValue(a: unknown, b: MasterFieldValue): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof b === "number" || typeof a === "number") return Number(a) === Number(b) && String(a).trim() !== "" && String(b).trim() !== "";
  return false;
}

/**
 * Payment terms (tenant level, write.config). The core addresses a row by `payment_terms_id` on update and by `id` on deactivate and reactivate. The discount percentage
 * goes as an exact JSON number (at most 10 decimals); days are whole numbers.
 */
export function createPaymentTermWrites(call: CoreCall) {
  const run = async (verb: "create" | "update" | "deactivate" | "reactivate", body: unknown, key: string) =>
    (await call<Envelope<MasterResult>>(`payment-terms:${verb}` as Parameters<CoreCall>[0], body, key)).result;
  const wire = (fields: MasterFieldsInput) => {
    const out: Record<string, unknown> = { ...fields };
    if (typeof fields.discount_pct === "number") out.discount_pct = new DecimalLiteral(trimDecimal(fields.discount_pct.toFixed(10)));
    return out;
  };
  return {
    create: (fields: MasterFieldsInput, key: string) => run("create", { fields: wire(fields) }, key),
    update: (id: string, expectedVersion: number, fields: MasterFieldsInput, key: string) => run("update", { payment_terms_id: id, expected_version: expectedVersion, fields: wire(fields) }, key),
    deactivate: (id: string, expectedVersion: number, reason: string, key: string) => run("deactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
    reactivate: (id: string, expectedVersion: number, reason: string, key: string) => run("reactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
  };
}
export type PaymentTermWrites = ReturnType<typeof createPaymentTermWrites>;

/**
 * Item-specific unit conversions (write.config): one unit of the item (a pallet, a carton) in base units, overriding any general conversion. The pair item and unit is the identity of
 * the row, so only the factor can change. The factor is an exact JSON number, like the general conversions.
 */
export function createItemConversionWrites(call: CoreCall) {
  const run = async (command: Parameters<CoreCall>[0], body: unknown, key: string) => (await call<Envelope<MasterResult>>(command, body, key)).result;
  return {
    create: (itemId: string, unitCode: string, factor: string, key: string) =>
      run("item-unit-conversions:create", { fields: { item_id: itemId, unit_code: unitCode, factor_to_base: new DecimalLiteral(factor) } }, key),
    updateFactor: (id: string, expectedVersion: number, factor: string, key: string) =>
      run("item-unit-conversions:update", { id, expected_version: expectedVersion, fields: { factor_to_base: new DecimalLiteral(factor) } }, key),
    deactivate: (id: string, expectedVersion: number, reason: string, key: string) =>
      run("item-unit-conversions:deactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
    reactivate: (id: string, expectedVersion: number, reason: string, key: string) =>
      run("item-unit-conversions:reactivate", { id, expected_version: expectedVersion, reason_code: reason }, key),
  };
}
export type ItemConversionWrites = ReturnType<typeof createItemConversionWrites>;
