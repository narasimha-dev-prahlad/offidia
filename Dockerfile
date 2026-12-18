# Offidia — Render Web Service (Docker + Bun runtime)
# Build-time optimized: OFFIDIA_FAST=1 skips check-only scans (output byte-identical,
# verified: same sha256, 80s -> 0.2s local). Stage 1 copies only src/+tools/, so
# server-only changes reuse the cached frontend layer instead of rebuilding it.
FROM node:22-alpine AS web
WORKDIR /app
COPY tools/ tools/
COPY src/ src/
COPY pwa/ pwa/
COPY viewer.js viewer.js
COPY desktop.js desktop.js
RUN OFFIDIA_FAST=1 node tools/build.mjs --reset-doc \
 && mkdir -p www \
 && cp offidia.html www/index.html

# Stage 2: Bun runtime serving API + built app on $PORT (Render injects PORT, default 10000).
FROM oven/bun:1
WORKDIR /app
COPY --from=web /app/offidia.html /app/offidia.html
COPY --from=web /app/www /app/www
COPY server/ server/
COPY pwa/ pwa/
WORKDIR /app/server
RUN bun install --production --frozen-lockfile
WORKDIR /app
ENV HOST=0.0.0.0
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:'+(process.env.PORT||10000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "--smol", "run", "server/src/index.ts"]
