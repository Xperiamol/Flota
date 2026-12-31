FROM node:22-alpine AS build

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund

WORKDIR /app
COPY server/web ./server/web
COPY src/markdown ./src/markdown
COPY src/utils/flotaTableFormat.ts src/utils/linkedTasks.ts src/utils/noteVault.ts src/utils/tr.ts ./src/utils/
COPY src/locales/en-US.ui.ts ./src/locales/
COPY electron/utils/notePrivacy.mjs ./electron/utils/
COPY electron/services/sync/utils/hash.ts ./electron/services/sync/utils/
RUN cd server && npm run build

FROM node:22-alpine AS runtime

RUN apk add --no-cache su-exec
WORKDIR /app
COPY server/package.json ./server/
COPY server/src ./server/src
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/electron/services/sync/utils/hash.js ./electron/services/sync/utils/
COPY electron/utils/notePrivacy.mjs ./electron/utils/

ENV NODE_ENV=production FLOTA_DATA=/data
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# 挂载进来的数据目录通常归 root，先交给 node 再降权运行
CMD ["sh", "-c", "chown -R node:node /data && exec su-exec node node server/src/index.mjs"]
