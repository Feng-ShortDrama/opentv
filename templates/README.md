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

## Local Validation

```bash
npm run templates:check
npm run storage:check
```
