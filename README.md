# Super Major 3D Tool

A web studio for turning a product's 3D file into an interactive product page:
brands upload a `.glb`, set up how it looks (lighting, materials, colour
variants, hotspots), publish it, and share a link or QR code. Shoppers then turn
the product in 3D on any device and place it in their room with AR.

This repository is the **3D viewer** half of the Super Major platform. A virtual
try-on is being built separately; the plan for combining the two into one site
(in the style of [Fibbl](https://fibbl.com/)) is in
[docs/INTEGRATION_PLAN.md](docs/INTEGRATION_PLAN.md).

---

## Contents

1. [What it does](#what-it-does)
2. [Tech stack](#tech-stack)
3. [Project structure](#project-structure)
4. [Frontend](#frontend)
5. [Backend](#backend)
6. [End-to-end flow](#end-to-end-flow)
7. [Storage layout (S3)](#storage-layout-s3)
8. [Running locally](#running-locally)
9. [Deploying](#deploying)
10. [Configuration](#configuration)
11. [Testing](#testing)
12. [Known limitations](#known-limitations)

---

## What it does

| For | What they get |
|---|---|
| **Brands (editors)** | A 3D studio: import a model, set the scene, materials, colour variants, hotspots and animation, check AR readiness, keep version history, export files, and publish. |
| **Shoppers (public)** | A product page with the 3D model, colour swatches, real dimensions and a **View in your room** button that opens AR on Android and iPhone. A QR code takes desktop visitors to their phone. |
| **Admins** | User, role, project and audit-log management (Super Admin and Admin dashboards). |

---

## Tech stack

| Layer | Technology |
|---|---|
| UI | React 18, TypeScript, React Router 7, Vite 5 |
| 3D | [`@google/model-viewer`](https://modelviewer.dev/) 4 (three.js under the hood) |
| AR | WebXR (Android Chrome over HTTPS), Google Scene Viewer (Android), Apple AR Quick Look (iPhone/iPad) |
| 3D processing | `@gltf-transform/*` + `meshoptimizer` (AR-sized copies), three.js exporters (GLB / glTF / USDZ / OBJ / STL) |
| Backend | Node.js + Express (`backend/`) |
| Cloud | AWS S3 (published files), DynamoDB (workspace settings) |
| Icons | `lucide-react` |

---

## Project structure

```
.
├── package.json               npm workspaces root: runs frontend + backend together
├── frontend/                  React + Vite app (everything the browser runs)
│   ├── package.json           Frontend dependencies and scripts
│   ├── index.html             Vite entry (loads model-viewer from a CDN, bundled copy as fallback)
│   ├── vite.config.ts         Dev server, /api proxy, "mobile" mode with HTTPS for phone testing
│   ├── tsconfig.json
│   ├── .env / .env.example    Frontend settings (VITE_*, bundled into the browser)
│   ├── public/                Static files (sample models, auth background, ar.html)
│   └── src/
│       ├── App.tsx            All routes
│       ├── main.tsx           Boot, model-viewer loading, stale-deploy reload
│       ├── pages/
│       │   ├── studio/        The editor / workspace (StudioWorkspacePage)
│       │   ├── common/        Published product page, AR product experience, profile, settings
│       │   ├── auth/          Sign in, MFA, password help
│       │   ├── admin/, superAdmin/, user/
│       ├── components/
│       │   ├── editor/        Editor UI: header, main menu, 3D stage, left panel, right-panel inspectors
│       │   ├── ar/            AR placement, room-fit check, measurement overlays
│       │   ├── common/, layout/, shell/, auth/, modals/, preview/, views/, icons/
│       ├── services/
│       │   ├── publishService.ts  Publishing (local-first, then the server), reading published projects
│       │   ├── modelExport.ts     Export to GLB / glTF / USDZ / OBJ / STL
│       │   ├── ar/            AR capability detection, Scene Viewer hand-off, AR copies, fit check
│       │   ├── api/, db/      Server client (sign-in, accounts); profiles, roles, audit in the browser — see limitations
│       │   ├── aws/           Bucket address settings, local records
│       │   └── animation/     Turntable and video export
│       ├── state/store.tsx    App state: projects, models, archive, environments, defaults
│       ├── utils/             Materials, variants, snapshots, scene defaults, hotspots, etc.
│       ├── styles/            global.css, published-product.css, auth.css, ar-experience.css
│       └── types/
├── backend/                   Express API (publish API, settings API, serves frontend/dist in production)
│   ├── package.json           Backend dependencies and scripts
│   ├── index.js               Routes
│   ├── auth.js, accounts.js   Sign-in, sessions, who may do what
│   ├── publishRules.js        What may be published, and where
│   ├── s3.js, dynamo.js       AWS clients
│   ├── env.js                 Loads backend/.env
│   ├── data/                  Accounts, local copy of workspace settings (not in git)
│   └── scripts/               One-off maintenance scripts (S3 CORS, owner backfill, AR page upload)
└── docs/                      Integration plan, project flow, presentation
```

---

## Frontend

### Routes

| Path | Page | Access |
|---|---|---|
| `/login`, `/forgot-password`, `/mfa-verify` | Authentication | Public |
| `/projects`, `/studio` | Workspace and editor (`?mode=editor&projectId=…&modelId=…`) | Signed in |
| `/:username/:projectSlug` | **Published product page** (the shareable link) | Public |
| `/v/:id`, `/e/:id`, `/published/:id`, `/experience/:id` | Older / embed forms of the published page (`?embed=true` for iframes) | Public |
| `/try/:productId`, `/try/p/:pubId` | AR product experience: furniture placement and appliance fit check | Public |
| `/super-admin/*`, `/admin/*` | Dashboards, users, roles, projects, audit logs, settings | Role-based |
| `/profile`, `/settings` | Account and workspace settings | Signed in |

After sign-in, Super Admins land on `/super-admin/dashboard`, Admins on
`/admin/dashboard`, and everyone else in the editor on a new project.

### The editor (`frontend/src/pages/studio`, `frontend/src/components/editor`)

- **Import** a `.glb` / `.gltf` (drag and drop or the main menu). New models
  start with the default look: the *Studio* photographed HDR environment, a soft
  contact shadow and a white studio backdrop.
- **3D stage**: orbit / pan / zoom, fading grid, an orientation gizmo
  (X / Y / Z, click to look along an axis, drag to orbit) with vertex / triangle /
  mesh counts, *Fit view*, screenshots, turntable video recording, dimensions.
- **Right panel inspectors**: Scene (library of 57 environments — 49 photographed HDRIs and 8 lighting presets — background,
  ground, shadow, exposure), Lights, Views, **Variants** (each with its own
  scene, materials, hidden parts, camera and an automatic white-background preview
  image), **Materials** (PBR colour, roughness, metalness, textures), **Hotspots**
  (labels, text, images, buttons), Animation, AR settings, Version history, Share.
- **Main menu**: Back to Workspace, Version History, Edit (undo, redo, rename,
  duplicate, archive/unarchive), **Export** (GLB, glTF, USDZ, OBJ, STL with texture
  size, quality, selection-only, UV-map and hidden-object options), Import,
  Settings (scene, toolbar, autosave, category), Help (shortcuts).
- **Autosave** (on by default) records automatic versions; edits are always kept
  in the browser. With autosave on, leaving the editor saves without asking.

### The published product page (`frontend/src/pages/common/PublishedModelPage.tsx`)

- Product layout: title, dimensions, 3D model on a white studio backdrop, colour
  swatches, **View in your room**. Desktop puts the model left and details right.
- Shows exactly what was published: environment, background, materials, hidden
  parts, hotspots, variants (each with its own settings) and the model's own
  animation. Untouched old defaults are shown with the current default look.
- The model always turns around its own centre (no pan, no tap-to-recentre).
- **AR**:
  - Android without WebXR (always the case on `http://`): opens **Google Scene
    Viewer** directly, using a lighter AR copy for heavy models. If the AR viewer
    doesn't open or closes straight away, the page offers alternatives (Google
    Play Services for AR route, update link, copy link).
  - Android Chrome over HTTPS with WebXR: AR inside the page.
  - iPhone / iPad: **AR Quick Look**.
  - Desktop: a QR code that opens the page on a phone straight in AR.
- Signed-in owners get a desktop-only arrow back to the project in the editor.

### Other

- `ProductExperiencePage` (`/try/...`): furniture placement and appliance
  "will it fit" check with measurements (WebXR hit-test).
- Large page chunks reload automatically when a new deploy replaced them
  (`utils/chunkReload.ts`).

---

## Backend

`backend/index.js` — Express. It holds the AWS credentials so the browser does
not have to, and in production it also serves the built frontend from `frontend/dist/`
(one deployment, same origin, no CORS).

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/health` | Everyone | Readiness: `{ ok, configured }` |
| GET | `/api/published/:id` | Everyone | Return a published `project.json` (by project id, model id or `username/slug`) |
| POST | `/api/auth/login`, `/google`, `/logout` | Everyone | Sign in (password or Google) and out |
| GET / POST | `/api/auth/me`, `/password` | Signed in | Who am I; change my password |
| GET / POST / PATCH / DELETE | `/api/accounts` | Admins | Manage accounts (Admins: only users they added) |
| GET / POST | `/api/workspace-settings` | Signed in | Own settings; the shared 3D Spec Rules are public to read, admins change them |
| POST | `/api/publish/:projectId/asset` | Signed in | Upload one file (multipart `file`, `key`, `hash`); skipped when unchanged |
| POST | `/api/publish/:projectId/upload-link` | Signed in | One-time link to send a large file straight to the bucket |
| POST | `/api/publish/:projectId` | Signed in | Write the project's `project.json` and update the index |
| GET | `/api/diagnostics` | Super Admin | Can the server reach S3 and DynamoDB? |

Users publish only into their own `{username}/` folder; Super Admins into any.
Requests that change something need the header `X-Requested-With: supermajor`.

### Accounts

There is no public sign-up. Create people with the command below or in the Users
page. Anyone with an account can also sign in with Google if it is a Google
address; `--google` makes an account without a password.

```bash
npm run account -- add you@company.com --role SUPER_ADMIN   # prints a password once
npm run account -- add name@gmail.com --google              # Google sign-in only
npm run account -- list
npm run account -- password name@company.com                # sets and prints a new one
npm run account -- disable name@company.com                 # also: enable, remove, role
```

Maintenance scripts (dry run by default, `--apply` to write):

```bash
npm run s3:cors -- https://your-site   # let the site upload large models to the bucket
npm run s3:backfill-owners      # record which user folder each owner uses
```

---

## End-to-end flow

```
 Brand (editor)                         Cloud                         Shopper
 ──────────────                         ─────                         ───────
 1. Sign in  ──► editor, new project
 2. Import .glb ──► stored in the browser (IndexedDB); default look applied
 3. Edit scene / materials / variants / hotspots   (autosaved in the browser)
 4. Publish ─┬─► saved locally at once (link works immediately on this device)
             └─► uploaded in the background:
                  • default.glb + one GLB per variant, materials baked in
                  • AR-sized copies for heavy models (Scene Viewer limits)
                  • preview / material / hotspot images
                  • project.json (every setting) ─────────► S3 bucket
                  • projects/index.json (slug → folder)
 5. Share link  /:username/:projectSlug   or QR code  ──────────────►  6. Opens the link
                                                                     7. Page reads project.json,
                                                                        shows the 3D model as published
                                                                     8. "View in your room" → AR
                                                                        (Scene Viewer / WebXR / Quick Look)
```

Publishing again ("Update") overwrites the same folder, so the link never changes.

---

## Storage layout (S3)

```
projects/index.json                          { "<slug | projectId | modelId>": { pubKey, … }, "__owners__": { email → username } }
{username}/{projectSlug}/
  project.json                               the complete published project (all settings, asset URLs)
  models/{modelSlug}/default.glb             base model, materials baked in
  models/{modelSlug}/default.ar.glb          AR-sized copy (only when the full file is too heavy for Scene Viewer)
  models/{modelSlug}/variants/{id}.glb       one baked file per variant (+ {id}.ar.glb when needed)
  images/{modelSlug}/{variants|materials|hotspots}/…   preview, texture and hotspot images
```

Files are uploaded with `Cache-Control: public, max-age=0, must-revalidate` and a
SHA-256 so unchanged files are skipped on re-publish.

---

## Running locally

Requirements: Node.js 18+.

```bash
npm install
cp frontend/.env.example frontend/.env  # frontend settings (no secrets)
cp backend/.env.example backend/.env    # backend settings: AWS keys and AUTH_SECRET go here only
npm run account -- add you@company.com --role SUPER_ADMIN
npm run dev:all                         # Vite on :3000 + API on :4000 (Vite proxies /api)
```

Other scripts:

| Command | What it does |
|---|---|
| `npm run dev` | Frontend + backend together |
| `npm run dev:web` | Frontend only |
| `npm run dev:mobile` | Frontend over HTTPS on your LAN, for testing AR on a phone |
| `npm run server` | Backend only |
| `npm run build` | Type-check and build to `frontend/dist/` |
| `npm start` | Serve `frontend/dist/` and the API from one Node process |
| `npm test` | All tests (server and frontend) |

---

## Deploying

**Option A — one Node service (recommended).** Build command
`npm ci && npm run build`, start command `npm start`, and set the server
environment variables below. Put it behind HTTPS (required for WebXR AR and for
camera access).

On Vercel (`vercel.json`) there is no permanent disk: set `AUTH_ACCOUNTS` to the
output of `npm run account -- export`, and update it after every account change.
Accounts can't be changed from the Users page there, and people can't change their
own password. Requests over about 4.5 MB are refused, so large models go straight to
the bucket; allow that once with `npm run s3:cors -- https://your-site --apply`.

**Option B — website and server on different addresses.** Build the frontend with
`VITE_PUBLISH_API_URL=https://your-server/api`, set `ALLOWED_ORIGINS` on the server
to the website's address, and use HTTPS for both. Upload `frontend/dist/` with
`assets/` first, then `index.html` with `Cache-Control: no-cache`, and keep old
`assets/` files for a while so open tabs don't break. Published pages keep working
without the server; signing in and publishing don't.

---

## Configuration

**Frontend (`frontend/.env`, bundled into the browser — never put secrets here):**
`VITE_PUBLISH_API_URL`, `VITE_S3_PUBLIC_BASE_URL`, `VITE_AWS_REGION`,
`VITE_AWS_S3_BUCKET`, `VITE_AWS_DYNAMODB_*`, `VITE_AWS_CLOUDFRONT_DOMAIN`,
`VITE_AWS_MAX_UPLOAD_MB`, `VITE_GOOGLE_CLIENT_ID`. See [frontend/.env.example](frontend/.env.example).

**Backend (`backend/.env`):** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
`AWS_REGION`, `S3_BUCKET`, `S3_PUBLIC_BASE_URL`, `DYNAMODB_SETTINGS_TABLE`,
`PORT`, and for sign-in `AUTH_SECRET` (required), `GOOGLE_CLIENT_ID`, `DATA_DIR`,
`AUTH_ACCOUNTS`, `TRUST_PROXY`, `ALLOWED_ORIGINS`. See [backend/.env.example](backend/.env.example).

The S3 bucket needs public read on published files and a CORS rule allowing the
site's origin (`npm run s3:cors`).

---

## Testing

- `npm test` — server tests (against a stand-in for S3) and frontend unit tests.
- GitHub Actions runs the tests, the build and a dependency check on every pull request.
- `npm run build` — TypeScript type-check plus production build.
- Feature checks during development were done with Playwright scripts against a
  local build (desktop and emulated Android / iPhone).

---

## Known limitations

These matter for the integration and for production:

1. **Projects live in the browser.** Draft projects, custom role permissions, the
   audit log and two-factor codes are stored in `localStorage` / IndexedDB. They
   aren't shared between devices, and the person using the browser can change them.
   Accounts, roles and published projects are on the server. In particular,
   two-factor codes are **not** checked by the server yet.
2. **Sign-in attempts are counted per server process**, so on serverless hosts the
   limit is looser than it looks.
3. **HTTP hosting.** The S3 website endpoint is HTTP only, so in-page WebXR AR is
   unavailable there (Android falls back to Scene Viewer). Serve over HTTPS.
4. **Google Scene Viewer limits.** Files over ~10 MB or ~100k triangles get a
   lighter AR copy automatically; very large models may still fail on low-end
   phones.
