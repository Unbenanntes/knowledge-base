// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { AccountPage } from '../../../components/account-page.tsx';
import { EmailField, Form, PasswordField } from '../../../components/form.tsx';
import { call, type Options } from '../../../lib/api.ts';
import { load } from '../../../lib/load.ts';
import { useResource } from '../../../lib/use-resource.ts';

export function SignIn() {
  const { data: options } = useResource<Options>('/auth/options');
  const { firstUser = false, open = false, inviteCode = false } = options?.signUp ?? {};
  if (firstUser) {
    return (
      <AccountPage title="知识库还没有账号">
        <p>
          <Link href="/sign-up">创建第一个账号</Link>，成为工作区的所有者。
        </p>
      </AccountPage>
    );
  }
  return (
    <AccountPage title="登录知识库">
      <Form
        submit="登录"
        action={async (fields) => {
          const result = await call('POST', '/auth/sign-in', fields);
          if (!result.ok) return result;
          load('/');
          return null;
        }}
      >
        <EmailField />
        <PasswordField />
      </Form>
      <p className="links">
        <Link href="/forgot-password">忘记密码</Link>
        {(open || inviteCode) && <Link href="/sign-up">注册账号</Link>}
      </p>
    </AccountPage>
  );
}
