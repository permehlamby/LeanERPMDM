import { WRITE_COMMANDS, isAllowed, type AllowedCommand } from "./allowlist";

export interface CoreClientOptions {
  baseUrl: string; // CORE_API_URL
  getToken: () => Promise<string>; // the signed-in user's access token: the core audits the user, not the app
  fetchImpl?: typeof fetch;
}

export class CoreError extends Error {
  constructor(
    public status: number,
    public problem: unknown,
  ) {
    super(`Core ${status}`);
  }
}

/** Thin, allowlisted wrapper over POST /v1/{resource}:{verb}. */
export function createCoreClient(o: CoreClientOptions) {
  const f = o.fetchImpl ?? fetch;
  return async function call<TRes>(command: AllowedCommand, body: unknown, idempotencyKey?: string): Promise<TRes> {
    if (!isAllowed(command)) throw new Error(`Command not allowed in this app: ${command}`);
    const isWrite = (WRITE_COMMANDS as readonly string[]).includes(command);
    if (isWrite && !idempotencyKey) throw new Error("A change needs an idempotency key");
    const res = await f(`${o.baseUrl}/v1/${command}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${await o.getToken()}`,
        // The contract requires a key on every command; reads get a throwaway one.
        "Idempotency-Key": idempotencyKey ?? crypto.randomUUID(),
        "X-Source-System": "mdm-ui",
      },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new CoreError(res.status, json);
    return json as TRes;
  };
}
