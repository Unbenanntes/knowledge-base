// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react';
import { Session } from '../../components/session.tsx';
import { Spaces } from '../../components/spaces.tsx';

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Session>
      <Spaces>{children}</Spaces>
    </Session>
  );
}
