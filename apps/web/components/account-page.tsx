// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react';
import { Manuscript } from './manuscript.tsx';

/** The frame of every page for people who are not signed in. */
export function AccountPage({
  title,
  writing = '知识库',
  children,
}: {
  title: string;
  writing?: string;
  children: ReactNode;
}) {
  return (
    <div className="account">
      <main className="account-form">
        <h1>{title}</h1>
        {children}
      </main>
      <Manuscript text={writing} />
    </div>
  );
}
