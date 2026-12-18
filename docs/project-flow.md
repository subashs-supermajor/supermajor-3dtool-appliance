# Super Major 3D Tool — Complete Project Flow

> **Stack:** React 18 + TypeScript + Vite · React Router v7 · AWS S3 + DynamoDB · Google model-viewer · Three.js · WebXR AR

---

## 1. App Bootstrap (`main.tsx` → `App.tsx`)

```
Browser loads index.html
  └─ Loads model-viewer from Google CDN (script tag)
  └─ ReactDOM.createRoot()
       └─ BrowserRouter
            └─ AuthProvider   (asks the server who is signed in: GET /api/auth/me)
                 └─ StoreProvider  (loads projects/models from localStorage)
                      └─ App      (route tree)
```

- **model-viewer fallback:** If the CDN fails, the bundled `@google/model-viewer` package is lazy-imported after 20 seconds as a silent fallback.
- **Chunk reload guard:** On Vite `preloadError` (old build open after a redeploy), the app auto-reloads to the new version.

---

## 2. State & Storage Layers

| Layer | What it stores | Location |
|---|---|---|
| **AuthContext** | Logged-in user, role, permissions | Server session in an HttpOnly cookie (`sm_session`); a display copy in `localStorage` |
| **Server accounts** | Sign-in accounts and password hashes | `backend/data/accounts.json`, or `AUTH_ACCOUNTS` on hosts without a disk |
| **DatabaseService (`db`)** | All users, roles, audit logs, settings, invitations | `localStorage` (`super_major_db_*` keys) |
| **StoreProvider** | Projects, models, scene configs, variants, hotspots, team members | `localStorage` + IndexedDB Blobs |
| **ModelStorage** | GLB binary blobs for 3D models | IndexedDB (`modelStorage`) |
| **AWS S3** | Published project JSONs, GLB files, AR page | S3 Bucket (remote cloud) |
| **AWS DynamoDB** | Workspace settings | DynamoDB table |

---

## 3. Authentication Flow

```
/login  (PublicRoute — redirects away if already logged in)
  │
  ├─ Email + Password → authApi.login() → POST /api/auth/login
  │     ├─ Server checks the scrypt password hash and that the account is active
  │     ├─ Limit: 10 failed sign-ins per 15 minutes
  │     └─ If MFA enabled → redirect to /mfa-verify (checked in the browser only)
  │
  ├─ Google → POST /api/auth/google → server verifies the token with Google
  │     └─ Only works for an email that already has an account
  │
  └─ On success → server sets the session cookie
        └─ Redirect based on role:
              SUPER_ADMIN  → /super-admin/dashboard
              ADMIN        → /admin/dashboard
              USER         → /projects?mode=editor&new=true  (3D Studio)
```

### Accounts
New people create their own regular account at `/create-account`, then sign in; signing in
without an account offers that page. Email addresses are not verified, and an address that
already has published work needs an administrator. `ALLOW_SIGNUP=false` turns sign-up off.
Administrators add accounts on the Users page, or with
`npm run account -- add name@company.com --role ADMIN`.

### Password Reset
`/forgot-password` asks the user to contact their administrator, who sets a new password.
Changing a password, role or status ends that user's existing sessions.

---

## 4. Route Guard System

```
PublicRoute    — only unauthenticated users; redirects logged-in users away
ProtectedRoute — must be authenticated; redirects to /login otherwise
RoleRoute      — must match allowedRoles[]; redirects to /403 if not
PermissionRoute— must have specific permission (category + action)
```

**MFA enforcement:** Any `ProtectedRoute` or `RoleRoute` checks `mfaSetupRequired()`. If an admin hasn't set up MFA and the system requires it, they're redirected to `/profile#mfa` before entering the app.

---

## 5. Role-based Landing Pages

```
SUPER_ADMIN  ─→  /super-admin/dashboard   (SuperAdminDashboard)
                  ├─ /super-admin/users    (SuperAdminUsersPage)
                  ├─ /super-admin/admins   (SuperAdminAdminsPage)
                  ├─ /super-admin/roles    (SuperAdminRolesPage)
                  ├─ /super-admin/settings (SuperAdminSettingsPage)  ← AWS, system config
                  └─ /super-admin/audit-logs (SuperAdminAuditLogsPage)

ADMIN        ─→  /admin/dashboard          (AdminDashboard)
                  ├─ /admin/users          (AdminUsersPage — permission-gated)
                  ├─ /admin/projects       (AdminProjectsPage — permission-gated)
                  └─ /admin/audit-logs     (SuperAdminAuditLogsPage reused)

USER         ─→  /projects  (StudioWorkspacePage — the 3D editor, main product)
```

All three roles share:
- `/profile` — account security, MFA setup, active sessions
- `/settings` — workspace/org settings (permission-gated)

---

## 6. 3D Studio Workspace (`StudioWorkspacePage`)

This is the **core product page** — a fullscreen split layout:

```
StudioWorkspacePage (/projects or /studio)
  │
  ├─── AppSidebar (left rail + sidebar)
  │      ├─ Rail: workspace switcher, team member avatars, help menu
  │      └─ Sidebar: navigation links
  │            ├─ Home view       (HomeView.tsx)
  │            ├─ All Models      (AllModelsView.tsx)
  │            ├─ Projects        (ProjectDetailView.tsx)
  │            ├─ Archived        (ArchivedView.tsx)
  │            ├─ Recycle Bin     (RecycleBinView.tsx)
  │            ├─ Team            (TeamView.tsx)
  │            └─ Upload          (UploadView.tsx)
  │
  ├─── Header / EditorHeader (top bar)
  │      ├─ Project/model name
  │      ├─ Save button (autosave or manual)
  │      ├─ Preview toggle
  │      ├─ Share / Publish button
  │      └─ Variant switcher
  │
  ├─── LeftPanel (model outline, hotspot list, animation clips)
  │
  ├─── Stage (centre — the 3D model-viewer canvas)
  │      ├─ model-viewer element (WebGL renderer)
  │      ├─ Grid / ground / axis gizmo overlays
  │      ├─ Hotspot placement & editing
  │      ├─ Pan / rotate / zoom controls
  │      └─ Preview mode overlay
  │
  └─── Right Inspector Panel (context-sensitive tabs)
         ├─ Scene      (background, lighting, shadows, exposure)
         ├─ Materials  (PBR: colour, metalness, roughness, textures)
         ├─ Variants   (colour/finish swaps, per-variant camera, hotspots)
         ├─ Hotspots   (place/edit annotation pins)
         ├─ Lights     (IBL environment, shadow settings)
         ├─ View       (camera orbit, FOV, saved views)
         ├─ AR         (dimensions, placement, fit-check settings)
         ├─ Animation  (timeline editor, clip management)
         ├─ Share      (publish, embed code, domain whitelist)
         ├─ Inspect    (mesh stats, triangle count, file size)
         ├─ Screenshot (capture still image)
         ├─ Video      (export MP4 turntable)
         └─ Version History (diff snapshots, restore)
```

### Model Import Flow
```
User drops / picks a GLB/GLTF/OBJ/FBX file
  → UploadView or drag-onto-Stage
  → File size check (uploadLimit.ts)
  → Format check → UnsupportedFormatModal if not supported
  → Saved as Blob in IndexedDB (modelStorage)
  → ModelItem created in StoreProvider (state)
  → model-viewer loads blob:// URL
  → Autosave triggers (debounced 2s)
```

### Autosave Flow
```
Any config change (scene, materials, variants, hotspots, camera)
  → Store.updateModel() called
  → useAutosaveEnabled() checked
  → debounced 2s → saveJSONRecord(modelId, config) → localStorage/IndexedDB
```

---

## 7. Publishing Flow

```
User clicks Publish (ShareInspector)
  │
  ├─ publishProject() in store → publishService.publishProject()
  │
  ├─ 1. Bake scene config into GLB file (glbBaker.ts)
  │      └─ Applies material overrides, PBR settings directly into binary
  │
  ├─ 2. Compute SHA-256 of each model file
  │      └─ Only upload if not already on S3 (content-addressable)
  │
  ├─ 3. Upload GLB binary to S3 (sign-in required; own {username}/ folder only)
  │      ├─ Small files: POST /api/publish/:projectId/asset
  │      └─ Larger files: POST /api/publish/:projectId/upload-link → browser uploads
  │           straight to S3 with that short-lived link (falls back to the server)
  │
  ├─ 4. POST /api/publish/:projectId → server writes project.json
  │      └─ Contains ALL models + full SceneConfigs + variant settings
  │
  ├─ 5. Server updates projects/index.json
  │
  └─ 6. Update project.publicUrl + publishStatus in store
         └─ Share URL built: /{username}/{projectSlug} or /e/{projectId}
```

---

## 8. Published Viewer Flow (`PublishedModelPage`)

```
Public user visits /{username}/{projectSlug}/{modelSlug}
  or /e/:modelId  or /v/:modelId  (no auth required)
  │
  ├─ fetchPublishedProject(pubId)
  │    ├─ Try backend: GET /api/published/{id}
  │    ├─ Try S3 direct: GET {s3PublicBase}/{id}/project.json
  │    └─ Try local offline seed (IndexedDB cache)
  │
  ├─ Render model-viewer with resolved GLB URL
  │    ├─ Apply scene config (lighting, background, shadows, exposure)
  │    ├─ Apply PBR material overrides
  │    ├─ Apply variant settings
  │    └─ Render hotspot annotations
  │
  ├─ Floating variant pill bar (colour/finish switching)
  │
  ├─ AR Launch flow:
  │    ├─ getARCapability() — detect platform (iOS / Android / Desktop)
  │    ├─ iOS → model-viewer Quick Look AR (native .usdz support)
  │    ├─ Android → buildArPageUrl() → public/ar.html (fit check, variants)
  │    └─ Ceiling products on iOS → not offered (Quick Look has no ceilings)
  │
  └─ Track visit: publishedUrlVisitsApi.recordVisit() → this browser (if logged in)
```

---

## 9. Mobile AR Page (`public/ar.html`)

```
Served at: https://{your-site}/ar.html when the site is https (part of the build),
           else https://{s3-bucket}.s3.{region}.amazonaws.com/ar.html
           (upload it there with: npm run s3:ar-page -- --apply)

?file=   GLB model URL
?t=      Product title
?d=      Dimensions (22.6 × 49.4 × 38.2 cm)
?s=      The only place it can go: table, wall or ceiling (floor when left out)
?up=1    At the top of the wall (an AC)
?back=   Back URL (returns to PublishedModelPage, with the variant last shown in AR)
#v= #a=  Variants (label, file, colour, picture, hidden parts) and the first one shown

Flow:
  model-viewer loads the GLB
  → "Tap anywhere to see it in your room."
  → User taps → SmFitAr.start() → WebXR session starts
  → Moving phone icon until the floor, table, wall or ceiling is found
  → While aiming, ARCore depth measures the space: green box (fits) or red box + reason
  → Tap: checked once more (tall models: "Tilt your phone up"), placed only where it fits
  → Phones without depth: the shopper taps up to 4 edges of the space (width, height, depth)
  → Variant icons swap the model in place; another size is checked again
  → The product type fixes where a model goes (src/utils/productTypes.ts): worked out from its
    name, corrected in the AR panel → Product type. Other surfaces are refused.
  → Always true size: no pinch-to-resize. Nothing is placed unless the space was checked.
  → Back button → location.replace(back) → returns to product page
```

---

## 10. Admin & Super Admin Flows

### Super Admin
```
/super-admin/settings  — S3/DynamoDB status and CloudFront (AWS keys live in backend/.env)
/super-admin/users     — All users across all orgs; edit/suspend/delete
/super-admin/admins    — Manage workspace admins
/super-admin/roles     — Create/edit roles + granular permissions
/super-admin/audit-logs — Full audit trail (all events, all users)
/super-admin/workspace-settings — System-level settings (auth policy, security)
```

### Admin
```
/admin/users    — Users within their workspace only (scoped by org)
/admin/projects — Projects within workspace
/admin/audit-logs — Audit logs scoped to workspace users
```

---

## 11. Key Infrastructure

```
Backend (backend/index.js — Node.js + Express)
  /api/auth/login, google, me, logout, password   → sign-in and session
  /api/accounts                                   → manage accounts (admins)
  POST /api/publish/:projectId (+ /asset, /upload-link) → publish to S3 (signed in)
  GET  /api/published/:id                         → project.json (public)
  /api/workspace-settings                         → workspace settings
  GET  /api/diagnostics                           → S3/DynamoDB check (Super Admin)

AWS Services Used
  S3           → stores GLB binaries, project.json, ar.html, thumbnails
  DynamoDB     → stores workspace settings
  CloudFront   → optional CDN in front of S3

Frontend Dev
  npm run dev      → Vite dev server (port 3000) + proxy /api → localhost:4000
  npm run dev:all  → concurrently starts both backend + frontend
  npm run build    → tsc + vite build → dist/
```

---

## 12. Complete User Journey (End-to-End)

```
1.  Admin creates the account → user signs in → /projects
2.  Studio opens    → StudioWorkspacePage → Home view
3.  New Project     → NewProjectModal → project created in state
4.  Upload model    → drag GLB → saved to IndexedDB → shown in editor
5.  Configure       → adjust scene, materials, variants, hotspots
6.  Preview         → Preview mode (toggle in header) → see published look
7.  Publish         → ShareInspector → GLB + config uploaded to S3
8.  Share           → public URL copied → /{username}/{projectSlug}
9.  Client visits   → PublishedModelPage → 3D viewer renders
10. Mobile user     → scans QR → ar.html on HTTPS → WebXR AR in room
11. Admin monitors  → /admin/audit-logs → tracks all user activity
```

