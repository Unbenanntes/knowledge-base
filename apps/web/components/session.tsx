// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { createContext, use, useEffect, type ReactNode } from 'react';
import { call, type User } from '../lib/api.ts';
import { load } from '../lib/load.ts';
import { isAdmin } from '../lib/roles.ts';
import { useResource } from '../lib/use-resource.ts';
import { Problem } from './form.tsx';

const SessionContext = createContext<User | null>(null);

export function useUser(): User {
  const user = use(SessionContext);
  if (!user) throw new Error('useUser() works only inside <Session>');
  return user;
}

/** Shows its children to people who are signed in, and sends everybody else to the sign-in. */
export function Session({ children }: { children: ReactNode }) {
  const { data, failure } = useResource<{ user: User }>('/auth/session');
  const isSignedOut = failure?.code === 'signed_out';
  useEffect(() => {
    if (isSignedOut) load('/sign-in');
  }, [isSignedOut]);

  if (!data) return <main className="page">{!isSignedOut && <Problem failure={failure} />}</main>;
  const { user } = data;
  return (
    <SessionContext value={user}>
      <header className="bar">
        <Link className="bar-name" href="/">
          知识库
        </Link>
        <nav>{isAdmin(user.role) && <Link href="/members">成员</Link>}</nav>
        <span className="bar-user">{user.name}</span>
        <button
          onClick={() => {
            void call('POST', '/auth/sign-out').then((result) => {
              if (result.ok || result.code === 'signed_out') load('/sign-in');
              else alert('没有退出成功，你仍处于登录状态。请再试一次。');
            });
          }}
        >
          退出
        </button>
      </header>
      <main className="page">{children}</main>
    </SessionContext>
  );
}
