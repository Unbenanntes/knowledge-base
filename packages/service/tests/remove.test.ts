// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Dangerous paths go to findRemovable() only, which cannot delete. remove() is called only with
// paths inside a directory that the test has just created.
import { existsSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findRemovable } from '../src/removable.ts';
import { remove } from '../src/remove.ts';
import { temporaryDirectory } from '../src/testing.ts';

const root = dirname(dirname(dirname(import.meta.dirname)));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('findRemovable', () => {
  it.each([
    ['an empty path', ''],
    ['a blank path', '  '],
    ['a relative path', 'dist'],
    ['a relative path upwards', '../x'],
    ['the root directory', '/'],
    ['the root directory in disguise', '/tmp/../..'],
    ['the temporary directory', tmpdir()],
    ['a path outside the temporary directory', '/var/lib/kb-does-not-exist'],
    ['a path that leaves the temporary directory', `${tmpdir()}/../etc/hosts`],
    ['the home directory', homedir()],
    ['the repository', root],
    ['a file in the repository', join(root, 'package.json')],
    ['the parent of the repository', dirname(root)],
  ])('refuses %s', async (_, path) => {
    await expect(findRemovable(path)).rejects.toThrow('refusing to delete');
  });

  it('refuses the repository even when it lies below the temporary directory', async () => {
    vi.stubEnv('TMPDIR', dirname(root));
    for (const path of [root, join(root, 'package.json')]) {
      await expect(findRemovable(path)).rejects.toThrow('it touches the repository');
    }
  });

  it('refuses a path that reaches the repository through a symbolic link', async () => {
    await using directory = await temporaryDirectory();
    await symlink(root, join(directory.path, 'link'));
    const path = join(directory.path, 'link', 'package.json');
    await expect(findRemovable(path)).rejects.toThrow('refusing to delete');
  });
});

describe('remove', () => {
  it('deletes nothing when the path is refused', async () => {
    await using directory = await temporaryDirectory();
    const allowed = join(directory.path, 'allowed');
    const file = join(directory.path, 'file');
    await mkdir(allowed);
    await writeFile(file, '');
    vi.stubEnv('TMPDIR', allowed);
    await expect(remove(file)).rejects.toThrow('it is not below');
    vi.unstubAllEnvs();
    expect(existsSync(file)).toBe(true);
  });

  it('deletes a tree, and a link without following it', async () => {
    await using directory = await temporaryDirectory();
    const kept = join(directory.path, 'kept');
    const tree = join(directory.path, 'tree');
    await mkdir(kept);
    await writeFile(join(kept, 'file'), '');
    await mkdir(join(tree, 'deep'), { recursive: true });
    await symlink(kept, join(tree, 'deep', 'link'));
    await symlink(kept, join(directory.path, 'link'));

    await remove(tree);
    await remove(join(directory.path, 'link'));

    expect(existsSync(tree)).toBe(false);
    expect(existsSync(join(directory.path, 'link'))).toBe(false);
    expect(existsSync(join(kept, 'file'))).toBe(true);
  });

  it('accepts a path that does not exist', async () => {
    await using directory = await temporaryDirectory();
    await remove(join(directory.path, 'missing'));
    await remove(join(directory.path, 'missing', 'deeper'));
  });
});

describe('temporaryDirectory', () => {
  it('is empty, outside the repository and gone afterwards, also after a failure', async () => {
    let path = '';
    const test = async () => {
      await using directory = await temporaryDirectory();
      path = directory.path;
      await writeFile(join(path, 'file'), '');
      throw new Error('the test failed');
    };
    await expect(test()).rejects.toThrow('the test failed');
    expect(relative(root, path).startsWith('..')).toBe(true);
    expect(existsSync(path)).toBe(false);
  });

  it('fails without cleaning up when it could not be created', async () => {
    vi.stubEnv('TMPDIR', '/does/not/exist');
    await expect(temporaryDirectory()).rejects.toThrow('ENOENT');
  });
});
