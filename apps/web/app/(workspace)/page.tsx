// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useUser } from '../../components/session.tsx';
import { isAdmin } from '../../lib/roles.ts';

export default function HomePage() {
  const user = useUser();
  return (
    <>
      <h1>{user.name}，你好</h1>
      <p>这里还没有文档。</p>
      {isAdmin(user.role) && (
        <p>
          可以先<Link href="/members">邀请成员</Link>加入工作区。
        </p>
      )}
    </>
  );
}
