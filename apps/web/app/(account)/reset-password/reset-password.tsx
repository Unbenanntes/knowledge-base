// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AccountPage } from '../../../components/account-page.tsx';
import { Form, PasswordField } from '../../../components/form.tsx';
import { call } from '../../../lib/api.ts';
import { useHash } from '../../../lib/use-hash.ts';

export function ResetPassword() {
  const token = useHash();
  const [isDone, setDone] = useState(false);
  if (isDone) {
    return (
      <AccountPage title="新密码已生效">
        <p>所有设备上的登录都已退出。</p>
        <p>
          <Link href="/sign-in">用新密码登录</Link>
        </p>
      </AccountPage>
    );
  }
  return (
    <AccountPage title="设置新密码">
      <p>设置后，所有设备都需要重新登录。</p>
      <Form
        submit="设置新密码"
        action={async ({ password }) => {
          if (!token) return { ok: false, code: 'link_invalid', retryAfter: 0 };
          const result = await call('POST', '/auth/reset-password', { token, password });
          if (!result.ok) return result;
          setDone(true);
          return null;
        }}
      >
        <PasswordField isNew />
      </Form>
    </AccountPage>
  );
}
