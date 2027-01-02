// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { SpacePage } from './space-page.tsx';

export const metadata: Metadata = { title: '空间' };

export default async function Page({ params }: PageProps<'/spaces/[spaceId]'>) {
  const { spaceId } = await params;
  return <SpacePage key={spaceId} id={spaceId} />;
}
