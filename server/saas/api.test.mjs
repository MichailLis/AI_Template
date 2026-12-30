import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { hash } from 'argon2';
import { fixture } from './fixture.mjs';
import { install } from './install.mjs';

test('T02/T04 • live SaaS HTTP requests use scoped and revocable sessions', async (t) => {
  const { project, password, port, db } = fixture(t);
  await install({ project, password, demo: true });
  await db.connect();
  const appPassword = randomBytes(32).toString('hex');
  let app;
  try {
    await db.query("ALTER ROLE saas_app PASSWORD '" + appPassword + "'");
    const { createApi } = await import('./.prisma/build/api/app.js');
    app = await createApi({
      host: '127.0.0.1',
      port,
      user: 'saas_app',
      password: appPassword,
      database: 'saas_pilot',
      max: 2,
    });
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/saas';
    const request = async (cookie, method, path, body, status = 200) => {
      const response = await fetch(base + path, {
        method,
        headers: { cookie, 'content-type': 'application/json', 'x-saas-client': '1' },
        body: JSON.stringify(body),
      });
      const value = await response.json();
      assert.equal(
        response.status,
        status,
        method + ' ' + path + ' ' + JSON.stringify(value.error),
      );
      if (status >= 400) {
        assert.equal(value.success, false);
        assert.equal(typeof value.error.code, 'string');
        assert.equal(typeof value.error.message, 'string');
      }
      return { value, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    await request('', 'GET', '/auth/workspaces', undefined, 401);
    const secret = randomBytes(18).toString('hex');
    const encoded = await hash(secret);
    const accounts = {};
    for (const name of ['north', 'south', 'staff', 'platform']) {
      const email = name + '@example.org';
      const {
        rows: [account],
      } = await db.query(
        `INSERT INTO users (email,name,password,role,"emailVerifiedAt") VALUES ($1,$2,$3,$4,now()) RETURNING id`,
        [email, name, encoded, name === 'platform' ? 'ADMIN' : 'USER'],
      );
      const { cookie } = await request('', 'POST', '/auth/login', { email, password: secret });
      assert.ok(cookie);
      accounts[name] = { ...account, cookie };
    }
    const call = (who, method, path, body, status) =>
      request(accounts[who].cookie, method, path, body, status).then((r) => r.value);
    const list = (who) => call(who, 'GET', '/auth/workspaces');
    assert.deepEqual((await list('platform')).workspaces, []);
    await call('staff', 'GET', '/admin/platform/workspaces', undefined, 403);
    const tenants = await call('platform', 'GET', '/admin/platform/workspaces');
    assert.equal(tenants.length, 2);
    for (const slug of ['north', 'south']) {
      const { token } = await call(
        'platform',
        'POST',
        '/admin/platform/workspaces/' + slug + '/initial',
        { email: slug + '@example.org' },
        201,
      );
      assert.deepEqual(await call(slug, 'POST', '/auth/accept', { token }), { slug });
    }
    const ws = (who, slug, method, tail, body, status) =>
      call(who, method, '/workspaces/' + slug + '/' + tail, body, status);
    await ws('platform', 'north', 'GET', 'staff', undefined, 404);
    await ws('north', 'south', 'GET', 'topics', undefined, 404);
    const create = (slug) => ws(slug, slug, 'POST', 'topics', { slug: 'same', title: slug }, 201);
    const [n, s] = await Promise.all([create('north'), create('south')]);
    for (const method of ['GET', 'PATCH', 'DELETE'])
      await ws(
        'north',
        'north',
        method,
        'topics/' + s.id,
        method === 'PATCH' ? { title: 'Other', revision: 1 } : undefined,
        404,
      );
    for (const op of ['archive', 'restore'])
      await ws('north', 'north', 'POST', 'topics/' + s.id + '/' + op, {}, 404);
    assert.equal((await ws('south', 'south', 'GET', 'topics/' + s.id)).title, 'south');
    const other = await exerciseResources(db, ws, request, n, s);
    const grant = { permissions: ['EDIT_TESTS'], topics: [n.id], links: [] };
    const invitation = await ws(
      'north',
      'north',
      'POST',
      'invitations',
      { email: 'staff@example.org', access: grant },
      201,
    );
    await call('staff', 'POST', '/auth/accept', { token: invitation.token });
    const ro = await ws('staff', 'north', 'GET', 'staff');
    assert.equal(ro.members.length, 1);
    assert.equal(ro.selfId, ro.members[0].id);
    assert.equal(ro.userId, accounts.staff.id);
    await ws('staff', 'north', 'GET', 'topics/' + n.id);
    const foreign = 'topics/' + s.id;
    await ws('staff', 'north', 'GET', foreign, undefined, 404);
    await ws('staff', 'north', 'GET', foreign + '/questions', undefined, 404);
    await ws('staff', 'north', 'POST', foreign + '/archive', {}, 404);
    await ws('staff', 'north', 'POST', 'links', { topicId: s.id }, 404);
    await ws('staff', 'north', 'GET', 'attempts?linkId=' + other.link.id, undefined, 404);
    await ws('staff', 'north', 'DELETE', 'attempts/' + other.id, undefined, 404);
    await ws('staff', 'north', 'GET', 'attempts', undefined, 403);
    const change = {
      membershipId: ro.selfId,
      revision: ro.members[0].revision,
      action: 'edit',
      access: { ...grant, permissions: [] },
    };
    await ws('staff', 'north', 'PATCH', 'members', change, 403);
    await ws('north', 'north', 'PATCH', 'members', change);
    await ws('north', 'north', 'PATCH', 'members', change, 409);
    await ws('staff', 'north', 'GET', 'topics/' + n.id, undefined, 403);
    for (let i = 0; i < 5; i++) {
      await Promise.all(
        ['north', 'south'].map(async (slug) => {
          const topics = await ws(slug, slug, 'GET', 'topics');
          assert.deepEqual(
            topics.map((topic) => topic.title),
            [slug],
          );
        }),
      );
    }
    await call('staff', 'POST', '/auth/logout', {});
    await call('staff', 'GET', '/auth/workspaces', undefined, 401);
    await db.query('UPDATE users SET "sessionsRevokedAt"=clock_timestamp() WHERE id=$1', [
      accounts.north.id,
    ]);
    await ws('north', 'north', 'GET', 'topics', undefined, 401);
  } finally {
    await app?.close();
    await db.end();
  }
});

async function exerciseResources(db, ws, request, n, s) {
  const north = (method, tail, body, status) => ws('north', 'north', method, tail, body, status);
  const q = 'topics/' + n.id + '/questions';
  const input = { revision: 1, key: 'q1', type: 'OPEN_TEXT', title: 'Question' };
  const {
    questions: [a],
  } = await north('POST', q, input, 201);
  const {
    questions: [b],
  } = await ws('south', 'south', 'POST', 'topics/' + s.id + '/questions', input, 201);
  await north('PATCH', q + '/' + b.id, { revision: 2, title: 'Other' }, 404);
  await north('DELETE', q + '/' + b.id, { revision: 2 }, 404);
  await north('PATCH', q + '/' + a.id, { revision: 1, title: 'Stale' }, 409);
  await north('PATCH', q + '/' + a.id, { revision: 2, title: 'New' });
  await north('DELETE', q + '/' + a.id, { revision: 3 });
  assert.equal((await north('GET', q)).questions.length, 0);
  const extra = await north('POST', 'topics', { slug: 'extra', title: 'Extra' }, 201);
  await north('PATCH', 'topics/' + extra.id, { title: 'Rename', revision: 1 });
  await north('POST', 'topics/' + extra.id + '/archive', {}, 201);
  await north('POST', 'topics/' + extra.id + '/restore', {}, 201);
  await north('DELETE', 'topics/' + extra.id);
  await north('GET', 'topics/' + extra.id, undefined, 404);

  async function published(slug, topic) {
    const {
      rows: [tenant],
    } = await db.query('SELECT id FROM tenants WHERE slug=$1', [slug]);
    await db.query(`UPDATE test_topic_versions SET status='PUBLISHED' WHERE id=$1`, [
      topic.draftVersionId,
    ]);
    await db.query(
      'UPDATE test_topics SET "publishedVersionId"="draftVersionId","draftVersionId"=NULL WHERE id=$1',
      [topic.id],
    );
    const link = await ws(slug, slug, 'POST', 'links', { topicId: topic.id }, 201);
    const token = randomBytes(24).toString('hex');
    const {
      rows: [attempt],
    } = await db.query(
      `INSERT INTO test_student_attempts
   ("tenantId","topicId","linkId","versionId","attemptNumber","studentKeyHash","consentAcceptedAt","consentVersion","consentTextSnapshot","operatorSnapshot","resumeToken")
   VALUES ($1,$2,$3,$4,1,'same-student',now(),'v1','synthetic','{}',$5) RETURNING id`,
      [tenant.id, topic.id, link.id, topic.draftVersionId, token],
    );
    return { link, token, id: attempt.id };
  }
  const first = await published('north', n),
    other = await published('south', s);
  const path = '/t/' + first.link.shortCode;
  assert.deepEqual((await request('', 'GET', path)).value, { title: 'north' });
  assert.deepEqual((await request('', 'POST', path + '/resume', { token: first.token })).value, {
    title: 'north',
    status: 'IN_PROGRESS',
    versionNumber: 1,
  });
  await request('', 'POST', path + '/resume', { token: other.token }, 404);
  const foreign = 'links/' + other.link.id;
  for (const method of ['GET', 'PATCH', 'DELETE'])
    await north(method, foreign, method === 'PATCH' ? { isActive: false } : undefined, 404);
  for (const action of ['archive', 'restore']) await north('POST', foreign + '/' + action, {}, 404);
  await north('POST', 'links', { topicId: s.id }, 404);
  await north('GET', 'attempts/' + other.id, undefined, 404);
  await north('GET', 'attempts/' + other.id + '/history', undefined, 404);
  await north('DELETE', 'attempts/' + other.id, undefined, 404);
  const history = await north('GET', 'attempts/' + first.id + '/history');
  assert.deepEqual(
    history.map((entry) => entry.id),
    [first.id],
  );
  assert.ok(!('resumeToken' in history[0]));
  await north('POST', 'links/' + first.link.id + '/archive', {}, 201);
  await request('', 'GET', path, undefined, 404);
  await north('POST', 'links/' + first.link.id + '/restore', {}, 201);
  await north('DELETE', 'attempts/' + first.id);
  await request('', 'POST', path + '/resume', { token: first.token }, 404);
  await north('DELETE', 'links/' + first.link.id);
  return other;
}
