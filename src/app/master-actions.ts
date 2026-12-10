import { useRef } from "react";
import type { Reads, MasterResource } from "../core/reads";
import type { MasterWrites } from "../core/writes";
import { rowOf, type Row } from "./master-view";
import { requireVersion, versionOf } from "./version";
import { describeError } from "./hooks";

/** One idempotency key per submitted form: a retry after a lost answer reuses it, a changed form gets a new one. */
export function useSubmitKey() {
  const ref = useRef<{ sig: string; key: string } | null>(null);
  return (signature: unknown): string => {
    const sig = JSON.stringify(signature);
    if (ref.current?.sig !== sig) ref.current = { sig, key: crypto.randomUUID() };
    return ref.current.key;
  };
}

/** The row as the core has it now, with its version: a change always starts from a fresh read. */
export async function freshRow(reads: Reads, resource: MasterResource, id: string): Promise<{ row: Row; version: number }> {
  const fresh = await reads.master(resource, id);
  return { row: rowOf(fresh), version: requireVersion(versionOf(fresh), "Rækken") };
}

/** Deactivate an active row, or reactivate an inactive one. One key per click. */
export async function toggleActive(reads: Reads, writes: MasterWrites, resource: MasterResource, id: string, active: boolean): Promise<void> {
  const { version } = await freshRow(reads, resource, id);
  const key = crypto.randomUUID();
  if (active) await writes.deactivate(id, version, "OBSOLETE", key);
  else await writes.reactivate(id, version, "REACTIVATED", key);
}

/** The core refuses to deactivate a row that something active still uses (CONFIG.REFERENCED). */
export const isReferencedError = (e: unknown): boolean => describeError(e).some((l) => l.startsWith("CONFIG.REFERENCED"));

export const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
