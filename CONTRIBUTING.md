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

The tests need Docker: they start a throwaway PostgreSQL.

`pnpm check` runs what the `Checks` job in CI runs: formatting, licences, types, lint, tests and the build. `pnpm format` fixes the formatting.

The browser tests start a second copy of the services with an empty database on ports 3100 to 3102, and delete it afterwards. Set `E2E_PORT` to another first port if one of these is taken:

```bash
pnpm exec playwright install --only-shell chromium   # once
pnpm e2e
```

## Run everything

Needs Docker with Compose.

```bash
pnpm stack                     # build, start and wait until every service is healthy
docker compose down            # stop; the data stays
```

The first start writes random passwords to `.env`; later starts add settings that are new. The web client is at http://localhost:3000, the API at port 3001 and the collaboration server at port 3002; set `WEB_PORT`, `API_PORT` or `COLLAB_PORT` to change them.

Settings of the API, in the environment or in `.env`. The collaboration server uses `PUBLIC_URL` too:

| Name                    | Meaning                                                                                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`            | Where people open the site. `https://`, except on `localhost`                                                                                                     |
| `ALLOW_PUBLIC_SIGNUP`   | `true` lets anybody create an account. Otherwise people need an invitation, except the first one, who owns the workspace                                          |
| `SMTP_URL`, `MAIL_FROM` | The mail server, such as `smtps://user:password@mail.example.org`, and the plain address that mails come from. Without them, administrators pass links on by hand |

If the owner forgets the password and there is no mail, this prints a link that sets a new one:

```bash
docker compose exec api node apps/api/src/reset-link.ts owner@example.org
```

## Code rules the checks enforce

- Server code logs through `createLog()` from `@kb/service`, never `console`. Log names of things, not their content.
- Files are deleted only through `remove()` from `@kb/service`.
- Tests write only to `temporaryDirectory()` from `@kb/service/testing`.

## Dependencies

`pnpm policy` fails when

- a package in `pnpm-lock.yaml`, for any platform, has a licence that is not in `scripts/policy/allowlist.json`,
- a Dockerfile, compose file or workflow uses an image that is not in that file, tag included,
- a source file does not start with the copyright and SPDX lines.

Adding a licence or an image to the allowlist needs a reason in the pull request.
