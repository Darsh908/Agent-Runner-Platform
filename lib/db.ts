import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __pgPool: Pool | undefined;
}

function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Missing DATABASE_URL env var.");
  }

  if (globalThis.__pgPool) return globalThis.__pgPool;

  const pool = new Pool({ connectionString });
  if (process.env.NODE_ENV !== "production") {
    globalThis.__pgPool = pool;
  }
  return pool;
}

export async function dbQuery<T = unknown>(
  text: string,
  params: readonly unknown[] = []
): Promise<{ rows: T[] }> {
  const pool = getPool();
  const result = await pool.query(text, params as unknown[]);
  return { rows: result.rows as T[] };
}

