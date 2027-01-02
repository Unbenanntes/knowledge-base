// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useEffect, useRef, useState } from 'react';
import { Problem } from '../../../../components/form.tsx';
import { useTrees } from '../../../../components/trees.tsx';
import type { Failure, TreeNode } from '../../../../lib/api.ts';
import { titleOf } from '../../../../lib/tree.ts';

const SAVE_AFTER = 600;

/** The title as a heading that can be changed. It is saved shortly after the last key. */
export function TitleField({ spaceId, node: { id, title } }: { spaceId: string; node: TreeNode }) {
  const trees = useTrees();
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<string | null>(null);
  /** What is in the field while somebody writes, or after saving it has failed. */
  const [draft, setDraft] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  // The timer also runs out after somebody has left the page.
  const save = () => {
    clearTimeout(timer.current);
    const next = unsaved.current;
    if (next === null) return;
    unsaved.current = null;
    void trees.rename(spaceId, id, next).then((result) => {
      setFailure(result.ok ? null : result);
      // Nobody has to write it again.
      if (!result.ok) setDraft((last) => last ?? next);
    });
  };

  useEffect(() => {
    // A new document: the title comes first.
    if (field.current?.value === '') field.current.focus();
  }, []);

  return (
    <>
      <h1 className="hidden">{titleOf({ title: draft ?? title })}</h1>
      <textarea
        ref={field}
        className="document-title"
        aria-label="标题"
        placeholder="无标题"
        rows={1}
        maxLength={200}
        value={draft ?? title}
        onChange={({ target }) => {
          // A title is one line, also when several are pasted.
          const text = target.value.replaceAll(/\p{Cc}+/gu, ' ');
          setDraft(text);
          unsaved.current = text.trim();
          clearTimeout(timer.current);
          timer.current = setTimeout(save, SAVE_AFTER);
        }}
        onBlur={() => {
          save();
          setDraft(null);
        }}
        onKeyDown={(event) => {
          // Enter also ends the input of Chinese. Only after that it means something here.
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
      <Problem failure={failure} />
    </>
  );
}
