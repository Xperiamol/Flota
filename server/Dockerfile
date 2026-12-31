# 桌面版主进程用到的 Rust 部分
FROM rust:1-slim-bookworm AS core
WORKDIR /core
COPY native ./native
RUN cargo build --release --locked --manifest-path native/flota-core-node/Cargo.toml --target-dir /core/target

FROM node:22-bookworm-slim AS build
# 只编译网页和后台，不需要 Electron 本体
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
WORKDIR /app
COPY package.json package-lock.json ./
COPY stubs ./stubs
RUN npm ci --no-audit --no-fund
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --no-audit --no-fund
COPY . .
COPY --from=core /core/target/release/libflota_core_node.so ./electron/native/flota_core.node
# 打包界面要约 2.6 GB 内存；Node 在小机器上默认的堆上限不够，放宽后可以用 swap 顶上
RUN mkdir -p build && node scripts/generate-third-party-licenses.cjs && cd server && npm run build && NODE_OPTIONS=--max-old-space-size=3072 npm run build:full
# 界面已经打包好，运行时只留后台要用的依赖
RUN npm prune --omit=dev --no-audit --no-fund && cd node_modules && rm -rf \
    @mui @emotion @excalidraw @tiptap @xenova onnxruntime-* lucide-react chart.js katex mermaid vite rollup @rollup @esbuild esbuild \
    react react-dom prosemirror-* highlight.js lowlight typescript sharp @img @babel

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/electron ./electron
COPY --from=build /app/plugins ./plugins
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/src ./server/src
COPY --from=build /app/server/desktop/host.js ./server/desktop/
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/dist-desktop ./server/dist-desktop

ENV NODE_ENV=production FLOTA_DATA=/data HOME=/data
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

# 挂载进来的数据目录通常归 root，先交给 node 再降权运行
CMD ["sh", "-c", "chown -R node:node /data && exec setpriv --reuid=node --regid=node --init-groups node server/src/index.mjs"]
