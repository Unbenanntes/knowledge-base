// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react';
import { Session } from '../../components/session.tsx';

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Session>{children}</Session>;
}
