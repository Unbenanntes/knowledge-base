// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AccountPage } from '../../../components/account-page.tsx';
import { EmailField, Form, Problem } from '../../../components/form.tsx';
import { call, type Options } from '../../../lib/api.ts';
import { useResource } from '../../../lib/use-resource.ts';

export function ForgotPassword() {
  const { data, failure } = useResource<Options>('/auth/options');
  const [isSent, setSent] = useState(false);
  return (
    <AccountPage title="忘记密码">
      <Problem failure={failure} />
      {data && !data.mail && (
        <p>请联系工作区管理员，由他们为你生成重置链接。打开链接就能设置新密码。</p>
      )}
      {isSent && (
        <p role="status">
          如果这个邮箱有账号，你会收到一封带重置链接的邮件。链接 1 小时内有效；5 分钟内只发一封。
        </p>
      )}
      {data?.mail && !isSent && (
        <Form
          submit="发送重置链接"
          action={async (fields) => {
            const result = await call('POST', '/auth/request-password-reset', fields);
            if (!result.ok) return result;
            setSent(true);
            return null;
          }}
        >
          <EmailField hint="填写注册时用的邮箱。" />
        </Form>
      )}
      <p>
        <Link href="/sign-in">返回登录</Link>
      </p>
    </AccountPage>
  );
}
