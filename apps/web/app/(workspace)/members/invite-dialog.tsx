// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useId, useState } from 'react';
import { CopyButton } from '../../../components/copy-button.tsx';
import { Dialog } from '../../../components/dialog.tsx';
import { Form } from '../../../components/form.tsx';
import { useUser } from '../../../components/session.tsx';
import { call, type Options } from '../../../lib/api.ts';
import { ROLE_NAMES } from '../../../lib/roles.ts';
import { useResource } from '../../../lib/use-resource.ts';

interface Invited {
  email: string;
  status: 'forbidden' | 'has_account' | 'invited';
  link?: string;
}

const REASONS = {
  forbidden: '所有者已邀请此人担任管理员，你不能更改',
  has_account: '已有账号',
};

const addresses = (text: string) => text.split(/[\s,;，；、]+/).filter(Boolean);

function problemOf(text: string): string {
  const all = addresses(text);
  const wrong = all.find((address) => !/^[^@]+@[^@.]+(\.[^@.]+)+$/.test(address));
  if (wrong) return `“${wrong}”不是完整的邮箱地址。`;
  return all.length > 50 ? '一次最多邀请 50 人。' : '';
}

export function InviteDialog({
  onChange,
  onClose,
}: {
  onChange: () => Promise<void>;
  onClose: () => void;
}) {
  const user = useUser();
  const id = useId();
  const options = useResource<Options>('/auth/options');
  const [results, setResults] = useState<Invited[] | null>(null);

  if (results) {
    const invited = results.filter(({ link }) => link);
    return (
      <Dialog title="邀请链接" onClose={onClose}>
        {invited.length > 0 && (
          <p>
            {options.data?.mail
              ? '邀请邮件正在发送。对方没收到时，可以把链接直接发给对方。'
              : '请把链接分别发给对方。'}
            链接 7 天内有效，只能用一次，关闭后不再显示。
          </p>
        )}
        <ul className="links-list">
          {results.map(({ email, status, link }) => (
            <li key={email}>
              <span>{email}</span>
              {link ? (
                <CopyButton text={link} label="复制链接" />
              ) : (
                <span className="hint">{status !== 'invited' && REASONS[status]}</span>
              )}
            </li>
          ))}
        </ul>
        {invited.length > 1 && (
          <CopyButton
            text={invited.map(({ email, link = '' }) => `${email} ${link}`).join('\n')}
            label="复制全部"
          />
        )}
      </Dialog>
    );
  }
  return (
    <Dialog title="邀请成员" onClose={onClose}>
      <Form
        submit="创建邀请"
        action={async ({ emails = '', role = 'ws_member' }) => {
          const result = await call<Invited[]>('POST', '/invitations', {
            emails: addresses(emails),
            role,
          });
          if (!result.ok) return result;
          setResults(result.data);
          await onChange();
          return null;
        }}
      >
        <div className="field">
          <label htmlFor={`${id}-emails`}>邮箱</label>
          <textarea
            id={`${id}-emails`}
            name="emails"
            rows={4}
            required
            onChange={({ target }) => {
              target.setCustomValidity(problemOf(target.value));
            }}
            aria-describedby={`${id}-hint`}
          />
          <p className="hint" id={`${id}-hint`}>
            每行一个，一次最多 50 个。
          </p>
        </div>
        {user.role === 'ws_owner' && (
          <div className="field">
            <label htmlFor={`${id}-role`}>角色</label>
            <select id={`${id}-role`} name="role" defaultValue="ws_member">
              <option value="ws_member">{ROLE_NAMES.ws_member}</option>
              <option value="ws_admin">{ROLE_NAMES.ws_admin}</option>
            </select>
          </div>
        )}
      </Form>
    </Dialog>
  );
}
