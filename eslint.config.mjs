// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier/flat';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const deletes = 'rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync';
const message = 'Delete through remove() from @kb/service, which refuses dangerous paths.';

export default defineConfig([
  globalIgnores([
    '**/.next/',
    '**/build/',
    '**/coverage/',
    '**/dist/',
    '**/next-env.d.ts',
    '.claude/',
    'docs/',
  ]),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [nextVitals],
    settings: { next: { rootDir: 'apps/web/' } },
  },
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // `const { secret, ...rest } = row` is how a field is left out.
    rules: { '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
  {
    // remove() is the only code that may delete from disk.
    ignores: ['packages/service/src/remove.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...['fs', 'node:fs', 'fs/promises', 'node:fs/promises'].map((name) => ({
              name,
              // `default` and `promises` would give access to everything else.
              importNames: [
                ...deletes.split('|'),
                'mkdtempDisposable',
                'mkdtempDisposableSync',
                'default',
                'promises',
              ],
              message,
            })),
            ...['del', 'fs-extra', 'rimraf'].map((name) => ({ name, message })),
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: `MemberExpression[property.name=/^(${deletes})$/]`, message },
        { selector: `MemberExpression[property.value=/^(${deletes})$/]`, message },
        { selector: `ObjectPattern > Property[key.name=/^(${deletes})$/]`, message },
        {
          selector:
            'CallExpression[callee.name=/^(exec|spawn)/] > Literal.arguments:first-child[value=/^(rm|rmdir|unlink)( |$)/]',
          message,
        },
      ],
    },
  },
  {
    // Everything a server prints goes through createLog(), which hides secrets.
    files: ['apps/{api,collab,worker}/src/**', 'packages/*/src/**'],
    rules: { 'no-console': 'error' },
  },
  prettier,
]);
