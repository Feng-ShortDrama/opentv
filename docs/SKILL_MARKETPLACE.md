# OpenDesign TV Skill Marketplace Architecture & Publishing Guide

OpenDesign TV's Skill Marketplace delivers native creative playbooks (`SKILL.md` + optional `references/*.md`) bound to OpenDesign TV's Headless MCP tools and curated model stack (`shared/model-presets.ts`). It follows a static R2/CDN + `catalog.json` distribution architecture with strict integrity verification and offline fallback.

## 1. Dual-Mode Catalog Resolution (`repository` / `hosted`)

| Mode | Activation | Behavior |
| --- | --- | --- |
| `repository` | Default in a source checkout containing `skills/catalog.json` (or `OPENTV_SKILLS_SOURCE=repository`) | Reads `skills/catalog.json` and skill files directly from `skills/<id>/` with SHA-256 verification and symlink/path-traversal guards. |
| `hosted` | Set `OPENTV_SKILLS_SOURCE=hosted` or `OPENTV_SKILLS_CATALOG_URL=https://...` (or when local `skills/catalog.json` is absent) | Fetches moving pointer `catalog.json`, downloads content-addressed `objects/<sha256>` files on demand, verifies exact SHA-256 digests, and caches them under `~/.opentv/skills-cache/`. |
| Offline Fallback | Automatic when hosted pointer is unreachable | Serves the last verified disk snapshot from `~/.opentv/skills-cache/catalog.json` (`mode: "cached"`, `stale: true`), or falls back to bundled repository skills on a cold offline start (`mode: "bundled-fallback"`). |

## 2. Skill Package & Execution Boundary Contract

Every skill in `skills/catalog.json` declares:
- **Track (`category`)**: 7 categories (`film-directing`, `short-drama`, `comic-anime`, `commercial`, `gaming-pv`, `music-mv`, `workflow-ops`).
- **Execution & Cost Boundary (`executionBoundary` & `triggersGenerationCost`)**:
  - `plan-only`: Text/table/prompt deliverable only (`$0`). Never mutates canvas or invokes paid generation.
  - `canvas-confirm`: Extracts entities, imports local assets, builds/wires/audits canvas nodes at `$0`, then pauses for explicit user confirmation before invoking `opentv_run_node` or `opentv_run_workflow`.
  - `full-pipeline-confirm`: Plans and wires the full production DAG + USD budget estimate, pauses for confirmation, then runs generation and FFmpeg stitching (`opentv_stitch_video`).
- **Visual Cover (`coverImage` & `coverUrl`)**: Optional 16:9 raster cover image (`assets/cover.webp` / `cover.png` / `cover.jpg`), recorded inside `files[]` with SHA-256 and `objects/<sha256>` so both local repository and hosted R2 modes serve verified covers via `GET /api/skills/:id/asset?path=...` (SVG blocked from inline serving to prevent XSS).
- **Integrity (`files[]`)**: Every file inside `skills/<id>/` is recorded with relative `path`, `bytes`, `sha256`, `mediaType`, and content-addressed `objectKey` (`objects/<sha256>`).

## 3. Contributor Workflow

1. Create `skills/<skill-id>/SKILL.md` (with YAML frontmatter `name` matching `<skill-id>` and `description`), a 16:9 cover image at `skills/<skill-id>/assets/cover.webp` (recommended `960×540` WebP), and optional `references/*.md` files.
2. Add the metadata entry in [`skills/catalog.json`](../skills/catalog.json), binding only real MCP tool names from `server/mcp/tools.ts` and curated model IDs from `shared/model-presets.ts`.
3. Synchronize hashes and validate:
   ```bash
   npm run skills:sync
   npm run skills:check
   ```
4. Run unit and integration tests:
   ```bash
   node --experimental-strip-types --test tests/skill-marketplace.test.ts
   ```

## 4. Publishing Hosted Snapshots to Cloudflare R2

The [Publish skill catalog workflow](../.github/workflows/publish-skill-catalog.yml) runs only on manual dispatch from `main`. It updates the [hosted main catalog](https://releases.open-design.ai/open-tv/skills/main/catalog.json). Clients in `auto` mode with a bundled `skills/catalog.json` still prefer that file. To verify a hosted refresh, use `OPENTV_SKILLS_SOURCE=hosted` with the production release mirror enabled.

### Preview and approve

1. Check the catalog locally. The validator checks every `mcpTools` entry against the server registry, curated models, package files, MIME types and hashes. The publisher builds the manifest in memory and lists every key and SHA-256 in `objectSha256`. The digest `objectListSha256` covers that map as compact UTF-8 JSON in publication order, without a trailing newline.

   ```bash
   npm run skills:check
   npm run skills:publish:r2 -- --dry-run
   ```

2. After merge, run the default preview on GitHub. The preview needs no R2 credentials and makes no R2 requests.

   ```bash
   gh workflow run publish-skill-catalog.yml --ref main -f dry_run=true
   ```

3. Review the catalog version, skill count and object hashes in the run summary. Record both the full `approved_sha` and the object list SHA-256 in the approval request. Obtain explicit owner approval and any required company approvals. If `main` changes, preview and approve the new commit before publishing.

### Publish and verify

Only after approval, use the exact 40-character lowercase SHA from that preview. Before checkout or credential selection, the workflow rejects a missing or malformed `approved_sha` or one that differs from the dispatch commit. The SHA check binds the run to the supplied commit. The operator remains responsible for obtaining approval.

```bash
gh workflow run publish-skill-catalog.yml --ref main -f dry_run=false \
  -f approved_sha='<full SHA from the approved preview>'
```

The publish step prefers `CLOUDFLARE_R2_SKILLS_AK` and `CLOUDFLARE_R2_SKILLS_SK`. Restrict this pair to writes under `open-tv/skills/`. A partial pair stops the job. If both are absent, the workflow warns in the job summary and falls back to the broader desktop release credentials `CLOUDFLARE_R2_RELEASES_AK` and `CLOUDFLARE_R2_RELEASES_SK`. A failed request with dedicated credentials never retries with shared credentials.

The destination uses repository variables `CLOUDFLARE_R2_RELEASES_URL` (R2 S3 endpoint), `CLOUDFLARE_R2_RELEASES_BUCKET` (must equal `open-design-releases`) and `CLOUDFLARE_R2_RELEASES_PUBLIC_ORIGIN` (must equal `https://releases.open-design.ai`).

The [publisher](../scripts/publish-skills-r2.ts) checks remote `main` before uploading and again before updating the pointer. It writes in this order and requires HTTP 200, the expected MIME type and a matching SHA-256 on each public readback.

1. `open-tv/skills/objects/<sha256>` stores each distinct file once.
2. `open-tv/skills/snapshots/<full-commit-sha>/catalog.json` stores the immutable manifest. Existing files and snapshots are reused only after verification.
3. `open-tv/skills/main/catalog.json` serves the same manifest with cache revalidation. Compare the commit and object list SHA-256 in the successful run summary with the approved preview.

### Roll back

If the final readback fails, the pointer may already have changed. Check the public catalog and its `sourceCommit` before retrying. To restore a known-good version, submit a PR restoring the complete `skills/` tree from the last good commit, including `catalog.json`. After it merges, preview, approve and publish the new `main` head as above. The restored files retain their hashes. The new `sourceCommit` changes the manifest hash. Keep existing snapshots and blobs for cached clients. The publisher rejects reruns of stale commits.

## 5. Runtime Integration Points

- **REST API** (mounted under both standalone `/api` and hosted `/api/opentv` prefixes): `GET /skills`, `POST /skills/sync`, `GET /skills/:id`, `GET /skills/:id/files?path=...`, `GET /skills/:id/asset?path=...`, `PATCH /skills/:id`, `POST /skills/:id/install`, `POST /skills/install`, `POST /skills/import`, `DELETE /skills/:id`. Local filesystem mutations (`sync`, `import`, `install`, `patch`, `delete`) require loopback origin/host and are rejected in hosted multi-tenant mode.
- **Dynamic MCP Resources**: Every enabled official, hosted, or locally imported custom skill is automatically exposed at `opentv://skills/<resourceSlug>` over both Streamable HTTP `/mcp` and Stdio `mcp/index.ts`.
- **Studio Slash Mounting**: Typing `/` in either the Home Composer or Canvas `AgentPanel` filters enabled skills, mounts one or more removable skill chips, and injects their `SKILL.md` playbooks into Native and CLI Agent runs.
