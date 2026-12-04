# syntax=docker/dockerfile:1
# One image runs both Render services:
#   web:        node apps/api/dist/server.js   (API + built web app, same origin)
#   worker:     node apps/api/dist/worker.js
#   pre-deploy: node apps/api/dist/db/migrate.js
# Build from the repository root: docker build -f infra/docker/Dockerfile .

ARG NODE_IMAGE=node:24.21.0-trixie-slim

FROM ${NODE_IMAGE} AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM manifests AS build
# No dependency needs install scripts; skipping them reduces supply-chain risk.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build

FROM manifests AS prod-deps
RUN npm ci --ignore-scripts --no-audit --no-fund --omit=dev \
      --workspace @elearning/api --workspace @elearning/contracts

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    WEB_DIST_DIR=/app/apps/web/dist
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/package.json ./
COPY --from=build /app/packages/contracts/package.json packages/contracts/
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
EXPOSE 10000
CMD ["node", "apps/api/dist/server.js"]
