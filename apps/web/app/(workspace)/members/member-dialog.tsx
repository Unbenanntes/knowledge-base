// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState } from 'react';
import { CopyButton } from '../../../components/copy-button.tsx';
import { Dialog } from '../../../components/dialog.tsx';
import { Problem } from '../../../components/form.tsx';
import { useUser } from '../../../components/session.tsx';
import { call, type Failure, type Member } from '../../../lib/api.ts';
import { ROLE_NAMES } from '../../../lib/roles.ts';

export function MemberDialog({
  member,
  onChange,
  onClose,
}: {
  member: Member;
  onChange: () => Promise<void>;
  onClose: () => void;
}) {
  const user = useUser();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [link, setLink] = useState('');
  const [confirming, setConfirming] = useState<'deactivate' | 'transfer' | null>(null);
  const { id, name, email, role, deactivatedAt } = member;

  const change = async (method: 'POST' | 'PUT', action: string, body?: object) => {
    const result = await call<{ link: string } | null>(method, `/members/${id}/${action}`, body);
    setConfirming(null);
    setFailure(result.ok ? null : result);
    if (result.ok) await onChange();
    return result;
  };

  if (deactivatedAt) {
    return (
      <Dialog title={name} onClose={onClose}>
        <p>{email}</p>
        <Problem failure={failure} />
        <p>这个账号已停用，不能登录。恢复后可以用原来的密码登录。</p>
        <button onClick={() => void change('POST', 'reactivate')}>恢复账号</button>
      </Dialog>
    );
  }
  if (confirming === 'deactivate') {
    return (
      <Dialog title={`停用 ${name} 的账号？`} onClose={onClose}>
        <p>{name} 会立即在所有设备上退出，不能再登录。写过的内容和署名都会保留。</p>
        <div className="actions">
          <button className="danger" onClick={() => void change('POST', 'deactivate')}>
            停用账号
          </button>
          <button
            onClick={() => {
              setConfirming(null);
            }}
          >
            取消
          </button>
        </div>
      </Dialog>
    );
  }
  if (confirming === 'transfer') {
    return (
      <Dialog title={`把所有权转让给 ${name}？`} onClose={onClose}>
        <p>{name} 会成为所有者，你会变成管理员。只有新的所有者能把所有权转回来。</p>
        <div className="actions">
          <button
            className="danger"
            onClick={() => {
              void change('POST', 'transfer-ownership').then(({ ok }) => {
                // The own role has changed.
                if (ok) location.reload();
              });
            }}
          >
            转让所有权
          </button>
          <button
            onClick={() => {
              setConfirming(null);
            }}
          >
            取消
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={name} onClose={onClose}>
      <p>
        {email}，{ROLE_NAMES[role]}
      </p>
      <Problem failure={failure} />
      <dl className="choices">
        {user.role === 'ws_owner' && (
          <div>
            <dt>
              <button
                onClick={() =>
                  void change('PUT', 'role', {
                    role: role === 'ws_admin' ? 'ws_member' : 'ws_admin',
                  })
                }
              >
                {role === 'ws_admin' ? '改为成员' : '设为管理员'}
              </button>
            </dt>
            <dd>
              {role === 'ws_admin'
                ? '不能再管理成员。此人发出、还没用过的邀请会作废。'
                : '可以邀请、停用成员，并为成员重置密码。'}
            </dd>
          </div>
        )}
        <div>
          <dt>
            {link ? (
              <CopyButton text={link} label="复制重置链接" />
            ) : (
              <button
                onClick={() => {
                  void change('POST', 'reset-link').then((result) => {
                    if (result.ok && result.data) setLink(result.data.link);
                  });
                }}
              >
                生成重置链接
              </button>
            )}
          </dt>
          <dd>
            {link
              ? '请发给本人。链接 24 小时内有效，只能用一次，关闭后不再显示。'
              : '忘记密码时，用这个链接设置新密码。'}
          </dd>
        </div>
        {user.role === 'ws_owner' && (
          <div>
            <dt>
              <button
                onClick={() => {
                  setConfirming('transfer');
                }}
              >
                转让所有权
              </button>
            </dt>
            <dd>让此人成为工作区的所有者。</dd>
          </div>
        )}
        <div>
          <dt>
            <button
              className="danger"
              onClick={() => {
                setConfirming('deactivate');
              }}
            >
              停用账号
            </button>
          </dt>
          <dd>离职时使用。立即退出所有设备，可以恢复。</dd>
        </div>
      </dl>
    </Dialog>
  );
}
