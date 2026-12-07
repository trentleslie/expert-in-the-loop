import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "@shared/schema";

const { Pool } = pg;

type DbClient = ReturnType<typeof drizzle<typeof schema>>;

const initialUrl = process.env.DATABASE_URL;
if (!initialUrl) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

if (initialUrl.startsWith("pglite://") && process.env.NODE_ENV === "production") {
  throw new Error("pglite:// DATABASE_URL is forbidden in production");
}

export let pool: pg.Pool | null = null;
export let db: DbClient = undefined as unknown as DbClient;
export let isPgliteDb = initialUrl.startsWith("pglite://");
let dbInitialized = false;

if (!isPgliteDb) {
  pool = new Pool({ connectionString: initialUrl });
  db = drizzle(pool, { schema });
  dbInitialized = true;
}

/**
 * Initialize the database handle before handling requests.
 * For PostgreSQL URLs this is a synchronous no-op; for dev-only `pglite://` URLs
 * it lazily loads `@electric-sql/pglite` and creates the schema idempotently.
 */
export async function ensureDbReady(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error(
      "DATABASE_URL must be set. Did you forget to provision a database?",
    );
  }
  if (!dbUrl.startsWith("pglite://")) {
    return;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("pglite:// DATABASE_URL is forbidden in production");
  }
  if (dbInitialized && isPgliteDb) {
    return;
  }

  if (process.env.NODE_ENV !== "production") {
    await initTestPgliteDb(dbUrl.slice("pglite://".length));
  }
}

/**
 * Initialize or reset a dev/test PGlite database instance and bind `db` to it.
 */
export async function initTestPgliteDb(target = "memory"): Promise<{ db: DbClient }> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("initTestPgliteDb is forbidden in production");
  }
  const { mkdirSync } = await import("fs");
  const { dirname } = await import("path");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const { initPgliteSchema } = await import("./pgliteInit");

  const isMemory = target === "memory" || target === "";
  if (!isMemory) {
    mkdirSync(dirname(target), { recursive: true });
  }
  const client = new PGlite(isMemory ? undefined : target);
  await initPgliteSchema(client);
  db = drizzlePglite(client, { schema }) as unknown as DbClient;
  isPgliteDb = true;
  dbInitialized = true;
  return { db };
}
