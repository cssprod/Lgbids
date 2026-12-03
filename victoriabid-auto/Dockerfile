# VictoriaBid Auto: one container with the web app and its built-in schedule.
# Data (SQLite database + alert inbox folder) lives in the /data volume.
FROM node:22-bookworm-slim AS build
WORKDIR /app
# Tools to compile better-sqlite3 if no prebuilt binary matches.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
# Prisma's CLI (used at start-up to create or update tables) needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=file:/data/victoriabid.db \
    ALERTS_DIR=/data/alerts-inbox \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app ./
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "scripts/docker-start.sh"]
