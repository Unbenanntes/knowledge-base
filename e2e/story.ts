// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// What all browser tests share. They run in the order of their file names, and each file goes on
// with the accounts that the one before has left.
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base, type Browser, type Page } from '@playwright/test';

export const PASSWORD = 'correct horse 1';
/** Creates the workspace, and is one of its administrators at the end of the first file. */
export const owner = { name: '林墨', email: 'owner@example.org' };
/** Owns the workspace at the end of the first file, and has a new password. */
export const ada = { name: 'Ada 王', email: 'ada@example.org' };
export const ADAS_PASSWORD = 'another horse 2';

/** Fails a test when the browser reports something, such as a blocked script or an exception. */
export const watch = (page: Page) => {
  const reports: string[] = [];
  page.on('pageerror', ({ message }) => reports.push(message));
  page.on('console', (message) => {
    // Refused requests are part of the tests. What they look like is checked there.
    const isRefusal = message.text().startsWith('Failed to load resource');
    if (['error', 'warning'].includes(message.type()) && !isRefusal) reports.push(message.text());
  });
  return reports;
};

export const test = base.extend<{ quiet: undefined }>({
  quiet: [
    async ({ page }, use) => {
      const reports = watch(page);
      await use(undefined);
      expect(reports).toEqual([]);
    },
    { auto: true },
  ],
});
/** Somebody else, at another computer. */
export const newPerson = async (browser: Browser) => (await browser.newContext()).newPage();

export const signIn = async (page: Page, email: string, password = PASSWORD) => {
  await page.goto('/sign-in');
  await page.getByLabel('邮箱').fill(email);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录' }).click();
};

/** WCAG 2.2 AA as far as a program can tell, in both colour schemes, and no sideways scrolling. */
export const checkLook = async (page: Page, name: string) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect
        .soft(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]))
        .toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect.soft(overflow, `${name} at ${String(width)} px`).toBe(0);
      if (process.env.SCREENSHOTS) {
        await page.screenshot({
          path: `${process.env.SCREENSHOTS}/${name}-${colorScheme}-${String(width)}.png`,
        });
      }
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });
};

export const sidebar = (page: Page) => page.getByRole('navigation', { name: '空间' });
export const inSidebar = (page: Page, name: string) =>
  sidebar(page).getByRole('link', { name, exact: true });

/** Calls the API as the person at this page. */
export const callApi = (page: Page, method: string, path: string, body?: object) =>
  page.evaluate(
    async ([method, path, body]) => {
      const response = await fetch(`/api${path}`, {
        method,
        ...(body && { body, headers: { 'content-type': 'application/json' } }),
      });
      const text = await response.text();
      return { status: response.status, data: (text ? JSON.parse(text) : null) as unknown };
    },
    [method, path, body && JSON.stringify(body)] as const,
  );

/** Signs in `ada` or somebody with the usual password. */
export const enter = async (page: Page, { name, email }: typeof ada) => {
  await signIn(page, email, email === ada.email ? ADAS_PASSWORD : PASSWORD);
  await expect(page.getByRole('heading', { name: `${name}，你好` })).toBeVisible();
};

export const enterElsewhere = async (browser: Browser, person: typeof ada) => {
  const page = await newPerson(browser);
  const reports = watch(page);
  await enter(page, person);
  return { page, reports };
};
