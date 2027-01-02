import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { hash } from 'argon2';
import { fixture } from './fixture.mjs';
import { install } from './install.mjs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import tsconfig from './tsconfig.json' with { type: 'json' };

function built(file) {
  const { rootDir, outDir } = tsconfig.compilerOptions;
  const here = import.meta.dirname;
  return import(pathToFileURL(resolve(here, outDir, relative(resolve(here, rootDir), here), file)));
}
const { createApi } = await built('api/app.js');
const { Jobs } = await built('api/jobs.js');
const { PrismaClient } = await built('.prisma/client/client.js');
const { WorkspaceContext } = await built('api/context.js');

test('T02/T04 • tenant jobs, restart, permission changes and private file delivery', async (t) => {
  const { db, project, port, password } = fixture(t);
  await install({ project, password, demo: true });
  await db.connect();
  const secret = randomBytes(24).toString('hex');
  const pass = randomBytes(20).toString('hex');
  const config = {
    host: '127.0.0.1',
    port,
    user: 'saas_app',
    password: secret,
    database: 'saas_pilot',
    max: 1,
  };
  let app;
  try {
    await db.query("ALTER ROLE saas_app PASSWORD '" + secret + "'");
    app = await createApi(config);
    await app.listen(0, '127.0.0.1');
    const api = (await app.getUrl()) + '/saas';
    const prisma = app.get(PrismaClient);
    const workspaces = app.get(WorkspaceContext);
    const query = async (sql, ...a) => (await db.query(sql, a)).rows;
    const one = async (...a) => (await query(...a))[0];
    const staff = await one(
      `INSERT INTO users (email,password,"emailVerifiedAt") VALUES ('staff@example.org',$1,now()) RETURNING id`,
      await hash(pass),
    );
    const login = await fetch(api + '/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-saas-client': '1' },
      body: JSON.stringify({ email: 'staff@example.org', password: pass }),
    });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const session = cookie.split('=')[1];
    const get = (slug, path) =>
      fetch(api + '/workspaces/' + slug + '/' + path, { headers: { cookie } });
    const grant = async (x, permission) =>
      query(
        `INSERT INTO membership_permissions ("tenantId","membershipId",permission) VALUES ($1,$2,$3)`,
        x.id,
        x.member,
        permission,
      );
    const remove = (x, permission) =>
      query(
        `DELETE FROM membership_permissions WHERE "tenantId"=$1 AND "membershipId"=$2 AND permission=$3`,
        x.id,
        x.member,
        permission,
      );
    async function seed(slug) {
      const { id } = await one(
        `UPDATE tenants SET status='ACTIVE',"activatedAt"=now() WHERE slug=$1 RETURNING id`,
        slug,
      );
      const { id: member } = await one(
        `INSERT INTO memberships ("tenantId","userId") VALUES ($1,$2) RETURNING id`,
        id,
        staff.id,
      );
      const { id: topic } = await one(
        `INSERT INTO test_topics ("tenantId",slug,title) VALUES ($1,'shared','Test') RETURNING id`,
        id,
      );
      const { id: v } = await one(
        `INSERT INTO test_topic_versions ("tenantId","topicId","versionNumber",title,status) VALUES ($1,$2,1,'Test','PUBLISHED') RETURNING id`,
        id,
        topic,
      );
      const { id: link } = await one(
        `INSERT INTO test_public_links ("tenantId","topicId","currentVersionId","shortCode") VALUES ($1,$2,$3,$4) RETURNING id`,
        id,
        topic,
        v,
        slug,
      );
      const { id: attempt } = await one(
        `INSERT INTO test_student_attempts ("tenantId","topicId","versionId","linkId","attemptNumber","studentKeyHash",status,"finishedAt","consentAcceptedAt","consentVersion","consentTextSnapshot","operatorSnapshot","resumeToken")
 VALUES ($1,$2,$3,$4,1,'student','COMPLETED',now(),now(),'1','synthetic','{}',$5) RETURNING id`,
        id,
        topic,
        v,
        link,
        'private-token-' + slug,
      );
      await query(
        `INSERT INTO link_assignments ("tenantId","membershipId","linkId") VALUES ($1,$2,$3)`,
        id,
        member,
        link,
      );
      const row = { id, slug, member, attempt, link, topic };
      for (const right of ['RETRY_ANALYSIS', 'EXPORT_REPORTS', 'VIEW_RESULTS'])
        await grant(row, right);
      return row;
    }
    const n = await seed('north'),
      s = await seed('south');
    let allowed = true;
    const policy = async () => allowed;
    const queue = new Jobs(prisma, policy);
    const enqueue = (who, spec) =>
      workspaces.run(session, who.slug, true, (ctx) => queue.enqueue(ctx, spec));
    const pdf = (x, operationId) => ({ kind: 'ATTEMPT_PDF', attemptId: x.attempt, operationId });
    const a = await enqueue(n, pdf(n, 'same')),
      b = await enqueue(s, pdf(s, 'same'));
    assert.deepEqual(await enqueue(n, pdf(n, 'same')), a);
    await assert.rejects(enqueue(n, pdf(s, 'other')));
    await assert.rejects(enqueue(n, { kind: 'LINK_XLSX', linkId: n.link, operationId: 'same' }));
    const render = {
      kind: 'ATTEMPT_PDF',
      prepare: async (_, job) => job.tenantId,
      execute: async (id) => Buffer.from('private-file-' + id),
    };
    const worker = new Jobs(prisma, policy);
    await assert.rejects(worker.run({ ...a, tenantId: s.id }, render));
    const results = await Promise.all([
      worker.run(a, render),
      worker.run(b, render),
      worker.run(a, render),
    ]);
    assert.equal(results.filter((x) => x === 'COMPLETED').length, 2);
    const file = async (ref) =>
      (
        await one(
          'SELECT id FROM tenant_files WHERE "tenantId"=$1 AND "jobId"=$2',
          ref.tenantId,
          ref.jobId,
        )
      ).id;
    const download = async (x, ref) => get(x.slug, 'files/' + (await file(ref)));
    assert.equal(await (await download(n, a)).text(), 'private-file-' + n.id);
    assert.equal((await download(s, a)).status, 404);
    const abandoned = await enqueue(n, pdf(n, 'abandoned'));
    const resumed = app.get(Jobs);
    assert.deepEqual(
      (await resumed.pending(n.id)).map((x) => x.ref),
      [abandoned],
    );
    assert.deepEqual(await resumed.pending(s.id), []);
    await assert.rejects(worker.run(abandoned, { ...render, kind: 'TEST_GENERATION' }));
    const started = Promise.withResolvers(),
      release = Promise.withResolvers();
    const old = worker.run(abandoned, {
      ...render,
      execute: async () => {
        started.resolve();
        await release.promise;
        return Buffer.from('stale');
      },
    });
    await Promise.race([started.promise, old.then(() => assert.fail('worker failed to start'))]);
    try {
      const [interrupted] = await resumed.pending(n.id);
      assert.equal(interrupted.status, 'RUNNING');
      assert.ok(interrupted.claimedBy);
      await assert.rejects(resumed.retry(abandoned));
      await resumed.retry(interrupted.ref, interrupted.claimedBy);
      assert.equal(await resumed.run(abandoned, render), 'COMPLETED');
    } finally {
      release.resolve();
    }
    assert.equal(await old, 'SKIPPED');
    assert.equal(await (await download(n, abandoned)).text(), 'private-file-' + n.id);
    await query('UPDATE tenant_files SET "expiresAt"=now() WHERE id=$1', await file(abandoned));
    assert.equal((await download(n, abandoned)).status, 404);
    await remove(n, 'VIEW_RESULTS');
    assert.equal((await download(n, a)).status, 403);
    assert.equal((await download(s, b)).status, 200);
    await grant(n, 'VIEW_SUMMARIES');
    const summary = await enqueue(n, {
      kind: 'LINK_XLSX',
      linkId: n.link,
      summaryOnly: true,
      operationId: 'summary',
    });
    assert.equal(await worker.run(summary, { ...render, kind: 'LINK_XLSX' }), 'COMPLETED');
    assert.equal((await download(n, summary)).status, 200);
    await remove(n, 'EXPORT_REPORTS');
    assert.equal((await download(n, summary)).status, 403);
    await grant(n, 'VIEW_RESULTS');
    const analysis = { kind: 'STUDENT_ANALYSIS', attemptId: n.attempt, operationId: 'analysis' };
    const job = await enqueue(n, analysis);
    let saves = 0;
    const handler = {
      kind: 'STUDENT_ANALYSIS',
      prepare: async (_, job) => job.attemptId,
      execute: async (id) => {
        // A second transaction can use the only pool connection during an external call.
        assert.equal(await prisma.tenantMembership.count(), 0);
        return 'private-answer-' + id;
      },
      save: async (tx, job, output) => {
        saves++;
        await tx.testStudentAnalysis.create({
          data: {
            tenantId: job.tenantId,
            attemptId: job.attemptId,
            status: 'READY',
            summary: { output },
          },
        });
      },
    };
    assert.equal(
      await worker.run(job, {
        ...handler,
        execute: async () => {
          throw new Error('private-error');
        },
      }),
      'FAILED',
    );
    assert.equal(await worker.run(job, handler), 'SKIPPED');
    await worker.retry(job);
    assert.equal(await new Jobs(prisma, policy).run(job, handler), 'COMPLETED');
    assert.equal(saves, 1);
    assert.equal(
      (await one('SELECT count(*)::int AS c FROM test_student_analyses WHERE "tenantId"=$1', s.id))
        .c,
      0,
    );
    const cancel = await enqueue(n, { ...analysis, operationId: 'cancel' });
    assert.equal(
      await worker.run(cancel, {
        ...handler,
        execute: async () => {
          await remove(n, 'RETRY_ANALYSIS');
          return 'private';
        },
      }),
      'CANCELLED',
    );
    assert.equal(saves, 1);
    await assert.rejects(enqueue(n, { ...analysis, operationId: 'again' }));
    const auto = await worker.automatic(n.id, { ...analysis, operationId: 'system' });
    allowed = false;
    assert.equal(await worker.run(auto, handler), 'CANCELLED');
    await assert.rejects(
      new Jobs(prisma).automatic(n.id, { ...analysis, operationId: 'no-authority' }),
    );
    assert.equal((await get('north', 'jobs/audit')).status, 403);
    await query(`UPDATE memberships SET role='ADMIN' WHERE id=$1`, n.member);
    const audit = await (await get('north', 'jobs/audit')).json();
    assert.ok(audit.some((entry) => entry.action === 'JOB_FAILED'));
    assert.ok(audit.every((entry) => entry.entityId !== String(b.jobId)));
    const entries = await query(`SELECT * FROM tenant_audit_events WHERE "entityType"='job'`);
    assert.doesNotMatch(JSON.stringify(entries), /private-|same|summaryOnlySecret/);
  } finally {
    await app?.close();
    await db.end();
  }
});
