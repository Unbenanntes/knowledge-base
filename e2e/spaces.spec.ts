// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { expect, type Browser, type Page } from '@playwright/test';
import {
  ada,
  ADAS_PASSWORD,
  checkLook,
  newPerson,
  owner,
  PASSWORD,
  signIn,
  test,
  watch,
} from './story.ts';

test.describe.configure({ mode: 'serial' });

const su = { name: '苏晴', email: 'su@example.org' };
const DESIGN = '设计组';
const NOTES = '读书笔记';
let designAddress = '';

const sidebar = (page: Page) => page.getByRole('navigation', { name: '空间' });
const inSidebar = (page: Page, name: string) =>
  sidebar(page).getByRole('link', { name, exact: true });

/** Calls the API as the person at this page. */
const callApi = (page: Page, method: string, path: string, body?: object) =>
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

const enter = async (page: Page, { name, email }: typeof ada) => {
  await signIn(page, email, email === ada.email ? ADAS_PASSWORD : PASSWORD);
  await expect(page.getByRole('heading', { name: `${name}，你好` })).toBeVisible();
};

const enterElsewhere = async (browser: Browser, person: typeof ada) => {
  const page = await newPerson(browser);
  const reports = watch(page);
  await enter(page, person);
  return { page, reports };
};

const openSettings = async (page: Page, name: string) => {
  await inSidebar(page, name).click();
  await page.getByRole('link', { name: '空间设置' }).click();
  await expect(page.getByRole('heading', { name: '空间设置' })).toBeVisible();
};

const setRole = async (page: Page, person: typeof ada, role: string) => {
  await page.getByRole('button', { name: `管理 ${person.name}` }).click();
  await page.getByRole('radio', { name: role }).check();
  await page.getByRole('button', { name: '保存角色' }).click();
};

const memberRow = (page: Page, person: typeof ada) =>
  page.getByRole('row').filter({ hasText: person.email });

test('somebody creates a private space (FR-2.1)', async ({ page }) => {
  await enter(page, ada);
  await expect(page.getByText('还没有空间。')).toBeVisible();
  await checkLook(page, 'home-empty');

  await page.getByRole('main').getByRole('button', { name: '新建空间' }).click();
  await expect(page.getByRole('radio', { name: '私密' })).toBeChecked();
  await expect(page.getByLabel('没有单独指定角色的人')).toHaveCount(0);
  await page.getByLabel('名称').fill('  ');
  await page.getByRole('button', { name: '创建空间' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '有一项填写不正确' })).toBeVisible();
  await page.getByLabel('名称').fill(DESIGN);
  await page.getByLabel('图标（可选）').fill('图');
  await page.getByRole('button', { name: '创建空间' }).click();
  await expect(page.getByLabel('图标（可选）')).toHaveJSProperty(
    'validationMessage',
    '请只填一个 Emoji，或者留空。',
  );
  await page.getByLabel('图标（可选）').fill('📐');
  await page.getByLabel('简介（可选）').fill('界面与字体。\n每周一更新。');
  await checkLook(page, 'space-new');
  await page.getByRole('button', { name: '创建空间' }).click();

  await expect(page.getByRole('heading', { name: DESIGN })).toBeVisible();
  await expect(page.getByText('私密空间，你是空间管理员。')).toBeVisible();
  await expect(page.getByText('界面与字体。')).toBeVisible();
  await expect(inSidebar(page, DESIGN)).toHaveAttribute('aria-current', 'page');
  await checkLook(page, 'space');
  designAddress = new URL(page.url()).pathname;
});

test('nobody else sees a private space (FR-2.1)', async ({ page, browser }) => {
  await enter(page, ada);
  const { data } = await callApi(page, 'POST', '/invitations', {
    emails: [su.email],
    role: 'ws_member',
  });
  const other = await newPerson(browser);
  await other.goto((data as [{ link: string }])[0].link);
  await other.getByLabel('姓名').fill(su.name);
  await other.getByLabel('设置密码').fill(PASSWORD);
  await other.getByRole('button', { name: '创建账号' }).click();
  await expect(other.getByText('还没有空间。')).toBeVisible();
  await expect(inSidebar(other, DESIGN)).toHaveCount(0);

  const refused = other.waitForResponse(`/api${designAddress}`);
  await other.goto(designAddress);
  await expect(other.getByRole('heading', { name: '你没有权限查看这个空间' })).toBeVisible();
  expect((await refused).status()).toBe(403);
  await expect(other.getByText(DESIGN)).toHaveCount(0);
  await other.goto(`${designAddress}/settings`);
  await expect(other.getByRole('heading', { name: '你没有权限查看这个空间' })).toBeVisible();
  await other.goto('/spaces/01980000-0000-7000-8000-000000000000');
  await expect(other.getByRole('heading', { name: '没有这个空间' })).toBeVisible();

  // Not even the owner of the workspace sees what somebody else keeps private.
  await callApi(other, 'POST', '/spaces', { name: NOTES });
  await page.reload();
  await expect(inSidebar(page, DESIGN)).toBeVisible();
  await expect(inSidebar(page, NOTES)).toHaveCount(0);
});

test('an administrator adds a member and changes the role (PRD 3.2)', async ({ page, browser }) => {
  const { page: other, reports } = await enterElsewhere(browser, su);
  await enter(page, ada);
  await openSettings(page, DESIGN);
  await page.getByRole('button', { name: '添加成员' }).click();
  // Only people who are not in it yet.
  await expect(page.getByRole('option', { name: ada.name })).toHaveCount(0);
  await page
    .getByRole('combobox', { name: '成员' })
    .selectOption({ label: `${su.name}（${su.email}）` });
  await checkLook(page, 'space-member-add');
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await expect(memberRow(page, su)).toContainText('只读访客');

  // The list is read again when somebody comes back to the window.
  await expect(inSidebar(other, DESIGN)).toHaveCount(0);
  await other.evaluate(() => dispatchEvent(new Event('focus')));
  await inSidebar(other, DESIGN).click();
  for (const role of ['只读访客', '评论者', '编辑者']) {
    if (role !== '只读访客') {
      await setRole(page, su, role);
      await expect(memberRow(page, su)).toContainText(role);
      await other.reload();
    }
    await expect(other.getByText(`私密空间，你是${role}。`)).toBeVisible();
    await expect(other.getByRole('link', { name: '空间设置' })).toHaveCount(0);
  }
  await other.goto(`${designAddress}/settings`);
  await expect(other.getByText('只有空间管理员可以管理成员和更改设置。')).toBeVisible();
  await expect(other.getByRole('button', { name: /归档|添加成员|保存/ })).toHaveCount(0);
  expect(reports).toEqual([]);

  const manage = page.getByRole('button', { name: `管理 ${su.name}` });
  await manage.click();
  await checkLook(page, 'space-member');
  await page.keyboard.press('Escape');
  await expect(manage).toBeFocused();
  await checkLook(page, 'space-settings');

  await manage.click();
  await page.getByRole('button', { name: '移出空间' }).click();
  await expect(page.getByText(`${su.name}会立即看不到这个空间。`)).toBeVisible();
  await page.getByRole('button', { name: '移出空间' }).click();
  await expect(memberRow(page, su)).toHaveCount(0);
  await other.goto(designAddress);
  await expect(other.getByRole('heading', { name: '你没有权限查看这个空间' })).toBeVisible();
});

test('everybody can read and join a public space (PRD 3.1)', async ({ page, browser }) => {
  const { page: other, reports } = await enterElsewhere(browser, su);
  await enter(page, ada);
  await openSettings(page, DESIGN);
  await page.getByRole('radio', { name: '公开' }).check();
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByText('已保存。')).toBeVisible();
  await expect(page.getByText('不在名单里的人也可以查看。')).toBeVisible();

  await other.reload();
  const row = other.getByRole('row').filter({ hasText: DESIGN });
  await expect(row).toContainText('未加入，可以查看');
  await checkLook(other, 'home');
  await row.getByRole('button', { name: `加入 ${DESIGN}` }).click();
  await expect(row).toContainText('只读访客');
  await inSidebar(other, DESIGN).click();
  await expect(other.getByText('公开空间，工作区里的所有人都可以查看。')).toBeVisible();
  await other.getByRole('button', { name: '退出空间' }).click();
  await other.getByRole('dialog').getByRole('button', { name: '退出空间' }).click();
  await expect(other.getByText('你还没有加入。')).toBeVisible();
  await other.getByRole('button', { name: '加入空间' }).click();
  await expect(other.getByRole('button', { name: '退出空间' })).toBeVisible();

  // A lower role from an administrator stays, so there is no way out of it.
  await page.reload();
  await expect(memberRow(page, su)).toContainText('自己加入，可以查看');
  await setRole(page, su, '只读访客');
  await expect(memberRow(page, su)).toContainText('只读访客');
  await page.getByLabel('没有单独指定角色的人').selectOption('可以编辑');
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByText('不在名单里的人也可以编辑。')).toBeVisible();
  await other.reload();
  await expect(other.getByText('你是只读访客。')).toBeVisible();
  await expect(other.getByRole('button', { name: '退出空间' })).toHaveCount(0);

  // Somebody who leaves a private space does not see it any more.
  await page.getByRole('radio', { name: '私密' }).check();
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByText('只有名单里的人能看到。')).toBeVisible();
  await other.reload();
  await other.getByRole('button', { name: '退出空间' }).click();
  await other.getByRole('dialog').getByRole('button', { name: '退出空间' }).click();
  await expect(other).toHaveURL('/');
  await expect(inSidebar(other, NOTES)).toBeVisible();
  await expect(inSidebar(other, DESIGN)).toHaveCount(0);
  await page.getByRole('radio', { name: '公开' }).check();
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByText('不在名单里的人也可以编辑。')).toBeVisible();
  expect(reports).toEqual([]);
});

test('an administrator of the workspace archives a public space (PRD 3.1)', async ({ page }) => {
  await enter(page, owner);
  await openSettings(page, DESIGN);
  await expect(page.getByText('只有空间管理员可以管理成员和更改设置。')).toBeVisible();
  await page.getByRole('button', { name: '归档空间' }).click();
  await checkLook(page, 'space-archive');
  await page.getByRole('dialog').getByRole('button', { name: '归档空间' }).click();
  await expect(page.getByRole('button', { name: '取消归档' })).toBeVisible();
  await expect(inSidebar(page, DESIGN)).toBeHidden();
  await sidebar(page).getByText('已归档').click();
  await inSidebar(page, DESIGN).click();
  await expect(page.getByText('这个空间已归档，内容只能查看。')).toBeVisible();
  await page.getByRole('link', { name: '空间设置' }).click();
  await page.getByRole('button', { name: '取消归档' }).click();
  await expect(page.getByRole('button', { name: '归档空间' })).toBeVisible();
  await expect(sidebar(page).getByText('已归档')).toHaveCount(0);
});

test('spaces can be pinned and unfolded in the sidebar (FR-2.1)', async ({ page, browser }) => {
  await enter(page, ada);
  await callApi(page, 'POST', '/spaces', { name: 'Aaa', visibility: 'public' });
  const parent = await callApi(page, 'POST', `${designAddress}/documents`, { title: '字体' });
  const { id: parentId } = parent.data as { id: string };
  await callApi(page, 'POST', `${designAddress}/documents`, { title: '楷体', parentId });
  await callApi(page, 'POST', `${designAddress}/documents`, { parentId });
  await page.reload();

  const names = sidebar(page).locator('.entry-name');
  await expect(names).toHaveText(['Aaa', DESIGN]);
  const fold = sidebar(page).getByRole('button', { name: `${DESIGN}的文档` });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar(page).getByText('楷体')).toHaveCount(0);
  await fold.click();
  const titles = sidebar(page).getByRole('listitem').filter({ hasText: '字体' }).last();
  await expect(titles.getByRole('listitem')).toHaveText(['楷体', '无标题']);

  await inSidebar(page, DESIGN).click();
  await page.getByRole('button', { name: '置顶' }).click();
  await expect(page.getByRole('button', { name: '取消置顶' })).toBeVisible();
  await expect(names).toHaveText([DESIGN, 'Aaa']);
  await expect(sidebar(page).getByRole('list', { name: '置顶' })).toContainText(DESIGN);
  await checkLook(page, 'space-documents');
  await page.reload();
  await expect(names).toHaveText([DESIGN, 'Aaa']);
  await expect(sidebar(page).getByText('楷体')).toBeVisible();

  // Pinning is for one person, and folding for one browser.
  const { page: elsewhere } = await enterElsewhere(browser, ada);
  await expect(elsewhere.locator('.entry-name')).toHaveText([DESIGN, 'Aaa']);
  await expect(sidebar(elsewhere).getByText('楷体')).toHaveCount(0);
  const { page: other } = await enterElsewhere(browser, owner);
  await expect(other.locator('.entry-name')).toHaveText(['Aaa', DESIGN]);

  await fold.click();
  await expect(sidebar(page).getByText('楷体')).toHaveCount(0);
  await page.getByRole('button', { name: '取消置顶' }).click();
  await expect(names).toHaveText(['Aaa', DESIGN]);
  await page.reload();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');

  // Storage that something has damaged.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) localStorage.setItem(key, '{');
  });
  await page.reload();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
});

test('the list of spaces stays up to date', async ({ page }) => {
  await enter(page, ada);
  const comeBack = () => page.evaluate(() => dispatchEvent(new Event('focus')));
  // An old answer that comes after a newer one.
  let answer = (): void => undefined;
  const isLate = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route(
    '/api/spaces',
    async (route) => {
      await isLate;
      await route.fulfill({ json: [] });
    },
    { times: 1 },
  );
  const old = page.waitForRequest('/api/spaces');
  await comeBack();
  const request = await old;
  const newer = page.waitForResponse('/api/spaces');
  await comeBack();
  await newer;
  answer();
  await (await request.response())?.finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(inSidebar(page, DESIGN)).toBeVisible({ timeout: 1 });

  // The session ends in another window.
  await callApi(page, 'POST', '/auth/sign-out');
  await comeBack();
  await expect(page).toHaveURL('/sign-in');
});

test('on a narrow screen the spaces are behind a button', async ({ page }) => {
  await enter(page, ada);
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(inSidebar(page, DESIGN)).toBeHidden();
  await page.getByRole('button', { name: '空间列表' }).click();
  await checkLook(page, 'sidebar-shown');
  await page.setViewportSize({ width: 360, height: 800 });
  await inSidebar(page, DESIGN).click();
  await expect(page.getByRole('heading', { name: DESIGN })).toBeVisible();
  await expect(inSidebar(page, DESIGN)).toBeHidden();
});

test('a space always keeps an administrator (PRD 3.2)', async ({ page }) => {
  await enter(page, ada);
  await openSettings(page, DESIGN);
  await setRole(page, ada, '编辑者');
  await page.getByRole('button', { name: '放弃管理员角色' }).click();
  await expect(page.getByText('空间至少要有一名管理员。')).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '添加成员' }).click();
  await page
    .getByRole('combobox', { name: '成员' })
    .selectOption({ label: `${su.name}（${su.email}）` });
  await page.getByRole('radio', { name: '空间管理员' }).check();
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await expect(memberRow(page, su)).toContainText('空间管理员');
  await setRole(page, ada, '编辑者');
  await page.getByRole('button', { name: '放弃管理员角色' }).click();
  await expect(page.getByText('只有空间管理员可以管理成员和更改设置。')).toBeVisible();
});

test('the owner appoints an administrator where none is left (PRD 3.2)', async ({
  page,
  browser,
}) => {
  await enter(page, ada);
  await expect(page.getByRole('heading', { name: '没有管理员的空间' })).toHaveCount(0);
  const { data } = await callApi(page, 'GET', '/people');
  const { id } = (data as { id: string; email: string }[]).find(
    ({ email }) => email === su.email,
  ) ?? { id: '' };
  expect((await callApi(page, 'POST', `/members/${id}/deactivate`)).status).toBe(204);

  await page.reload();
  const orphaned = page.getByRole('region', { name: '没有管理员的空间' });
  await expect(orphaned.getByRole('listitem')).toHaveText([/设计组/, /读书笔记/]);
  await expect(orphaned).toContainText(`${su.name}（已停用）`);
  await expect(inSidebar(page, NOTES)).toHaveCount(0);
  await checkLook(page, 'home-orphaned');

  const { page: other } = await enterElsewhere(browser, owner);
  await expect(other.getByRole('heading', { name: '没有管理员的空间' })).toHaveCount(0);
  await orphaned.getByRole('button', { name: `为 ${NOTES} 指定管理员` }).click();
  await page
    .getByRole('combobox', { name: '成员' })
    .selectOption({ label: `${owner.name}（${owner.email}）` });
  await checkLook(page, 'space-appoint');
  await page.getByRole('button', { name: '指定', exact: true }).click();
  await expect(orphaned.getByRole('listitem')).toHaveText([/设计组/]);
  await expect(inSidebar(page, NOTES)).toHaveCount(0);
  await other.reload();
  await openSettings(other, NOTES);
  await expect(memberRow(other, owner)).toContainText('空间管理员');
});
