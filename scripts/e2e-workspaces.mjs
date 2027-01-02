import { checkPublication } from './e2e-library.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { fixture } from '../server/saas/fixture.mjs';
import { install } from '../server/saas/install.mjs';
import { createApi } from '../server/saas/.prisma/build/saas/api/app.js';

const clientRoot = fileURLToPath(new URL('../client/', import.meta.url));
const { hash } = createRequire(new URL('../server/package.json', import.meta.url))('argon2');
const { createServer } = createRequire(new URL('../client/package.json', import.meta.url))('vite');
const button = (page, name) => page.getByRole('button', { name, exact: true });

test('T01/T05/T10 • publication, pinned student tab, invitations and rights changes', async (t) => {
  const { db, project, password, port } = fixture(t);
  await install({ project, password, demo: true });
  const dbSecret = randomBytes(32).toString('hex');
  const pass = randomBytes(20).toString('hex');
  let app, vite, browser;
  await db.connect();
  try {
    await db.query("ALTER ROLE saas_app PASSWORD '" + dbSecret + "'");
    const {
      rows: [owner],
    } = await db.query(
      `INSERT INTO users (name,email,password,"emailVerifiedAt")
     VALUES ('Мария Волкова','admin@example.org',$1,now()), ('Анна Орлова','anna@example.org',$1,now()) RETURNING id`,
      [await hash(pass)],
    );
    await db.query(`UPDATE tenants SET status='ACTIVE',"activatedAt"=now()`);
    await db.query(
      `INSERT INTO memberships ("tenantId","userId",role) SELECT id,$1,'ADMIN' FROM tenants`,
      [owner.id],
    );
    const {
      rows: [{ id: tenant }],
    } = await db.query("SELECT id FROM tenants WHERE slug='north'");
    const {
      rows: [{ id: topic }],
    } = await db.query(
      `INSERT INTO test_topics ("tenantId",slug,title) VALUES ($1,'project','Проектная работа') RETURNING id`,
      [tenant],
    );
    const {
      rows: [{ id: version }],
    } = await db.query(
      `INSERT INTO test_topic_versions ("tenantId","topicId","versionNumber",title,status) VALUES ($1,$2,1,'Проектная работа','PUBLISHED') RETURNING id`,
      [tenant, topic],
    );
    await db.query(
      `INSERT INTO test_public_links ("tenantId","topicId","currentVersionId","shortCode") VALUES ($1,$2,$3,'ИС-21')`,
      [tenant, topic, version],
    );
    app = await createApi({
      host: '127.0.0.1',
      port,
      user: 'saas_app',
      password: dbSecret,
      database: 'saas_pilot',
      max: 3,
    });
    await app.listen(0, '127.0.0.1');
    process.env.SAAS_PROXY_TARGET = await app.getUrl();
    vite = await createServer({
      root: clientRoot,
      server: { host: '127.0.0.1', port: 0, open: false },
      logLevel: 'error',
    });
    await vite.listen();
    const base = vite.resolvedUrls.local[0] + 'workspaces';
    browser = await chromium.launch();
    async function login(email) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
      context.setDefaultTimeout(12000);
      const page = await context.newPage();
      page.on('pageerror', (err) => console.error(err.message));
      await page.goto(base);
      await page.getByLabel('Электронная почта').fill(email);
      await page.getByLabel('Пароль').fill(pass);
      await button(page, 'Войти').click();
      await page.getByText('Мои кабинеты', { exact: true }).waitFor();
      return page;
    }
    const admin = await login('admin@example.org');
    const staff = await login('anna@example.org');
    await staff.setViewportSize({ width: 390, height: 844 });
    staff.setDefaultTimeout(35000);
    await staff.getByText(/Кабинетов пока нет/).waitFor();
    await admin.getByText('Север', { exact: true }).click();
    await checkPublication(admin, browser, db);
    await button(admin, 'Пригласить').click();
    await admin.getByLabel('Электронная почта').fill('anna@example.org');
    await admin.getByLabel('Смотреть результаты').check();
    await admin.getByLabel(/ИС-21/).check();
    await button(admin, 'Создать приглашение').click();
    const code = await admin.getByLabel('Одноразовый код').inputValue();
    await button(admin, 'Готово').click();
    await staff.getByLabel('Код приглашения').fill(code);
    await button(staff, 'Принять приглашение').click();
    await staff.getByText('Просмотр результатов', { exact: true }).waitFor();
    assert.ok(
      await staff.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    const exportLabel = staff.getByText('Выгрузка результатов', { exact: true });
    assert.equal(await exportLabel.count(), 0);
    await admin.reload();
    const edit = button(admin, 'Настроить права — Анна Орлова');
    await edit.waitFor();
    const tab = await admin.context().newPage();
    await tab.goto(base + '/south');
    await tab.getByText('Сотрудники', { exact: true }).waitFor();
    assert.equal(await tab.getByText('Анна Орлова').count(), 0);
    assert.equal(await admin.getByLabel('Кабинет', { exact: true }).inputValue(), 'north');
    await admin.bringToFront();
    await edit.click();
    await admin.getByLabel('Выгружать отчёты').check();
    await button(admin, 'Сохранить').click();
    await admin.getByRole('dialog').waitFor({ state: 'hidden' });
    await staff.bringToFront();
    await exportLabel.waitFor();
    await admin.bringToFront();
    await edit.click();
    await admin.getByLabel('Смотреть результаты').uncheck();
    await button(admin, 'Сохранить').click();
    await admin.getByRole('dialog').waitFor({ state: 'hidden' });
    await staff.bringToFront();
    await staff.getByText('Пока нет доступных действий.').waitFor();
    assert.equal(await exportLabel.count(), 0);
    await admin.bringToFront();
    await edit.click();
    await button(admin, 'Отозвать доступ').click();
    await button(admin, 'Подтвердить').click();
    await edit.waitFor({ state: 'hidden' });
    await staff.bringToFront();
    await staff.getByText(/Кабинетов пока нет/).waitFor();
    await button(admin, 'Выйти').click();
    for (const page of [admin, tab])
      await page.getByText('Вход в кабинеты', { exact: true }).waitFor();
  } finally {
    await browser?.close();
    await vite?.close();
    await app?.close();
    await db.end();
  }
});
