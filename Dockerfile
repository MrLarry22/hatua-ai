# HatuaAI Zero-Dependency Production Container (Node 22 LTS + built-in SQLite WAL)
# SPDX-License-Identifier: MIT
FROM node:22-alpine

WORKDIR /srv/hatua-ai

COPY package.json ./
COPY index.html ./
COPY app ./app
COPY dashboard ./dashboard
COPY server ./server
COPY tools ./tools

RUN mkdir -p /srv/hatua-ai/data && chown -R node:node /srv/hatua-ai

USER node
ENV NODE_ENV=production
ENV PORT=8787
ENV SQLITE_PATH=/srv/hatua-ai/data/hatua.sqlite
ENV REQUIRE_AUTH=true
ENV SEED_DEMO_USERS=false

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:8787/api/v1/health || exit 1

CMD ["node", "server/index.mjs"]
