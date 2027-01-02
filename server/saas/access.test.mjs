import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allows, presets } from './.prisma/build/saas/membership/access.js';

test('A0 • permissions and assigned resources are independent', () => {
  const staff = { role: 'STAFF', permissions: [], topics: [1], links: [2] };
  const topic = { topicId: 1 };
  const link = { topicId: 1, linkId: 2 };
  for (const action of ['EDIT_TESTS', 'PUBLISH_TESTS', 'MANAGE_LINKS']) {
    const user = { ...staff, permissions: [action] };
    assert.equal(allows(user, action, topic), true);
    assert.equal(allows(user, action, { topicId: 3 }), false);
    assert.equal(allows(user, 'VIEW_RESULTS', link), false);
  }
  assert.equal(
    allows({ ...staff, permissions: ['MANAGE_LINKS'], topics: [] }, 'MANAGE_LINKS', link),
    false,
  );
  assert.equal(
    allows({ ...staff, permissions: ['MANAGE_LINKS'], links: [] }, 'MANAGE_LINKS', link),
    false,
  );
  assert.equal(allows({ ...staff, permissions: ['MANAGE_LINKS'] }, 'MANAGE_LINKS', link), true);
  for (const [action, view] of [
    ['EXPORT_SUMMARY', 'VIEW_SUMMARIES'],
    ['EXPORT_RESULTS', 'VIEW_RESULTS'],
    ['RETRY_ANALYSIS', 'VIEW_RESULTS'],
  ]) {
    const extra = action === 'RETRY_ANALYSIS' ? action : 'EXPORT_REPORTS';
    const user = { ...staff, topics: [], permissions: [view, extra] };
    assert.equal(allows(user, action, link), true);
    assert.equal(allows({ ...user, links: [] }, action, link), false);
    assert.equal(allows({ ...user, permissions: [view] }, action, link), false);
    assert.equal(allows({ ...user, permissions: [extra] }, action, link), false);
  }
  assert.equal(allows(staff, 'CREATE_TESTS', {}), false);
  assert.equal(allows({ ...staff, permissions: ['CREATE_TESTS'] }, 'CREATE_TESTS', {}), true);
  assert.equal(allows({ ...staff, role: 'ADMIN' }, 'VIEW_RESULTS', link), true);
  assert.equal(allows({ ...staff, role: 'ADMIN' }, 'UNKNOWN', link), false);
});

test('A0 • copying a preset grants no unrelated permissions', () => {
  const basic = ['CREATE_TESTS', 'EDIT_TESTS', 'PUBLISH_TESTS', 'MANAGE_LINKS', 'VIEW_SUMMARIES'];
  assert.deepEqual(presets.methodologist, basic);
  assert.deepEqual(presets.teacher, [...basic, 'VIEW_RESULTS']);
  assert.deepEqual(presets.observer, ['VIEW_SUMMARIES']);
});
