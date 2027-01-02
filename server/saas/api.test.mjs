import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { apiFixture } from './api-fixture.mjs';

test('T02/T04 • live SaaS HTTP requests use scoped and revocable sessions', async (t) => {
  const { db, request, accounts, call, ws } = await apiFixture(t);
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
