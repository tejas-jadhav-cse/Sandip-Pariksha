/**
 * `pnpm db:size` (v2 §7): every table's row count, total size including its
 * indexes and TOAST, and the average bytes per row.
 *
 * Exact counts (`count(*)`), not the planner's estimate: on a small dev
 * database the estimate is often 0 or -1, and the point of the report is the
 * per-row figure the yearly projection is built on.
 */
import {PrismaClient} from '@prisma/client';

if (!process.env.DATABASE_URL) process.loadEnvFile();

const prisma = new PrismaClient();

async function main() {
  const tables = await prisma.$queryRaw<{name: string; bytes: bigint}[]>`
    SELECT c.relname AS name, pg_total_relation_size(c.oid) AS bytes
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY pg_total_relation_size(c.oid) DESC`;

  const rows: {table: string; rows: number; bytes: number}[] = [];
  for (const table of tables) {
    const counted = await prisma.$queryRawUnsafe<{n: bigint}[]>(
      `SELECT count(*) AS n FROM "${table.name.replace(/"/g, '""')}"`,
    );
    rows.push({table: table.name, rows: Number(counted[0]?.n ?? 0), bytes: Number(table.bytes)});
  }

  const total = rows.reduce((sum, row) => sum + row.bytes, 0);
  const pad = (value: string, width: number, right = false) =>
    right ? value.padStart(width) : value.padEnd(width);
  const size = (bytes: number) =>
    bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} kB`;

  console.log(`${pad('table', 26)}${pad('rows', 10, true)}${pad('total size', 12, true)}${pad('bytes/row', 11, true)}`);
  for (const row of rows) {
    console.log(
      `${pad(row.table, 26)}${pad(String(row.rows), 10, true)}${pad(size(row.bytes), 12, true)}${pad(
        row.rows > 0 ? String(Math.round(row.bytes / row.rows)) : '—',
        11,
        true,
      )}`,
    );
  }
  console.log(`${pad('TOTAL', 26)}${pad('', 10)}${pad(size(total), 12, true)}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
