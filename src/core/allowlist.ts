// The only core commands this app may call. Everything else is refused before a request leaves the app.
// First slice: READ only. Master data writes are added deliberately, one resource at a time (see CLAUDE.md).
export const READ_COMMANDS = [
  "business-partners:list",
  "business-partners:get",
  "business-partners:search",
  "items:list",
  "items:get",
  "item-groups:list",
  "item-groups:get",
  "warehouses:list",
  "warehouses:get",
  "warehouse-locations:list",
  "warehouse-locations:get",
  "payment-terms:list",
  "payment-terms:get",
  "units:list",
  "tax-classes:list",
  "item-unit-conversions:list",
  "item-unit-conversions:get",
  "item-companies:list",
  "item-companies:get",
  "item-warehouses:list",
  "item-warehouses:get",
  "unit-conversions:list",
  "unit-conversions:get",
  // Context for the forms: the companies a warehouse belongs to, and the cost centres, profit centres and business units it can default to (read.config).
  "companies:list",
  "dimension-types:list",
  "dimension-values:list",
] as const;

// Writes, each deliberate and tested in tests/boundary.test.ts, all write.config: unit conversions (tenant level), warehouses and warehouse locations.
export const WRITE_COMMANDS = [
  "unit-conversions:create",
  "unit-conversions:update",
  "unit-conversions:deactivate",
  "unit-conversions:reactivate",
  "warehouses:create",
  "warehouses:update",
  "warehouses:deactivate",
  "warehouses:reactivate",
  "warehouse-locations:create",
  "warehouse-locations:update",
  "warehouse-locations:deactivate",
  "warehouse-locations:reactivate",
  // Items and item groups (write.config).
  "items:create",
  "items:update",
  "items:deactivate",
  "items:reactivate",
  "item-groups:create",
  "item-groups:update",
  "item-groups:deactivate",
  "item-groups:reactivate",
  // Item per company and item per warehouse (write.config).
  "item-companies:create",
  "item-companies:update",
  "item-companies:deactivate",
  "item-companies:reactivate",
  "item-warehouses:create",
  "item-warehouses:update",
  "item-warehouses:deactivate",
  "item-warehouses:reactivate",
  // Item-specific unit conversions (write.config).
  "item-unit-conversions:create",
  "item-unit-conversions:update",
  "item-unit-conversions:deactivate",
  "item-unit-conversions:reactivate",
  // Payment terms (write.config).
  "payment-terms:create",
  "payment-terms:update",
  "payment-terms:deactivate",
  "payment-terms:reactivate",
  // Partners are write.master.
  "business-partners:create",
  "business-partners:update",
  "business-partners:deactivate",
  "business-partners:reactivate",
] as const;

export type ReadCommand = (typeof READ_COMMANDS)[number];
export type WriteCommand = (typeof WRITE_COMMANDS)[number];
export type AllowedCommand = ReadCommand | WriteCommand;

const ALL = new Set<string>([...READ_COMMANDS, ...WRITE_COMMANDS]);
export const isAllowed = (c: string): c is AllowedCommand => ALL.has(c);
