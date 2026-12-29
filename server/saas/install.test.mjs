import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fixture } from './fixture.mjs';
import { verifyConstraints } from './verify-constraints.mjs';

const cwd = import.meta.dirname;

test('T08 • two empty installs agree, retries preserve data, foreign schemas are refused', async (t) => {
  assert.ok(existsSync(cwd + '/compose.yaml'), 'Dedicated SaaS Compose file is required');
  const { install } = await import('./install.mjs');
  await assert.rejects(install({ project: 'ai_template', password: 'unused' }), /project/i);
  await assert.rejects(install({ password: '' }), /SAAS_POSTGRES_PASSWORD/);
  const a = fixture(t);
  const b = fixture(t);
  const apply = (target, demo = false) =>
    install({ project: target.project, password: target.password, demo });
  a.sql('CREATE TABLE unrelated(id integer)');
  await assert.rejects(apply(a), /empty|foreign|unknown/i);
  assert.equal(a.sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'"), '1');
  a.sql('DROP TABLE unrelated');
  await apply(a);
  assert.equal(a.sql('SELECT count(*) FROM tenants'), '0');
  assert.equal(a.sql('SELECT count(*) FROM users'), '0');
  const history = () =>
    a.sql(
      'SELECT migration_name, id FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name',
    );
  const applied = history();
  assert.deepEqual(
    applied.split(/\r?\n/).map((row) => row.split('|')[0]),
    readdirSync(cwd + '/prisma/migrations', { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(),
  );
  await apply(b, true);
  a.comparePrisma();
  assert.equal(a.schema(), b.schema());
  await apply(a, true);
  a.sql("UPDATE tenants SET name = 'Changed locally' WHERE slug='north'");
  await apply(a, true);
  assert.equal(a.sql('SELECT count(*) FROM tenants'), '2');
  assert.equal(a.sql('SELECT count(*) FROM education_organizations'), '2');
  assert.equal(a.sql("SELECT name FROM tenants WHERE slug='north'"), 'Changed locally');
  assert.equal(history(), applied);
  assert.equal(
    b.sql("SELECT string_agg(name, ',' ORDER BY slug) FROM tenants WHERE status='PENDING'"),
    'Север,Юг',
  );
  await b.db.connect();
  try {
    await verifyConstraints(b.db);
  } finally {
    await b.db.end();
  }
  a.sql("UPDATE _prisma_migrations SET checksum=repeat('0',64)");
  await assert.rejects(apply(a, true), /migration|checksum/i);
  b.sql('DELETE FROM saas_installation');
  await assert.rejects(apply(b), /installation|marker/i);
});
