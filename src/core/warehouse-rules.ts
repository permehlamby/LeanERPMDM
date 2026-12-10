// Input rules of the warehouse and location forms, as the core states them (field kinds Code, Text and Country; location types). The core still decides: these only
// stop an obviously wrong entry before it is sent, and say why in plain words.

export const LOCATION_TYPES = ["STANDARD", "TRANSIT", "QUARANTINE"] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const LOCATION_TYPE_LABEL: Record<LocationType, string> = {
  STANDARD: "Standard",
  TRANSIT: "Transit (værdisat, ikke disponibel)",
  QUARANTINE: "Karantæne",
};

export type Checked = { ok: true; value: string } | { ok: false; reason: string };

const text = (label: string, input: string, max: number): Checked => {
  const v = input.trim();
  if (!v) return { ok: false, reason: `${label} skal udfyldes.` };
  if (v.length > max) return { ok: false, reason: `${label}: højst ${max} tegn.` };
  return { ok: true, value: v };
};

export const checkCode = (input: string): Checked => text("Kode", input, 50);
export const checkName = (input: string): Checked => text("Navn", input, 100);

/** Two letters, upper case: the ISO country code the goods ship from. */
export function checkCountry(input: string): Checked {
  const v = input.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(v) ? { ok: true, value: v } : { ok: false, reason: "Land: to bogstaver, fx DK." };
}

/** Optional: empty means none (the core clears the field with null). */
export function checkAddress(input: string): { ok: true; value: string | null } | { ok: false; reason: string } {
  const v = input.trim();
  if (v.length > 500) return { ok: false, reason: "Adresse: højst 500 tegn." };
  return { ok: true, value: v || null };
}

export const isLocationType = (v: string): v is LocationType => (LOCATION_TYPES as readonly string[]).includes(v);
