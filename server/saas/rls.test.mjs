import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { fixture } from './fixture.mjs';
import { install } from './install.mjs';
import { verifyConstraints } from './verify-constraints.mjs';

async function verifyRole(db) {
  const role = await db.query(`
    SELECT rolname FROM pg_roles WHERE rolname='saas_app' AND rolcanlogin AND NOT
      (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication
       OR pg_has_role(oid, 'saas_migrator', 'MEMBER')
       OR has_schema_privilege(oid, 'public', 'CREATE'))`);
  assert.equal(role.rowCount, 1, 'Expected a separate restricted saas_app login');
  const unsafe = await db.query(`
    SELECT relname FROM pg_class c
    WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND (
      relowner='saas_app'::regrole OR has_table_privilege('saas_app', c.oid, 'TRUNCATE,TRIGGER,REFERENCES')
      OR CASE WHEN relname='tenants' OR EXISTS (
        SELECT FROM pg_attribute WHERE attrelid=c.oid AND attname='tenantId' AND NOT attisdropped
      ) THEN NOT (relrowsecurity AND relforcerowsecurity AND has_table_privilege('saas_app',c.oid,'SELECT')
         AND EXISTS (SELECT FROM pg_policy WHERE polrelid=c.oid AND polname='tenant_scope'))
      ELSE has_table_privilege('saas_app',c.oid,'SELECT,INSERT,UPDATE,DELETE') END
    )`);
  assert.deepEqual(unsafe.rows, [], 'Check ownership, RLS and grants on every SaaS table');
}

async function begin(db, tenant) {
  await db.query('BEGIN');
  await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
}

async function checkVisible(db, tenant, topic) {
  assert.deepEqual((await db.query('SELECT id FROM tenants')).rows, [{ id: tenant }]);
  assert.deepEqual((await db.query('SELECT "tenantId" FROM education_organizations')).rows, [
    { tenantId: tenant },
  ]);
  assert.deepEqual((await db.query('SELECT id FROM test_topics')).rows, [{ id: topic }]);
}

async function checkEmpty(db, pid) {
  assert.equal((await db.query('SELECT pg_backend_pid() AS pid')).rows[0].pid, pid);
  assert.equal((await db.query('SELECT * FROM tenants')).rowCount, 0);
  assert.equal((await db.query('SELECT * FROM test_topics')).rowCount, 0);
  assert.equal((await db.query("UPDATE test_topics SET title='unscoped'")).rowCount, 0);
  assert.equal((await db.query('DELETE FROM test_topics')).rowCount, 0);
}

async function checkWrites(db, ids) {
  const { north, south, northTopic, southTopic, northVersion, northAttempt, secondQuestion } = ids;
  const insert = (id) =>
    db.query(`INSERT INTO test_topics ("tenantId", slug, title) VALUES ($1,'extra','Extra')`, [id]);
  await assert.rejects(insert(north), { code: '42501' });
  await begin(db, north);
  assert.equal((await insert(north)).rowCount, 1);
  assert.equal((await db.query('DELETE FROM test_topics WHERE id=$1', [southTopic])).rowCount, 0);
  assert.equal(
    (await db.query("UPDATE test_topics SET title='New' WHERE id=$1", [northTopic])).rowCount,
    1,
  );
  await db.query('ROLLBACK');
  const rejected = async (operation, code) => {
    await begin(db, north);
    await assert.rejects(operation, { code });
    await db.query('ROLLBACK');
  };
  await rejected(() => insert(south), '42501');
  await rejected(
    () =>
      db.query(
        `INSERT INTO test_topics ("tenantId", slug, title, "publishedVersionId")
      VALUES ($1,'other','Other test',$2)`,
        [north, northVersion],
      ),
    '23503',
  );
  await rejected(() => db.query('UPDATE test_topics SET "tenantId"=$1', [south]), '42501');
  await rejected(
    () =>
      db.query(
        `INSERT INTO test_topic_versions ("tenantId","topicId","versionNumber",title)
    VALUES ($1,$2,3,'Foreign')`,
        [north, southTopic],
      ),
    '23503',
  );
  await rejected(
    () =>
      db.query(
        `INSERT INTO test_student_answers
    ("tenantId","attemptId","versionId","questionId","questionTypeSnapshot","questionTitleSnapshot","answerPayload")
    VALUES ($1,$2,$3,$4,'SINGLE_CHOICE','Q1','"plan"')`,
        [north, northAttempt, northVersion, secondQuestion],
      ),
    '23503',
  );
}

test('T04 • PostgreSQL scopes concurrent and recycled app connections to one tenant', async (t) => {
  const { project, password, port, db } = fixture(t);
  await install({ project, password, demo: true });
  const appPassword = randomBytes(32).toString('hex');
  let ids;
  await db.connect();
  try {
    await verifyRole(db);
    // Negative control on this disposable database only. Rollback restores the real policy.
    await db.query('BEGIN');
    await db.query('ALTER TABLE test_student_answers DISABLE ROW LEVEL SECURITY');
    await assert.rejects(verifyRole(db), {
      code: 'ERR_ASSERTION',
      actual: [{ relname: 'test_student_answers' }],
    });
    await db.query('ROLLBACK');
    ids = await verifyConstraints(db);
    // Only the disposable cluster receives this temporary hex password.
    await db.query("ALTER ROLE saas_app PASSWORD '" + appPassword + "'");
  } finally {
    await db.end();
  }

  const { north, south, northTopic, southTopic } = ids;
  const config = {
    host: '127.0.0.1',
    port,
    database: 'saas_pilot',
    user: 'saas_app',
    password: appPassword,
    connectionTimeoutMillis: 10000,
  };
  const pool = new pg.Pool({ ...config, max: 1 });
  const other = new pg.Client(config);
  await other.connect();
  try {
    const first = await pool.connect();
    const pid = first.processID;
    try {
      assert.equal((await first.query('SELECT current_user')).rows[0].current_user, 'saas_app');
      await checkEmpty(first, pid);
      await checkWrites(first, ids);
      await Promise.all([begin(first, north), begin(other, south)]);
      await Promise.all([
        checkVisible(first, north, northTopic),
        checkVisible(other, south, southTopic),
      ]);
      await first.query('COMMIT');
      await checkVisible(other, south, southTopic);
      await other.query('COMMIT');
    } finally {
      first.release();
    }
    const next = await pool.connect();
    try {
      await checkEmpty(next, pid);
      await begin(next, south);
      await checkVisible(next, south, southTopic);
      await assert.rejects(next.query('SELECT * FROM users'), { code: '42501' });
      await next.query('ROLLBACK');
    } finally {
      next.release();
    }
    await checkEmpty(pool, pid);
  } finally {
    await Promise.all([pool.end(), other.end()]);
  }
});
