// Applies supabase/migrations/*.sql, in file order, to the APP's own database. Each file in its own transaction.
// Usage (PowerShell):
//   $env:DATABASE_URL = "postgresql://postgres.<ref>:<password>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
//   npm run migrate -- --yes
// The password stays in your shell. It is never written to a file.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL first (see the header of scripts/migrate.mjs).");
  process.exit(1);
}
const u = new URL(url);
if (u.password.includes("[") || u.password === "") {
  console.error("DATABASE_URL still holds the placeholder or no password.");
  process.exit(1);
}
const ref = decodeURIComponent(u.username).split(".")[1] ?? "(unknown)";
console.log(`Target: project ${ref} on ${u.hostname}`);
if (!process.argv.includes("--yes")) {
  console.log("This must be the app's OWN Supabase project, never the core's. Run again with --yes to apply.");
  process.exit(0);
}

const dir = join(import.meta.dirname, "..", "supabase", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query("create table if not exists public.app_migrations (name text primary key, applied_at timestamptz not null default now())");
  await client.query("alter table public.app_migrations enable row level security");
  const done = new Set((await client.query("select name from public.app_migrations")).rows.map((r) => r.name));
  for (const f of files) {
    if (done.has(f)) { console.log(`skip   ${f}`); continue; }
    console.log(`apply  ${f}`);
    await client.query("begin");
    try {
      await client.query(readFileSync(join(dir, f), "utf8"));
      await client.query("insert into public.app_migrations (name) values ($1)", [f]);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback");
      throw e;
    }
  }
  console.log("Done.");
} finally {
  await client.end();
}
