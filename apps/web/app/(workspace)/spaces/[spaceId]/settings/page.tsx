// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { SettingsPage } from './settings-page.tsx';

export const metadata: Metadata = { title: '空间设置' };

export default async function Page({ params }: PageProps<'/spaces/[spaceId]/settings'>) {
  const { spaceId } = await params;
  return <SettingsPage key={spaceId} id={spaceId} />;
}
