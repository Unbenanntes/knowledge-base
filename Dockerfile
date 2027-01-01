# Copyright (c) 2027 Unbenanntes n.e.V.
# SPDX-License-Identifier: MIT

# Targets: `service` runs the API, the collaboration server or the worker; `web` runs the web client.

FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS pnpm
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app
COPY . .

FROM pnpm AS service-build
RUN pnpm install --prod --frozen-lockfile --filter '@kb/api...' --filter '@kb/collab...' --filter '@kb/worker...'

FROM pnpm AS web-build
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @kb/web build

FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime
ENV NODE_ENV=production
WORKDIR /app
USER node

FROM runtime AS service
COPY --from=service-build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=service-build /app/node_modules ./node_modules
COPY --from=service-build /app/packages ./packages
COPY --from=service-build /app/apps/api ./apps/api
COPY --from=service-build /app/apps/collab ./apps/collab
COPY --from=service-build /app/apps/worker ./apps/worker

FROM runtime AS web
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static ./apps/web/.next/static
CMD ["node", "apps/web/server.js"]
