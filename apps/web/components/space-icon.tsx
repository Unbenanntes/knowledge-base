// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });

/** A square of manuscript paper with the emoji of a space, or with the start of its name. */
export function SpaceIcon({ space }: { space: { name: string; icon: string | null } }) {
  const [first] = graphemes.segment(space.name);
  return (
    <span className="square" aria-hidden="true">
      {space.icon ?? first?.segment}
    </span>
  );
}
