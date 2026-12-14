// Input rules of the item and item group forms, as the core states them (InventoryFields.Item and ItemGroup, and the item checks in InventoryMasterCommands). The core
// still decides, among other things which fields are immutable once posted (CONFIG.IMMUTABLE_AFTER_POSTING): these only stop an obviously wrong entry.
import type { Checked } from "./warehouse-rules";

export const ITEM_TYPES = ["GOODS", "SERVICE", "NON_STOCK"] as const;
export const TRACKING_MODES = ["NONE", "LOT", "SERIAL"] as const;
export const ITEM_STATUSES = ["ACTIVE", "BLOCKED"] as const;
export const MAX_QUANTITY_SCALE = 6;

export const ITEM_TYPE_LABEL: Record<string, string> = { GOODS: "Vare (lagerført)", SERVICE: "Ydelse", NON_STOCK: "Ikke lagerført (forbrug)" };
export const TRACKING_LABEL: Record<string, string> = { NONE: "Ingen", LOT: "Parti", SERIAL: "Serienummer" };

const required = (label: string, input: string, max: number): Checked => {
  const v = input.trim();
  if (!v) return { ok: false, reason: `${label} skal udfyldes.` };
  if (v.length > max) return { ok: false, reason: `${label}: højst ${max} tegn.` };
  return { ok: true, value: v };
};
export type Optional = { ok: true; value: string | null } | { ok: false; reason: string };
const optional = (label: string, input: string, max: number): Optional => {
  const v = input.trim();
  if (v.length > max) return { ok: false, reason: `${label}: højst ${max} tegn.` };
  return { ok: true, value: v || null };
};

export const checkGroupCode = (v: string): Checked => required("Kode", v, 50);
export const checkGroupName = (v: string): Checked => required("Navn", v, 100);
export const checkItemNo = (v: string): Checked => required("Varenummer", v, 50);
export const checkItemName = (v: string): Checked => required("Navn", v, 200);
export const checkDescription = (v: string): Optional => optional("Beskrivelse", v, 1000);

/** Base units are three-letter codes of the platform's unit list. */
export function checkBaseUnit(v: string, known: readonly string[]): Checked {
  const u = v.trim().toUpperCase();
  if (!u) return { ok: false, reason: "Basisenhed skal vælges." };
  if (known.length > 0 && !known.includes(u)) return { ok: false, reason: `Ukendt enhed ${u}.` };
  return { ok: true, value: u };
}

/** Decimal places of base quantities: a whole number from 0 to 6 (0 for pieces, 3 for kilograms). */
export function checkScale(v: string): { ok: true; value: number } | { ok: false; reason: string } {
  const t = v.trim();
  if (!/^\d$/.test(t) || Number(t) > MAX_QUANTITY_SCALE) return { ok: false, reason: `Decimaler: et helt tal fra 0 til ${MAX_QUANTITY_SCALE}.` };
  return { ok: true, value: Number(t) };
}

/** Weight and volume: empty (none) or a decimal number of zero or more, with a point. */
export function checkAmount(label: string, v: string): Optional {
  const t = v.trim().replace(",", ".");
  if (!t) return { ok: true, value: null };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, reason: `${label}: et tal på 0 eller derover.` };
  return { ok: true, value: t };
}

/** A service and a non-stock item are not tracked; only a lot has an expiry date. Returns the reason, or null when the combination is allowed. */
export function trackingProblem(itemType: string, tracking: string, expiry: boolean): string | null {
  if (itemType !== "GOODS" && (tracking !== "NONE" || expiry)) return "En ydelse og en ikke-lagerført vare kan ikke spores.";
  if (expiry && tracking !== "LOT") return "Kun et parti har udløbsdato.";
  return null;
}

/** The identifier scheme needs the identifier. */
export const identifierProblem = (identifier: string, scheme: string): string | null =>
  scheme.trim() && !identifier.trim() ? "Identifikationsskemaet kræver en identifikator." : null;

export const checkCommodityCode = (v: string): Optional => optional("Varekode (toldtarif)", v, 20);
export const checkIdentifier = (v: string): Optional => optional("Identifikator", v, 50);
export const checkScheme = (v: string): Optional => optional("Skema", v, 50);
