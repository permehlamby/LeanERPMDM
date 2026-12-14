// Input rules of the item-per-company and item-per-warehouse forms, as the core states them (InventoryFields.ItemCompany and ItemWarehouse). The core still decides, among
// other things that the valuation method cannot change once the item has a stock document in the company.
export const VALUATION_METHODS = ["MOVING_AVERAGE", "FIFO"] as const;
export const VALUATION_LABEL: Record<string, string> = { MOVING_AVERAGE: "Glidende gennemsnit", FIFO: "FIFO (først ind, først ud)" };
export const AMOUNT_SCALE = 4;

export type Quantity = { ok: true; value: string | null } | { ok: false; reason: string };
/** Minimum and reorder quantity: empty (none) or a number of zero or more with at most 4 decimals. Returns the normalised text. */
export function checkQuantity(label: string, input: string): Quantity {
  const t = input.trim().replace(",", ".");
  if (!t) return { ok: true, value: null };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, reason: `${label}: et tal på 0 eller derover.` };
  if ((t.split(".")[1] ?? "").length > AMOUNT_SCALE) return { ok: false, reason: `${label}: højst ${AMOUNT_SCALE} decimaler.` };
  return { ok: true, value: t };
}
