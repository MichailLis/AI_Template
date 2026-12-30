import assert from 'node:assert/strict';
export async function verifyConstraints(db) {
  const query = (s, p = []) => db.query(s, p);
  const value = async (s, p = []) => (await query(s, p)).rows[0].id;
  const tenant = (slug) => value('SELECT id FROM tenants WHERE slug=$1', [slug]);
  const n = await tenant('north'),
    s = await tenant('south');
  const topic = (owner) =>
    value(
      "INSERT INTO test_topics (\"tenantId\",slug,title) VALUES ($1,'shared','Test') RETURNING id",
      [owner],
    );
  const a = await topic(n),
    b = await topic(s);
  await assert.rejects(topic(n), { code: '23505' });
  await assert.rejects(topic(null), { code: '23502' });
  const version = (owner, id, v) =>
    value(
      `INSERT INTO test_topic_versions ("tenantId","topicId","versionNumber",title,status) VALUES ($1,$2,$3,'Test','PUBLISHED') RETURNING id`,
      [owner, id, v],
    );
  await assert.rejects(version(s, a, 1), { code: '23503' });
  const v1 = await version(n, a, 1),
    v2 = await version(n, a, 2),
    other = await version(s, b, 1);
  const link = (owner, id, v, code) =>
    value(
      'INSERT INTO test_public_links ("tenantId","topicId","currentVersionId","shortCode") VALUES ($1,$2,$3,$4) RETURNING id',
      [owner, id, v, code],
    );
  const l = await link(n, a, v1, 'NORTH');
  await assert.rejects(link(s, b, other, 'NORTH'), { code: '23505' });
  const south = await link(s, b, other, 'SOUTH');
  const attempt = (owner, id, linkId, v) =>
    value(
      `INSERT INTO test_student_attempts ("tenantId","topicId","linkId","versionId","studentKeyHash","attemptNumber","resumeToken","consentVersion","consentTextSnapshot","operatorSnapshot","consentAcceptedAt")
    VALUES ($1,$2,$3,$4,'student-1',1,'unique-token','v1','synthetic','{}',now()) RETURNING id`,
      [owner, id, linkId, v],
    );
  const start = await attempt(n, a, l, v1);
  await assert.rejects(attempt(s, b, south, other), { code: '23505' });
  await query('UPDATE test_public_links SET "currentVersionId"=$1 WHERE "tenantId"=$2 AND id=$3', [
    v2,
    n,
    l,
  ]);
  const question = (v) =>
    value(
      `INSERT INTO test_questions ("tenantId","versionId",key,type,title,"order") VALUES ($1,$2,'Q1','SINGLE_CHOICE','Test',1) RETURNING id`,
      [n, v],
    );
  const answer = (v, q) =>
    query(
      `INSERT INTO test_student_answers ("tenantId","attemptId","versionId","questionId","questionTypeSnapshot","questionTitleSnapshot","answerPayload") VALUES ($1,$2,$3,$4,'SINGLE_CHOICE','Q1','"plan"')`,
      [n, start, v, q],
    );
  const first = await question(v1),
    second = await question(v2);
  await assert.rejects(answer(v1, second), { code: '23503' });
  await assert.rejects(answer(v2, second), { code: '23503' });
  await answer(v1, first);
  const staff = await value(
    "INSERT INTO users (email,password) VALUES ('staff@example.invalid','synthetic') RETURNING id",
  );
  const member = await value(
    'INSERT INTO memberships ("tenantId","userId") VALUES ($1,$2) RETURNING id',
    [n, staff],
  );
  await assert.rejects(
    query('INSERT INTO topic_assignments ("tenantId","membershipId","topicId") VALUES ($1,$2,$3)', [
      s,
      member,
      b,
    ]),
    { code: '23503' },
  );
  await assert.rejects(
    query('INSERT INTO link_assignments ("tenantId","membershipId","linkId") VALUES ($1,$2,$3)', [
      n,
      member,
      south,
    ]),
    { code: '23503' },
  );
  const invite = (token) =>
    query(
      `INSERT INTO invitations ("tenantId",email,kind,"tokenHash","expiresAt")
    VALUES ($1,'admin@example.invalid','INITIAL_ADMIN',$2,now()+interval '1 day')`,
      [n, token],
    );
  await invite('first');
  await assert.rejects(invite('parallel'), { code: '23505' });
  await query('UPDATE invitations SET "revokedAt"=now() WHERE "tenantId"=$1', [n]);
  await invite('replacement');
  const job = await value(
    `INSERT INTO jobs ("tenantId","operationId",kind,"attemptId")
    VALUES ($1,'op','STUDENT_ANALYSIS',$2) RETURNING id`,
    [n, start],
  );
  await assert.rejects(
    query(
      `INSERT INTO jobs ("tenantId","operationId",kind,"topicId")
    VALUES ($1,'wrong-kind','STUDENT_ANALYSIS',$2)`,
      [n, a],
    ),
    { code: '23514' },
  );
  await assert.rejects(
    query(
      `INSERT INTO tenant_files ("tenantId","jobId","storageKey",kind)
    VALUES ($1,$2,'test','TEMP')`,
      [s, job],
    ),
    { code: '23503' },
  );
  return {
    north: n,
    south: s,
    northTopic: a,
    southTopic: b,
    northVersion: v1,
    northAttempt: start,
    secondQuestion: second,
  };
}
