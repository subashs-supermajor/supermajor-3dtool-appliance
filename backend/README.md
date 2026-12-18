# Publish backend

Express service that owns the AWS credentials so the browser never does. It
uploads published projects to S3 and serves them back to `PublishedModelPage`.
When a `frontend/dist/` build is present it **also serves the frontend**, so the whole app
is a single deployment with no CORS and no separate frontend host.

## Configure

```bash
cp backend/.env.example backend/.env
# edit backend/.env — real AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / S3_BUCKET / S3_PUBLIC_BASE_URL
```

`backend/.env` is loaded no matter which directory you start the process from.
Accounts and sign-in: see [Accounts](../README.md#accounts).

The IAM user needs `s3:PutObject`, `s3:GetObject`, `s3:ListBucket` on the bucket
(the SuperAdmin → Cloud S3 page prints a ready policy).

Objects under `projects/*/published/models/*` must be **public GET** (the
browser's `<model-viewer>` downloads `.glb` straight from `S3_PUBLIC_BASE_URL`).
`project.json` is served through this service, so it needs no bucket CORS.

## Run

### Local development (two servers, hot reload)

```bash
npm run dev:all          # Vite on :3000  +  this API on :4000
```
Vite proxies `/api` → `:4000`. Leave `VITE_PUBLISH_API_URL=/api`.

### Single deployment (recommended for prod)

```bash
npm run build            # produces frontend/dist/
npm start                # this service serves frontend/dist/ AND /api on :PORT (4000)
```
`/api/*` is handled here; every other path returns `index.html`. Same origin, so
`VITE_PUBLISH_API_URL` stays `/api` — no rebuild needed per environment.

Deploy to any Node host (Render, Railway, Fly, a VM, a container):

| Setting        | Value                                   |
|----------------|-----------------------------------------|
| Build command  | `npm ci && npm run build`               |
| Start command  | `npm start`                             |
| Env vars       | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET`, `S3_PUBLIC_BASE_URL`, `AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `TRUST_PROXY` (+ `PORT` if the host doesn't inject one) |

Then point your domain / static site at this service (or serve everything from
it). If you keep a separate frontend host, set that build's
`VITE_PUBLISH_API_URL=https://this-service/api` and set `ALLOWED_ORIGINS` here to the
frontend's address.

## Endpoints

See [Backend](../README.md#backend) in the main README.

## S3 layout

See [Storage layout (S3)](../README.md#storage-layout-s3) in the main README.
