// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// A real editor that measures its own frames and the delay from a key press to the next frame.
import { HocuspocusProvider } from '@hocuspocus/provider';
import { Editor } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import StarterKit from '@tiptap/starter-kit';
import * as Y from 'yjs';

const url = new URLSearchParams(location.search).get('server') ?? '';
const document_ = new Y.Doc();
const provider = new HocuspocusProvider({ url, name: 'load', document: document_, token: 'x' });
provider.on('synced', () => {
  const editor = new Editor({
    element: document.querySelector('#editor'),
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      Collaboration.configure({ document: document_ }),
      CollaborationCaret.configure({ provider, user: { name: 'Me', color: '#a00000' } }),
    ],
  });
  let disconnects = 0;
  let updates = 0;
  provider.on('disconnect', () => disconnects++);
  document_.on('update', () => updates++);
  let keys: number[] = [];
  addEventListener(
    'keydown',
    ({ timeStamp }) =>
      requestAnimationFrame(() => setTimeout(() => keys.push(performance.now() - timeStamp))),
    true,
  );
  const quantile = (values: number[], q: number) => {
    const sorted = [...values].sort((a, b) => a - b);
    return (
      Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? NaN) * 10) /
      10
    );
  };
  Object.assign(window, {
    focusEditor: () => editor.commands.focus(30),
    measure: (ms: number) =>
      new Promise((resolve) => {
        const frames: number[] = [];
        keys = [];
        const before = updates;
        let start = 0;
        let last = 0;
        const frame = (at: number) => {
          if (!start) start = at;
          else frames.push(at - last);
          last = at;
          if (at - start < ms) requestAnimationFrame(frame);
          else
            resolve({
              fps: Math.round((frames.length / (at - start)) * 10000) / 10,
              frameP95: quantile(frames, 0.95),
              frameP99: quantile(frames, 0.99),
              frameMax: quantile(frames, 1),
              keys: keys.length,
              keyP50: quantile(keys, 0.5),
              keyP95: quantile(keys, 0.95),
              updatesPerSecond: Math.round(((updates - before) / (at - start)) * 1000),
              carets: document.querySelectorAll('.collaboration-carets__caret').length,
              disconnects,
            });
        };
        requestAnimationFrame(frame);
      }),
    ready: true,
  });
});
