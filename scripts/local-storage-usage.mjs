import { spawnSync } from "node:child_process";

const mode = process.env.INSTANTQUOTE_ENV ?? "local";
const database = URL.parse(process.env.INSTANTQUOTE_TEST_DB_URL ?? "");
const port = Number(database?.port);
if (mode !== "local" || !database || !["postgres:", "postgresql:"].includes(database.protocol)
  || database.hostname !== "127.0.0.1" || port < 20000 || port > 32767 || database.search || database.hash
  || !database.pathname.slice(1) || !database.username) {
  console.error("Storage usage requires InstantQuote's isolated local PostgreSQL connection.");
  process.exit(1);
}

// Aggregate object metadata without fetching files or exposing object names or workspace identifiers.
const sql = `
  begin read only;
  with logo_sizes as (
    select case when metadata ->> 'size' ~ '^[0-9]{1,18}$'
      then (metadata ->> 'size')::bigint end as bytes
    from storage.objects
    where bucket_id = 'workspace-logos'
  )
  select json_build_object(
    'logoObjects', count(*),
    'storedLogoBytes', coalesce(sum(bytes), 0),
    'objectsWithoutSize', count(*) filter (where bytes is null)
  )
  from logo_sizes;
  commit;
`;

const result = spawnSync("psql", ["--no-psqlrc", "-Atq", "-v", "ON_ERROR_STOP=1"], {
  input: sql, encoding: "utf8", timeout: 10000,
  env: {
    PATH: process.env.PATH, PGHOST: database.hostname, PGPORT: database.port,
    PGDATABASE: decodeURIComponent(database.pathname.slice(1)), PGUSER: decodeURIComponent(database.username),
    PGPASSWORD: decodeURIComponent(database.password), PGCONNECT_TIMEOUT: "5",
    PGOPTIONS: "-c statement_timeout=5000",
  },
});
if (result.error || result.status !== 0) {
  console.error("Storage usage could not be read. Check that the local backend and psql are available.");
  process.exit(1);
}
console.log(result.stdout.trim());
