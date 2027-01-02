import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hash } from 'argon2';
import { fixture } from './fixture.mjs';
import { install } from './install.mjs';

export async function apiFixture(t) {
  let app, db;
  t.after(async () => {
    await app?.close();
    await db?.end();
  });
  const { project, password, port, db: connection } = fixture(t);
  db = connection;
  await install({ project, password, demo: true });
  await db.connect();
  const appPassword = randomBytes(32).toString('hex');
  await db.query("ALTER ROLE saas_app PASSWORD '" + appPassword + "'");
  const { createApi } = await import('./.prisma/build/saas/api/app.js');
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
    const expected = Array.isArray(status) ? status : [status];
    assert.ok(
      expected.includes(response.status),
      method +
        ' ' +
        path +
        ' returned ' +
        response.status +
        ', expected ' +
        expected.join('/') +
        ' ' +
        JSON.stringify(value.error),
    );
    if (response.status >= 400) {
      assert.equal(value.success, false);
      assert.equal(typeof value.error.code, 'string');
      assert.equal(typeof value.error.message, 'string');
    }
    return {
      value,
      status: response.status,
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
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
  return { db, app, request, accounts, call, ws };
}
