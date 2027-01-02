import assert from 'node:assert/strict';
import template from '../docs/superpowers/specs/2026-12-28-saas/project-work.example.json' with { type: 'json' };

const button = (page, name) => page.getByRole('button', { name, exact: true });

export async function checkPublication(admin, browser, db) {
  await db.query(
    `WITH t AS (INSERT INTO catalog_templates (slug,title,draft) VALUES ('source','Test','{}') RETURNING id)
 INSERT INTO catalog_template_versions ("templateId","versionNumber",content,"copyAllowed") SELECT t.id,1,$1,true FROM t`,
    [template],
  );
  await button(admin, 'Библиотека тестов').click();
  await admin.locator('#source-template').selectOption({ label: template.title + ' · версия 1' });
  await admin.locator('#topic-slug').fill('copy');
  await button(admin, 'Взять из библиотеки').click();
  await button(admin, 'Опубликовать').click();
  await button(admin, 'Выпустить ссылку').click();
  const href = await admin.locator("a[href^='/t/'][href$='/start']").getAttribute('href');
  const url = new URL(href, admin.url()).href;
  async function student(name, version) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(15000);
    await page.goto(url);
    await page.getByText('Версия ' + version, { exact: true }).waitFor();
    await page.locator('#studentName').fill(name);
    await page.locator('#studentLastInitial').fill('С');
    await page.locator('#groupOrClass').fill('ИС-21');
    await page.locator('[name=consentAccepted]').check();
    await button(page, 'Начать тест').click();
    await page.locator('[name=Q1]').first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    return page;
  }
  const running = await student('Иван', 1);
  await running.locator('[name=Q1][value=plan]').check();
  await running.getByText('Ответы сохранены').waitFor();
  await admin.bringToFront();
  await admin.locator('#draft-title').fill('Новая публикация');
  await button(admin, 'Сохранить черновик').click();
  await admin.getByText('Черновик сохранён', { exact: true }).waitFor();
  await button(admin, 'Опубликовать').click();
  await button(admin, 'Перевести на версию 2').click();
  await button(admin, 'Перевести на версию 2').waitFor({ state: 'hidden' });
  const next = await student('Мария', 2);
  await next.getByText('Новая публикация', { exact: true }).first().waitFor();
  await running.bringToFront();
  await running.locator('[name=Q2][value=build]').check();
  await running.locator('[name=Q3]').press('End');
  await button(running, 'Завершить тест').click();
  await running.getByText('Ответы отправлены', { exact: true }).waitFor();
  await running.getByText('Версия 1', { exact: true }).waitFor();
  const { rows } =
    await db.query(`SELECT a.status, v."versionNumber", count(s."questionId")::int AS answers
 FROM test_student_attempts a JOIN test_topic_versions v ON a."versionId"=v.id AND a."tenantId"=v."tenantId"
 LEFT JOIN test_student_answers s ON s."tenantId"=a."tenantId" AND s."attemptId"=a.id
 GROUP BY a."tenantId",a.id,v."versionNumber" ORDER BY v."versionNumber"`);
  assert.deepEqual(rows, [
    { status: 'COMPLETED', versionNumber: 1, answers: 3 },
    { status: 'IN_PROGRESS', versionNumber: 2, answers: 0 },
  ]);
  await running.close();
  await next.close();
  await admin.reload();
}
