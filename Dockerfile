FROM node:24-bookworm-slim
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY services/flyai-bridge/package*.json ./services/flyai-bridge/
COPY services/ticket-calendar/package*.json ./services/ticket-calendar/
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm ci --prefix services/flyai-bridge --omit=dev --no-audit --no-fund \
    && npm ci --prefix services/ticket-calendar --omit=dev --no-audit --no-fund \
    && npm cache clean --force
COPY public/ ./public/
COPY lib/ ./lib/
COPY drizzle/ ./drizzle/
COPY scripts/ ./scripts/
COPY services/flyai-bridge/bridge.mjs ./services/flyai-bridge/
COPY services/ticket-calendar/*.mjs ./services/ticket-calendar/

ENV NODE_ENV=production PORT=7860 MANXING_REQUIRE_HTTPS=1 \
    MANXING_SNAPSHOT_DIR=/mnt/workspace/manxing-account-checkpoints \
    PLAYWRIGHT_MODULE_PATH=/app/services/ticket-calendar/node_modules/playwright-core/index.mjs \
    CHROMIUM_PATH=/usr/bin/chromium
USER node
EXPOSE 7860
CMD ["node", "scripts/preview-local.mjs", "--host", "0.0.0.0"]
