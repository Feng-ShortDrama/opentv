# OpenTV Official Workflow Templates

This directory stores lightweight, Git-clone-friendly official workflow templates for OpenTV (`templates/workflows/<slug>/`).

## Keeping `git clone` Small

OpenTV is an open-source repository designed for fast cloning without corporate VPN or internal credentials:

- **Ordinary Git files must stay `<= 1 MiB`** (enforced on every PR by `scripts/check-repository-storage.ts`).
- **Large media and multi-canvas project packs** (`.mp4`, `.glb`, `.zip`, reference images) belong in **Git LFS** (`.lfsconfig` sets `fetchexclude = *`, so regular `git clone` only fetches ~130-byte pointers).
- After a template PR merges to `main`:
  1. `publish-template-catalog.yml` packs any full template bundle into a deterministic `.opentv.zip`, uploads it to immutable public Cloudflare R2 (`https://releases.open-design.ai/open-tv/templates/objects/<sha256>.zip`), verifies SHA-256 readback, records the lock in `templates/workflow-downloads.json`, and cleans heavy bundle payloads out of `main` via an automated cleanup PR.
  2. `deploy-templates-dev.yml` syncs the verified catalog into Prism CMS (`dev/default`) via the protected `prism-dev` environment (new templates default to `isVisible: false` until reviewed and promoted to `prod/default` in Prism Admin).
- **External contributors NEVER need `*.powerformer.net` access, Warp tokens, or R2 keys.** Local clones consume the public Prism CDN (`https://r.open-design.ai`) and public R2 bundles (`https://releases.open-design.ai`), with automatic offline fallback to the lightweight JSON templates in this folder.

## Template Layout

```text
templates/workflows/<slug>/
  template.json        # Required: metadata, i18n, and inline workflow graph (nodes + edges)
  cover.webp           # Optional: small cover image (<= 150 KB recommended)
  bundle/              # Optional (in PR only): full project.json + canvases/ + assets/ for .opentv.zip
                       # Automatically uploaded to R2 & cleaned after merge to main
```

## Selecting the Template Source Locally

When starting OpenTV locally (`npm run dev` / `npm start`), control which template catalog source is used via `OPENTV_PRISM_ENV`:

```bash
# 1. Default (public Prism Prod CDN: https://r.open-design.ai + R2 bundles)
#    Works for all external open-source users; automatically falls back to local templates offline.
OPENTV_PRISM_ENV=prod npm run dev

# 2. Internal Prism Dev preview (https://r.powerformer.net — corporate network only)
#    Preview newly synced dev/default templates before promoting to prod in Prism Admin.
OPENTV_PRISM_ENV=dev npm run dev

# 3. Pure local / offline mode (skip Prism network sync; use templates/workflows/ + built-in only)
OPENTV_PRISM_ENV=off npm run dev
```

Additional optional overrides (also listed in `.env.example`):

- `OPENTV_PRISM_RESOURCE_ID`: override the Prism Resource UUID (defaults to `59e8f943-a7b5-4279-a93e-63230b575004`).
- `OPENTV_TEMPLATE_CACHE_DIR`: override local snapshot and `.opentv.zip` bundle cache directory (defaults to `~/.opentv/cache`).

Inspect live sync status or force a refresh while the server is running:

```bash
curl http://127.0.0.1:41730/api/templates/status
curl -X POST http://127.0.0.1:41730/api/templates/refresh
```

## Local Validation

```bash
npm run templates:check
npm run storage:check
```
