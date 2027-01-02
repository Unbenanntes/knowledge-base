// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { call, type Failure, type Result, type TreeNode } from './api.ts';
import { move, rename, withoutBranch, type Nodes, type Place } from './tree.ts';

export interface Tree {
  /** Null: not loaded, or not to be seen any more. */
  nodes: Nodes | null;
  failure: Failure | null;
}

type Change = (nodes: Nodes) => Nodes;

interface Entry {
  /** What the server has said last. */
  saved: Nodes | null;
  /** Changes that the server has not answered yet. */
  unsaved: Change[];
  shown: Tree;
  /** Requests for one space run one after the other, so that the answers fit together. */
  queue: Promise<unknown>;
  isReloadQueued: boolean;
}

const NOTHING: Tree = { nodes: null, failure: null };

/**
 * The documents of the spaces. A change is shown at once and saved afterwards. If the server
 * refuses it, it is taken back and the documents are loaded again.
 */
export function createTrees() {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();

  const entryOf = (spaceId: string): Entry => {
    const entry = entries.get(spaceId) ?? {
      saved: null,
      unsaved: [],
      shown: NOTHING,
      queue: Promise.resolve(),
      isReloadQueued: false,
    };
    entries.set(spaceId, entry);
    return entry;
  };

  const show = (entry: Entry, failure: Failure | null) => {
    const nodes =
      entry.saved && entry.unsaved.reduce((nodes, change) => change(nodes), entry.saved);
    entry.shown = { nodes, failure };
    for (const listener of listeners) listener();
  };

  // The tasks do not fail: call() never throws.
  const inTurn = <T>(entry: Entry, task: () => Promise<T>): Promise<T> => {
    const result = entry.queue.then(task);
    entry.queue = result;
    return result;
  };

  const reload = async (spaceId: string): Promise<void> => {
    const entry = entryOf(spaceId);
    if (!entry.isReloadQueued) {
      entry.isReloadQueued = true;
      void inTurn(entry, async () => {
        entry.isReloadQueued = false;
        const result = await call<TreeNode[]>('GET', `/spaces/${spaceId}/documents`);
        if (result.ok) entry.saved = result.data;
        else if (['forbidden', 'not_found'].includes(result.code)) entry.saved = null;
        show(entry, result.ok ? null : result);
      });
    }
    await entry.queue;
  };

  const save = (
    spaceId: string,
    change: Change,
    ...request: Parameters<typeof call>
  ): Promise<Result<null>> => {
    const entry = entryOf(spaceId);
    entry.unsaved.push(change);
    show(entry, entry.shown.failure);
    return inTurn(entry, async () => {
      const result = await call(...request);
      entry.unsaved = entry.unsaved.filter((other) => other !== change);
      if (result.ok && entry.saved) entry.saved = change(entry.saved);
      show(entry, entry.shown.failure);
      if (!result.ok) void reload(spaceId);
      return result;
    });
  };

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    get: (spaceId: string): Tree => entries.get(spaceId)?.shown ?? NOTHING,

    /** Loads the documents, also again. Resolves when they are there. */
    reload,

    /** Loads everything again that has been loaded before. */
    reloadAll(): void {
      for (const spaceId of entries.keys()) void reload(spaceId);
    },

    /** Adds a document without a title after the others with the same parent. */
    create(spaceId: string, parentId: string | null): Promise<Result<TreeNode>> {
      const entry = entryOf(spaceId);
      return inTurn(entry, async () => {
        const path = `/spaces/${spaceId}/documents`;
        const result = await call<TreeNode>('POST', path, { parentId });
        if (!result.ok) void reload(spaceId);
        else if (entry.saved) {
          const { id, parentId, title } = result.data;
          entry.saved = [...entry.saved, { id, parentId, title }];
          show(entry, entry.shown.failure);
        }
        return result;
      });
    },

    rename: (spaceId: string, id: string, title: string) =>
      save(spaceId, (nodes) => rename(nodes, id, title), 'PATCH', `/documents/${id}`, { title }),

    move: (spaceId: string, id: string, place: Place) =>
      save(spaceId, (nodes) => move(nodes, id, place), 'PUT', `/documents/${id}/place`, place),

    /** Puts a document and everything below it into the recycle bin. */
    remove: (spaceId: string, id: string) =>
      save(spaceId, (nodes) => withoutBranch(nodes, id), 'DELETE', `/documents/${id}`),
  };
}

export type Trees = ReturnType<typeof createTrees>;
