// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { expect, type Page } from '@playwright/test';
import {
  ada,
  callApi,
  checkLook,
  enter,
  enterElsewhere,
  inSidebar,
  owner,
  sidebar,
  test,
} from './story.ts';

test.describe.configure({ mode: 'serial' });

interface Node {
  id: string;
  parentId: string | null;
  title: string;
}

const MANUAL = '操作手册';
let spaceId = '';

const people = async (page: Page) =>
  (await callApi(page, 'GET', '/people')).data as { id: string; email: string }[];

const idOf = async (page: Page, { email }: typeof ada) =>
  (await people(page)).find((person) => person.email === email)?.id ?? '';

const newSpace = async (page: Page, name: string) =>
  ((await callApi(page, 'POST', '/spaces', { name })).data as { id: string }).id;

const setRole = async (page: Page, person: typeof ada, role: string) => {
  const path = `/spaces/${spaceId}/members/${await idOf(page, person)}`;
  expect((await callApi(page, 'PUT', path, { role })).status).toBe(204);
};

/** Creates documents from `a(b c)`: what is below a document follows in brackets. */
const plant = async (page: Page, space: string, text: string) => {
  const ids: Record<string, string> = {};
  const path: (string | null)[] = [null];
  let last: string | null = null;
  for (const [part] of text.matchAll(/[()]|[^() ]+/g)) {
    if (part === '(') path.push(last);
    else if (part === ')') path.pop();
    else {
      const body = { title: part, parentId: path.at(-1) };
      const { data } = await callApi(page, 'POST', `/spaces/${space}/documents`, body);
      last = (data as Node).id;
      ids[part] = last;
    }
  }
  return ids;
};

const print = (nodes: Node[], parentId: string | null = null): string =>
  nodes
    .filter((node) => node.parentId === parentId)
    .map(({ id, title }) => {
      const below = print(nodes, id);
      return (title || '?') + (below && `(${below})`);
    })
    .join(' ');

const documentId = async (page: Page, title: string) => {
  const { data } = await callApi(page, 'GET', `/spaces/${spaceId}/documents`);
  return (data as Node[]).find((node) => node.title === title)?.id ?? '';
};

/** The same from the server. */
const saved = async (page: Page, space = spaceId) =>
  print((await callApi(page, 'GET', `/spaces/${space}/documents`)).data as Node[]);

/** The same as the sidebar shows it, with every document unfolded that has some below it. */
const shown = (page: Page) =>
  page.locator('.tree').evaluate((tree) => {
    const list = (element: Element): string =>
      [...element.querySelectorAll(':scope > ul > li')]
        .map((item) => {
          const below = list(item);
          const title = item.querySelector('.entry-name')?.textContent ?? '';
          return title + (below && `(${below})`);
        })
        .join(' ');
    return list(tree);
  });

const row = (page: Page, title: string) =>
  sidebar(page)
    .locator('.document')
    .filter({ has: page.getByRole('link', { name: title, exact: true }) });

const PARTS = { before: 0.1, inside: 0.5, after: 0.9 };

const drag = async (
  page: Page,
  title: string,
  where: keyof typeof PARTS,
  target: string,
  x = 120,
) => {
  await row(page, title).scrollIntoViewIfNeeded();
  const start = await row(page, title).boundingBox();
  if (!start) throw new Error(`${title} is not visible`);
  await page.mouse.move(start.x + 80, start.y + 16);
  await page.mouse.down();
  // The browser has to see what is being dragged before the list scrolls away.
  await page.mouse.move(start.x + 90, start.y + 16, { steps: 2 });
  await row(page, target).scrollIntoViewIfNeeded();
  const box = await row(page, target).boundingBox();
  if (!box) throw new Error(`${target} is not visible`);
  await page.mouse.move(box.x + x, box.y + box.height * PARTS[where], { steps: 4 });
  await page.mouse.up();
};

const unfold = async (page: Page, name = MANUAL) => {
  const fold = sidebar(page).getByRole('button', { name: `${name}的文档` });
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click();
};

const openSpace = async (page: Page, name = MANUAL) => {
  await inSidebar(page, name).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await unfold(page, name);
};

test('somebody writes the first documents (FR-2.2)', async ({ page }) => {
  await enter(page, owner);
  spaceId = await newSpace(page, MANUAL);
  await page.reload();
  await openSpace(page);
  await expect(page.getByRole('main').getByText('还没有文档。')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: '新建文档' }).click();

  // The title comes first, and the sidebar follows.
  const title = page.getByLabel('标题', { exact: true });
  await expect(title).toBeFocused();
  await checkLook(page, 'document-new');
  await title.focus();
  await page.keyboard.type('安装');
  await expect(inSidebar(page, '安装')).toBeVisible();
  await expect.poll(() => saved(page)).toBe('安装');

  // Whoever leaves at once loses nothing.
  await page.getByRole('button', { name: '新建子文档' }).click();
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
  await page.keyboard.type('Linux\t');
  await page.getByRole('navigation', { name: '位置' }).getByRole('link', { name: '安装' }).click();
  await expect(title).toHaveValue('安装');
  await expect(inSidebar(page, 'Linux')).toBeVisible();
  await expect.poll(() => saved(page)).toBe('安装(Linux)');

  await title.fill('安装\n指南');
  await title.press('Enter');
  await expect(title).toHaveValue('安装 指南');
  await expect(title).not.toBeFocused();
  await expect.poll(() => saved(page)).toBe('安装 指南(Linux)');
  await title.fill('');
  await title.press('Enter');
  await expect(inSidebar(page, '无标题')).toBeVisible();
  await expect.poll(() => saved(page)).toBe('?(Linux)');
  await title.fill('安装');
  await title.press('Enter');
  await page.getByRole('button', { name: '新建子文档' }).click();
  await expect(title).toBeFocused();
  await page.keyboard.type('Windows');
  await page.goBack();
  await expect(title).toHaveValue('安装');
  await expect.poll(() => saved(page)).toBe('安装(Linux Windows)');
  await inSidebar(page, 'Windows').click();
  await expect(title).toHaveValue('Windows');
  await page.reload();
  await expect(title).toHaveValue('Windows');
  expect(await shown(page)).toBe('安装(Linux Windows)');
  await expect(inSidebar(page, 'Windows')).toHaveAttribute('aria-current', 'page');
  await checkLook(page, 'document');
});

test('a title that cannot be saved is kept', async ({ page }) => {
  await enter(page, owner);
  await openSpace(page);
  await inSidebar(page, '安装').click();
  const title = page.getByLabel('标题', { exact: true });
  await expect(title).toHaveValue('安装');
  await page.route('/api/documents/*', (route) => route.abort(), { times: 1 });
  await title.fill('升级');
  await title.press('Enter');
  await expect(page.getByText('连接不上服务器。')).toBeVisible();
  await expect(title).toHaveValue('升级');
  await expect(inSidebar(page, '安装')).toBeVisible();
  await title.fill('安装');
  await title.press('Enter');
  await expect(page.getByText('连接不上服务器。')).toHaveCount(0);
  expect(await saved(page)).toBe('安装(Linux Windows)');
});

test('documents are dragged to another place (FR-2.2)', async ({ page }) => {
  await enter(page, owner);
  const space = await newSpace(page, '拖动');
  await plant(page, space, 'a(b c(d)) e f');
  await page.reload();
  await openSpace(page, '拖动');
  await sidebar(page).getByRole('button', { name: 'a的子文档' }).click();
  await sidebar(page).getByRole('button', { name: 'c的子文档' }).click();
  const check = async (expected: string) => {
    expect(await shown(page)).toBe(expected);
    await expect.poll(() => saved(page, space)).toBe(expected);
  };
  await check('a(b c(d)) e f');

  await drag(page, 'f', 'before', 'e');
  await check('a(b c(d)) f e');
  await drag(page, 'e', 'after', 'b');
  await check('a(b e c(d)) f');
  // With everything below it. The target unfolds.
  await drag(page, 'c', 'inside', 'f');
  await check('a(b e) f(c(d))');
  // Under an unfolded document: in front of those below it.
  await drag(page, 'e', 'after', 'f');
  await check('a(b) f(e c(d))');
  // Under the last one of a branch: the further left, the further up.
  await drag(page, 'b', 'after', 'd');
  await check('a f(e c(d b))');
  await drag(page, 'b', 'after', 'd', -4);
  await check('a f(e c(d) b)');
  await drag(page, 'b', 'after', 'b', -4);
  await check('a f(e c(d)) b');

  // Never below itself, and the server is not even asked.
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT') asked.push(request.url());
  });
  await drag(page, 'f', 'inside', 'd');
  await drag(page, 'f', 'inside', 'f');
  await drag(page, 'f', 'after', 'c');
  await check('a f(e c(d)) b');
  expect(asked).toEqual([]);

  // Beside the documents: to the end.
  await row(page, 'a').dragTo(page.locator('.tree').getByRole('button', { name: '新建文档' }));
  await check('f(e c(d)) b a');

  // Staying above a folded document unfolds it.
  await sidebar(page).getByRole('button', { name: 'f的子文档' }).click();
  await expect(inSidebar(page, 'c')).toHaveCount(0);
  await row(page, 'a').hover();
  await page.mouse.down();
  await row(page, 'b').hover();
  // The browser reports only the second move as being above something.
  await row(page, 'f').hover();
  await row(page, 'f').hover();
  await expect(row(page, 'f').locator('..')).toHaveAttribute('data-drop', 'inside');
  if (process.env.SCREENSHOTS) {
    await page.screenshot({ path: `${process.env.SCREENSHOTS}/dragging.png` });
  }
  await expect(inSidebar(page, 'c')).toBeVisible();
  await row(page, 'e').hover();
  await row(page, 'e').hover();
  await page.mouse.up();
  await check('f(e(a) c(d)) b');

  await page.reload();
  await expect(inSidebar(page, 'd')).toBeVisible();
  expect(await shown(page)).toBe('f(e(a) c(d)) b');
});

test('documents are moved without dragging', async ({ page }) => {
  await enter(page, owner);
  await openSpace(page, '拖动');
  await row(page, 'f').hover();
  await sidebar(page).getByRole('button', { name: '操作 f' }).click();
  await checkLook(page, 'document-actions');
  await page.getByRole('dialog').getByRole('button', { name: '移动' }).click();
  // Nothing below itself can be chosen.
  const parent = page.getByLabel('放在哪篇文档下面');
  await expect(parent.getByRole('option')).toHaveText(['不放在文档下面，直接放在空间里', 'b']);
  await parent.selectOption('b');
  await checkLook(page, 'document-move');
  await page.getByRole('dialog').getByRole('button', { name: '移动' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(inSidebar(page, 'f')).toBeVisible();
  const space = new URL(page.url()).pathname.split('/')[2] ?? '';
  expect(await saved(page, space)).toBe('b(f(e(a) c(d)))');

  await inSidebar(page, 'f').click();
  await page.getByRole('main').getByRole('link', { name: 'c' }).click();
  await page.getByRole('main').getByRole('button', { name: '移动' }).click();
  await expect(page.getByLabel('排在哪里')).toHaveValue(/.+/);
  await page.getByLabel('排在哪里').selectOption('最前面');
  await page.getByRole('dialog').getByRole('button', { name: '移动' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await saved(page, space)).toBe('b(f(c(d) e(a)))');
});

test('only those who may edit change documents (PRD 3.2)', async ({ page, browser }) => {
  await enter(page, owner);
  const address = `/documents/${await documentId(page, '安装')}`;
  const { page: other, reports } = await enterElsewhere(browser, ada);

  const refused = other.waitForResponse(`/api${address}`);
  await other.goto(address);
  await expect(other.getByRole('heading', { name: '你没有权限查看这篇文档' })).toBeVisible();
  expect((await refused).status()).toBe(403);
  await expect(other.getByText('安装')).toHaveCount(0);
  await other.goto('/documents/01980000-0000-7000-8000-000000000000');
  await expect(other.getByRole('heading', { name: '没有这篇文档' })).toBeVisible();

  await setRole(page, ada, 'viewer');
  for (const role of ['viewer', 'commenter']) {
    await setRole(page, ada, role);
    await other.goto(address);
    await expect(other.getByRole('heading', { name: '安装' })).toBeVisible();
    await expect(other.getByLabel('标题', { exact: true })).toHaveCount(0);
    await expect(
      other.getByRole('main').getByRole('button', { name: /新建|移动|删除/ }),
    ).toHaveCount(0);
    await unfold(other);
    await expect(row(other, '安装')).toHaveAttribute('draggable', 'false');
    await expect(sidebar(other).getByRole('button', { name: /新建文档|^操作 / })).toHaveCount(0);
  }
  await checkLook(other, 'document-viewer');

  await setRole(page, ada, 'editor');
  await other.reload();
  await expect(other.getByLabel('标题', { exact: true })).toHaveValue('安装');
  await expect(row(other, '安装')).toHaveAttribute('draggable', 'true');

  // In an archived space nobody edits.
  await callApi(page, 'PUT', `/spaces/${spaceId}/archived`, { archived: true });
  await other.reload();
  await expect(other.getByText('这个空间已归档，内容只能查看。')).toBeVisible();
  await expect(other.getByLabel('标题', { exact: true })).toHaveCount(0);
  await callApi(page, 'PUT', `/spaces/${spaceId}/archived`, { archived: false });
  expect(reports).toEqual([]);
});

test('two people change the same documents', async ({ page, browser }) => {
  await enter(page, owner);
  await plant(page, spaceId, '更新 附录');
  await page.reload();
  const { page: other } = await enterElsewhere(browser, ada);
  for (const person of [page, other]) {
    await openSpace(person);
    await expect(inSidebar(person, '附录')).toBeVisible();
  }
  await row(other, '更新').hover();
  await sidebar(other).getByRole('button', { name: '操作 更新' }).click();
  await other.getByRole('button', { name: '删除' }).click();
  await other.getByRole('button', { name: '放进回收站' }).click();
  await expect(inSidebar(other, '更新')).toHaveCount(0);

  await drag(page, '附录', 'inside', '更新');
  await expect(page.getByText('目录刚被别人改动')).toBeVisible();
  await expect(inSidebar(page, '更新')).toHaveCount(0);
  await expect(inSidebar(page, '附录')).toBeVisible();
  await drag(page, '附录', 'before', '安装');
  await expect(page.getByText('目录刚被别人改动')).toHaveCount(0);
  await expect.poll(() => saved(page)).toBe('附录 安装(Linux Windows)');

  // Somebody deletes the document that is open here.
  await inSidebar(page, '附录').click();
  await expect(page.getByLabel('标题', { exact: true })).toHaveValue('附录');
  await callApi(other, 'DELETE', `/documents/${await documentId(other, '附录')}`);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.getByText('这篇文档在回收站里。')).toBeVisible();
});

test('the recycle bin gives documents back (FR-2.3)', async ({ page, browser }) => {
  await enter(page, owner);
  await openSpace(page);
  await inSidebar(page, '安装').click();
  await page.getByRole('main').getByRole('link', { name: 'Linux' }).click();
  await page.getByRole('main').getByRole('button', { name: '删除' }).click();
  await page.getByRole('button', { name: '放进回收站' }).click();
  await expect(page).toHaveURL(`/spaces/${spaceId}`);
  await inSidebar(page, '安装').click();
  await page.getByRole('main').getByRole('button', { name: '删除' }).click();
  await expect(page.getByText('它下面的 1 篇文档会一起放进回收站。')).toBeVisible();
  await checkLook(page, 'document-delete');
  await page.getByRole('button', { name: '放进回收站' }).click();
  await expect(page.getByRole('main').getByText('还没有文档。')).toBeVisible();

  await sidebar(page).getByRole('link', { name: '回收站' }).click();
  const entries = page.getByRole('main').locator('tbody tr');
  await expect(entries).toHaveCount(4);
  await expect(entries.first()).toContainText('安装');
  await expect(entries.first()).toContainText('和 1 篇子文档');
  await expect(entries.first()).toContainText(MANUAL);
  await page.getByRole('combobox', { name: '空间' }).selectOption('拖动');
  await expect(page.getByText('回收站是空的。')).toBeVisible();
  await expect(page.getByRole('button', { name: /清空/ })).toHaveCount(0);
  await page.getByRole('combobox', { name: '空间' }).selectOption(MANUAL);
  await expect(entries).toHaveCount(4);
  await checkLook(page, 'trash');

  // Its parent is in the recycle bin, so it comes to the top.
  await page.getByRole('button', { name: '恢复 Linux' }).click();
  await expect(page.getByRole('status')).toContainText('已恢复“Linux”。');
  await expect(entries).toHaveCount(3);
  await expect(inSidebar(page, 'Linux')).toBeVisible();
  await page.getByRole('button', { name: '恢复 安装' }).click();
  await expect(entries).toHaveCount(2);
  expect((await saved(page)).split(' ').toSorted()).toEqual(['Linux', '安装(Windows)']);
  await page.getByRole('status').getByRole('link', { name: '安装' }).click();
  await expect(page.getByLabel('标题', { exact: true })).toHaveValue('安装');

  // Editors restore, administrators delete for good.
  const { page: other } = await enterElsewhere(browser, ada);
  await sidebar(other).getByRole('link', { name: '回收站' }).click();
  await other.getByRole('combobox', { name: '空间' }).selectOption(MANUAL);
  await expect(other.getByRole('button', { name: '恢复 附录' })).toBeVisible();
  await expect(other.getByRole('button', { name: /永久删除|清空/ })).toHaveCount(0);
  await setRole(page, ada, 'viewer');
  await other.reload();
  await expect(other.getByRole('button', { name: '恢复 附录' })).toHaveCount(0);

  await sidebar(page).getByRole('link', { name: '回收站' }).click();
  await page.getByRole('button', { name: '永久删除 附录' }).click();
  await expect(page.getByText('这不能撤销。')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '永久删除' }).click();
  await expect(entries).toHaveCount(1);
  await page.getByRole('combobox', { name: '空间' }).selectOption(MANUAL);
  await page.getByRole('button', { name: '清空这个空间的回收站' }).click();
  await checkLook(page, 'trash-empty');
  await page.getByRole('button', { name: '全部永久删除' }).click();
  await expect(page.getByText('回收站是空的。')).toBeVisible();
  expect((await callApi(page, 'GET', '/trash')).data).toEqual([]);
});

test('500 documents unfold and move in less than 100 ms (FR-2.2)', async ({ page }) => {
  const NAME = '大空间';
  await enter(page, owner);
  const space = await newSpace(page, NAME);
  // Every document has three below it, until there are 500.
  await page.evaluate(async (path) => {
    const ids: string[] = [];
    for (let index = 0; index < 500; index += 1) {
      const response = await fetch(path, {
        method: 'POST',
        body: JSON.stringify({
          title: `第${String(index)}篇`,
          parentId: index < 3 ? null : ids[Math.floor(index / 3) - 1],
        }),
        headers: { 'content-type': 'application/json' },
      });
      ids.push(((await response.json()) as { id: string }).id);
    }
    const session = (await (await fetch('/api/auth/session')).json()) as { user: { id: string } };
    localStorage.setItem(`kb:open:${session.user.id}`, JSON.stringify(ids));
  }, `/api/spaces/${space}/documents`);
  await page.reload();
  const documents = sidebar(page).locator('.document');
  const fold = sidebar(page).getByRole('button', { name: `${NAME}的文档` });

  /** From the event until the browser has painted what comes of it. */
  const measure = async (event: string, act: () => Promise<void>) => {
    await page.evaluate((event) => {
      const state = window as unknown as { took: Promise<number> };
      state.took = new Promise((resolve) => {
        const onEvent = ({ timeStamp }: Event) => {
          requestAnimationFrame(() => {
            const { port1, port2 } = new MessageChannel();
            port1.onmessage = () => {
              resolve(performance.now() - timeStamp);
            };
            port2.postMessage(null);
          });
        };
        addEventListener(event, onEvent, { capture: true, once: true });
      });
    }, event);
    await act();
    return Math.round(
      await page.evaluate(() => (window as unknown as { took: Promise<number> }).took),
    );
  };

  await fold.click();
  await expect(documents).toHaveCount(500);
  const times: Record<string, number[]> = { unfold: [], branch: [], drop: [] };
  const branch = sidebar(page).getByRole('button', { name: '第0篇的子文档' });
  for (let round = 0; round < 5; round += 1) {
    await fold.click();
    await expect(documents).toHaveCount(0);
    times.unfold?.push(await measure('click', () => fold.click()));
    await expect(documents).toHaveCount(500);
    await branch.click();
    times.branch?.push(await measure('click', () => branch.click()));
    await expect(documents).toHaveCount(500);
  }
  for (const [title, where, target] of [
    ['第2篇', 'before', '第0篇'],
    ['第499篇', 'before', '第0篇'],
    ['第1篇', 'inside', '第499篇'],
    ['第3篇', 'after', '第4篇'],
    ['第0篇', 'before', '第2篇'],
  ] as const) {
    times.drop?.push(await measure('drop', () => drag(page, title, where, target)));
  }
  console.log('milliseconds with 500 documents:', JSON.stringify(times));
  const before = await shown(page);
  await expect.poll(() => saved(page, space)).toBe(before);
  await page.reload();
  await expect(documents).toHaveCount(500);
  expect(await shown(page)).toBe(before);
  for (const [name, values] of Object.entries(times)) {
    expect(Math.max(...values), name).toBeLessThan(100);
  }
});
