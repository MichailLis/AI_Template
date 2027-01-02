import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './.prisma/build/saas/.prisma/client/client.js';
import { fixture } from './fixture.mjs';
import { install } from './install.mjs';

const empty = { permissions: [], topics: [], links: [] };
const invite = (email, access = empty) => ({
  email,
  access,
  expiresAt: new Date(Date.now() + 3600000),
});
const target = (member, action, access) => ({
  membershipId: member.id,
  revision: member.revision,
  action,
  ...(access ? { access } : {}),
});

test('T01 • activation, assignments, revision conflicts and last administrator', async (t) => {
  const { project, password, port, db } = fixture(t);
  await install({ project, password, demo: true });
  await db.connect();
  const appPassword = randomBytes(32).toString('hex');
  const app = new PrismaClient({
    adapter: new PrismaPg({
      host: '127.0.0.1',
      port,
      database: 'saas_pilot',
      user: 'saas_app',
      password: appPassword,
    }),
  });
  try {
    await db.query("ALTER ROLE saas_app PASSWORD '" + appPassword + "'");
    const { Memberships } = await import('./.prisma/build/saas/membership/index.js');
    const service = new Memberships(app);
    const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
    const one = async (...args) => (await rows(...args))[0];
    const user = async (name, role = 'USER') =>
      (
        await one(
          `INSERT INTO users (email,password,role,"emailVerifiedAt") VALUES ($1,'synthetic',$2,now()) RETURNING id`,
          name + '@example.org',
          role,
        )
      ).id;
    const [{ id: north }, { id: south }] = await rows('SELECT id FROM tenants ORDER BY slug');
    const platform = { tenantId: north, userId: await user('platform', 'ADMIN') };
    const owner = { tenantId: north, userId: await user('owner') };
    const anna = { tenantId: north, userId: await user('anna') };
    const inSouth = (ctx) => ({ ...ctx, tenantId: south });
    const initial = async (ctx, email) => {
      const { expiresAt } = invite(email);
      return service.issueInitial(ctx, { email, expiresAt });
    };
    const accepted = async (ctx, ticket) => service.accept(ctx, ticket.token);
    await assert.rejects(initial(anna, 'anna@example.org'), { status: 403 });
    const installer = new PrismaClient({
      adapter: new PrismaPg({
        host: '127.0.0.1',
        port,
        database: 'saas_pilot',
        user: 'saas_migrator',
        password,
      }),
    });
    try {
      await assert.rejects(
        new Memberships(installer).issueInitial(platform, {
          email: 'owner@example.org',
          expiresAt: invite('owner@example.org').expiresAt,
        }),
        { status: 403 },
      );
    } finally {
      await installer.$disconnect();
    }
    const obsolete = await initial(platform, 'anna@example.org');
    const ticket = await initial(platform, 'OWNER@example.org');
    await assert.rejects(accepted(anna, obsolete), { status: 403 });
    await assert.rejects(accepted(anna, ticket), { status: 403 });
    await assert.rejects(accepted(inSouth(owner), ticket), { status: 403 });
    await assert.rejects(service.invite(owner, invite('anna@example.org')), { status: 403 });
    await db.query('UPDATE users SET "emailVerifiedAt"=NULL WHERE id=$1', [owner.userId]);
    await assert.rejects(accepted(owner, ticket), { status: 403 });
    await db.query('UPDATE users SET "emailVerifiedAt"=now() WHERE id=$1', [owner.userId]);
    const [admin, again] = await Promise.all([accepted(owner, ticket), accepted(owner, ticket)]);
    assert.equal(admin.role, 'ADMIN');
    assert.deepEqual(again, admin);
    assert.equal((await rows('SELECT id FROM memberships')).length, 1);
    assert.equal((await one('SELECT status FROM tenants WHERE id=$1', north)).status, 'ACTIVE');
    await assert.rejects(initial(platform, 'anna@example.org'), { status: 403 });
    await assert.rejects(service.change(owner, target(admin, 'leave')), { status: 409 });
    await assert.rejects(service.invite(platform, invite('anna@example.org')), { status: 403 });
    const other = await accepted(
      inSouth(owner),
      await initial(inSouth(platform), 'owner@example.org'),
    );
    assert.equal(other.role, 'ADMIN');

    const resource = async (id, code) => {
      const topic = await one(
        `INSERT INTO test_topics ("tenantId",slug,title) VALUES ($1,'same','Test') RETURNING id`,
        id,
      );
      const version = await one(
        `INSERT INTO test_topic_versions ("tenantId","topicId","versionNumber",title,status) VALUES ($1,$2,1,'Test','PUBLISHED') RETURNING id`,
        id,
        topic.id,
      );
      const link = await one(
        `INSERT INTO test_public_links ("tenantId","topicId","currentVersionId","shortCode") VALUES ($1,$2,$3,$4) RETURNING id`,
        id,
        topic.id,
        version.id,
        code,
      );
      return { topicId: topic.id, linkId: link.id };
    };
    const n = await resource(north, 'NORTH'),
      s = await resource(south, 'SOUTH');
    const access = {
      permissions: ['VIEW_RESULTS', 'EXPORT_REPORTS'],
      topics: [],
      links: [n.linkId],
    };
    await assert.rejects(
      service.invite(owner, invite('anna@example.org', { ...access, links: [s.linkId] })),
      { status: 400 },
    );
    const expired = await service.invite(owner, invite('anna@example.org', access));
    await db.query(`UPDATE invitations SET "expiresAt"=now()-interval '1 minute' WHERE id=$1`, [
      expired.id,
    ]);
    await assert.rejects(accepted(anna, expired), { status: 403 });
    const cancelled = await service.invite(owner, invite('anna@example.org', access));
    await service.cancel(owner, cancelled.id);
    await assert.rejects(accepted(anna, cancelled), { status: 403 });
    const previous = await service.invite(owner, invite('ANNA@example.org', access));
    const staff = await service.invite(owner, invite('anna@example.org', access));
    await assert.rejects(accepted(anna, previous), { status: 403 });
    const can = (ctx, action, resource) => service.can(ctx, action, resource);
    assert.equal(await can(anna, 'VIEW_RESULTS', n), false);
    assert.equal(await can(platform, 'VIEW_RESULTS', n), false);
    assert.equal(await can(owner, 'VIEW_RESULTS', s), false);
    const [member, duplicate] = await Promise.all([accepted(anna, staff), accepted(anna, staff)]);
    assert.deepEqual(member, duplicate);
    assert.equal(member.role, 'STAFF');
    await assert.rejects(service.invite(owner, invite('ANNA@example.org', access)), {
      status: 409,
    });
    await assert.rejects(
      service.change(
        owner,
        target(member, 'edit', { ...access, permissions: ['VIEW_RESULTS', 'VIEW_RESULTS'] }),
      ),
      { status: 400 },
    );
    assert.equal(await can(anna, 'EXPORT_RESULTS', n), true);
    assert.equal(await can(anna, 'RETRY_ANALYSIS', n), false);
    await assert.rejects(service.change(anna, target(member, 'promote')), { status: 403 });
    const southern = await service.invite(
      inSouth(owner),
      invite('anna@example.org', { ...empty, permissions: ['VIEW_SUMMARIES'], links: [s.linkId] }),
    );
    await accepted(inSouth(anna), southern);
    assert.equal(await can(inSouth(anna), 'VIEW_SUMMARIES', s), true);
    assert.equal(await can(inSouth(anna), 'VIEW_RESULTS', s), false);
    assert.equal(await can(inSouth(anna), 'VIEW_SUMMARIES', n), false);
    await db.query('UPDATE test_topics SET "createdByMembershipId"=$1 WHERE id=$2', [
      member.id,
      n.topicId,
    ]);
    const edit = {
      permissions: ['EDIT_TESTS', 'EXPORT_REPORTS'],
      topics: [n.topicId],
      links: [n.linkId],
    };
    const updated = await service.change(owner, target(member, 'edit', edit));
    assert.equal(updated.revision, member.revision + 1);
    assert.equal(await can(anna, 'EDIT_TESTS', { topicId: n.topicId }), true);
    assert.equal(await can(anna, 'PUBLISH_TESTS', { topicId: n.topicId }), false);
    assert.equal(await can(anna, 'VIEW_RESULTS', n), false);
    assert.equal(await can(anna, 'EXPORT_RESULTS', n), false);
    await assert.rejects(service.change(owner, target(member, 'edit', access)), { status: 409 });
    await assert.rejects(
      service.change(owner, target(updated, 'edit', { ...access, topics: [s.topicId] })),
      { status: 400 },
    );
    assert.deepEqual(await accepted(anna, staff), updated);
    const event = await one(
      `SELECT * FROM tenant_audit_events WHERE action='MEMBER_EDIT' AND "tenantId"=$1`,
      north,
    );
    assert.equal(event.actorUserId, owner.userId);
    assert.equal(event.actorMembershipId, admin.id);
    assert.equal(event.entityId, String(member.id));
    assert.deepEqual(event.changes.added, {
      permissions: ['EDIT_TESTS'],
      topics: [n.topicId],
      links: [],
    });
    assert.deepEqual(event.changes.removed, {
      permissions: ['VIEW_RESULTS'],
      topics: [],
      links: [],
    });

    // A failed journal write must roll back both the revision and the resource grants.
    await db.query(
      "ALTER TABLE tenant_audit_events ADD CONSTRAINT test_audit_failure CHECK (action <> 'MEMBER_EDIT') NOT VALID",
    );
    try {
      await assert.rejects(
        service.change(owner, target(updated, 'edit', empty)),
        /test_audit_failure/,
      );
    } finally {
      await db.query('ALTER TABLE tenant_audit_events DROP CONSTRAINT test_audit_failure');
    }
    assert.deepEqual(await accepted(anna, staff), updated);
    // Two writers submit the same revision. The second must not overwrite the winner.
    const writes = await Promise.allSettled([
      service.change(owner, target(updated, 'edit', access)),
      service.change(owner, target(updated, 'edit', empty)),
    ]);
    assert.deepEqual(writes.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(writes.find((r) => r.status === 'rejected').reason.code, 'REVISION_CONFLICT');
    const winner = writes.find((r) => r.status === 'fulfilled').value;
    assert.deepEqual(await accepted(anna, staff), winner);
    const second = await service.change(owner, target(winner, 'promote'));
    await db.query('UPDATE users SET "deactivatedAt"=now() WHERE id=$1', [anna.userId]);
    await assert.rejects(service.change(owner, target(admin, 'revoke')), { code: 'LAST_ADMIN' });
    assert.equal(await can(anna, 'VIEW_RESULTS', n), false);
    await db.query('UPDATE users SET "deactivatedAt"=NULL WHERE id=$1', [anna.userId]);
    const invitee = { tenantId: north, userId: await user('third') };
    const byOwner = await service.invite(owner, invite('third@example.org', access));
    const byAnna = await service.invite(anna, invite('fourth@example.org', access));
    const races = await Promise.allSettled([
      service.change(owner, target(admin, 'demote', empty)),
      service.change(anna, target(second, 'demote', empty)),
    ]);
    assert.deepEqual(races.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(races.find((r) => r.status === 'rejected').reason.status, 409);
    assert.equal(
      (
        await rows(
          `SELECT id FROM memberships WHERE "tenantId"=$1 AND role='ADMIN' AND "revokedAt" IS NULL`,
          north,
        )
      ).length,
      1,
    );
    const lost = races.find((r) => r.status === 'fulfilled').value;
    const outstanding = lost.id === admin.id ? byOwner : byAnna;
    const recipient =
      lost.id === admin.id ? invitee : { tenantId: north, userId: await user('fourth') };
    await assert.rejects(accepted(recipient, outstanding), { status: 403 });
    assert.ok(
      (await one('SELECT "revokedAt" FROM invitations WHERE id=$1', outstanding.id)).revokedAt,
    );
    const [current, former, original, address] =
      lost.id === admin.id
        ? [anna, owner, ticket, 'owner@example.org']
        : [owner, anna, staff, 'anna@example.org'];
    assert.equal((await accepted(former, original)).role, 'STAFF');
    const assigned = await service.change(current, target(lost, 'edit', access));
    await service.change(current, target(assigned, 'revoke'));
    await assert.rejects(accepted(former, original), { status: 403 });
    const restored = await accepted(former, await service.invite(current, invite(address)));
    assert.deepEqual(restored, {
      ...empty,
      id: lost.id,
      role: 'STAFF',
      revision: assigned.revision + 2,
    });
    assert.equal(await can(former, 'VIEW_RESULTS', n), false);
    await db.query("UPDATE tenants SET status='SUSPENDED' WHERE id=$1", [north]);
    assert.equal(await can(current, 'VIEW_RESULTS', n), false);
    await assert.rejects(service.invite(current, invite('x@example.org')), { status: 403 });
    const audit = JSON.stringify(await rows('SELECT * FROM tenant_audit_events'));
    for (const entry of [ticket, staff, obsolete]) assert.ok(!audit.includes(entry.token));
  } finally {
    await app.$disconnect();
    await db.end();
  }
});
