// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Traditional to simplified, one character at a time, so that every position stays the same.
import OpenCC from 'opencc-js';

// The package's own types do not resolve under `nodenext` (1.4.2), so its one function is typed here.
export const { Converter } = OpenCC as unknown as {
  Converter: (options: { from: string; to: string }) => (text: string) => string;
};

const map = new Map<string, string>();
const converters = (['t', 'tw', 'hk'] as const).map((from) => Converter({ from, to: 'cn' }));
for (let code = 0x3400; code <= 0x323af; code++) {
  if (code > 0x9fff && code < 0xf900) continue; // other scripts and surrogates
  if (code > 0xfaff && code < 0x20000) continue;
  const character = String.fromCodePoint(code);
  const simple = converters.map((convert) => convert(character)).find((c) => c !== character);
  if (simple?.length === character.length) map.set(character, simple);
}

export const size = map.size;

export function simplify(text: string): string {
  let result = '';
  for (const character of text) result += map.get(character) ?? character;
  return result;
}

export interface Match {
  start: number;
  length: number;
}

/**
 * The passage around the first match, as plain text with [brackets] around the matches.
 * Positions are in bytes of UTF-8; neighbouring matches are joined.
 */
export function snippet(text: string, matches: Match[], around = 15): string {
  const bytes = Buffer.from(text);
  const ranges: [number, number][] = [];
  for (const { start, length } of [...matches].sort((a, b) => a.start - b.start)) {
    const last = ranges.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], start + length);
    else ranges.push([start, start + length]);
  }
  const at = (offset: number) => bytes.toString('utf8', 0, offset).length;
  const first = ranges[0];
  if (!first) return text.slice(0, around * 2);
  const from = Math.max(0, at(first[0]) - around);
  const to = at(first[1]) + around;
  let result = '';
  let position = from;
  for (const [start, end] of ranges) {
    const a = at(start);
    if (a >= to) break;
    const b = Math.min(at(end), to);
    result += `${text.slice(position, a)}[${text.slice(a, b)}]`;
    position = b;
  }
  return result + text.slice(position, to);
}
