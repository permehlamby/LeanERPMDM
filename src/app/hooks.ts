import { useCallback, useEffect, useRef, useState, type DependencyList } from "react";
import { CoreError } from "../core/client";

export interface Async<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/** Runs an async loader whenever deps change. A stale answer never overwrites a newer one. */
export function useAsync<T>(load: () => Promise<T>, deps: DependencyList, enabled = true): Async<T> {
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({ data: undefined, error: undefined, loading: enabled });
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    if (!enabled) {
      setState({ data: undefined, error: undefined, loading: false });
      return;
    }
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    load().then(
      (data) => mine === seq.current && setState({ data, error: undefined, loading: false }),
      (error) => mine === seq.current && setState({ data: undefined, error, loading: false }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

export interface CoreErrorLike {
  code: string;
  path?: string | null;
  params?: Record<string, unknown> | null;
}

/** One core error as a line: code, path and the parameters the core gives (for example the currency pair and date of a missing rate). */
export function formatCoreError(x: CoreErrorLike): string {
  const params = x.params ? Object.entries(x.params).filter(([, v]) => v != null && typeof v !== "object").map(([k, v]) => `${k}=${String(v)}`) : [];
  return `${x.code}${x.path ? ` (${x.path})` : ""}${params.length ? `: ${params.join(", ")}` : ""}`;
}

/** A core problem as readable lines: code, path and parameters. */
export function describeError(e: unknown): string[] {
  if (e instanceof CoreError) {
    const errs = (e.problem as { errors?: CoreErrorLike[] } | null)?.errors;
    if (errs?.length) return errs.map(formatCoreError);
    return [`Kernen svarede ${e.status}`];
  }
  // Supabase (PostgREST) errors are plain objects with message, details, hint and code.
  if (e && typeof e === "object") {
    const o = e as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [o.message, o.details, o.hint, o.code ? `(${String(o.code)})` : null].filter((x) => typeof x === "string" && x) as string[];
    if (parts.length) return [parts.join(" ")];
    try { return [JSON.stringify(e)]; } catch { /* fall through */ }
  }
  return [e instanceof Error ? e.message : String(e)];
}
