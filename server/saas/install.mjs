import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { inspectInstallation, seedDemo } from './installation.mjs';

const cwd = import.meta.dirname;
const require = createRequire(import.meta.url);
const prisma = join(dirname(require.resolve('prisma/package.json')), 'build', 'index.js');

function target(project, password) {
  if (!password) throw new Error('SAAS_POSTGRES_PASSWORD is required');
  if (!/^ai_template_saas(?:_test_[a-f0-9]{16})?$/.test(project)) {
    throw new Error('Unknown Compose project');
  }
  const address = execFileSync(
    'docker',
    ['compose', '-p', project, '-f', 'compose.yaml', 'port', 'postgres', '5432'],
    { cwd, env: { ...process.env, SAAS_POSTGRES_PASSWORD: password }, encoding: 'utf8' },
  ).trim();
  if (!/^127\.0\.0\.1:[0-9]+$/.test(address) || address === '127.0.0.1:5432') {
    throw new Error('Expected the dedicated loopback port of the SaaS database');
  }
  const url = new URL('postgresql://saas_migrator@' + address + '/saas_pilot');
  url.password = password;
  return url.href;
}

export async function install({ project = 'ai_template_saas', password, demo = false }) {
  const url = target(project, password);
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10000 });
  await db.connect();
  try {
    await db.query("SELECT pg_advisory_lock(hashtext('ai-template-saas-install'))");
    await inspectInstallation(db);
    execFileSync(process.execPath, [prisma, 'migrate', 'deploy', '--config', 'prisma.config.ts'], {
      cwd,
      env: { ...process.env, SAAS_DATABASE_URL: url },
      stdio: 'inherit',
    });
    if ((await inspectInstallation(db)) !== 'installed')
      throw new Error('Missing SaaS installation marker');
    if (demo) await seedDemo(db);
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--demo')) {
    throw new Error('Usage: node server/saas/install.mjs [--demo]');
  }
  await install({ password: process.env.SAAS_POSTGRES_PASSWORD, demo: args.includes('--demo') });
}
