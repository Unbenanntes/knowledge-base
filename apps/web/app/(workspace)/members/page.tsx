// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { Members } from './members.tsx';

export const metadata: Metadata = { title: '成员' };

export default function MembersPage() {
  return <Members />;
}
