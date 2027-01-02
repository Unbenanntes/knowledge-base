// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useId } from 'react';
import type { Person } from '../lib/api.ts';
import { useResource } from '../lib/use-resource.ts';
import { Problem } from './form.tsx';

/** Chooses somebody of the workspace for the field `userId`. */
export function PersonField({ except = [] }: { except?: string[] }) {
  const id = useId();
  const { data, failure } = useResource<Person[]>('/people');
  const people = data?.filter((person) => !except.includes(person.id)) ?? [];
  return (
    <div className="field">
      <label htmlFor={id}>成员</label>
      <select id={id} name="userId" required defaultValue="">
        <option value="">请选择</option>
        {people.map(({ id, name, email }) => (
          <option key={id} value={id}>{`${name}（${email}）`}</option>
        ))}
      </select>
      <Problem failure={failure} />
      {data && people.length === 0 && (
        <p className="hint">工作区里的人都已经在这个空间里了。新同事要先由管理员邀请加入工作区。</p>
      )}
    </div>
  );
}
