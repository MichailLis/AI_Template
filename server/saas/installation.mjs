import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const migrations = join(import.meta.dirname, 'prisma', 'migrations');

function verifyHistory(rows) {
  const local = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (!rows.length) throw new Error('Empty migration history');
  for (const [index, row] of rows.entries()) {
    if (!row.finished_at || row.rolled_back_at || row.migration_name !== local[index]) {
      throw new Error('Unknown or incomplete migration history');
    }
    const sql = readFileSync(join(migrations, local[index], 'migration.sql'), 'utf8');
    // Prisma accepts the same migration checked out with LF or CRLF.
    const lf = sql.replaceAll('\r\n', '\n');
    if (
      ![lf, lf.replaceAll('\n', '\r\n')].some(
        (text) => createHash('sha256').update(text).digest('hex') === row.checksum,
      )
    ) {
      throw new Error('SaaS migration checksum mismatch');
    }
  }
}

export async function inspectInstallation(db) {
  const {
    rows: [state],
  } = await db.query(`
    SELECT current_database() AS database, current_user AS role,
      to_regclass('public.saas_installation') AS marker,
      to_regclass('public._prisma_migrations') AS history,
      EXISTS (
        SELECT 1 FROM pg_namespace n
        WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
          AND (n.nspname <> 'public'
            OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace=n.oid)
            OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace=n.oid)
            OR EXISTS (SELECT 1 FROM pg_type WHERE typnamespace=n.oid))
      ) AS occupied`);
  if (state.database !== 'saas_pilot' || state.role !== 'saas_migrator') {
    throw new Error('Unknown SaaS database or role');
  }
  if (!state.occupied) return 'empty';
  if (!state.marker || !state.history)
    throw new Error('Unknown database. Expected an empty database or SaaS installation');
  const marker = await db.query('SELECT id FROM public.saas_installation');
  if (marker.rowCount !== 1 || marker.rows[0].id !== 'ai-template-saas-v1') {
    throw new Error('Invalid SaaS installation marker');
  }
  const history = await db.query(
    'SELECT migration_name, checksum, finished_at, rolled_back_at FROM public._prisma_migrations ORDER BY started_at, migration_name',
  );
  verifyHistory(history.rows);
  return 'installed';
}

export async function seedDemo(db) {
  // A single statement makes tenant/profile creation atomic. Never edit an existing tenant.
  await db.query(`
    WITH examples(slug, name) AS (
      VALUES ('north','Север'), ('south','Юг')
    ), added AS (
      INSERT INTO tenants(slug, name)
      SELECT slug, name FROM examples e
      WHERE NOT EXISTS (SELECT FROM tenants t WHERE t.slug=e.slug)
      ON CONFLICT (slug) DO NOTHING
      RETURNING id, name
    )
    INSERT INTO education_organizations("tenantId", name) SELECT id, name FROM added`);
}
