import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import { verifyConstraints } from './verify-constraints.mjs';

const cwd = import.meta.dirname;
const password = randomBytes(22).toString('hex');
const env = {
  ...process.env,
  SAAS_POSTGRES_PASSWORD: password,
  DATABASE_URL: 'postgresql://unused@127.0.0.1:1/forbidden',
};

function fixture(t) {
  const project = 'ai_template_saas_test_' + randomBytes(8).toString('hex');
  const compose = (...args) =>
    execFileSync('docker', ['compose', '-p', project, '-f', 'compose.yaml', ...args], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const sql = (statement) =>
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'saas_migrator',
      '-d',
      'saas_pilot',
      '-v',
      'ON_ERROR_STOP=1',
      '-Atc',
      statement,
    ).trim();
  t.after(() => compose('down', '--volumes'));
  compose('up', '-d', '--wait', 'postgres');
  const port = Number(compose('port', 'postgres', '5432').trim().split(':')[1]);
  const db = new pg.Client({
    host: '127.0.0.1',
    port,
    user: 'saas_migrator',
    database: 'saas_pilot',
    password,
  });
  const schema = () =>
    compose(
      'exec',
      '-T',
      'postgres',
      'pg_dump',
      '--schema-only',
      '--no-owner',
      '--no-privileges',
      '-U',
      'saas_migrator',
      'saas_pilot',
    ).replace(/^\\(?:un)?restrict .*$/gm, '');
  function comparePrisma() {
    const prisma = join(
      dirname(createRequire(import.meta.url).resolve('prisma/package.json')),
      'build',
      'index.js',
    );
    execFileSync(
      process.execPath,
      [
        prisma,
        'migrate',
        'diff',
        '--config',
        'prisma.config.ts',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      {
        cwd,
        env: {
          ...env,
          SAAS_DATABASE_URL:
            'postgresql://saas_migrator:' + password + '@127.0.0.1:' + port + '/saas_pilot',
        },
        stdio: 'inherit',
      },
    );
  }
  return { project, sql, schema, db, comparePrisma };
}

test('T08 • two empty installs agree, retries preserve data, foreign schemas are refused', async (t) => {
  assert.ok(existsSync(cwd + '/compose.yaml'), 'Dedicated SaaS Compose file is required');
  const { install } = await import('./install.mjs');
  await assert.rejects(install({ project: 'ai_template', password }), /project/i);
  await assert.rejects(install({ password: '' }), /SAAS_POSTGRES_PASSWORD/);
  const a = fixture(t);
  const b = fixture(t);
  const apply = (target, demo = false) => install({ project: target.project, password, demo });
  a.sql('CREATE TABLE unrelated(id integer)');
  await assert.rejects(apply(a), /empty|foreign|unknown/i);
  assert.equal(a.sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'"), '1');
  a.sql('DROP TABLE unrelated');
  await apply(a);
  assert.equal(a.sql('SELECT count(*) FROM tenants'), '0');
  assert.equal(a.sql('SELECT count(*) FROM users'), '0');
  await apply(b, true);
  a.comparePrisma();
  assert.equal(a.schema(), b.schema());
  await apply(a, true);
  a.sql("UPDATE tenants SET name = 'Changed locally' WHERE slug='north'");
  await apply(a, true);
  assert.equal(a.sql('SELECT count(*) FROM tenants'), '2');
  assert.equal(a.sql('SELECT count(*) FROM education_organizations'), '2');
  assert.equal(a.sql("SELECT name FROM tenants WHERE slug='north'"), 'Changed locally');
  assert.equal(a.sql('SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL'), '1');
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
