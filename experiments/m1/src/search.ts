// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Chinese search: quality on a small hand-written set, then speed with 10,000 generated documents.
import { randomBytes } from 'node:crypto';
import { Meilisearch, type SearchParams, type Settings } from 'meilisearch';
import { startHttp } from './containers.ts';
import { Converter, simplify, snippet } from './simplify.ts';

const DOCUMENTS = 10_000;
const LENGTH = 2000;
const SPACES = 1000;

interface Entry {
  id: string;
  spaceId: string;
  title: string;
  body: string;
  /** Simplified copies of the same length; only these are searched. */
  titleKey?: string;
  bodyKey?: string;
}
const withKeys = (entry: Entry): Entry => ({
  ...entry,
  titleKey: simplify(entry.title),
  bodyKey: simplify(entry.body),
});
const settings: Settings = {
  searchableAttributes: ['title', 'body'],
  filterableAttributes: ['spaceId'],
  displayedAttributes: ['id', 'title', 'body'],
};
const chinese: Settings = {
  ...settings,
  localizedAttributes: [{ attributePatterns: ['*'], locales: ['cmn'] }],
};

const interchangeable: Settings = {
  ...chinese,
  searchableAttributes: ['titleKey', 'bodyKey'],
  displayedAttributes: ['id', 'title', 'body', 'titleKey', 'bodyKey'],
};

// --- Hand-written set: document id -> text, and query -> the ids a person would expect.
const texts: Record<string, string> = {
  handbook: '新员工入职手册。入职第一天请到人事部领取电脑和门禁卡，并完成信息安全培训。',
  database: '数据库备份方案。每天凌晨两点对生产数据库做全量备份，备份文件保留三十天。',
  backup: '附件的备份与恢复步骤：先停止写入，再复制文件，最后逐项核对。',
  deploy: '部署指南：用 Docker Compose 启动 PostgreSQL 18 和协同服务，再检查健康状态。',
  kube: '我们暂时不使用Kubernetes集群，单台服务器足够支撑目前的访问量。',
  expense: '差旅报销流程：出差结束后七天内提交发票，由部门经理审批，财务每周五付款。',
  bridge: '南京市长江大桥的参观安排，集合地点在地铁站出口。',
  origin: '研究生命的起源是生物学的重要课题。',
  student: '研究生招生简章，报名时间为十月。',
  meeting: '周会纪要：讨论了知识库的搜索功能，决定先支持标题和正文。',
  privacy: '个人信息保护政策。我们只收集提供服务所必需的信息。',
  japan: '東京オフィスの会議室予約方法について説明します。',
  traditional: '資料庫的備份與還原說明，適用於臺灣辦公室。',
  german: 'Die Satzung des Vereins und die Datenschutzerklärung.',
  error: '遇到 ERR_CONNECTION_REFUSED 时，先检查端口 5432 是否开放，版本号 v1.12.0。',
  music: '他和服务员谈论了音乐会的门票。',
};
const expected: [query: string, ids: string[]][] = [
  ['数据库', ['database']],
  ['备份', ['database', 'backup', 'traditional']],
  ['備份', ['database', 'backup', 'traditional']],
  ['数据库备份', ['database']],
  ['备份恢复', ['backup']],
  ['入职', ['handbook']],
  ['员工手册', ['handbook']],
  ['报销', ['expense']],
  ['差旅报销流程', ['expense']],
  ['报销 发票', ['expense']],
  ['长江大桥', ['bridge']],
  ['南京', ['bridge']],
  ['大桥', ['bridge']],
  ['研究生', ['student']],
  ['生命', ['origin']],
  ['招生', ['student']],
  ['知识', ['meeting']],
  ['知识库', ['meeting']],
  ['识库', ['meeting']],
  ['搜索功能', ['meeting']],
  ['据库', ['database']],
  ['信息安全', ['handbook']],
  ['个人信息', ['privacy']],
  ['docker', ['deploy']],
  ['postgres', ['deploy']],
  ['Kubernetes', ['kube']],
  ['kubernets', ['kube']],
  ['服务器', ['kube']],
  ['協同', ['deploy']],
  ['報銷', ['expense']],
  ['週會', ['meeting']],
  ['數據庫', ['database']],
  ['台湾', ['traditional']],
  ['台灣', ['traditional']],
  ['办公室', ['traditional']],
  ['资料库', ['traditional']],
  ['还原', ['traditional']],
  ['会议室', ['japan']],
  ['ERR_CONNECTION_REFUSED', ['error']],
  ['5432', ['error']],
  ['v1.12.0', ['error']],
  ['会議室', ['japan']],
  ['Datenschutz', ['german']],
  ['datenschutzerklarung', ['german']],
  ['音乐会', ['music']],
  ['和服', []],
  ['火星', []],
];

// --- Generated set: invented words of common characters, used with a natural (Zipf) frequency.
const characters = Array.from({ length: 0xd7 - 0xb0 + 1 }, (_, row) =>
  Array.from({ length: 94 }, (_, cell) => [0xb0 + row, 0xa1 + cell]),
)
  .flat()
  .map((bytes) => new TextDecoder('gb18030').decode(new Uint8Array(bytes)))
  .filter((c) => /^\p{Script=Han}$/u.test(c));
let seed = 42;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
const real =
  '数据库 备份 恢复 知识库 文档 搜索 权限 服务器 部署 流程 报销 会议 纪要 项目 计划 设计 测试 安全 用户 管理员 空间 附件 版本 历史 编辑 协同 网络 配置 接口 日志 监控 培训 合同 预算 客户 需求 发布 说明 手册 问题'.split(
    ' ',
  );
const words = [
  ...real,
  ...Array.from({ length: 20_000 }, () =>
    Array.from({ length: random() < 0.75 ? 2 : 3 }, () => pick(characters)).join(''),
  ),
];
const zipf = () => words[Math.floor(Math.exp(random() * Math.log(words.length))) - 1] ?? '数据';
function prose(length: number): string {
  let text = '';
  while (text.length < length) text += zipf() + (random() < 0.12 ? pick(['，', '。', '；']) : '');
  return text;
}

const traditional = Converter({ from: 'cn', to: 't' });

const quantiles = (values: number[]) => {
  const sorted = values.sort((a, b) => a - b);
  const at = (q: number) =>
    Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? NaN) * 10) /
    10;
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
};

const key = randomBytes(24).toString('hex');
const server = await startHttp('getmeili/meilisearch:', 7700, '/health', {
  MEILI_ENV: 'production',
  MEILI_MASTER_KEY: key,
  MEILI_NO_ANALYTICS: 'true',
});
try {
  const client = new Meilisearch({ host: server.url, apiKey: key });
  const small = Object.entries(texts).map(([id, body]) => ({ id, spaceId: 's0', title: '', body }));

  const variants: [string, Settings, SearchParams][] = [
    ['default', settings, {}],
    ['cmn', chinese, {}],
    ['cmn, all words', chinese, { matchingStrategy: 'all' }],
    ['simplified, all words', interchangeable, { matchingStrategy: 'all' }],
  ];
  const quality: Record<string, unknown>[] = [];
  const problems: Record<string, Record<string, string>> = {};
  for (const [name, configuration, parameters] of variants) {
    const index = client.index<Entry>(name.replace(/\W+/g, '-'));
    await index.updateSettings(configuration).waitTask();
    const both = configuration === interchangeable;
    await index.addDocuments(both ? small.map(withKeys) : small, { primaryKey: 'id' }).waitTask();
    let found = 0;
    let wanted = 0;
    let first = 0;
    let extra = 0;
    for (const [query, ids] of expected) {
      const { hits } = await index.search(both ? simplify(query) : query, parameters);
      const got = hits.map((hit) => hit.id);
      const hit = ids.filter((id) => got.includes(id)).length;
      found += hit;
      wanted += ids.length;
      const wrong = got.filter((id) => !ids.includes(id));
      extra += wrong.length;
      if (ids.length && ids.includes(got[0] ?? '')) first++;
      if (hit < ids.length || wrong.length)
        (problems[query] ??= {})[name] = `${ids
          .filter((id) => !got.includes(id))
          .map((id) => `-${id}`)
          .join(' ')} ${wrong.map((id) => `+${id}`).join(' ')}`.trim();
    }
    quality.push({
      name,
      recall: `${String(found)}/${String(wanted)}`,
      firstIsRight: `${String(first)}/${String(expected.filter(([, ids]) => ids.length).length)}`,
      unexpected: extra,
    });
  }
  console.table(quality);
  console.table(problems);

  // The highlighted passage must be the original text, in its own script.
  const originals = client.index<Entry>('simplified-all-words');
  for (const query of ['备份', '資料庫', '台湾', 'docker', '报销 发票']) {
    const { hits } = await originals.search(simplify(query), {
      matchingStrategy: 'all',
      showMatchesPosition: true,
    });
    for (const hit of hits)
      console.log(query, '->', snippet(hit.body, hit._matchesPosition?.bodyKey ?? []));
  }

  // Markup in a document must not come back as markup.
  const markup = client.index<Entry>('markup');
  await markup
    .addDocuments(
      [{ id: 'x', spaceId: 's', title: '', body: '<img src=x onerror=alert(1)> 数据库' }],
      { primaryKey: 'id' },
    )
    .waitTask();
  const marked = await markup.search('数据库', { attributesToHighlight: ['body'] });
  console.log('highlight result:', marked.hits[0]?._formatted?.body);

  // Speed
  const documents: Entry[] = Array.from({ length: DOCUMENTS }, (_, i) => ({
    id: `d${String(i)}`,
    spaceId: `s${String(i % SPACES)}`,
    title: prose(12),
    body: prose(LENGTH * (0.5 + random())),
  })).map((entry, i) =>
    // Every second document is in traditional characters.
    i % 2 ? { ...entry, title: traditional(entry.title), body: traditional(entry.body) } : entry,
  );
  const average = documents.reduce((n, { body }) => n + body.length, 0) / DOCUMENTS;
  const index = client.index<Entry>('speed');
  await index.updateSettings(interchangeable).waitTask();
  let started = performance.now();
  const keyed = documents.map(withKeys);
  console.log(
    `simplifying all documents: ${String(Math.round(performance.now() - started))} ms, lengths kept: ${String(keyed.every((d) => d.body.length === d.bodyKey?.length))}`,
  );
  started = performance.now();
  // One request may hold 100 MB at most.
  const tasks = [];
  for (let i = 0; i < keyed.length; i += 1000)
    tasks.push(await index.addDocuments(keyed.slice(i, i + 1000), { primaryKey: 'id' }));
  await client.tasks.waitForTasks(tasks, { timeout: 120_000, interval: 100 });
  console.log(
    `${String(DOCUMENTS)} documents, ${String(Math.round(average))} characters on average, indexed in ${String(Math.round((performance.now() - started) / 100) / 10)} s`,
  );
  console.log('memory and CPU:', server.stats());

  const queries = Array.from({ length: 300 }, (_, i) =>
    i % 3 === 0 ? pick(real) : i % 3 === 1 ? `${pick(real)}${pick(real)}` : `${zipf()} ${zipf()}`,
  );
  const spaces = (count: number) =>
    `spaceId IN [${Array.from({ length: count }, (_, i) => `s${String(i)}`).join(',')}]`;
  const options = (filter: string): SearchParams => ({
    filter,
    limit: 20,
    matchingStrategy: 'all',
    locales: ['cmn'],
    attributesToRetrieve: ['id', 'title', 'body', 'titleKey', 'bodyKey'],
    showMatchesPosition: true,
  });
  /** What the API would do for one request: convert, search, cut out the passages. */
  const find = async (query: string, filter: string) => {
    const result = await index.search(simplify(query), options(filter));
    const passages = result.hits.map((hit) =>
      snippet(hit.body, hit._matchesPosition?.bodyKey ?? []),
    );
    return { ...result, passages };
  };
  const speed: Record<string, object> = {};
  for (const count of [1, 20, 200, 1000]) {
    const times: number[] = [];
    for (const query of queries) {
      const at = performance.now();
      await find(query, spaces(count));
      times.push(performance.now() - at);
    }
    speed[`filter with ${String(count)} spaces`] = quantiles(times);
  }
  const parallel: number[] = [];
  await Promise.all(
    Array.from({ length: 20 }, async (_, lane) => {
      for (const query of queries.filter((_, i) => i % 20 === lane)) {
        const at = performance.now();
        await find(query, spaces(20));
        parallel.push(performance.now() - at);
      }
    }),
  );
  speed['20 people at once, 20 spaces'] = quantiles(parallel);

  // How long until an edited document can be found, alone and while 50 others are saved?
  const delay = async (marker: string) => {
    const at = performance.now();
    await index.addDocuments([
      withKeys({ id: marker, spaceId: 's0', title: marker, body: prose(LENGTH) }),
    ]);
    while (!(await find(marker, spaces(1))).hits.some((hit) => hit.id === marker))
      await new Promise((resolve) => setTimeout(resolve, 20));
    return performance.now() - at;
  };
  const alone: number[] = [];
  for (let i = 0; i < 15; i++) alone.push(await delay(`alone${String(i)}x`));
  speed['index delay, one document'] = quantiles(alone);
  started = performance.now();
  speed['index delay, 50 documents at once'] = quantiles(
    await Promise.all(Array.from({ length: 50 }, (_, i) => delay(`busy${String(i)}x`))),
  );
  console.table(speed);

  // Access is decided by the filter of the query, not by what was indexed.
  const hidden = await index.search('alone1x', options('spaceId IN [s5]'));
  const empty = await index.search('alone1x', options('spaceId IN []'));
  console.log(
    'other space:',
    hidden.hits.length,
    'hits, estimate',
    hidden.estimatedTotalHits,
    '| no spaces:',
    empty.hits.length,
    'hits',
  );
} finally {
  server.stop();
}
