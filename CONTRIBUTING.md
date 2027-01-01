# Contributing

The project is at an early stage. Pull requests are limited to collaborators; issues are open to everyone.

## Rules

- Submit only your own work. Do not copy or adapt code from other knowledge base products.
- Contributions are licensed under the [MIT License](LICENSE), like the rest of the project.
- Do not add dependencies or container images under GPL, LGPL, AGPL, BSL or SSPL, or ones that are no longer maintained.
- Report security problems privately, see [SECURITY.md](SECURITY.md).

## Workflow

1. Turn on the git hooks once after cloning: `git config core.hooksPath .githooks`
2. Set `user.email` to your GitHub noreply address.
3. Branch from the latest `main`. Changes reach `main` only through pull requests, which are squash-merged.
4. Use short, imperative commit subjects.

## Checks

Needs the Node.js version in `.node-version` and the pnpm version in `package.json`.

```bash
pnpm install
pnpm check
```

`pnpm check` runs what CI runs: formatting, licences, types, lint, tests and the build. `pnpm format` fixes the formatting.

## Dependencies

`pnpm policy` fails when

- a package in `pnpm-lock.yaml`, for any platform, has a licence that is not in `scripts/policy/allowlist.json`,
- a Dockerfile, compose file or workflow uses an image that is not in that file, tag included,
- a source file does not start with the copyright and SPDX lines.

Adding a licence or an image to the allowlist needs a reason in the pull request.
