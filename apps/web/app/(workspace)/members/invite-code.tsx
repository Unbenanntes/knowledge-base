// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState } from 'react';
import { CopyButton } from '../../../components/copy-button.tsx';
import { Problem } from '../../../components/form.tsx';
import { call, type Failure } from '../../../lib/api.ts';
import { useResource } from '../../../lib/use-resource.ts';

export function InviteCode() {
  const { data, failure, reload } = useResource<{ code: string | null }>('/invite-code');
  const [problem, setProblem] = useState<Failure | null>(null);
  const change = async (method: 'DELETE' | 'POST') => {
    const result = await call(method, '/invite-code');
    setProblem(result.ok ? null : result);
    await reload();
  };
  return (
    <section>
      <h2>邀请码</h2>
      <Problem failure={problem ?? failure} />
      {data &&
        (data.code ? (
          <>
            <p>任何人在注册页填写这个邀请码，都会以成员身份加入。有管理员离开时，请更换邀请码。</p>
            <p>
              <output className="code">{data.code}</output>
            </p>
            <div className="actions">
              <CopyButton text={data.code} label="复制邀请码" />
              <button onClick={() => void change('POST')}>更换邀请码</button>
              <button onClick={() => void change('DELETE')}>关闭邀请码</button>
            </div>
          </>
        ) : (
          <>
            <p>开启后，知道邀请码的人都可以注册，不需要逐个邀请。</p>
            <button onClick={() => void change('POST')}>开启邀请码</button>
          </>
        ))}
    </section>
  );
}
