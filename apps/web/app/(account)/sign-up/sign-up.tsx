// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { AccountPage } from '../../../components/account-page.tsx';
import { Field, Problem } from '../../../components/form.tsx';
import { NewAccount } from '../../../components/new-account.tsx';
import type { Options } from '../../../lib/api.ts';
import { useResource } from '../../../lib/use-resource.ts';

export function SignUp() {
  const { data, failure } = useResource<Options>('/auth/options');
  const signIn = (
    <>
      已有账号？<Link href="/sign-in">登录</Link>
    </>
  );
  if (!data) {
    return (
      <AccountPage title="注册账号">
        <Problem failure={failure} />
      </AccountPage>
    );
  }
  const { firstUser, open, inviteCode } = data.signUp;
  if (firstUser) {
    return (
      <NewAccount title="创建第一个账号" intro="你将成为工作区的所有者，之后可以邀请其他人加入。" />
    );
  }
  if (!open && !inviteCode) {
    return (
      <AccountPage title="注册需要邀请">
        <p>请向工作区管理员要邀请链接，打开链接就能创建账号。</p>
        <p>{signIn}</p>
      </AccountPage>
    );
  }
  return (
    <NewAccount
      title="注册账号"
      intro={signIn}
      extra={
        inviteCode && (
          <Field
            label={open ? '邀请码（可不填）' : '邀请码'}
            name="inviteCode"
            maxLength={100}
            required={!open}
            autoComplete="off"
            hint="由工作区管理员提供，共 12 位。"
          />
        )
      }
    />
  );
}
