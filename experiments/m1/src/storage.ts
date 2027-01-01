// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Object storage: what a signed link allows, and whether a backup brings everything back.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  CreateBucketCommand,
  GetBucketCorsCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { temporaryDirectory } from '@kb/service/testing';
import { startHttp } from './containers.ts';
import { wait } from './raw-client.ts';

const accessKeyId = 'experiment';
const secretAccessKey = randomBytes(20).toString('hex');
const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');

async function open(path: string) {
  const { getuid, getgid } = process;
  const gateway = await startHttp(
    'versity/versitygw:',
    7070,
    '/healthz',
    {
      ROOT_ACCESS_KEY: accessKeyId,
      ROOT_SECRET_KEY: secretAccessKey,
      VGW_BACKEND: 'posix',
      VGW_BACKEND_ARG: '/data',
      VGW_HEALTH: '/healthz',
    },
    [
      '--user',
      `${String(getuid?.() ?? 0)}:${String(getgid?.() ?? 0)}`,
      '--volume',
      `${path}:/data`,
    ],
  );
  const s3 = new S3Client({
    endpoint: gateway.url,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  return { ...gateway, s3 };
}

await using directory = await temporaryDirectory();
const original = join(directory.path, 'original');
await mkdir(original);
let gateway = await open(original);
try {
  const { s3 } = gateway;
  const Bucket = 'files';
  await s3.send(new CreateBucketCommand({ Bucket }));
  await s3.send(new CreateBucketCommand({ Bucket: 'other' }));
  await s3.send(new PutObjectCommand({ Bucket: 'other', Key: 'a.png', Body: 'secret' }));

  // --- Signed links
  const rows: { attempt: string; status: number; note?: string }[] = [];
  const call = async (attempt: string, url: string, init?: RequestInit, note?: string) => {
    const response = await fetch(url, init);
    rows.push({ attempt, status: response.status, ...(note && { note }) });
    return response;
  };
  const image = { Bucket, Key: 'a.png', ContentType: 'image/png', ContentLength: 5 };
  const signPut = (extra: object = {}, headers = ['content-type', 'content-length']) =>
    getSignedUrl(s3, new PutObjectCommand({ ...image, ...extra }), {
      expiresIn: 900,
      signableHeaders: new Set(['host', ...headers]),
    });
  const png = { 'content-type': 'image/png' };
  const put = await signPut();
  console.log(
    'signed headers:',
    new URL(put).searchParams.get('X-Amz-SignedHeaders'),
    '| valid for:',
    new URL(put).searchParams.get('X-Amz-Expires'),
    's',
  );
  await call('PUT as signed', put, { method: 'PUT', headers: png, body: 'hello' });
  await call('PUT other content type', put, {
    method: 'PUT',
    headers: { 'content-type': 'text/html' },
    body: 'hello',
  });
  await call('PUT larger body', put, { method: 'PUT', headers: png, body: 'hello, much larger' });
  await call('PUT same link again', put, { method: 'PUT', headers: png, body: 'again' });
  const once = await signPut({ IfNoneMatch: '*', Key: 'once.png' }, [
    'content-type',
    'content-length',
    'if-none-match',
  ]);
  const onceHeaders = { ...png, 'if-none-match': '*' };
  await call('PUT if-none-match, first', once, {
    method: 'PUT',
    headers: onceHeaders,
    body: 'hello',
  });
  await call('PUT if-none-match, again', once, {
    method: 'PUT',
    headers: onceHeaders,
    body: 'again',
  });
  await call('PUT if-none-match, header left out', once, {
    method: 'PUT',
    headers: png,
    body: 'again',
  });
  const wrong = createHash('sha256').update('other').digest('base64');
  await call(
    'PUT wrong checksum, in the link',
    await signPut({ Key: 'sum1', ChecksumSHA256: wrong }),
    { method: 'PUT', headers: png, body: 'hello' },
  );
  const header = await getSignedUrl(
    s3,
    new PutObjectCommand({ ...image, Key: 'sum2', ChecksumSHA256: wrong }),
    {
      expiresIn: 900,
      unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
    },
  );
  await call('PUT wrong checksum, as header', header, {
    method: 'PUT',
    headers: { ...png, 'x-amz-checksum-sha256': wrong },
    body: 'hello',
  });

  const get = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: 'a.png' }), {
    expiresIn: 900,
  });
  const got = await call('GET as signed', get);
  rows.push({
    attempt: '  content type',
    status: got.status,
    note: got.headers.get('content-type') ?? '',
  });
  const bare = new URL(get);
  bare.search = '';
  await call('GET without signature', bare.href);
  await call('GET other bucket', get.replace('/files/', '/other/'));
  await call('GET other key', get.replace('a.png', 'once.png'));
  await call('GET longer expiry', get.replace('X-Amz-Expires=900', 'X-Amz-Expires=9000'));
  await call('GET added response type', `${get}&response-content-type=text%2Fhtml`);
  await call('GET copy source added', get, { headers: { 'x-amz-copy-source': '/other/a.png' } });
  await call('PUT with the GET link', get, { method: 'PUT', body: 'x' });
  await call('PUT link + copy source of other bucket', put, {
    method: 'PUT',
    headers: { ...png, 'x-amz-copy-source': '/other/a.png' },
    body: 'hello',
  });
  await call('DELETE with the GET link', get, { method: 'DELETE' });
  const download = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket,
      Key: 'a.png',
      ResponseContentDisposition: 'attachment; filename="x.svg"',
      ResponseContentType: 'application/octet-stream',
    }),
    { expiresIn: 900 },
  );
  const forced = await call('GET forced download', download);
  rows.push({
    attempt: '  headers',
    status: forced.status,
    note: `${String(forced.headers.get('content-type'))}; ${String(forced.headers.get('content-disposition'))}`,
  });
  const short = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: 'a.png' }), {
    expiresIn: 1,
  });
  await wait(2500);
  await call('GET after expiry', short);
  await call('GET ../ in the key', `${gateway.url}/files/..%2Fother%2Fa.png${new URL(get).search}`);
  for (const Key of ['../escape.txt', 'a/../../escape.txt'])
    rows.push({
      attempt: `write key ${Key}`,
      status: await s3.send(new PutObjectCommand({ Bucket, Key, Body: 'x' })).then(
        ({ $metadata }) => $metadata.httpStatusCode ?? 0,
        (error: unknown) =>
          error instanceof S3ServiceException ? (error.$metadata.httpStatusCode ?? 0) : 0,
      ),
    });
  const preflight = {
    method: 'OPTIONS',
    headers: {
      origin: 'https://kb.example',
      'access-control-request-method': 'PUT',
      'access-control-request-headers': 'content-type',
    },
  };
  await call('browser preflight, no CORS rule', put, preflight);
  await s3.send(
    new PutBucketCorsCommand({
      Bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: ['https://kb.example'],
            AllowedMethods: ['PUT', 'GET'],
            AllowedHeaders: ['*'],
          },
        ],
      },
    }),
  );
  const allowed = await call('browser preflight, our origin', put, preflight);
  rows.push({
    attempt: '  allowed origin',
    status: allowed.status,
    note: allowed.headers.get('access-control-allow-origin') ?? '',
  });
  await call('browser preflight, other origin', put, {
    ...preflight,
    headers: { ...preflight.headers, origin: 'https://evil.example' },
  });
  console.table(rows);
  console.log('files at the top of the data directory:', (await readdir(original)).join(', '));
  const unchanged = await s3.send(new GetObjectCommand({ Bucket, Key: 'a.png' }));
  console.log('a.png now holds:', await unchanged.Body?.transformToString());
  const log = execFileSync('docker', ['logs', gateway.id], { encoding: 'utf8' });
  console.log(
    'signatures in the request log without VGW_QUIET:',
    log.split('X-Amz-Signature=').length - 1,
  );

  // --- Backup
  const types = ['image/png', 'application/pdf', 'image/svg+xml', 'text/plain; charset=utf-8'];
  for (let i = 0; i < 60; i++)
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key: `空间-${String(i % 5)}/文档 ${String(i)}/附件 ${String(i)}.bin`,
        Body: randomBytes(i * 1000),
        ContentType: types[i % types.length],
        ContentDisposition: i % 3 ? undefined : `attachment; filename="file-${String(i)}.bin"`,
        CacheControl: 'private, max-age=60',
        Metadata: { owner: `user-${String(i)}` },
        Tagging: i % 4 ? undefined : `kind=test${String(i)}`,
      }),
    );
  const big = { Bucket, Key: 'big.zip' };
  const { UploadId } = await s3.send(
    new CreateMultipartUploadCommand({ ...big, ContentType: 'application/zip' }),
  );
  const Parts = [];
  for (const PartNumber of [1, 2])
    Parts.push({
      PartNumber,
      ETag: (
        await s3.send(
          new UploadPartCommand({ ...big, UploadId, PartNumber, Body: randomBytes(6_000_000) }),
        )
      ).ETag,
    });
  await s3.send(
    new CompleteMultipartUploadCommand({ ...big, UploadId, MultipartUpload: { Parts } }),
  );

  const inventory = async (client: S3Client) => {
    const items = new Map<string, string>();
    const cors = await client.send(new GetBucketCorsCommand({ Bucket })).then(
      (result) => result.CORSRules,
      () => null,
    );
    items.set('bucket settings', JSON.stringify({ cors }));
    for (const bucket of ['files', 'other']) {
      const { Contents = [] } = await client.send(new ListObjectsV2Command({ Bucket: bucket }));
      for (const { Key = '' } of Contents) {
        const at = { Bucket: bucket, Key };
        const head = await client.send(new HeadObjectCommand(at));
        const { Body } = await client.send(new GetObjectCommand(at));
        const tags = await client.send(new GetObjectTaggingCommand(at)).then(
          (r) => r.TagSet,
          () => null,
        );
        const { ContentType, ContentDisposition, CacheControl, ETag, ContentLength, Metadata } =
          head;
        items.set(
          `${bucket}/${Key}`,
          JSON.stringify({
            ContentType,
            ContentDisposition,
            CacheControl,
            ETag,
            ContentLength,
            Metadata,
            tags,
            sha256: sha((await Body?.transformToByteArray()) ?? ''),
          }),
        );
      }
    }
    return items;
  };
  const before = await inventory(s3);
  gateway.stop();

  const results = [];
  const methods: [string, (to: string) => void][] = [
    [
      'tar --xattrs',
      (to) => {
        const archive = `${to}.tar`;
        execFileSync('tar', ['--xattrs', '-cf', archive, '-C', original, '.']);
        execFileSync('tar', ['--xattrs', '-xf', archive, '-C', to]);
      },
    ],
    ['rsync -aX', (to) => execFileSync('rsync', ['-aX', `${original}/`, to])],
    [
      'tar (no xattrs)',
      (to) => {
        const archive = `${to}.tar`;
        execFileSync('tar', ['-cf', archive, '-C', original, '.']);
        execFileSync('tar', ['-xf', archive, '-C', to]);
      },
    ],
    ['rsync -a (no xattrs)', (to) => execFileSync('rsync', ['-a', `${original}/`, to])],
  ];
  for (const [i, [name, copy]] of methods.entries()) {
    const to = join(directory.path, `restored-${String(i)}`);
    await mkdir(to);
    copy(to);
    gateway = await open(to);
    try {
      const after = await inventory(gateway.s3);
      const different = [...before].filter(([key, value]) => after.get(key) !== value);
      const fields = new Set<string>();
      for (const [key, value] of different) {
        const a = JSON.parse(value) as Record<string, unknown>;
        const b = JSON.parse(after.get(key) ?? '{}') as Record<string, unknown>;
        for (const field of Object.keys(a))
          if (JSON.stringify(a[field]) !== JSON.stringify(b[field])) fields.add(field);
      }
      results.push({
        name,
        objects: before.size,
        restored: after.size,
        different: different.length,
        fields: [...fields].join(' '),
      });
    } finally {
      gateway.stop();
    }
  }
  console.table(results);
} catch (error) {
  try {
    gateway.stop();
  } catch {
    /* already stopped */
  }
  throw error;
}
