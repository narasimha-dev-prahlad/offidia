# PRD — R2 asset storage for large uploads

Status: implemented 2026-12-17. Server-only change; frontend untouched.

## Intent

Uploaded images, video and files (64 MB cap, `ASSET_MAX_BYTES`) currently land in MongoDB GridFS (`assets` bucket). Large blobs bloat Mongo/Atlas and slow backups. Move new blobs to Cloudflare R2 (S3-compatible, bucket `offidia`) while keeping every existing API and every existing file working.

## Acceptance

- `POST /api/assets/check`, `PUT /api/assets/:hash`, `GET /api/assets/:hash`, page-PUT asset validation and `uploadDataUrl` (doc import) keep identical request/response shapes and hash semantics (sha256 hex = key).
- New writes go to R2 first; on any R2 failure they fall back to GridFS (never lose an upload because R2 is down).
- Reads check R2 first, then GridFS, so pre-existing GridFS assets keep serving indefinitely. No migration required.
- `GET` forwards `Range` to R2 (video seeking / 206); GridFS path unchanged.
- Auth unchanged: routes stay behind the existing server auth hook; R2 bucket stays private, credentials server-side only.
- Credentials live in `server/src/r2.ts` as defaults, overridable by `R2_ENDPOINT` / `R2_BUCKET` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` env (explicit empty string disables R2, matching the server's env-default pattern). Move to env-only before any wider sharing; rotate if needed.
- No new dependency: SigV4 signing with `node:crypto`.

## Rejected

- Presigned direct uploads: needs bucket CORS + a confirm endpoint, breaks the current auth/hash-verify flow. Server streaming proxy keeps hash verification and auth intact.
- One-shot migration of old GridFS blobs: dual-read makes it unnecessary; lazy copy can be added later if Atlas size matters.
- Storing the Cloudflare API token (`cfat_…`): S3 access key/secret are sufficient for object PUT/GET/HEAD; the API token is not stored.
- Raising the 64 MB cap: client holds each file as a data URL in memory regardless; raising the cap is a separate decision.

## Files

- `server/src/r2.ts` (new): SigV4 client — `r2Has`, `r2Put`, `r2Get`, `r2Delete`, `r2Enabled`.
- `server/src/index.ts`: `assetHas`/`assetPut` wrappers, PUT/GET/check paths, boot log line.
- `server/.env.example`: R2 variables documented (placeholders only).

## Verification

- Live probe against the bucket: PUT → HEAD → GET (full + Range) → DELETE, byte-identical.
- `bun build server/src/index.ts` compiles.
