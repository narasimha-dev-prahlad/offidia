# Offidia — Render Web Service (Docker + Bun runtime)
# Stage 1: build frontend with Node (tools/build.mjs needs Node; Bun fails on DOM scan).
# offidia.html and www/index.html are gitignored build outputs, so Render clones lack them.
FROM node:22-alpine AS web
WORKDIR /app
COPY . .
RUN node tools/build.mjs --reset-doc \
 && mkdir -p www \
 && cp offidia.html www/index.html

# Stage 2: Bun runtime serving API + built app on $PORT (Render injects PORT, default 10000).
FROM oven/bun:1
WORKDIR /app
COPY --from=web /app /app
WORKDIR /app/server
RUN bun install --production --frozen-lockfile
WORKDIR /app
ENV HOST=0.0.0.0
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:'+(process.env.PORT||10000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "--smol", "run", "server/src/index.ts"]
