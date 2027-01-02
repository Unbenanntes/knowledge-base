// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createTrees, type Tree, type Trees } from '../lib/trees.ts';
import { useOpen, type Folds } from '../lib/use-open.ts';
import { useUser } from './session.tsx';

const TreesContext = createContext<{ trees: Trees; folds: Folds } | null>(null);

function useShared() {
  const shared = use(TreesContext);
  if (!shared) throw new Error('the documents are only available inside <TreesProvider>');
  return shared;
}

/** Changes documents. All pages and the sidebar show the same ones. */
export const useTrees = (): Trees => useShared().trees;

/** Which spaces and documents are unfolded in the sidebar. */
export const useFolds = (): Folds => useShared().folds;

/** The documents of a space, as far as something on the page has loaded them. */
export function useTree(spaceId: string): Tree {
  const trees = useTrees();
  const get = useCallback(() => trees.get(spaceId), [trees, spaceId]);
  return useSyncExternalStore(trees.subscribe, get, get);
}

/** The same, and loads them when the component appears. */
export function useFreshTree(spaceId: string): Tree {
  const trees = useTrees();
  useEffect(() => {
    void trees.reload(spaceId);
  }, [trees, spaceId]);
  return useTree(spaceId);
}

export function TreesProvider({ children }: { children: ReactNode }) {
  const [trees] = useState(createTrees);
  const folds = useOpen(`kb:open:${useUser().id}`);
  return <TreesContext value={{ trees, folds }}>{children}</TreesContext>;
}
