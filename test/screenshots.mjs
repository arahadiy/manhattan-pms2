import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = '/opt/cursor/artifacts/manhattan-pms2-screenshots';
const address = process.env.PMS_TEST_URL || 'http://127.0.0.1:4196/';

const server = process.env.PMS_TEST_URL ? null : spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: new URL(address).port },
  stdio: 'inherit',
});

async function shot(page, name, width, height) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(150);
  const file = path.join(outDir, `${name}-${width}x${height}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

try {
  for (let n = 0; ; n++) {
    try {
      if ((await fetch(address)).ok) break;
    } catch {}
    if (n > 40) throw new Error('Server demo tidak siap.');
    await setTimeout(100);
  }
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const page = await browser.newPage();
  const saved = [];
  const go = async (menu, id) => {
    const target = page.locator(`.dropdown [data-screen="${id}"]`);
    await page.getByRole('button', { name: menu, exact: false }).first().click();
    await target.click();
  };
  await page.goto(address);
  await page.locator('[data-action=login-cs]').click();
  await go('Customer Services', 'open');
  saved.push(await shot(page, 'cs-tenant-request-open-row-actions', 1280, 800));
  await page.setViewportSize({ width: 390, height: 844 });
  const grid = page.locator('.grid-scroll').first();
  await grid.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  saved.push(await shot(page, 'cs-tenant-request-open-row-actions', 390, 844));
  await go('Customer Services', 'wo');
  await page.locator('[data-action=wo-add]').click();
  await page.locator('#dialog').waitFor({ state: 'visible' });
  for (const size of [[1280, 800], [390, 844]]) {
    saved.push(await shot(page, 'add-wo-internal-only-dialog', size[0], size[1]));
  }
  await page.locator('[data-dialog=cancel]').first().click();
  await go('Customer Services', 'open');
  await page.locator('[data-action=request-add]').click();
  await page.locator('#dialog').waitFor({ state: 'visible' });
  const date = page.locator('#dialog [name=date]');
  await date.fill('');
  await date.pressSequentially('02032026', { delay: 40 });
  saved.push(await shot(page, 'date-field-mask-typing', 1280, 800));
  await page.locator('[data-dialog=cancel]').first().click();
  await go('Customer Services', 'items');
  for (const size of [[1280, 800], [390, 844]]) {
    saved.push(await shot(page, 'pager-first-last', size[0], size[1]));
  }
  await page.locator('[data-action=logout]').click();
  await page.locator('[data-action=login-eng]').click();
  const stMenu = page.getByRole('button', { name: 'Serah Terima Unit', exact: false });
  await stMenu.click();
  await page.locator('.menu-group').filter({ has: stMenu }).locator('.dropdown').waitFor({ state: 'visible' });
  for (const size of [[1280, 800], [390, 844]]) {
    saved.push(await shot(page, 'eng-serah-terima-menu', size[0], size[1]));
  }
  await browser.close();
  console.log('Screenshots saved:\n' + saved.join('\n'));
} finally {
  server?.kill();
}