# mdm-ui

Master data app (Danish UI, Implement look) on top of the LeanCoreERP core: partners, items, item groups, warehouses and locations, payment terms, unit conversions, units. Independent of finance-ui's data; it only shares the login project with it.

## The core is a black box (hard rules)
Same rules as finance-ui:
- Talk to the core ONLY over HTTP, as described in `contract/openapi.json` (POST /v1/{resource}:{verb}).
- NEVER read or write the core database. No SQL against it, no migrations for it, no core DB URL, service key or anon key anywhere (code, .env, tests).
- NEVER import code from, or reference paths in, the core repo. Do not open that folder.
- Only commands in `src/core/allowlist.ts` may be called. Adding one is a deliberate, reviewed change: it must exist in the contract, reads need `read.*`, writes need `write.master` or `write.config`. `tests/boundary.test.ts` enforces this.
- If the core lacks something the app needs, STOP and write it down as a request for the core. Do not work around it.

## Shared Supabase (login and rights)
- The app uses the SAME Supabase project as finance-ui for Auth and `app_user_access`. It has no data tables of its own: the core is the source of truth for all master data. Cache nothing that can be re-read.
- One grant per user and app: `app_user_access (user_id, app_code)`. The grant for `mdm-ui` is bounded in the table to `read.config`, `read.pii`, `write.config`, `write.master`.
- The token holds ONE app_code. After login the app calls rpc `bind_session_to_app('mdm-ui')` and refreshes the token (`src/app/access.ts`); the access token hook picks the grant by session id. A session that is not bound gets `finance-ui`, so finance-ui is unaffected. Migration: `supabase/migrations/mdm_0001_shared_access.sql` (prefix `mdm_` because the migration log table `app_migrations` is shared). finance-ui's migrations folder does not contain it: note it there if you add a finance-ui migration that touches `app_user_access`.
- The app runs as the signed-in user: their JWT is the bearer token to the core, so the core audits the person. Header `X-Source-System: mdm-ui`. Registration in the core (`apps:register`) is NOT needed for master data reads and writes: the core raises `APP.NOT_REGISTERED` only in `events:*`, `extensions:*` and `extension-definitions:*` (read from the core's code, not tested here). Register `mdm-ui` only if the app later uses the change feed or extensions; that needs `apps.manage`, which an app grant cannot hold, and a core started with a dev key instead of the Supabase authority (the core accepts one or the other).
- Core has no CORS: browser calls go to `/core`, forwarded by the Vite dev proxy (port 5174, so it runs beside finance-ui on 5173). Do not "fix" that by changing the core.

## Personal data
Partner names and addresses need `read.pii` in the token (the core logs those reads). Without it the partner screen shows codes, flags and status only. Never request PII unless the token holds it.

## What is built (first slice, read only)
- Login, session binding, tabs: Partnere, Varer, Varegrupper, Lagre, Lagerlokationer, Betalingsbetingelser, Enhedsomregninger, Enheder.
- Rows of items, groups, warehouses, locations, payment terms and conversions are untyped JSON in the contract, so `src/screens/MasterList.tsx` derives columns from the rows (`src/app/master-view.ts`) instead of guessing field names. Typed forms come with the write slice, once the field names are checked against a running core.
- Not verified: against a running core and the shared Supabase (nothing here has run end to end).

## Writes
Built: unit conversions (`unit-conversions:create/update/deactivate/reactivate`, `write.config`; `src/screens/UnitConversions.tsx`, `src/core/writes.ts`). Only the factor can change; the pair is the identity. The factor goes to the core as an exact JSON number (`DecimalLiteral`, JSON.rawJSON): the core refuses a string, and a float can turn 0.0000001 into 1e-7. Buttons need `write.config` in the token; the core decides anyway. Not verified against a running core: field names of the unit-conversions rows (`unit_conversion_id`, `from_unit`, `to_unit`, `factor`, `active`) come from the core's schema, and the deactivate reason codes (`OBSOLETE`, `REACTIVATED`) are free text up to 50 characters.

Built: warehouses and warehouse locations (`warehouses:*`, `warehouse-locations:*`, `write.config`; `src/screens/Warehouses.tsx`, `Locations.tsx`, `src/core/warehouse-rules.ts`, `createMasterWrites` in `src/core/writes.ts`). The forms follow the core's field rules (code up to 50, name up to 100, country two letters, address up to 500, location types STANDARD/TRANSIT/QUARANTINE). A new warehouse needs a company; its default cost centre, profit centre and business unit are values of the standard dimension types (read.config: `companies:list`, `dimension-types:list`, `dimension-values:list`, added to the allowlist for this). A location takes its company from its warehouse. Update sends only changed fields (null clears the optional ones). The core refuses to deactivate a warehouse with active locations or item warehouses (CONFIG.REFERENCED); the screen shows the core's answer. Not verified against a running core: row field names (warehouse_id, company_id, code, name, country_code, address, default_*_id, location_id, location_code, location_type) come from the core's schema, and dimension types/values and companies rows use the shapes finance-ui reads. The core does not yet enforce that a location type is fixed once stock has moved.

Built: partners (`business-partners:create/update/deactivate/reactivate`, `write.master`; `src/screens/Partners.tsx`, `PartnerForm.tsx`, `src/core/partner-rules.ts`, `createPartnerWrites`). Create sends partner (code, kind, customer/supplier flags), pii (legal name and country required; field maxima from `MasterFields.Pii`) and optionally one relation to a company (flags, payment terms, status). Code and kind are create-only in the form (not verified whether the core allows changing them). Edit changes the flags, and personal data only when the token holds `read.pii` (without it the current values cannot be read, so the form does not offer them; pii is sent as null = untouched). Limits, because the contract has no read of relations or tax registrations: existing relations cannot be changed, and `partner-tax-registrations` and credit limits are not built. A request to the core for those two reads is open. Not verified against a running core: request shape of relations (`company_id`, `fields`), and row field names (`partner_id`, `partner_code`, `status`, `payment_terms_id`, `description`).

Next, one resource at a time, each added to the allowlist with a test: items, item groups and the rest (`write.config`); partner relations and tax registrations once the core can read them. Pattern from finance-ui: fresh read for `row_version`, send only changed fields, one idempotency key per submitted form, buttons hidden without the permission (the core decides anyway).

## Updating the contract
Copy `api/openapi.json` from the core deliberately, note the core commit in `contract/CORE_COMMIT.txt`, run `npm run gen:types` and `npm test`. Never edit the contract by hand.
