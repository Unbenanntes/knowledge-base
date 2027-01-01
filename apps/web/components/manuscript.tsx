// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

const COLUMNS = 8;
const ROWS = 7;
/** The first line of a Chinese paragraph starts after two empty squares. */
const START = COLUMNS * 2 + 2;

const NARROW = /^[\u0021-\u024f]$/;

/** As on real manuscript paper: one Chinese character in a square, or two Latin letters. */
function toSquares(text: string): string[] {
  const squares: string[] = [];
  for (const { segment } of new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text)) {
    const last = squares.at(-1) ?? '';
    if (NARROW.test(segment) && NARROW.test(last)) squares.splice(-1, 1, last + segment);
    else squares.push(segment.trim());
  }
  return squares;
}

/** Writes a text on manuscript paper. Without one it is still unnamed, like a new document. */
export function Manuscript({ text }: { text: string }) {
  const squares = toSquares(text.trim() || '未命名');
  const isEmpty = !text.trim();
  return (
    <div className="manuscript" aria-hidden="true">
      {Array.from({ length: ROWS }, (_, row) => (
        <div className="manuscript-row" key={row}>
          {Array.from({ length: COLUMNS }, (_, column) => {
            const square = squares[row * COLUMNS + column - START];
            return (
              <span className="manuscript-square" key={column}>
                {square && (
                  <span className={isEmpty ? 'pencil' : 'ink'} key={square}>
                    {square}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
