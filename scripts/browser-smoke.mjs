#!/usr/bin/env node
// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Lightweight browser smoke suite against built `dist` in sample mode.
 *
 * Verifies real Chromium rendering across core routes, light/dark themes,
 * desktop/narrow viewports, and top-level overlays without requiring a Hub
 * backend or GCP access:
 *   1. Zero uncaught `pageerror` or `console.error`
 *   2. Zero HTTP responses >= 400 (broken chunks, missing fonts/SVGs)
 *   3. Zero horizontal overflow (`scrollWidth <= innerWidth + 1`)
 *   4. Zero unrendered Material Symbols ligatures (`scrollWidth` within glyph bounds)
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(HERE, '..');
const DIST_DIR = path.join(UI_ROOT, 'dist');
const ARTIFACTS_DIR = path.join(HERE, 'artifacts');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

const CORE_ROUTES = [
  { name: 'home', hash: '#/' },
  { name: 'fleet', hash: '#/fleet' },
  { name: 'agent-overview', hash: '#/agents/checkout_assistant' },
  { name: 'playground', hash: '#/agents/checkout_assistant/playground' },
  { name: 'eval-runs', hash: '#/eval-runs' },
  { name: 'datasets', hash: '#/datasets' },
  { name: 'traces', hash: '#/traces' },
  { name: 'deployments', hash: '#/deployments' },
  { name: 'monitoring', hash: '#/monitoring' },
  { name: 'sources', hash: '#/sources' },
  { name: 'extension-details', hash: '#/extensions/adk' },
  { name: 'extension-about', hash: '#/extensions/adk?view=about' },
];

const NARROW_ROUTES = [
  { name: 'home-narrow', hash: '#/' },
  { name: 'fleet-narrow', hash: '#/fleet' },
  { name: 'agent-overview-narrow', hash: '#/agents/checkout_assistant' },
];

function resolveBrowserExecutable() {
  const candidates = [
    process.env.CHROME_BIN,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function cleanProxyEnv() {
  const env = { ...process.env };
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) {
    delete env[key];
  }
  return env;
}

function startDistServer(distDir) {
  const server = http.createServer((req, res) => {
    const rawUrl = req.url || '/';
    const urlPath = rawUrl.split('?')[0];
    if (urlPath === '/sample') {
      res.writeHead(302, { Location: '/sample/' });
      res.end();
      return;
    }

    const candidates = [];
    if (urlPath === '/sample/' || urlPath === '/sample/index.html') {
      candidates.push(path.join(distDir, 'sample', 'index.html'));
    } else if (urlPath.startsWith('/sample/')) {
      const stripped = urlPath.slice('/sample/'.length);
      candidates.push(path.join(distDir, 'sample', stripped), path.join(distDir, stripped));
    } else if (urlPath === '/' || urlPath === '/index.html') {
      candidates.push(path.join(distDir, 'index.html'));
    } else {
      candidates.push(path.join(distDir, urlPath.replace(/^\/+/, '')));
    }

    let filePath = candidates.find((p) => {
      const resolved = path.resolve(p);
      return resolved.startsWith(distDir + path.sep) && fs.existsSync(resolved) && fs.statSync(resolved).isFile();
    });

    if (!filePath && !path.extname(urlPath)) {
      filePath = urlPath.startsWith('/sample/')
        ? path.join(distDir, 'sample', 'index.html')
        : path.join(distDir, 'index.html');
    }

    if (!filePath || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function runInvariantsCheck(page, label) {
  await page.waitForFunction(
    () => {
      const root = document.getElementById('root');
      return Boolean(root && root.textContent && root.textContent.trim().length > 0);
    },
    null,
    { timeout: 15_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);

  return page.evaluate((currentLabel) => {
    const problems = [];
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    if (overflow > 1) {
      problems.push(`${currentLabel}: horizontal overflow (${document.documentElement.scrollWidth}px > ${window.innerWidth}px)`);
    }

    const icons = document.querySelectorAll('span.material-symbols-rounded:not([data-icon-svg])');
    for (const el of icons) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest('[aria-hidden="true"]')?.classList.contains('sr-only') || el.classList.contains('sr-only')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const fontSize = parseFloat(style.fontSize) || 20;
      // A rendered Material Symbols ligature occupies ~1em square; an unrendered glyph name draws as wide ASCII text.
      if (el.scrollWidth > fontSize * 1.65) {
        const text = (el.textContent || '').trim();
        const host = el.closest('[id]')?.id || el.parentElement?.tagName || 'unknown';
        problems.push(
          `${currentLabel}: unrendered icon ligature "${text}" (scrollWidth=${Math.round(el.scrollWidth)}px, fontSize=${fontSize}px, host=${host})`,
        );
      }
    }
    return problems;
  }, label);
}

async function runInteractiveJourney(page, label, errors, badResponses, fn) {
  const prevErrCount = errors.length;
  const prevRespCount = badResponses.length;
  const journeyProblems = [];
  try {
    await fn();
  } catch (err) {
    journeyProblems.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const layoutProblems = await runInvariantsCheck(page, label);
  const newErrors = errors.slice(prevErrCount).map((e) => `${label}: ${e}`);
  const newResps = badResponses.slice(prevRespCount).map((r) => `${label}: ${r}`);
  const all = [...journeyProblems, ...layoutProblems, ...newErrors, ...newResps];
  if (all.length > 0) {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, `${label.replaceAll('/', '_')}.png`), fullPage: true });
  }
  return all;
}

async function openContext(browser, viewport, theme) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((mode) => {
    window.localStorage.setItem('acc.onboard.mode', 'builder');
    window.localStorage.setItem('acc.onboard.seen', JSON.stringify(['builder', 'manager']));
    window.localStorage.setItem('acc.theme.mode', mode);
  }, theme);
  const page = await context.newPage();

  const errors = [];
  const badResponses = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) badResponses.push(`HTTP ${res.status()} ${res.url()}`);
  });

  return { context, page, errors, badResponses };
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.error(`Missing built bundle at ${path.join(DIST_DIR, 'index.html')}. Run "npm run build" first.`);
    process.exit(1);
  }

  const hasSampleEdition = fs.existsSync(path.join(DIST_DIR, 'sample', 'index.html'));
  const { server, port } = await startDistServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}${hasSampleEdition ? '/sample/' : '/'}`;
  const sampleAgent = hasSampleEdition ? 'checkout_assistant' : 'billing_assistant';
  const coreRoutes = CORE_ROUTES.map((route) => ({
    ...route,
    hash: route.hash.replace('checkout_assistant', sampleAgent),
  }));
  const narrowRoutes = NARROW_ROUTES.map((route) => ({
    ...route,
    hash: route.hash.replace('checkout_assistant', sampleAgent),
  }));
  const executablePath = resolveBrowserExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    env: cleanProxyEnv(),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server'],
  });

  const failures = [];
  let checksRun = 0;

  try {
    for (const theme of ['light', 'dark']) {
      const { context, page, errors, badResponses } = await openContext(browser, { width: 1440, height: 900 }, theme);
      try {
        for (const route of coreRoutes) {
          const label = `${theme}/desktop/${route.name}`;
          const prevErrCount = errors.length;
          const prevRespCount = badResponses.length;
          await page.goto(`${baseUrl}?theme=${theme}${route.hash}`, { waitUntil: 'domcontentloaded' });
          const layoutProblems = await runInvariantsCheck(page, label);
          const newErrors = errors.slice(prevErrCount).map((e) => `${label}: ${e}`);
          const newResps = badResponses.slice(prevRespCount).map((r) => `${label}: ${r}`);
          const all = [...layoutProblems, ...newErrors, ...newResps];
          checksRun += 1;
          if (all.length > 0) {
            fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
            await page.screenshot({ path: path.join(ARTIFACTS_DIR, `${label.replaceAll('/', '_')}.png`), fullPage: true });
            failures.push(...all);
          }
        }

        if (theme === 'light') {
          const label = `${theme}/desktop/interactive-overlays`;
          const prevErrCount = errors.length;
          await page.goto(`${baseUrl}?theme=${theme}#/`, { waitUntil: 'domcontentloaded' });
          await runInvariantsCheck(page, `${label}-init`);

          await page.click('#acc-nav-settings');
          await page.waitForSelector('[role="menu"]', { state: 'visible', timeout: 5_000 });
          failures.push(...(await runInvariantsCheck(page, `${label}-settings-menu`)));
          await page.keyboard.press('Escape');

          await page.click('#acc-nav-extensions');
          await page.waitForSelector('[role="dialog"]', { state: 'visible', timeout: 5_000 });
          failures.push(...(await runInvariantsCheck(page, `${label}-extensions-drawer`)));
          await page.keyboard.press('Escape');

          failures.push(...errors.slice(prevErrCount).map((e) => `${label}: ${e}`));
          checksRun += 1;

          const journeys = !hasSampleEdition
            ? []
            : [
                [
                  `${theme}/desktop/journey-home-tabs-search`,
                  async () => {
                    await page.goto(`${baseUrl}?theme=${theme}#/`, { waitUntil: 'domcontentloaded' });
                    const tabs = page.locator('[role="tab"]');
                    await tabs.first().waitFor({ state: 'visible', timeout: 10_000 });
                    const fleetTab = page.getByRole('tab', { name: /Fleet overview/i });
                    if ((await fleetTab.count()) > 0) {
                      await fleetTab.first().click();
                      await page.waitForFunction(
                        () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('Fleet overview'),
                        null,
                        { timeout: 5_000 },
                      );
                      const allAgentsTab = page.getByRole('tab', { name: /All agents/i });
                      if ((await allAgentsTab.count()) > 0) {
                        await allAgentsTab.first().click();
                      }
                    }
                    const searchInput = page.locator('input[data-acc-home-search-input="hero"]');
                    await searchInput.waitFor({ state: 'visible', timeout: 10_000 });
                    await searchInput.fill('agent');
                    const searchValue = await searchInput.inputValue();
                    if (searchValue !== 'agent') {
                      throw new Error(`expected home search value "agent", got ${JSON.stringify(searchValue)}`);
                    }
                    await searchInput.press('Escape');
                  },
                ],
                [
                  `${theme}/desktop/journey-playground-composer`,
                  async () => {
                    await page.goto(`${baseUrl}?theme=${theme}#/agents/${sampleAgent}/playground`, { waitUntil: 'domcontentloaded' });
                    const composer = page.locator('textarea').first();
                    await composer.waitFor({ state: 'visible', timeout: 10_000 });
                    await composer.fill('Hello agent');
                    const value = await composer.inputValue();
                    if (value !== 'Hello agent') {
                      throw new Error(`expected composer value "Hello agent", got ${JSON.stringify(value)}`);
                    }
                  },
                ],
                [
                  `${theme}/desktop/journey-eval-runs-detail`,
                  async () => {
                    await page.goto(`${baseUrl}?theme=${theme}#/eval-runs`, { waitUntil: 'domcontentloaded' });
                    await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible', timeout: 10_000 });
                    const firstRow = page.locator('tbody tr').first();
                    await firstRow.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
                    if ((await firstRow.count()) > 0 && (await firstRow.isVisible())) {
                      await firstRow.click();
                      await page.waitForTimeout(200);
                    }
                  },
                ],
                [
                  `${theme}/desktop/journey-traces-detail`,
                  async () => {
                    await page.goto(`${baseUrl}?theme=${theme}#/traces`, { waitUntil: 'domcontentloaded' });
                    await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible', timeout: 10_000 });
                    const firstRow = page.locator('tbody tr').first();
                    await firstRow.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
                    if ((await firstRow.count()) > 0 && (await firstRow.isVisible())) {
                      await firstRow.click();
                      await page.waitForTimeout(200);
                    }
                  },
                ],
              ];

          for (const [journeyLabel, fn] of journeys) {
            const problems = await runInteractiveJourney(page, journeyLabel, errors, badResponses, fn);
            checksRun += 1;
            failures.push(...problems);
          }
        }
      } finally {
        await context.close();
      }
    }

    const { context, page, errors, badResponses } = await openContext(browser, { width: 390, height: 844 }, 'light');
    try {
      for (const route of narrowRoutes) {
        const label = `light/narrow/${route.name}`;
        const prevErrCount = errors.length;
        const prevRespCount = badResponses.length;
        await page.goto(`${baseUrl}?theme=light${route.hash}`, { waitUntil: 'domcontentloaded' });
        const layoutProblems = await runInvariantsCheck(page, label);
        const all = [
          ...layoutProblems,
          ...errors.slice(prevErrCount).map((e) => `${label}: ${e}`),
          ...badResponses.slice(prevRespCount).map((r) => `${label}: ${r}`),
        ];
        checksRun += 1;
        if (all.length > 0) {
          fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
          await page.screenshot({ path: path.join(ARTIFACTS_DIR, `${label.replaceAll('/', '_')}.png`), fullPage: true });
          failures.push(...all);
        }
      }
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  if (failures.length > 0) {
    console.error(`browser-smoke: ${failures.length} failure(s) across ${checksRun} checks:`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }

  console.log(`browser-smoke: ${checksRun}/${checksRun} checks passed (0 console/page errors, 0 HTTP >=400, 0 overflow, 0 broken icons).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
