import type { ReactNode } from "react";
import { describeError } from "./hooks";

export function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  const lines = describeError(error);
  return (
    <div className="notice bad" role="alert">
      <strong>Det lykkedes ikke</strong>
      <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
    </div>
  );
}

export function Loading({ on }: { on: boolean }) {
  return on ? <p className="muted">Henter...</p> : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted">{children}</p>;
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
export const yearStartIso = () => `${new Date().getFullYear()}-01-01`;
