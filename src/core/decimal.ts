/**
 * A decimal that must reach the core as an exact JSON number. The core reads a conversion factor as a decimal and refuses a string, while a JS float
 * could turn 0.0000001 into 1e-7. JSON.rawJSON (ES2025) writes the digits as typed; older engines fall back to a plain number.
 */
export class DecimalLiteral {
  constructor(public readonly text: string) {}
  toJSON(): unknown {
    const raw = (JSON as unknown as { rawJSON?: (s: string) => unknown }).rawJSON;
    return raw ? raw(this.text) : Number(this.text);
  }
}

export const MAX_FRACTION_DIGITS = 10; // the scale of a rate in the core
export const MAX_INTEGER_DIGITS = 9; // numeric(19,10)

export type FactorCheck = { ok: true; text: string } | { ok: false; reason: string };

/** A conversion factor as typed by a person: comma or point, more than 0, at most 10 decimals and 9 integer digits. Returns the normalised text. */
export function checkFactor(input: string): FactorCheck {
  const text = input.trim().replace(",", ".");
  if (!text) return { ok: false, reason: "Angiv en faktor." };
  if (!/^\d+(\.\d+)?$/.test(text)) return { ok: false, reason: "Faktoren skal være et tal, fx 0,01 eller 1000." };
  const [int, frac = ""] = text.split(".");
  if (frac.length > MAX_FRACTION_DIGITS) return { ok: false, reason: `Højst ${MAX_FRACTION_DIGITS} decimaler.` };
  if (int.replace(/^0+/, "").length > MAX_INTEGER_DIGITS) return { ok: false, reason: `Højst ${MAX_INTEGER_DIGITS} cifre før decimaltegnet.` };
  if (/^0*(\.0*)?$/.test(text)) return { ok: false, reason: "Faktoren skal være større end 0." };
  return { ok: true, text: frac ? `${int}.${frac}`.replace(/0+$/, "").replace(/\.$/, "") : int };
}

/** The core returns a factor with 10 decimals ("0.0100000000"): show it without the trailing zeros. */
export const trimDecimal = (s: unknown): string => {
  const t = String(s ?? "");
  return t.includes(".") ? t.replace(/0+$/, "").replace(/\.$/, "") : t;
};
