// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { createContext, use, useEffect, type ReactNode } from 'react';
import type { Space } from '../lib/api.ts';
import { load } from '../lib/load.ts';
import { useResource, type Resource } from '../lib/use-resource.ts';
import { Sidebar } from './sidebar.tsx';
import { TreesProvider, useTrees } from './trees.tsx';

const SpacesContext = createContext<Resource<Space[]> | null>(null);

/** Every space that the user may read. Reload it after changing one. */
export function useSpaces(): Resource<Space[]> {
  const spaces = use(SpacesContext);
  if (!spaces) throw new Error('useSpaces() works only inside <Spaces>');
  return spaces;
}

/** The frame of every page for people who are signed in: the spaces beside the page. */
export const Spaces = ({ children }: { children: ReactNode }) => (
  <TreesProvider>
    <Frame>{children}</Frame>
  </TreesProvider>
);

function Frame({ children }: { children: ReactNode }) {
  const trees = useTrees();
  const spaces = useResource<Space[]>('/spaces');
  const { reload, failure } = spaces;
  const isSignedOut = failure?.code === 'signed_out';
  useEffect(() => {
    // Others change spaces and documents as well.
    const onFocus = () => {
      void reload();
      trees.reloadAll();
    };
    addEventListener('focus', onFocus);
    return () => {
      removeEventListener('focus', onFocus);
    };
  }, [reload, trees]);
  useEffect(() => {
    if (isSignedOut) load('/sign-in');
  }, [isSignedOut]);
  return (
    <SpacesContext value={spaces}>
      <div className="workspace">
        <Sidebar />
        <main className="page">{children}</main>
      </div>
    </SpacesContext>
  );
}
