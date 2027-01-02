// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { Confirm } from '../../../components/dialog.tsx';
import { Problem } from '../../../components/form.tsx';
import { useSpaces } from '../../../components/spaces.tsx';
import { useTrees } from '../../../components/trees.tsx';
import { call, type Document, type Failure, type TrashEntry } from '../../../lib/api.ts';
import { mayEdit, mayPurge } from '../../../lib/roles.ts';
import { titleOf } from '../../../lib/tree.ts';
import { useResource } from '../../../lib/use-resource.ts';

const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

/** What people have deleted in the spaces where the user may edit (FR-2.3). */
export function TrashPage() {
  const id = useId();
  const trees = useTrees();
  const spaces = useSpaces().data?.filter(mayEdit) ?? [];
  const { data, failure, reload } = useResource<TrashEntry[]>('/trash');
  const [spaceId, setSpaceId] = useState('');
  const [problem, setProblem] = useState<Failure | null>(null);
  const [restored, setRestored] = useState<Document | null>(null);
  const [purging, setPurging] = useState<TrashEntry | null>(null);
  const [isEmptying, setEmptying] = useState(false);

  const space = spaces.find((space) => space.id === spaceId);
  const entries = data?.filter((entry) => !space || entry.spaceId === space.id);

  const restore = async (entry: TrashEntry) => {
    const result = await call<Document>('POST', `/trash/${entry.id}/restore`);
    setProblem(result.ok ? null : result);
    setRestored(result.ok ? result.data : null);
    await Promise.all([reload(), trees.reload(entry.spaceId)]);
  };
  const purge = async (path: string) => {
    const result = await call('DELETE', path);
    if (!result.ok) return result;
    setRestored(null);
    await reload();
    setPurging(null);
    setEmptying(false);
    return null;
  };
  return (
    <>
      <h1>回收站</h1>
      <p>删除的文档会一直保留在这里，直到有空间管理员永久删除。</p>
      <div className="filter">
        <label htmlFor={id}>空间</label>
        <select
          id={id}
          value={space?.id ?? ''}
          onChange={({ target }) => {
            setSpaceId(target.value);
          }}
        >
          <option value="">全部空间</option>
          {spaces.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {space && mayPurge(space) && entries && entries.length > 0 && (
          <button
            className="danger"
            onClick={() => {
              setEmptying(true);
            }}
          >
            清空这个空间的回收站
          </button>
        )}
      </div>
      <Problem failure={problem ?? failure} />
      <p role="status">
        {restored && (
          <>
            已恢复“<Link href={`/documents/${restored.id}`}>{titleOf(restored)}</Link>”。
          </>
        )}
      </p>
      {entries?.length === 0 && <p>回收站是空的。</p>}
      {entries && entries.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">文档</th>
              <th scope="col">空间</th>
              <th scope="col">删除时间</th>
              <th scope="col">
                <span className="hidden">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const title = titleOf(entry);
              const home = spaces.find((space) => space.id === entry.spaceId);
              return (
                <tr key={entry.id}>
                  <th scope="row">
                    {title}
                    {entry.descendants > 0 && (
                      <span className="with">和 {entry.descendants} 篇子文档</span>
                    )}
                  </th>
                  <td>{home?.name}</td>
                  <td>{time.format(new Date(entry.deletedAt))}</td>
                  <td>
                    <div className="actions">
                      <button
                        aria-label={`恢复 ${title}`}
                        onClick={() => {
                          void restore(entry);
                        }}
                      >
                        恢复
                      </button>
                      {home && mayPurge(home) && (
                        <button
                          className="danger"
                          aria-label={`永久删除 ${title}`}
                          onClick={() => {
                            setPurging(entry);
                          }}
                        >
                          永久删除
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {purging && (
        <Confirm
          title={`永久删除“${titleOf(purging)}”？`}
          confirm="永久删除"
          action={() => purge(`/trash/${purging.id}`)}
          onClose={() => {
            setPurging(null);
          }}
        >
          {purging.descendants > 0 &&
            `一起删除的 ${String(purging.descendants)} 篇子文档也会永久删除。`}
          这不能撤销。
        </Confirm>
      )}
      {isEmptying && space && (
        <Confirm
          title={`清空“${space.name}”的回收站？`}
          confirm="全部永久删除"
          action={() => purge(`/spaces/${space.id}/trash`)}
          onClose={() => {
            setEmptying(false);
          }}
        >
          这个空间的回收站里的所有文档都会永久删除。这不能撤销。
        </Confirm>
      )}
    </>
  );
}
