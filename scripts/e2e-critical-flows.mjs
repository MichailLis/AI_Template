#!/usr/bin/env node
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { chromium } from 'playwright';

import { fillPublicEntryForm, runStudentResultScenarios } from './lib/e2e-public-result-flows.mjs';
import { spawnNpm, spawnSyncNpm } from './lib/npm-runner.mjs';
import { getProcessTreeSpawnOptions, stopProcessTree } from './lib/process-tree.mjs';

const previewHost = '127.0.0.1';
let previewPort = '';
let targetUrl = '';
const mockApiOrigin = 'http://mock.api';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const findAvailablePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();

    server.unref();
    server.on('error', reject);
    server.listen(0, previewHost, () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Could not allocate a preview port'));
        return;
      }

      server.close(() => {
        resolve(String(address.port));
      });
    });
  });

const mockTopicList = {
  topics: [
    {
      id: 1,
      slug: 'javascript-basics',
      draftVersionNumber: 1,
      draftTitle: 'JavaScript Basics',
      draftQuestionCount: 1,
      publishedVersionNumber: null,
      publishedTitle: null,
      updatedAt: '2026-05-12T10:00:00Z',
      archivedAt: null,
    },
  ],
};

const mockEducationOrganization = {
  id: 1,
  name: 'Smoke School',
  fullName: null,
  shortName: null,
  inn: null,
  ogrn: null,
  legalAddress: null,
  email: null,
  phone: null,
  privacyPolicyUrl: null,
  consentDocumentUrl: null,
  logoUrl: null,
  personalDataReady: false,
  isActive: true,
  groupValidationMode: 'NONE',
  groupValidationPattern: null,
  groupValidationExample: null,
  groupValidationHint: null,
  linksCount: 0,
  activeLinksCount: 0,
  attemptsCount: 0,
  createdAt: '2026-05-12T10:00:00Z',
  updatedAt: '2026-05-12T10:00:00Z',
};

const mockLinkAccess = {
  shortCode: 'SMOKE',
  title: 'Smoke Public Test',
  description: 'Critical public test smoke scenario',
  educationOrganization: null,
  groupValidationMode: 'NONE',
  groupValidationPattern: null,
  groupValidationExample: null,
  groupValidationHint: null,
  questionCount: 1,
  maxAttemptsPerStudent: 3,
  timeLimitMinutes: null,
  resultKind: 'BASIC',
  allowResume: true,
  startsAt: null,
  endsAt: null,
  consentVersion: 'v1',
  consentText: 'Smoke consent text',
  personalData: {
    processingMode: 'PUBLIC',
    operatorFullName: 'АНО «Центр развития компьютерного спорта и цифровых технологий»',
    operatorShortName: null,
    privacyPolicyUrl: '/privacy',
    consentDocumentUrl: null,
    logoUrl: null,
  },
};

const mockAuthResponse = {
  accessToken: 'mock-access-token',
  user: {
    id: 1,
    email: 'admin@example.com',
    name: 'Admin User',
    role: 'ADMIN',
  },
};

const mockSession = {
  sessionToken: 'session-smoke',
  shortCode: 'SMOKE',
  attemptNumber: 1,
  status: 'IN_PROGRESS',
  startedAt: '2026-05-12T10:00:00Z',
  expiresAt: null,
  finishedAt: null,
  timeLimitMinutes: null,
  questions: [
    {
      id: 1,
      type: 'OPEN_TEXT',
      title: 'Describe your learning experience',
      description: null,
      required: true,
      order: 1,
      settings: null,
      options: [],
      sliderBands: [],
    },
  ],
  answers: [],
};

const waitForClient = async (url, timeoutMs) => {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const html = await response.text();
        if (html.includes('<div id="root"></div>')) {
          return;
        }
      }
    } catch {
      // Retry until timeout.
    }

    await sleep(500);
  }

  throw new Error(`Client preview did not become ready: ${url}`);
};

// verify:template builds the client immediately before this step, so it passes
// --skip-build rather than paying for a second full tsc + vite build. Standalone
// runs still build, because nothing else guarantees dist/ matches the sources.
const skipClientBuild = process.argv.includes('--skip-build');

// `--only=id,id` is the targeted run verify:gates uses to test one mutation: it builds with Vite
// alone (no tsc) and runs just those student scenarios instead of the whole gate.
const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const onlyScenarios = onlyArg ? onlyArg.slice('--only='.length).split(',') : null;

// A build of its own goes to a temp dir: verify:gates runs this gate on mutated sources, and a
// mutated client/dist left behind would be served by the next --skip-build run.
const buildOutDir = skipClientBuild ? null : mkdtempSync(join(tmpdir(), 'e2e-critical-'));

const buildClientWithViteOnly = async () => {
  const client = join(process.cwd(), 'client');
  const { build } = await import(
    pathToFileURL(join(client, 'node_modules/vite/dist/node/index.js'))
  );

  process.env.NODE_ENV = 'production';
  await build({
    root: client,
    logLevel: 'error',
    build: { outDir: buildOutDir, emptyOutDir: true },
  });
};

const buildClient = async () => {
  if (skipClientBuild) {
    console.log('Skipping client build (--skip-build).');
    return;
  }

  if (onlyScenarios) {
    await buildClientWithViteOnly();
    return;
  }

  const buildArgs = [
    'run',
    'build',
    '--prefix',
    'client',
    '--',
    '--outDir',
    buildOutDir,
    '--emptyOutDir',
  ];
  // CI exports NODE_ENV=test, which would make this a development bundle with other messages.
  const buildProcess = spawnSyncNpm(buildArgs, {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });

  if (buildProcess.error) {
    throw buildProcess.error;
  }

  if (buildProcess.status !== 0) {
    throw new Error('Client build failed');
  }
};

const startPreview = () => {
  const previewArgs = [
    'run',
    'preview',
    '--prefix',
    'client',
    '--',
    '--host',
    previewHost,
    '--port',
    previewPort,
    '--strictPort',
    ...(buildOutDir ? ['--outDir', buildOutDir] : []),
  ];
  const preview = spawnNpm(
    previewArgs,
    getProcessTreeSpawnOptions({
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );

  let logs = '';
  preview.stdout.on('data', (chunk) => {
    logs += chunk.toString();
  });
  preview.stderr.on('data', (chunk) => {
    logs += chunk.toString();
  });

  return { preview, getLogs: () => logs };
};

const fulfillJson = async (route, body, status = 200) => {
  await route.fulfill({
    status,
    headers: {
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Origin': targetUrl,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
};

const fulfillCorsPreflight = async (route) => {
  await route.fulfill({
    status: 204,
    headers: {
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Origin': targetUrl,
    },
  });
};

const isMockedApiRequest = (url) =>
  url.origin === mockApiOrigin ||
  (url.origin === targetUrl && url.pathname.startsWith('/api/')) ||
  (url.hostname === 'localhost' && url.port === '3000') ||
  (url.hostname === '127.0.0.1' && url.port === '3000');

const getApiPath = (url) =>
  url.pathname.startsWith('/api/') ? url.pathname.slice(4) : url.pathname;

const setupApiMocks = async (context, unhandledApiRequests, publicMock = null) => {
  let educationOrganizations = [{ ...mockEducationOrganization }];

  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();

    if (url.pathname === '/__api-base-url') {
      await fulfillJson(route, { baseUrl: mockApiOrigin });
      return;
    }

    if (!isMockedApiRequest(url)) {
      await route.continue();
      return;
    }

    const apiPath = getApiPath(url);

    if (method === 'OPTIONS') {
      await fulfillCorsPreflight(route);
      return;
    }

    // A result scenario owns the student endpoints; the smoke mocks below stay for the others.
    if (
      publicMock &&
      (await publicMock.handle({
        method,
        apiPath,
        request,
        respond: (body, status) => fulfillJson(route, body, status),
      }))
    ) {
      return;
    }

    if (method === 'POST' && apiPath === '/auth/signin') {
      await fulfillJson(route, mockAuthResponse);
      return;
    }

    if (method === 'GET' && apiPath === '/admin/tests') {
      await fulfillJson(route, mockTopicList);
      return;
    }

    if (method === 'GET' && apiPath === '/admin/tests/education-organizations') {
      await fulfillJson(route, {
        organizations: educationOrganizations,
        page: 1,
        limit: 10,
        total: educationOrganizations.length,
        totalPages: 1,
      });
      return;
    }

    if (
      method === 'GET' &&
      /^\/admin\/tests\/education-organizations\/\d+\/history$/.test(apiPath)
    ) {
      await fulfillJson(route, { events: [] });
      return;
    }

    if (method === 'POST' && apiPath === '/admin/tests/education-organizations') {
      const payload = request.postDataJSON();
      const now = new Date().toISOString();
      const organization = {
        ...mockEducationOrganization,
        ...payload,
        id: Math.max(...educationOrganizations.map((item) => item.id), 0) + 1,
        isActive: true,
        personalDataReady: Boolean(
          payload.fullName && payload.shortName && payload.privacyPolicyUrl,
        ),
        createdAt: now,
        updatedAt: now,
      };
      educationOrganizations = [organization, ...educationOrganizations];
      await fulfillJson(route, organization, 201);
      return;
    }

    if (method === 'PATCH' && apiPath.startsWith('/admin/tests/education-organizations/')) {
      const organizationId = Number(apiPath.split('/').at(-1));
      const payload = request.postDataJSON();
      const existingOrganization = educationOrganizations.find(
        (organization) => organization.id === organizationId,
      );
      const organization = {
        ...existingOrganization,
        ...payload,
        id: organizationId,
        personalDataReady: Boolean(
          payload.isActive !== false &&
          payload.fullName &&
          payload.shortName &&
          payload.privacyPolicyUrl,
        ),
        updatedAt: new Date().toISOString(),
      };
      educationOrganizations = educationOrganizations.map((item) =>
        item.id === organizationId ? organization : item,
      );
      await fulfillJson(route, organization);
      return;
    }

    if (method === 'GET' && apiPath === '/tests/public/links/SMOKE') {
      await fulfillJson(route, mockLinkAccess);
      return;
    }

    if (method === 'POST' && apiPath === '/tests/public/links/SMOKE/start') {
      await fulfillJson(route, { session: mockSession }, 201);
      return;
    }

    if (method === 'GET' && apiPath === '/tests/public/sessions/session-smoke') {
      await fulfillJson(route, { session: mockSession });
      return;
    }

    unhandledApiRequests.push(`${method} ${apiPath}${url.search}`);
    await fulfillJson(route, { success: false, error: { message: 'Unhandled smoke mock' } }, 404);
  });
};

const watchPageHealth = (page, browserErrors) => {
  page.on('console', (message) => {
    if (message.type() === 'error') {
      browserErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    browserErrors.push(error.message);
  });
};

const createContext = async (browser, { authenticated = false } = {}) => {
  const context = await browser.newContext();

  if (authenticated) {
    await context.addInitScript(() => {
      window.localStorage.setItem(
        'auth-storage',
        JSON.stringify({
          state: {
            user: { id: 1, email: 'admin@example.com', name: 'Admin User' },
            isAuthenticated: true,
          },
          version: 0,
        }),
      );
      window.localStorage.setItem('accessToken', 'mock-access-token');
    });
  }

  return context;
};

// A page with the API mocked. `allowedBrowserErrors` lists the console errors a scenario causes
// on purpose (a 404 chunk, a 5xx poll); anything else, or any unmocked request, fails the run.
const openMockedPage = async (browser, { publicMock = null, allowedBrowserErrors = [] } = {}) => {
  const unhandledApiRequests = [];
  const browserErrors = [];
  const context = await createContext(browser);
  await setupApiMocks(context, unhandledApiRequests, publicMock);
  const page = await context.newPage();
  watchPageHealth(page, browserErrors);

  return {
    page,
    assertHealthy: () => {
      assertNoBrowserErrors(
        browserErrors.filter((text) => !allowedBrowserErrors.some((pattern) => pattern.test(text))),
      );
      assertNoUnhandledApiRequests(unhandledApiRequests);
    },
    close: () => context.close(),
  };
};

const assertNoBrowserErrors = (browserErrors) => {
  if (browserErrors.length > 0) {
    throw new Error(`Browser emitted errors:\n${browserErrors.join('\n')}`);
  }
};

const assertNoUnhandledApiRequests = (unhandledApiRequests) => {
  if (unhandledApiRequests.length > 0) {
    throw new Error(`Unhandled API requests:\n${unhandledApiRequests.join('\n')}`);
  }
};

const runLoginAndProtectedRouteSmoke = async (browser) => {
  const unhandledApiRequests = [];
  const browserErrors = [];
  const context = await createContext(browser);
  await setupApiMocks(context, unhandledApiRequests);
  const page = await context.newPage();
  watchPageHealth(page, browserErrors);

  try {
    await page.goto(`${targetUrl}/login`);
    await page.getByLabel('Email').waitFor({ timeout: 10000 });
    await page.getByLabel('Пароль').waitFor({ timeout: 10000 });

    await page.goto(`${targetUrl}/admin/tests`);
    await page.waitForURL('**/login', { timeout: 10000 });

    assertNoBrowserErrors(browserErrors);
    assertNoUnhandledApiRequests(unhandledApiRequests);
  } finally {
    await context.close();
  }
};

const runAuthenticatedAdminTestsSmoke = async (browser) => {
  const unhandledApiRequests = [];
  const browserErrors = [];
  const context = await createContext(browser, { authenticated: true });
  await setupApiMocks(context, unhandledApiRequests);
  const page = await context.newPage();
  watchPageHealth(page, browserErrors);

  try {
    await page.goto(`${targetUrl}/admin/tests`);
    await page
      .getByText('JavaScript Basics')
      .waitFor({ timeout: 10000 })
      .catch(async (error) => {
        const bodyText = (await page.textContent('body')) ?? '';
        throw new Error(
          [
            error instanceof Error ? error.message : String(error),
            `Current URL: ${page.url()}`,
            `Visible text: ${bodyText.slice(0, 1000)}`,
            `Browser errors: ${browserErrors.join(' | ') || 'none'}`,
            `Unhandled API requests: ${unhandledApiRequests.join(' | ') || 'none'}`,
          ].join('\n'),
        );
      });

    assertNoBrowserErrors(browserErrors);
    assertNoUnhandledApiRequests(unhandledApiRequests);
  } finally {
    await context.close();
  }
};

const runEducationOrganizationsEditorSmoke = async (browser) => {
  const unhandledApiRequests = [];
  const browserErrors = [];
  const context = await createContext(browser, { authenticated: true });
  await setupApiMocks(context, unhandledApiRequests);
  const page = await context.newPage();
  watchPageHealth(page, browserErrors);

  try {
    await page.goto(`${targetUrl}/admin/public-links/organizations`);
    await page.getByRole('button', { name: 'Добавить заведение' }).waitFor({ timeout: 10000 });

    await page.getByRole('button', { name: 'Добавить заведение' }).click();
    await page.getByRole('dialog', { name: 'Новое учебное заведение' }).waitFor();
    await page.getByLabel('Название *').fill('Smoke Academy');
    await page.getByRole('button', { name: 'Создать заведение' }).click();
    await page.getByText('Smoke Academy', { exact: true }).waitFor({ timeout: 10000 });

    await page.getByRole('button', { name: 'Редактировать Smoke Academy' }).click();
    await page.getByRole('dialog', { name: 'Редактирование заведения' }).waitFor();
    await page.getByLabel('Название *').fill('Smoke Academy Updated');
    await page.getByRole('button', { name: 'Сохранить изменения' }).click();
    await page.getByText('Smoke Academy Updated', { exact: true }).waitFor({ timeout: 10000 });

    assertNoBrowserErrors(browserErrors);
    assertNoUnhandledApiRequests(unhandledApiRequests);
  } finally {
    await context.close();
  }
};

const runPublicSessionSmoke = async (browser) => {
  const unhandledApiRequests = [];
  const browserErrors = [];
  const context = await createContext(browser);
  await setupApiMocks(context, unhandledApiRequests);
  const page = await context.newPage();
  watchPageHealth(page, browserErrors);

  try {
    await page.goto(`${targetUrl}/t/SMOKE`);
    await page.getByText('Smoke Public Test').waitFor({ timeout: 10000 });
    await fillPublicEntryForm(page);
    await page.getByRole('button', { name: /Начать тестирование/ }).click();

    await page
      .waitForURL('**/t/SMOKE/session/session-smoke', { timeout: 10000 })
      .catch(async (error) => {
        const bodyText = (await page.textContent('body')) ?? '';
        const inputState = await page.evaluate(() =>
          Array.from(document.querySelectorAll('input')).map((input) => ({
            id: input.id,
            validationMessage: input.validationMessage,
            valid: input.checkValidity(),
            value: input.value,
          })),
        );
        throw new Error(
          [
            error instanceof Error ? error.message : String(error),
            `Current URL: ${page.url()}`,
            `Visible text: ${bodyText.slice(0, 1000)}`,
            `Input state: ${JSON.stringify(inputState)}`,
            `Browser errors: ${browserErrors.join(' | ') || 'none'}`,
            `Unhandled API requests: ${unhandledApiRequests.join(' | ') || 'none'}`,
          ].join('\n'),
        );
      });
    await page.getByText('Describe your learning experience').waitFor({ timeout: 10000 });

    assertNoBrowserErrors(browserErrors);
    assertNoUnhandledApiRequests(unhandledApiRequests);
  } finally {
    await context.close();
  }
};

const runCoreSmokes = async (browser) => {
  await runLoginAndProtectedRouteSmoke(browser);
  console.log('✓ /login and unauthenticated /admin/tests redirect smoke passed');

  await runAuthenticatedAdminTestsSmoke(browser);
  console.log('✓ authenticated /admin/tests smoke passed');

  await runEducationOrganizationsEditorSmoke(browser);
  console.log('✓ education organizations create/edit smoke passed');

  await runPublicSessionSmoke(browser);
  console.log('✓ /t/:code -> /t/:code/session/:sessionToken smoke passed');
};

// verify:gates runs this script before verify:e2e:critical gets to install Chromium.
const launchBrowser = async () => {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (!String(error).includes("Executable doesn't exist")) {
      throw error;
    }

    spawnSyncNpm(['exec', '--', 'playwright', 'install', 'chromium'], { stdio: 'inherit' });
    return chromium.launch({ headless: true });
  }
};

const main = async () => {
  if (buildOutDir) {
    process.on('exit', () => rmSync(buildOutDir, { recursive: true, force: true }));
  }

  let previewProcess = null;
  let getPreviewLogs = () => '';

  try {
    await buildClient();
    previewPort = await findAvailablePort();
    targetUrl = `http://${previewHost}:${previewPort}`;
    const { preview, getLogs } = startPreview();
    previewProcess = preview;
    getPreviewLogs = getLogs;
    await waitForClient(targetUrl, 30000);

    const browser = await launchBrowser();
    try {
      if (!onlyScenarios) {
        await runCoreSmokes(browser);
      }

      await runStudentResultScenarios(
        { baseUrl: targetUrl, openMockedPage: (options) => openMockedPage(browser, options) },
        onlyScenarios,
      );
    } finally {
      await browser.close();
    }

    console.log('Critical frontend e2e smoke passed.');
  } catch (error) {
    console.error('Critical frontend e2e smoke failed.');
    console.error(error instanceof Error ? error.message : String(error));
    const logs = getPreviewLogs();
    if (logs) {
      console.error('\n--- Preview logs ---');
      console.error(logs);
      console.error('--- End preview logs ---');
    }
    process.exitCode = 1;
  } finally {
    if (previewProcess) {
      await stopProcessTree(previewProcess);
    }
  }
};

await main();
