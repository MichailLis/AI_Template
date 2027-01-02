import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiFixture } from './api-fixture.mjs';
import project from '../../docs/superpowers/specs/2026-12-28-saas/project-work.example.json' with { type: 'json' };

test('C2 • isolated template copies, publication and revision conflicts', async (t) => {
  const { db, ws, call, request, accounts } = await apiFixture(t);
  const north = (...args) => ws('north', 'north', ...args);
  const south = (...args) => ws('south', 'south', ...args);
  const {
    rows: [source, disabled],
  } = await db.query(
    `WITH t AS (INSERT INTO catalog_templates (slug,title,draft) VALUES ('project','Hidden title','{}') RETURNING id) INSERT INTO catalog_template_versions ("templateId","versionNumber",content,"copyAllowed") SELECT t.id,n,$1,n=1 FROM t,generate_series(1,2) n RETURNING id`,
    [project],
  );
  assert.deepEqual(await north('GET', 'templates'), [
    { id: source.id, versionNumber: 1, title: project.title },
  ]);
  const copy = { templateVersionId: source.id, slug: 'test' };
  await north('POST', 'templates/copy', { ...copy, templateVersionId: disabled.id }, 404);
  const [a, b] = await Promise.all([
    north('POST', 'templates/copy', copy, 201),
    south('POST', 'templates/copy', copy, 201),
  ]);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.draftVersionId, b.draftVersionId);
  await db.query(`UPDATE catalog_templates SET "archivedAt"=now(), title='Changed'`);
  assert.deepEqual(await north('GET', 'templates'), []);
  await north('POST', 'templates/copy', { ...copy, slug: 'new' }, 404);
  const path = 'topics/' + a.id;
  const draft = path + '/draft';
  const publish = path + '/publish';
  const other = 'topics/' + b.id + '/draft';
  await south('GET', draft, undefined, 404);
  const original = await north('GET', draft);
  assert.deepEqual(original.issues, []);
  assert.equal(original.sourceTemplateVersionId, source.id);
  assert.equal(original.visual, true);
  assert.equal(original.revision, 1);
  const input = ({ revision, title, questions }) => ({ revision, title, questions });
  const edited = structuredClone(input(original));
  edited.questions.reverse();
  const q = edited.questions[2];
  q.title = 'Renamed';
  q.options.reverse();
  q.options[0].label = 'New label';
  await south('PUT', draft, edited, 404);
  await south('POST', publish, { revision: 1 }, 404);
  const attempts = await Promise.all(
    ['One', 'Two'].map((title) =>
      request(
        accounts.north.cookie,
        'PUT',
        '/workspaces/north/' + draft,
        { ...edited, title },
        [200, 409],
      ),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  const saved = await north('GET', draft);
  assert.deepEqual(saved, attempts.find((r) => r.status === 200).value);
  assert.deepEqual(saved.questions, edited.questions);
  assert.equal(saved.revision, 2);
  assert.deepEqual(input(await south('GET', other)), input(original));
  await north('PUT', draft, edited, 409);
  await north('POST', publish, { revision: 1 }, 409);
  const first = await north('POST', publish, { revision: 2 }, 201);
  assert.equal(first.publishedVersionId, original.versionId);
  const next = await north('GET', draft);
  assert.equal(next.versionNumber, 2);
  assert.equal(next.revision, 3);
  assert.deepEqual(next.questions, saved.questions);
  assert.deepEqual(next.issues, []);
  await north('POST', publish, { revision: 2 }, 409);
  await north('PUT', draft, input(saved), 409);
  const link = await north('POST', 'links', { topicId: a.id }, 201);
  const move = 'links/' + link.id + '/move';
  await north('POST', move, { versionId: b.draftVersionId }, 404);
  await north('POST', move, { versionId: next.versionId }, 404);

  const changed = input(next);
  changed.title = 'Second publication';
  const later = await north('PUT', draft, changed);
  const second = await north('POST', publish, { revision: later.revision }, 201);
  assert.equal((await north('GET', 'links/' + link.id)).currentVersionId, original.versionId);
  assert.equal(
    (await north('POST', move, { versionId: second.publishedVersionId }, 201)).currentVersionId,
    next.versionId,
  );
  const {
    rows: [frozen],
  } = await db.query('SELECT title, "scoringConfig" FROM test_topic_versions WHERE id=$1', [
    original.versionId,
  ]);
  assert.equal(frozen.title, saved.title);
  assert.deepEqual(frozen.scoringConfig.bonuses, project.bonuses);
  assert.equal(frozen.scoringConfig.questions, undefined);

  const remove = input(await north('GET', draft));
  const removed = remove.questions[2].options.pop();
  const missing = await north('PUT', draft, remove);
  assert.ok(missing.issues.some((i) => i.path.includes('options')));
  await north('POST', publish, { revision: missing.revision }, 400);
  assert.deepEqual(await north('GET', draft), missing);
  const readd = input(missing);
  readd.questions[2].options.push(removed);
  await north('PUT', draft, readd, 400);
  delete removed.key;
  const added = await north('PUT', draft, readd);
  assert.notEqual(added.questions[2].options[1].key, 'plan');
  assert.ok(added.issues.length);
  await north('POST', publish, { revision: added.revision }, 400);
  const drop = input(added);
  const deleted = drop.questions.pop();
  const without = await north('PUT', draft, drop);
  const restore = input(without);
  restore.questions.push(deleted);
  await north('PUT', draft, restore, 400);
  await north(
    'POST',
    path + '/questions',
    { revision: without.revision, key: 'Q1', title: 'Reuse', type: 'OPEN_TEXT' },
    409,
  );
  delete deleted.key;
  deleted.options.forEach((o) => delete o.key);
  const restored = await north('PUT', draft, restore);
  assert.notEqual(restored.questions[2].key, 'Q1');

  const fresh = await north('POST', 'topics', { slug: 'fresh', title: 'New' }, 201);
  const local = 'topics/' + fresh.id;
  await north('POST', local + '/publish', { revision: 1 }, 400);
  const slider = await north(
    'POST',
    local + '/questions',
    { revision: 1, key: 'slider', title: 'Rate', type: 'SLIDER' },
    201,
  );
  const initial = await db.query('SELECT settings FROM test_questions WHERE "versionId"=$1', [
    fresh.draftVersionId,
  ]);
  assert.deepEqual(initial.rows[0].settings, { min: 0, max: 10, step: 1 });
  const [write, publishNow] = await Promise.all([
    request(
      accounts.north.cookie,
      'PUT',
      '/workspaces/north/' + local + '/draft',
      {
        revision: slider.revision,
        title: 'Rate 2',
        questions: [{ key: 'slider', type: 'SLIDER', title: 'Rate', required: true, options: [] }],
      },
      [200, 409],
    ),
    request(
      accounts.north.cookie,
      'POST',
      '/workspaces/north/' + local + '/publish',
      { revision: slider.revision },
      [201, 409],
    ),
  ]);
  assert.equal(Number(write.status === 409) + Number(publishNow.status === 409), 1);
  const latest = await north('GET', local + '/draft');
  assert.equal(latest.revision, 3);
  assert.equal(latest.title, write.status === 200 ? 'Rate 2' : 'New');
  const {
    rows: [current],
  } = await db.query('SELECT settings FROM test_questions WHERE "versionId"=$1', [
    latest.versionId,
  ]);
  assert.deepEqual(current.settings, { min: 0, max: 10, step: 1 });
  await north(
    'POST',
    local + '/questions',
    { revision: latest.revision, key: 'other', type: 'MULTI_CHOICE', title: 'Select' },
    201,
  );
  const multi = input(await north('GET', local + '/draft'));
  multi.questions[1].options = [{ label: 'A' }, { label: 'B' }];
  const ready = await north('PUT', local + '/draft', multi);
  const published = await north('POST', local + '/publish', { revision: ready.revision }, 201);
  await north('POST', move, { versionId: published.publishedVersionId }, 404);
  const {
    rows: [many],
  } = await db.query('SELECT settings FROM test_questions WHERE "versionId"=$1 AND key=$2', [
    published.publishedVersionId,
    'other',
  ]);
  assert.deepEqual(many.settings, { maxChoices: 2 });

  const { token } = await north(
    'POST',
    'invitations',
    {
      email: 'staff@example.org',
      access: { permissions: ['PUBLISH_TESTS'], topics: [a.id], links: [] },
    },
    201,
  );
  await call('staff', 'POST', '/auth/accept', { token });
  const staff = (...args) => ws('staff', 'north', ...args);
  const assigned = await staff('GET', 'library/topics');
  assert.deepEqual(
    assigned.map((topic) => topic.id),
    [a.id],
  );
  const [summary] = assigned;
  assert.equal(summary.draftRevision, restored.revision);
  assert.equal(summary.publishedVersionNumber, 2);
  await staff('GET', 'templates', undefined, 403);
  await staff('GET', draft, undefined, 403);
  await staff('PUT', draft, input(restored), 403);
  await staff('POST', move, { versionId: first.publishedVersionId }, 403);
  await staff('POST', publish, { revision: restored.revision }, 400);
  await staff('POST', local + '/publish', { revision: ready.revision + 1 }, 403);
});
