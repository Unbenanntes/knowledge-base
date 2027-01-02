// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { TrashPage } from './trash-page.tsx';

export const metadata: Metadata = { title: '回收站' };

export default function Page() {
  return <TrashPage />;
}
