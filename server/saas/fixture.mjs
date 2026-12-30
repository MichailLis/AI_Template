import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import pg from 'pg';

const cwd = import.meta.dirname;
const password = randomBytes(22).toString('hex');
const env = {
  ...process.env,
  SAAS_POSTGRES_PASSWORD: password,
  DATABASE_URL: 'postgresql://unused@127.0.0.1:1/forbidden',
};

export function fixture(t) {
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
  return { project, password, port, sql, schema, db, comparePrisma };
}
