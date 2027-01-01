// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseAllDocuments } from 'yaml';
import { isAllowed, listFiles, type Allowlist } from './common.ts';

/** Images a Dockerfile pulls: base images, `--from` sources, mounts and the syntax frontend. */
export function imagesInDockerfile(text: string): string[] {
  const images: string[] = [];
  const stages = new Set<string>(['scratch']);
  const syntax = /^#\s*syntax\s*=\s*(\S+)/i.exec(text);
  if (syntax?.[1]) images.push(syntax[1]);

  const instructions = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
    .replace(/\\[ \t]*\n/g, ' ')
    .split('\n');
  for (const line of instructions) {
    const from = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from?.[1]) {
      if (!stages.has(from[1].toLowerCase())) images.push(from[1]);
      if (from[2]) stages.add(from[2].toLowerCase());
      continue;
    }
    if (!/^\s*(?:ONBUILD\s+)?(?:COPY|ADD|RUN)\s/i.test(line)) continue;
    for (const [, source] of line.matchAll(/(?:\s--from=|\s--mount=(?:\S*,)?from=)([^\s,]+)/g)) {
      if (source && !/^\d+$/.test(source) && !stages.has(source.toLowerCase())) images.push(source);
    }
  }
  return images;
}

/** Images named anywhere in a YAML file: compose files, workflows and actions. */
export function imagesInYaml(text: string): string[] {
  const images: string[] = [];
  const visit = (value: unknown, key?: string): void => {
    if (typeof value === 'string') {
      const scheme = /^(?:[^=\s]+=)?(?:docker|docker-image|oci):\/\/(.+)$/.exec(value);
      if (scheme?.[1]) images.push(scheme[1]);
      else if (key === 'image' || key === 'container') images.push(value);
      else if (key === 'dockerfile_inline') images.push(...imagesInDockerfile(value));
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (value !== null && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      // A compose volume that mounts an image.
      if (record.type === 'image' && typeof record.source === 'string') images.push(record.source);
      for (const [name, child] of Object.entries(record)) visit(child, name);
    }
  };
  for (const document of parseAllDocuments(text, { merge: true })) {
    if (document.errors[0]) throw document.errors[0];
    visit(document.toJS());
  }
  return images;
}

function imagesIn(file: string, text: string): string[] {
  if (/(?:^|\.)(?:Dockerfile|Containerfile)(?:\.|$)/i.test(basename(file))) {
    return imagesInDockerfile(text);
  }
  return /\.ya?ml$/i.test(file) && file !== 'pnpm-lock.yaml' ? imagesInYaml(text) : [];
}

export function checkImages(root: string, { licenses, images }: Allowlist): string[] {
  const entries = Object.entries(images)
    .filter(([, { license }]) => !isAllowed(license, licenses))
    .map(([image, { license }]) => `${image}: licence ${license} is not allowed`);
  const used = listFiles(root).flatMap((file) =>
    imagesIn(file, readFileSync(join(root, file), 'utf8'))
      .filter((image) => !Object.hasOwn(images, image))
      .map((image) => `${file}: image ${image} is not on the allowlist`),
  );
  return [...entries, ...used];
}
