# syntax=docker/dockerfile:1.7
# DealsHub API image. The same image runs the API (default), the background worker
# (`node dist/jobs/worker.js`), one-off database tasks (seed, index sync) and the staff
# account commands (`node dist/cli/admin-create.js`, `node dist/cli/admin-set-password.js`).

ARG NODE_VERSION=24-alpine

# ---- dependencies (incl. dev) for compiling TypeScript -------------------------
FROM node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: skips e.g. mongodb-memory-server's binary download (tests only).
RUN npm ci --ignore-scripts

# ---- build ------------------------------------------------------------------------
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- production dependencies only -------------------------------------------------
FROM node:${NODE_VERSION} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# ---- runtime ------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS runtime
ARG APP_VERSION=development
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=4000 \
    LOCAL_STORAGE_DIR=/app/uploads
WORKDIR /app
# Writable directory for uploaded logos when STORAGE_DRIVER=local (mount a volume here).
RUN mkdir -p /app/uploads && chown node:node /app/uploads
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/server.js"]
