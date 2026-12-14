import type { components } from "./schema";
import type { AllowedCommand, ReadCommand } from "./allowlist";

type S = components["schemas"];

/** What createCoreClient returns: the command envelope of the core (status OK, result, warnings). */
export type CoreCall = <TRes>(command: AllowedCommand, body: unknown, idempotencyKey?: string) => Promise<TRes>;
interface Envelope<T> {
  status: "OK";
  result: T;
  warnings: S["Error"][];
}

/** Master resources that have both :list and :get in the contract. Rows are untyped JSON there, so screens read them generically. */
export const MASTER_RESOURCES = ["items", "item-groups", "warehouses", "warehouse-locations", "payment-terms", "unit-conversions", "item-unit-conversions", "item-companies", "item-warehouses"] as const;
export type MasterResource = (typeof MASTER_RESOURCES)[number];

/** The read side of the app: one typed function per allowed read command. Reads never change the core. */
export function createReads(call: CoreCall) {
  const read = async <T>(command: ReadCommand, body: unknown): Promise<T> => (await call<Envelope<T>>(command, body)).result;

  /** The core caps a page at 500 rows. Lists the screens need whole are read page by page. */
  const allPages = async <T>(page: (cursor: string | null) => Promise<{ items: T[]; page: { next_cursor?: string | null } }>): Promise<T[]> => {
    const out: T[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 200; guard++) {
      const p = await page(cursor);
      out.push(...p.items);
      cursor = p.page.next_cursor ?? null;
      if (!cursor) break;
    }
    return out;
  };

  return {
    /** Every row of a master resource, all pages. */
    allMaster: (resource: MasterResource, includeInactive: boolean) =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>(`${resource}:list` as ReadCommand, { include_inactive: includeInactive, limit: 500, cursor })),
    master: (resource: MasterResource, id: string) => read<unknown>(`${resource}:get` as ReadCommand, { id }),
    /** Context for the warehouse forms. Companies: the active ones; dimension values: all, filtered by the form. */
    companies: () => allPages<unknown>((cursor) => read<S["MasterRowList"]>("companies:list", { include_inactive: false, limit: 500, cursor })),
    dimensionTypes: () => allPages<unknown>((cursor) => read<S["MasterRowList"]>("dimension-types:list", { include_inactive: false, limit: 500, cursor })),
    dimensionValues: () => allPages<unknown>((cursor) => read<S["MasterRowList"]>("dimension-values:list", { include_inactive: false, limit: 500, cursor })),
    taxClasses: () => allPages<unknown>((cursor) => read<S["MasterRowList"]>("tax-classes:list", { include_inactive: false, limit: 500, cursor })),
    units: () => allPages<unknown>((cursor) => read<S["MasterRowList"]>("units:list", { include_inactive: true, limit: 500, cursor })),

    /** Partners. Personal data is requested only when the token carries read.pii; the core decides either way. */
    partners: (req: S["ListPartnersRequest"]) => read<S["PartnerList"]>("business-partners:list", req),
    partner: (id: string, includePii: boolean, includeRelations = false) =>
      read<unknown>("business-partners:get", { partner_id: id, include_pii: includePii, include_extensions: false, ...(includeRelations ? { include_relations: true } : {}) }),
    searchPartners: (req: S["SearchPartnersRequest"]) => read<S["PartnerList"]>("business-partners:search", req),
  };
}
export type Reads = ReturnType<typeof createReads>;
