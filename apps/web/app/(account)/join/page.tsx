// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { Join } from './join.tsx';

export const metadata: Metadata = { title: '接受邀请' };

export default function JoinPage() {
  return <Join />;
}
