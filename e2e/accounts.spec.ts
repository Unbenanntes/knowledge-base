// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base, type Browser, type Page } from '@playwright/test';
import { WebSocket } from 'ws';

const PASSWORD = 'correct horse 1';
const owner = { name: '林墨', email: 'owner@example.org' };
const ada = { name: 'Ada 王', email: 'ada@example.org' };

/** Fails a test when the browser reports something, such as a blocked script or an exception. */
const watch = (page: Page) => {
  const reports: string[] = [];
  page.on('pageerror', ({ message }) => reports.push(message));
  page.on('console', (message) => {
    // Refused requests are part of the tests. What they look like is checked there.
    const isRefusal = message.text().startsWith('Failed to load resource');
    if (['error', 'warning'].includes(message.type()) && !isRefusal) reports.push(message.text());
  });
  return reports;
};

const test = base.extend<{ quiet: undefined }>({
  quiet: [
    async ({ page }, use) => {
      const reports = watch(page);
      await use(undefined);
      expect(reports).toEqual([]);
    },
    { auto: true },
  ],
});
test.describe.configure({ mode: 'serial' });

/** Somebody else, at another computer. */
const newPerson = async (browser: Browser) => (await browser.newContext()).newPage();

const signIn = async (page: Page, email: string, password = PASSWORD) => {
  await page.goto('/sign-in');
  await page.getByLabel('邮箱').fill(email);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录' }).click();
};

const openMembers = async (page: Page) => {
  await signIn(page, owner.email);
  await page.getByRole('link', { name: '成员', exact: true }).click();
  await expect(page.getByRole('heading', { name: '成员' })).toBeVisible();
};

/** Opens the connection for editing with the cookies of a browser. */
const connect = async (page: Page) => {
  const cookies = await page.context().cookies();
  const socket = new WebSocket(`ws://localhost:${process.env.COLLAB_PORT ?? '3102'}/collab`, {
    origin: new URL(page.url()).origin,
    headers: { cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; ') },
  });
  const closed = new Promise<{ code: number; at: number }>((resolve) => {
    socket.on('close', (code) => {
      resolve({ code, at: Date.now() });
    });
  });
  await new Promise((resolve, reject) => {
    socket.on('open', resolve);
    socket.on('error', reject);
  });
  return { socket, closed };
};

const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** WCAG 2.2 AA as far as a program can tell, in both colour schemes, and no sideways scrolling. */
const checkLook = async (page: Page, name: string) => {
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

test('the first person creates the workspace (FR-1.1)', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/sign-in');
  await expect(page.getByRole('heading', { name: '知识库还没有账号' })).toBeVisible();
  await checkLook(page, 'sign-in-first');
  await page.getByRole('link', { name: '创建第一个账号' }).click();
  await expect(page.getByRole('heading', { name: '创建第一个账号' })).toBeVisible();
  await checkLook(page, 'sign-up-first');

  await page.getByLabel('姓名').fill(owner.name);
  await expect(page.locator('.manuscript .ink')).toHaveText(['林', '墨']);
  await page.getByLabel('邮箱').fill(owner.email);
  await page.getByLabel('设置密码').fill('onlyletters');
  await page.getByRole('button', { name: '创建账号' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '密码至少 8 个字符' })).toBeVisible();
  await checkLook(page, 'sign-up-problem');

  await page.getByLabel('设置密码').fill(PASSWORD);
  await page.getByRole('button', { name: '创建账号' }).click();
  await expect(page.getByRole('heading', { name: owner.name })).toBeVisible();
  await checkLook(page, 'home');
});

test('without an invitation nobody else gets in (FR-1.1)', async ({ page }) => {
  await page.goto('/sign-up');
  await expect(page.getByRole('heading', { name: '注册需要邀请' })).toBeVisible();
  await page.goto('/join#wrong');
  await expect(page.getByRole('alert').filter({ hasText: '链接或邀请码无效' })).toBeVisible();
  await checkLook(page, 'join-invalid');
});

test('an invitation link adds a member (FR-1.1, FR-1.2)', async ({ page, browser }) => {
  await openMembers(page);
  await page.getByRole('button', { name: '邀请成员' }).click();
  await checkLook(page, 'invite');
  await page.getByLabel('邮箱').fill('ada@');
  await page.getByRole('button', { name: '创建邀请' }).click();
  await expect(page.getByLabel('邮箱')).toHaveJSProperty(
    'validationMessage',
    '“ada@”不是完整的邮箱地址。',
  );
  await page.getByLabel('邮箱').fill(`${ada.email}，bob@example.org\n${owner.email}`);
  await page.getByRole('button', { name: '创建邀请' }).click();
  const row = (email: string) =>
    page.getByRole('dialog').getByRole('listitem').filter({ hasText: email });
  await expect(row(owner.email)).toContainText('已有账号');
  await checkLook(page, 'invite-links');
  await row(ada.email).getByRole('button', { name: '复制链接' }).click();
  await expect(row(ada.email).getByRole('button')).toHaveText('已复制');
  const link = await copied(page);
  await page.getByRole('button', { name: '关闭', exact: true }).click();

  const other = await newPerson(browser);
  const reports = watch(other);
  await other.goto(link);
  await expect(other.getByLabel('邮箱')).toHaveValue(ada.email);
  await expect(other.getByLabel('邮箱')).not.toBeEditable();
  await other.getByLabel('姓名').fill(ada.name);
  await checkLook(other, 'join');
  await other.getByLabel('设置密码').fill(PASSWORD);
  await other.getByRole('button', { name: '创建账号' }).click();
  await expect(other.getByRole('heading', { name: ada.name })).toBeVisible();
  // A member sees no members, not even at the address of the page.
  await expect(other.getByRole('link', { name: '成员' })).toHaveCount(0);
  await other.goto('/members');
  await expect(other.getByText('只有管理员可以查看成员列表。')).toBeVisible();
  expect(reports).toEqual([]);

  await page.getByRole('button', { name: '撤回给 bob@example.org 的邀请' }).click();
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: ada.name })).toContainText('成员');
  await expect(page.getByText('bob@example.org')).toHaveCount(0);
});

test('a reset link sets a new password (FR-1.1)', async ({ page, browser }) => {
  await openMembers(page);
  await page.getByRole('button', { name: `管理 ${ada.name}` }).click();
  await checkLook(page, 'manage');
  await page.getByRole('button', { name: '生成重置链接' }).click();
  await page.getByRole('button', { name: '复制重置链接' }).click();
  await expect(page.getByRole('button', { name: '已复制' })).toBeVisible();
  const link = await copied(page);

  const other = await newPerson(browser);
  await other.goto('/forgot-password');
  await expect(other.getByText('请联系工作区管理员')).toBeVisible();
  await checkLook(other, 'forgot-password');
  await other.goto(link);
  await checkLook(other, 'reset-password');
  await other.getByLabel('设置密码').fill('another horse 2');
  await other.getByRole('button', { name: '设置新密码' }).click();
  await expect(other.getByRole('heading', { name: '新密码已生效' })).toBeVisible();
  await signIn(other, ada.email);
  await expect(other.getByText('邮箱或密码不正确。')).toBeVisible();
  await signIn(other, ada.email, 'another horse 2');
  await expect(other.getByRole('heading', { name: ada.name })).toBeVisible();
});

test('roles and deactivation (FR-1.1, FR-1.2)', async ({ page, browser }) => {
  const other = await newPerson(browser);
  await signIn(other, ada.email, 'another horse 2');
  await expect(other.getByRole('heading', { name: ada.name })).toBeVisible();

  await openMembers(page);
  const row = page.getByRole('row').filter({ hasText: ada.email });
  await page.getByRole('button', { name: `管理 ${ada.name}` }).click();
  await page.getByRole('button', { name: '设为管理员' }).click();
  await expect(row).toContainText('管理员');

  // An administrator manages members, but neither the owner nor roles.
  await other.reload();
  await other.getByRole('link', { name: '成员', exact: true }).click();
  await expect(other.getByRole('row').filter({ hasText: owner.email })).toContainText('所有者');
  await expect(other.getByRole('button', { name: `管理 ${owner.name}` })).toHaveCount(0);
  await other.getByRole('button', { name: '邀请成员' }).click();
  await expect(other.getByLabel('角色')).toHaveCount(0);

  await page.getByRole('button', { name: '停用账号' }).click();
  await checkLook(page, 'deactivate');
  const [mine, theirs] = [await connect(page), await connect(other)];
  const startedAt = Date.now();
  await page.getByRole('button', { name: '停用账号' }).click();
  await expect(page.getByText('这个账号已停用')).toBeVisible();
  const { code, at } = await theirs.closed;
  expect(code).toBe(4401);
  expect(at - startedAt).toBeLessThan(5000);
  await expect(connect(other)).rejects.toThrow('401');
  expect(mine.socket.readyState).toBe(WebSocket.OPEN);
  mine.socket.close();
  await page.keyboard.press('Escape');
  await expect(row).toContainText('已停用');
  await checkLook(page, 'members');

  await other.goto('/');
  await expect(other).toHaveURL('/sign-in');
  await signIn(other, ada.email, 'another horse 2');
  await expect(other.getByText('这个账号已停用。如需恢复')).toBeVisible();
  await checkLook(other, 'sign-in');

  await page.getByRole('button', { name: `管理 ${ada.name}` }).click();
  await page.getByRole('button', { name: '恢复账号' }).click();
  await expect(page.getByRole('button', { name: '停用账号' })).toBeVisible();
  await signIn(other, ada.email, 'another horse 2');
  await expect(other.getByRole('heading', { name: ada.name })).toBeVisible();
});

test('the invite code lets people sign up (FR-1.1)', async ({ page, browser }) => {
  await openMembers(page);
  await page.getByRole('button', { name: '开启邀请码' }).click();
  await page.getByRole('button', { name: '复制邀请码' }).click();
  await expect(page.getByRole('button', { name: '已复制' })).toBeVisible();
  const code = await copied(page);

  const other = await newPerson(browser);
  await other.goto('/sign-in');
  await other.getByRole('link', { name: '注册账号' }).click();
  await other.getByLabel('姓名').fill('周舟');
  await other.getByLabel('邮箱').fill('zhou@example.org');
  await other.getByLabel('设置密码').fill(PASSWORD);
  await other.getByLabel('邀请码').fill('wrong');
  await checkLook(other, 'sign-up-code');
  await other.getByRole('button', { name: '创建账号' }).click();
  await expect(other.getByText('链接或邀请码无效')).toBeVisible();
  await other.getByLabel('邀请码').fill(code);
  await other.getByRole('button', { name: '创建账号' }).click();
  await expect(other.getByRole('heading', { name: '周舟' })).toBeVisible();

  await page.getByRole('button', { name: '更换邀请码' }).click();
  await expect(page.locator('output')).not.toHaveText(code);
  await page.getByRole('button', { name: '关闭邀请码' }).click();
  await expect(page.getByRole('button', { name: '开启邀请码' })).toBeVisible();
});

test('the owner hands the workspace over (FR-1.2)', async ({ page }) => {
  await openMembers(page);
  await page.getByRole('button', { name: `管理 ${ada.name}` }).click();
  await page.getByRole('button', { name: '转让所有权' }).click();
  await page.getByRole('button', { name: '转让所有权' }).click();
  await expect(page.getByRole('row').filter({ hasText: ada.email })).toContainText('所有者');
  await expect(page.getByRole('row').filter({ hasText: owner.email })).toContainText('管理员');
  await expect(page.getByRole('button', { name: `管理 ${ada.name}` })).toHaveCount(0);
});

test('signing out, and the lock after five wrong passwords (FR-1.1)', async ({ page }) => {
  await signIn(page, 'zhou@example.org');
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page).toHaveURL('/sign-in');
  await page.goto('/');
  await expect(page).toHaveURL('/sign-in');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await signIn(page, 'zhou@example.org', 'wrong');
    await expect(page.getByRole('alert').filter({ hasText: /./ })).toBeVisible();
  }
  await signIn(page, 'zhou@example.org');
  await expect(page.getByText('登录已锁定')).toBeVisible();
});

test('asking for a mail with a reset link (FR-1.1)', async ({ page }) => {
  // These services have no mail server. The API's own tests send the mails.
  await page.route('/api/auth/options', (route) =>
    route.fulfill({
      json: { signUp: { firstUser: false, open: false, inviteCode: false }, mail: true },
    }),
  );
  await page.route('/api/auth/request-password-reset', (route) =>
    route.fulfill({ status: 202, json: {} }),
  );
  await page.goto('/forgot-password');
  await page.getByLabel('邮箱').fill(owner.email);
  const request = page.waitForRequest('/api/auth/request-password-reset');
  await page.getByRole('button', { name: '发送重置链接' }).click();
  expect((await request).postDataJSON()).toEqual({ email: owner.email });
  await expect(page.getByRole('status')).toContainText('如果这个邮箱有账号');
});

test('a link can be copied by hand where the browser blocks the clipboard', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await signIn(page, ada.email, 'another horse 2');
  await page.getByRole('link', { name: '成员', exact: true }).click();
  await page.getByRole('button', { name: '邀请成员' }).click();
  await page.getByLabel('邮箱').fill('eve@example.org');
  await page.getByRole('button', { name: '创建邀请' }).click();
  await page.getByRole('button', { name: '复制链接' }).click();
  await expect(page.getByLabel('复制链接：请手动复制')).toHaveValue(/\/join#.{20}/);
  await checkLook(page, 'copy-by-hand');
});

test('the pages run no injected scripts', async ({ browser }) => {
  // Not the page of the other tests: this one is meant to report something.
  const page = await newPerson(browser);
  const response = await page.goto('/sign-in');
  const policy = response?.headers()['content-security-policy'] ?? '';
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain('unsafe');
  const blocked = await page.evaluate(
    () =>
      new Promise((resolve) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          resolve(event.effectiveDirective);
        });
        const element = document.createElement('div');
        element.innerHTML = '<img src="data:," onerror="document.title = \'run\'">';
        document.body.append(element);
      }),
  );
  expect(blocked).toBe('script-src-attr');
  await expect(page).not.toHaveTitle('run');
});
