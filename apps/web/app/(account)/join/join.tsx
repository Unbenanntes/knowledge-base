// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AccountPage } from '../../../components/account-page.tsx';
import { Problem } from '../../../components/form.tsx';
import { NewAccount } from '../../../components/new-account.tsx';
import { call, type Result } from '../../../lib/api.ts';
import { useHash } from '../../../lib/use-hash.ts';

export function Join() {
  const token = useHash();
  const [invitation, setInvitation] = useState<Result<{ email: string }> | null>(null);
  useEffect(() => {
    if (token === null) return;
    void call<{ email: string }>('POST', '/auth/invitation', { token }).then(setInvitation);
  }, [token]);

  if (!token || !invitation?.ok) {
    return (
      <AccountPage title="接受邀请">
        <Problem
          failure={
            invitation && !invitation.ok
              ? { ...invitation, code: token ? invitation.code : 'link_invalid' }
              : null
          }
        />
        <p>
          已有账号？<Link href="/sign-in">登录</Link>
        </p>
      </AccountPage>
    );
  }
  return (
    <NewAccount
      title="接受邀请"
      intro="填写姓名和密码，就能加入知识库。"
      email={invitation.data.email}
      invitation={token}
    />
  );
}
