import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiFixture } from './api-fixture.mjs';

const profile = {
  studentName: 'Марина',
  studentLastInitial: 'И',
  groupOrClass: 'ИС-21',
  consentAccepted: true,
};

test('T05 • only the public fields of a pinned question can be read and answered', async (t) => {
  const { db, request, ws } = await apiFixture(t);
  const post = (path, body) => ws('north', 'north', 'POST', path, body, 201);
  const topic = await post('topics', { slug: 'public', title: 'Проба' });
  await db.query(
    `WITH q AS (
       INSERT INTO test_questions ("tenantId","versionId","key","title","type","order",settings)
       SELECT "tenantId",id,'choice','Выбор','SINGLE_CHOICE',1,'{"secret":123}'
       FROM test_topic_versions WHERE id=$1 RETURNING *
     )
     INSERT INTO test_question_options ("tenantId","versionId","questionId",key,label,value,"order",weight)
     SELECT q."tenantId",q."versionId",q.id,o.* FROM q
     CROSS JOIN (VALUES ('yes','Да','private',1,12),('no','Нет','internal',2,5)) o`,
    [topic.draftVersionId],
  );
  await db.query(
    `INSERT INTO test_questions ("tenantId","versionId","key","title","type","order",settings)
     SELECT "tenantId",id,'level','Уровень','SLIDER',2,'{"min":0,"max":10,"step":2,"secret":123}'
     FROM test_topic_versions WHERE id=$1`,
    [topic.draftVersionId],
  );
  await db.query(
    `WITH q AS (
       INSERT INTO test_questions ("tenantId","versionId","key","title","type","order",settings)
       SELECT "tenantId",id,'multi','Несколько','MULTI_CHOICE',3,'{"maxChoices":2,"secret":123}'
       FROM test_topic_versions WHERE id=$1 RETURNING *
     )
     INSERT INTO test_question_options ("tenantId","versionId","questionId",key,label,value,"order")
     SELECT q."tenantId",q."versionId",q.id,i::text,i::text,i::text,i FROM q, generate_series(1,3) i`,
    [topic.draftVersionId],
  );
  await post('topics/' + topic.id + '/publish', { revision: 1 });
  const link = await post('links', { topicId: topic.id });
  const path = '/t/' + link.shortCode;
  const student = (action, data, status) =>
    request('', 'POST', path + '/' + action, data, status).then((r) => r.value);
  const { value: consent } = await request('', 'GET', path + '/consent');
  const data = { ...profile, consentVersion: consent.consentVersion };
  await student('start', { ...data, consentAccepted: false }, 400);
  await student('start', { ...data, tenantId: 1 }, 400);
  const { token, revision, questions } = await student('start', data);
  assert.deepEqual(questions, [
    {
      key: 'choice',
      type: 'SINGLE_CHOICE',
      title: 'Выбор',
      required: true,
      options: [
        { key: 'yes', label: 'Да' },
        { key: 'no', label: 'Нет' },
      ],
    },
    {
      key: 'level',
      type: 'SLIDER',
      title: 'Уровень',
      required: true,
      options: [],
      min: 0,
      max: 10,
      step: 2,
    },
    {
      key: 'multi',
      type: 'MULTI_CHOICE',
      title: 'Несколько',
      required: true,
      maxChoices: 2,
      options: ['1', '2', '3'].map((key) => ({ key, label: key })),
    },
  ]);
  const choice = { questionKey: 'choice', choices: ['yes'] };
  for (const answers of [
    [{ questionKey: 'choice', choices: ['private'] }],
    [{ questionKey: 'choice', choices: ['yes', 'no'] }],
    [{ questionKey: 'level', number: 9 }],
    [{ questionKey: 'level', number: 12 }],
    [{ questionKey: 'unknown', text: 'x' }],
    [{ questionKey: 'multi', choices: ['1', '1'] }],
    [{ questionKey: 'multi', choices: ['1', '2', '3'] }],
    [choice, choice],
    [{ ...choice, text: 'x' }],
  ])
    await student('save', { token, revision, answers }, 400);
  await student('finish', { token, revision }, 400);
  await student('save', { token, revision, answers: [choice] });
  const level = { questionKey: 'level', number: 0 };
  const multi = { questionKey: 'multi', choices: ['1', '3'] };
  await student('save', { token, revision: revision + 1, answers: [multi, level] });
  assert.deepEqual((await student('session', { token })).answers, [choice, level, multi]);
  await student('save', { token, revision: revision + 2, answers: [{ questionKey: 'choice' }] });
  assert.deepEqual((await student('session', { token })).answers, [level, multi]);
  await student('finish', { token, revision: revision + 3 }, 400);
  await student('save', { token, revision: revision + 3, answers: [choice] });
  await student('finish', { token, revision: revision + 4 });
});

test('T05 • switching a live link preserves answers, consent and completion on the original version', async (t) => {
  const { db, request, ws, app } = await apiFixture(t);
  const post = (path, body) => ws('north', 'north', 'POST', path, body, 201);
  const topic = await post('topics', { slug: 'test', title: 'Проба' });
  const base = 'topics/' + topic.id;
  const q = base + '/questions';
  const added = await post(q, { revision: 1, key: 'q1', title: 'Исходный', type: 'OPEN_TEXT' });
  const key = added.questions[0].key;
  const v1 = await post(base + '/publish', { revision: added.revision });
  const link = await post('links', { topicId: topic.id });
  const path = '/t/' + link.shortCode;
  const student = (action, data, status) =>
    request('', 'POST', path + '/' + action, data, status).then((r) => r.value);
  const consent = (await request('', 'GET', path + '/consent')).value;
  const data = { ...profile, consentVersion: consent.consentVersion };
  const initial = await student('start', data);
  const { token, revision } = initial;
  assert.equal(initial.versionNumber, 1);
  assert.match(consent.consentText, /Север/);
  await student('start', data, 409);
  const attempt = async () =>
    (
      await db.query(
        'SELECT "versionId", "consentVersion","consentAcceptedAt","consentTextSnapshot","operatorSnapshot" FROM test_student_attempts WHERE "resumeToken"=$1',
        [token],
      )
    ).rows[0];
  const snapshot = await attempt();
  assert.equal(snapshot.versionId, v1.publishedVersionId);
  assert.equal(snapshot.consentTextSnapshot, consent.consentText);
  assert.equal(snapshot.operatorSnapshot.name, 'Север');
  await db.query("UPDATE education_organizations SET name='Восток' WHERE name='Север'");
  const newData = { ...data, studentName: 'Антон' };
  await student('start', newData, 409);
  const answers = [{ questionKey: key, text: 'первый' }];
  const saved = await student('save', { token, revision, answers });
  const draft = await ws('north', 'north', 'GET', q);
  const changed = await ws('north', 'north', 'PATCH', q + '/' + draft.questions[0].id, {
    revision: draft.revision,
    title: 'Новый',
  });
  const v2 = await post(base + '/publish', { revision: changed.revision });
  const beforeMove = (await request('', 'GET', path + '/consent')).value;
  assert.equal(beforeMove.versionNumber, 1);
  await post('links/' + link.id + '/move', { versionId: v2.publishedVersionId });
  await student('start', { ...newData, consentVersion: beforeMove.consentVersion }, 409);
  const state = await student('session', { token });
  assert.equal(state.consentVersion, consent.consentVersion);
  assert.equal(state.versionNumber, 1);
  assert.deepEqual(state.questions, initial.questions);
  assert.deepEqual(state.answers, answers);
  const endpoint = (await app.getUrl()) + '/saas' + path + '/save';
  const race = (text) =>
    fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-saas-client': '1' },
      body: JSON.stringify({
        token,
        revision: saved.revision,
        answers: [{ questionKey: key, text }],
      }),
    }).then((r) => r.status);
  const responses = await Promise.all(['один', 'два'].map(race));
  assert.deepEqual(responses.slice().sort(), [200, 409]);
  const final = await student('session', { token });
  assert.deepEqual(final.answers, [
    { questionKey: key, text: responses[0] === 200 ? 'один' : 'два' },
  ]);
  await student('finish', { token, revision: saved.revision }, 409);
  const done = await student('finish', { token, revision: final.revision });
  assert.equal(done.status, 'COMPLETED');
  assert.equal(done.versionNumber, 1);
  await student('save', { token, revision: done.revision, answers }, 409);
  assert.deepEqual(await attempt(), snapshot);
  const next = (await request('', 'GET', path + '/consent')).value;
  const fresh = await student('start', { ...newData, consentVersion: next.consentVersion });
  assert.equal(fresh.versionNumber, 2);
  assert.equal(fresh.questions[0].title, 'Новый');
  assert.deepEqual(fresh.answers, []);
  const south = (route, body) => ws('south', 'south', 'POST', route, body, 201);
  const foreign = await south('topics', { slug: 'test', title: 'Юг' });
  const foreignPath = 'topics/' + foreign.id;
  const question = await south(foreignPath + '/questions', {
    revision: 1,
    key: 'q1',
    title: 'Чужой',
    type: 'OPEN_TEXT',
  });
  await south(foreignPath + '/publish', { revision: question.revision });
  const foreignLink = await south('links', { topicId: foreign.id });
  const wrongPath = '/t/' + foreignLink.shortCode;
  const access = { token: fresh.token, revision: fresh.revision };
  await request('', 'POST', wrongPath + '/session', { token: fresh.token }, 404);
  await request('', 'POST', wrongPath + '/save', { ...access, answers }, 404);
  await request('', 'POST', wrongPath + '/finish', access, 404);
  assert.deepEqual((await student('session', { token: fresh.token })).answers, []);
  const other = await post('links', { topicId: topic.id });
  await request('', 'POST', '/t/' + other.shortCode + '/session', { token: fresh.token }, 404);
  await db.query('UPDATE test_student_attempts SET "expiresAt"=now() WHERE "resumeToken"=$1', [
    fresh.token,
  ]);
  await student('session', { token: fresh.token }, 404);
});
