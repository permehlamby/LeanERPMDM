// Input rules of the payment terms form, as the core states them (MasterFields.PaymentTerms and the discount check). The core still decides.
import type { Checked } from "./warehouse-rules";

export const BASELINE_RULES = ["DOCUMENT_DATE", "POSTING_DATE", "END_OF_MONTH"] as const;
export const BASELINE_LABEL: Record<string, string> = {
  DOCUMENT_DATE: "Fakturadato",
  POSTING_DATE: "Bogføringsdato",
  END_OF_MONTH: "Ultimo måned",
};
export const MAX_DAYS = 32767;

const required = (label: string, input: string, max: number): Checked => {
  const v = input.trim();
  if (!v) return { ok: false, reason: `${label} skal udfyldes.` };
  if (v.length > max) return { ok: false, reason: `${label}: højst ${max} tegn.` };
  return { ok: true, value: v };
};
export const checkTermCode = (v: string): Checked => required("Kode", v, 50);
export const checkTermDescription = (v: string): Checked => required("Beskrivelse", v, 100);

export type Days = { ok: true; value: number } | { ok: false; reason: string };
/** A whole number of days, 0 to 32767. */
export function checkDays(label: string, input: string): Days {
  const t = input.trim();
  if (!/^\d{1,5}$/.test(t) || Number(t) > MAX_DAYS) return { ok: false, reason: `${label}: et helt antal dage fra 0 til ${MAX_DAYS}.` };
  return { ok: true, value: Number(t) };
}

export type Discount = { ok: true; days: number | null; pct: number | null } | { ok: false; reason: string };
/** Cash discount: days and percentage are both given or both empty; the percentage is more than 0 and at most 100, with at most 10 decimals. */
export function checkDiscount(daysInput: string, pctInput: string): Discount {
  const d = daysInput.trim(), p = pctInput.trim().replace(",", ".");
  if (!d && !p) return { ok: true, days: null, pct: null };
  if (!d || !p) return { ok: false, reason: "Rabatdage og rabatprocent skal begge udfyldes, eller begge være tomme." };
  const days = checkDays("Rabatdage", d);
  if (!days.ok) return days;
  if (!/^\d+(\.\d+)?$/.test(p)) return { ok: false, reason: "Rabatprocent: et tal, fx 2 eller 2,5." };
  const frac = p.split(".")[1] ?? "";
  if (frac.length > 10) return { ok: false, reason: "Rabatprocent: højst 10 decimaler." };
  const n = Number(p);
  if (!(n > 0 && n <= 100)) return { ok: false, reason: "Rabatprocent: over 0 og højst 100." };
  return { ok: true, days: days.value, pct: n };
}
