<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenTV"></p>

<p align="center"><strong>🎬 Open-Source LibTV &amp; Higgsfield Alternative — Direct AI Films &amp; Short Dramas at 1/10 Cost ⚡</strong></p>

<p align="center">
  <img src="docs/assets/readme/opentv-hero.webp" width="100%" alt="OpenTV — Open-Source Alternative to Higgsfield & LibTV. Direct 9:16 short dramas, motion comics, and AI films on an infinite canvas with 22 local AI agents and 1/10-cost multimodal models.">
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.svg" alt="Apache 2.0 license"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.svg" alt="Built by OpenDesign"></a>
</p>

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_en"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go model subscriptions" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="Join the OpenTV Discord" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="OpenDesign on X (@OpenDesignHQ)" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="OpenDesign Developers on X (@OpenDesignDevs)" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign on YouTube" /></a>
</p>

<p align="center"><a href="#quick-start">⚡ Quick Start</a> · <a href="#agent-wall">🤖 Agents</a> · <a href="#showcase">🎬 Showcase</a> · <a href="#features">✨ Why OpenTV</a> · <a href="#publish-monetize">🚀 Roadmap</a> · <a href="#technical-guide">🛠️ Setup &amp; MCP</a> · <a href="#community">🤝 Community</a></p>

<div align="center">

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

</div>

# 🎥 Introducing OpenTV

**OpenTV** is the **open-source, local-first alternative to Higgsfield & LibTV** — turning **GPT 6.3 Astra**, **Codex**, **Claude Code**, **DeepSeek**, or any of your 22 local coding agents into a full-stack AI Film, short drama (短剧), and motion comic (漫剧) studio. Go from a raw novel or one-line brief to **1M-view viral shorts** and **$100K serialized dramas** at **1/10 the production cost**.

- 🚀 **Direct Full Dramas, 3D Camera Blocking & AI Films with Your Agent (BYOA).** Drive script breakdown, character casting, 8-node infinite-canvas DAGs (with semantic multi-ports, drag-wire spawn, and pure-Rust **Sculta 3D** white-box blocking + **A→B 3D camera-move recording → HappyWan V2V restyle**), local asset imports, lip-sync, and FFmpeg mastering straight from **Codex**, **Claude Code**, **DeepSeek (DSH)**, **Antigravity**, **WorkBuddy**, or **GPT 6.3 Astra** using **headless MCP tools** (zero OAuth QR, zero local concurrency caps, 1200s long-render timeout).
- 🎬 **One-Click Remix Templates, 3D Set Presets & Film Studies.** Start from **3 complete sample projects** (`examples/`, including downloadable `.opentv.zip`), **8 built-in genre remix templates** (expanding via **Prism CMS + R2** to **200+ templates & 300+ craft skills**), and **5 pure-Rust Sculta 3D set presets** — swap cast, worlds, voices, and visual styles in minutes.
- 💰 **`$0` Local H3 or 1/10-Cost Cloud → Ship 1M-View Hits & $100K Dramas.** Deploy **Local MiniMax H3** in one command ([`scripts/local-h3/`](scripts/local-h3/README.md)) with live download progress & ETA for **`$0/s` unlimited GPU video**, or mix cloud **MiniMax H3** (`$0.015/s`), **HappyWan** (`$0.045/s` + V2V restyle), **MAGI-2** (`$0.080/s`), and **Nano Banana 3** (`$0.017/img`) to cut 60-second episodes from `$15–$50+` down to **`~$1.50–$3.50`**.
- 💻 **Local-First Desktop App, Native DSH 5-Card Plugin & One-Plan Agent Sync.** Projects live as plain local folders with portable `.opentv.zip` bundles (including agent conversation history), parallel local DAG execution with pre-run input validation, a native **Electron desktop app** (with auto-sync MCP, host status matrix & `opentv://` deeplinks), and a native **DeepSeek Harness (`DSH`)** split-pane plugin featuring **5 cinema-grade inline chat cards & human-in-the-loop tools** ([`integrations/dsh/`](integrations/dsh/README.md)). Run **100% login-free with BYOK** (`631+` models), or sign in with **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_en)** with live sidebar balance & built-in `cc-switch`-style **Agent Model Switcher**.

<a id="quick-start"></a> <a id="快速开始"></a>

## ⚡ Quick Start

Requires **Node.js `>= 22.18.0`** and **FFmpeg / FFprobe** (`brew install ffmpeg` on macOS).

### 💻 1. Launch OpenTV Desktop App (macOS, Windows & Linux)

OpenTV ships with a native **Electron desktop app** (`desktop/`) featuring a bundled local sidecar engine, native folder picker, and automatic local CLI agent discovery (prebuilt installers will be published under **[GitHub Releases](https://github.com/nexu-io/opentv/releases)**):

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 🤖 2. Connect Any of 22 Local Coding Agents (BYOA)

Follow [`install.md`](install.md) or run the one-command host installer to create a fixed managed launcher (`~/.opentv/run-mcp.mjs`), install built-in Skills, and run a real MCP handshake check:

```sh
npm run setup -- --host codex   # or: claude | agy | cursor | opencode | <agent>
npm run mcp:check
```

While OpenTV Studio is running (`http://127.0.0.1:41730`), connect **Codex CLI**, **Claude Code**, **Antigravity**, **DeepSeek**, **Cursor**, **Gemini CLI**, or any MCP client to `http://127.0.0.1:41730/mcp` (or run `npm run mcp` over Stdio), then paste:

```text
Use OpenTV MCP tools and opentv://skills/short-drama to create a 9:16 cyber-suspense short drama episode with character consistency locked, MiniMax H3 + HappyWan video shots, Gemini TTS dialogue, and an FFmpeg final.mp4 with embedded SRT subtitles.
```

### 🎭 3. Built-In Production Skills (4 Playbooks + 5 MCP Resources)

Every connected agent automatically accesses four production playbooks in [`skills/`](skills/) (also exposed as MCP Resources `opentv://skills/director`, `opentv://skills/short-drama`, `opentv://skills/comic-drama`, and `opentv://skills/sculta-3d`, alongside live canvas state `opentv://project/current/canvas`):

- **`opentv-director`** — Infinite-canvas DAG orchestration, entity locking, and multi-take workflows.
- **`opentv-short-drama`** — End-to-end `9:16` vertical short-drama pacing, voice casting, and 1/10-cost model routing.
- **`opentv-comic-drama`** — Novel-to-panel adaptation, stylized character sheets, and motion-comic mastering.
- **`opentv-3d-sculta`** — Zero-GPU pure-Rust **Sculta** 3D white-box set blocking (`front`/`left`/`right`/`iso`/`top`/`quad`) wired into stylized keyframes & `HappyWan` / `MAGI-2` / `H3 Ref2VA`.

### 🔋 4. Run OpenTV Studio, Local MiniMax H3 (`$0/s`) or Native DSH Plugin

```sh
# Local OpenTV Studio (Browser)
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install
cp .env.example .env.local   # Add ATLASCLOUD_API_KEY (or sign in via OpenDesign Go in Settings)
npm run build && npm start   # Open http://127.0.0.1:41730 (or `npm run dev` for HMR)

# Optional: One-click Local MiniMax H3 ($0/s unlimited local GPU — FreeVideo / h3.c / ComfyUI)
node scripts/local-h3/doctor-h3.mjs
bash scripts/local-h3/setup-h3.sh   # Windows: scripts/local-h3/setup-h3.ps1

# Optional: Native DeepSeek Harness (DSH) Split-Pane IDE Plugin
node --experimental-strip-types integrations/dsh/start.ts
```

> **Experimental Agent Model Switching (`OPENTV_AGENT_MODELS=1`):** Switching local agents (`Codex`, `Claude Code`, `Antigravity`, `Hermes`, `OpenCode`) to OpenDesign Go is disabled by default; start the server with `OPENTV_AGENT_MODELS=1` to enable it. Existing switches stay active and can always be restored in **Settings → Local Agents**.

<a id="agent-wall"></a>

**Works with 22 local agents (BYOA)** · [Choose your agent](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 Real Productions, Built-In Templates, 3D Sets & Studio Resources

OpenTV ships out of the box with **3 complete sample projects** (`examples/`, including downloadable `.opentv.zip`), **8 built-in one-click remix templates** (powered by our lightweight **Prism CMS + R2** catalog pipeline expanding to **200+ templates & 300+ skills**), **5 pure-Rust Sculta 3D set presets**, **2 cinema craft studies**, and **4 built-in director skills** — all local, editable, and ready to run.

### 🎞️ 1. Real End-to-End Productions (Animated Previews, Playable MP4s & Verified Ledgers)

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="Neon Rain — Real 9:16 Short Drama animated preview produced for $0.3383"></picture><br>
<strong>《霓虹雨夜 · Neon Rain》</strong> · <code>9:16 Short Drama · $0.338 Total · −76% Cost</code><br>
Real dual-shot animated master: <code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg SRT.<br>
<a href="examples/short-drama-neon-rain/final.mp4">Watch final.mp4</a> · <a href="examples/short-drama-neon-rain/canvases/canvas-1.canvas.json">Canvas DAG</a> · <a href="examples/short-drama-neon-rain/cost-report.json">Ledger →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="Cyber Chang'an — Real 16:9 Guofeng Cyber Motion Comic animated preview authored by Codex CLI"></picture><br>
<strong>《赛博长安 · Cyber Chang’an》</strong> · <code>16:9 Motion Comic · $0.614 Total · Codex CLI</code><br>
Authored end-to-end by <strong>Codex CLI</strong>: <code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → <code>Gemini TTS</code> → FFmpeg.<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">Watch final.mp4</a> · <a href="examples/comic-drama-cyber-changan/canvases/canvas-1.canvas.json">Canvas DAG</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">Ledger →</a>
</td>
</tr>
</table>

### 🧊 2. Pure-Rust Sculta 3D Blocking → V2V Cinema & Featured Template Wall

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/readme/showcase/sculta-3d-to-cinema.webp" width="100%" alt="Pure-Rust Sculta 3D white-box blocking transformed into a 1:1 camera-matched rainy neon cinema frame"><br>
<strong>Pure-Rust Sculta 3D → Camera-Matched &amp; V2V Restyle</strong> · <code>38ms Zero-GPU · stage3d</code><br>
Block exact lenses and sets in pure-Rust <code>.glb</code>, record smooth <strong>A→B 3D camera moves</strong> to MP4, and auto-wire <strong>HappyWan V2V</strong> restyle or <code>Nano Banana 3</code> → <code>MiniMax H3</code>.<br>
<a href="skills/opentv-3d-sculta/SKILL.md">Sculta 3D Skill</a> · <a href="examples/sets/README.md">5 Built-In 3D Sets →</a>
</td>
<td width="50%" valign="top">
<img src="docs/assets/sidebar-featured.png" width="100%" alt="OpenTV Featured Template Wall showing built-in short drama, motion comic, lip-sync, and A/B benchmark workflows"><br>
<strong>Featured Template Wall</strong> · <code>8 Built-In · 200+ via Prism CMS + R2</code><br>
Filter across Vertical Short Dramas, Guofeng Motion Comics, Lip-Sync Ads, and A/B Model Shootouts — preview or clone any full multi-node graph locally in one click.<br>
<a href="templates/README.md">Template &amp; R2 pipeline →</a>
</td>
</tr>
</table>

### 🎥 3. Indie Film Archive, 5 Built-In 3D Sets & Cinema Craft Studies

<table width="100%">
<tr>
<td width="33.3%" valign="top">
<img src="examples/last-ferry/tape.webp" width="100%" alt="Last Ferry — Sculta 3D cassette prop rendered into a photorealistic 35mm wet ferry deck insert"><br>
<strong>Last Ferry · 《末班渡轮》</strong><br>
<code>.opentv.zip · Storyboard + Sculta 3D Prop</code><br>
3-panel <a href="docs/assets/readme/stills/ferry-boards.webp">hand-drawn storyboard</a> + original <a href="examples/last-ferry/cassette.sculta">cassette.sculta</a> 3D prop → live-action coastal mystery cut.<br>
<a href="examples/last-ferry/README.md">Walkthrough</a> · <a href="examples/last-ferry/last-ferry.opentv.zip">Download ZIP →</a>
</td>
<td width="33.3%" valign="top">
<img src="docs/assets/readme/stills/night-shift.webp" width="100%" alt="Night Shift — 16mm Hong Kong noodle shop documentary sound and cut study"><br>
<strong>Night Shift · 《夜班》</strong><br>
<code>16mm Documentary · Sound &amp; Cut Study</code><br>
Pre-dawn Hong Kong kitchen lighting and multi-track sound-bridge cutting exercise with full reference prompts.<br>
<a href="examples/sets/README.md#sound">Sound Exercise</a> · <a href="docs/assets/readme/stills/README.md">Prompts →</a>
</td>
<td width="33.3%" valign="top">
<img src="docs/assets/readme/stills/signal.webp" width="100%" alt="Signal — Handmade miniature 3D animation and lighting study"><br>
<strong>Signal · 《信号》</strong><br>
<code>Miniature 3D · Storyboard &amp; Lighting Study</code><br>
Remote cliffside radio station miniature study pairing storyboard reveals, 3D set framing, and HDRI lighting checks.<br>
<a href="examples/sets/README.md#trailer">3D Set Guide</a> · <a href="docs/assets/readme/stills/README.md">Prompts →</a>
</td>
</tr>
</table>

> **5 Built-In Sculta 3D Set Presets (`.glb` + camera exercises in [`examples/sets/`](examples/sets/README.md)):** [`interior-stage-room`](examples/sets/interior-stage-room.png) · [`cyber-street-lamp`](examples/sets/cyber-street-lamp.png) · [`tang-pavilion-base`](examples/sets/tang-pavilion-base.png) · [`scifi-airlock-door`](examples/sets/scifi-airlock-door.png) · [`hero-prop-pedestal`](examples/sets/hero-prop-pedestal.png)

### 🧩 4. Built-In One-Click Remix Workflows (6 More Genres Ready to Run)

<table width="100%">
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/xianxia-sword.jpg" width="100%" alt="Cloudbreaker — 9:16 Xianxia Motion Comic Template"><br>
<strong>Cloudbreaker · 《青锋破云》</strong><br>
<code>9:16 Xianxia Comic · 7 Nodes · ~$0.26</code><br>
Cliff swordsman + spirit blade array (<code>NB3</code> + <code>GPT Image 2.5</code> → <code>H3</code> + <code>MAGI-2</code> + TTS).<br>
<a href="web/src/data/featuredCases.ts">Inspect DAG →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/twist-revenge.jpg" width="100%" alt="Black Card Reveal — 9:16 Urban Twist Short Drama Template"><br>
<strong>Black Card Reveal · 《黑卡归来》</strong><br>
<code>9:16 Twist Drama · 7 Nodes · ~$0.24</code><br>
3-second viral ballroom hook + identity reveal close-up (<code>NB3</code> → <code>H3</code> + <code>HappyWan</code> + TTS).<br>
<a href="web/src/data/featuredCases.ts">Inspect DAG →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/mecha-wasteland.jpg" width="100%" alt="Iron Dome — 16:9 Mecha Wasteland Motion Comic Template"><br>
<strong>Iron Dome · 《铁穹纪元》</strong><br>
<code>16:9 Mecha Sci-Fi · 5 Nodes · ~$0.20</code><br>
Widescreen sandstorm mecha keyframe + tracking motion + <code>ElevenLabs SFX</code> mix.<br>
<a href="web/src/data/featuredCases.ts">Inspect DAG →</a>
</td>
</tr>
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/midnight-call.jpg" width="100%" alt="Midnight Call — 9:16 Psychological Thriller Short Drama Template"><br>
<strong>Midnight Call · 《午夜来电》</strong><br>
<code>9:16 Thriller · 5 Nodes · ~$0.14</code><br>
Flickering late-night subway suspense push-in + eerie whisper voiceover + 1080p cut.<br>
<a href="web/src/data/featuredCases.ts">Inspect DAG →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/digital-lipsync.jpg" width="100%" alt="Digital Human Lip-Sync Presenter & UGC Ad Template"><br>
<strong>Digital Human Lip-Sync</strong><br>
<code>9:16 UGC &amp; Presenter · 5 Nodes · ~$0.18</code><br>
Single portrait + hook script → base motion + <code>Gemini TTS</code> + <code>VEED Lip-Sync</code>.<br>
<a href="templates/workflows/tpl-digital-human-lipsync/template.json">Template JSON →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/ab-compare.jpg" width="100%" alt="MiniMax H3 vs HappyWan Side-by-Side A/B Model Shootout Template"><br>
<strong>H3 vs. HappyWan A/B Arena</strong><br>
<code>1/10-Cost Shootout · 4 Nodes · ~$0.31</code><br>
Branch one keyframe across <code>MiniMax H3</code> &amp; <code>HappyWan</code> to compare motion per dollar live.<br>
<a href="templates/workflows/tpl-ab-compare-h3-happywan/template.json">Template JSON →</a>
</td>
</tr>
</table>

### 📦 5. Built-In Resource Inventory (What Ships in This Repo)

| Resource Pack | Count | Location | What You Get Out of the Box |
| --- | --- | --- | --- |
| **End-to-End Sample Projects** | **3 full projects** | [`examples/`](examples/) | *Neon Rain* (`final.mp4` + ledger), *Cyber Chang'an* (`final.mp4` + ledger), and *Last Ferry* (`.opentv.zip` + storyboard + Sculta 3D prop) |
| **Built-In 3D Sets &amp; Craft Studies** | **5 `.glb` sets + 2 studies** | [`examples/sets/`](examples/sets/README.md) · [`stills/`](docs/assets/readme/stills/README.md) | 5 ready-to-frame Sculta 3D presets (`.glb` + renders), *Night Shift* &amp; *Signal* lighting/sound guides + full prompt book |
| **One-Click Remix Templates** | **8 local → 200+ via R2** | [`featuredCases.ts`](web/src/data/featuredCases.ts) · [`templates/`](templates/README.md) | 4 server/R2 workflows + 4 extra genre templates locally; Prism CMS + R2 catalog scaling to **200+ templates** with zero Git bloat |
| **Director &amp; 3D Skills** | **4 built-in → 300+ ecosystem** | [`skills/`](skills/) | `opentv-director`, `opentv-short-drama`, `opentv-comic-drama`, `opentv-3d-sculta` (exposed as MCP resources) |
| **Headless MCP Surface** | **Tools and resources** | [`server/mcp/tools.ts`](server/mcp/tools.ts) | Full project, entity, Sculta 3D, canvas DAG, live preview handoff (`opentv_open_preview`), FFmpeg export &amp; local H3 progress |
| **Agent &amp; IDE Integrations** | **22 agents + DSH plugin** | [`scripts/setup-mcp.ts`](scripts/setup-mcp.ts) · [`integrations/dsh/`](integrations/dsh/) | Desktop auto-sync MCP, host status matrix, `opentv://` deeplinks, and native DSH split-pane with 5 cinema cards &amp; HITL |
| **Video &amp; Multimodal Models** | **Local H3 (`$0/s`) + 631+ cloud** | [`scripts/local-h3/`](scripts/local-h3/README.md) · [`server/providers/`](server/providers/) | 1-click local MiniMax H3 (`FreeVideo`/`h3.c`/`ComfyUI`) + HappyWan V2V restyle + login-free BYOK or OpenDesign Go |

### 🖥️ 6. Studio Workspace & Production Views

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV Infinite Canvas Workspace"><br>
<strong>Infinite Canvas DAG</strong> · <code>8 Node Types (incl. Stage3D) · A/B Branching · v1/v2 Takes</code><br>
Chain script, director, 3D stage, image, video, audio, and editor nodes visually with 50-step Undo/Redo and live per-node cost tracking.
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenTV Storyboard Mode & Consistency Lock"><br>
<strong>Storyboard &amp; Consistency Lock</strong> · <code>Multi-Track Timeline · SRT Export</code><br>
Lock character and visual identity across every shot, edit dialogue and voices inline, and render 1080p MP4 masters locally via FFmpeg.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/export-video.png" width="100%" alt="OpenTV Local FFmpeg Video Export Dialog"><br>
<strong>One-Click Local FFmpeg Export</strong> · <code>1080p H.264 + AAC · Audio Mix · .opentv.zip</code><br>
Preview assembled shots inline and export broadcast-ready MP4s locally or back into an editor node at <code>$0</code> compute cost.
</td>
<td width="50%" valign="top">
<img src="docs/assets/changan-quick-edit.png" width="100%" alt="OpenTV Quick Story, Visual & Camera Edit Bar"><br>
<strong>Quick Story, Cast &amp; Camera Remix</strong> · <code>1-Click Post-Remix Controls</code><br>
After remixing any template, swap plot beats, lock new characters, or adjust camera motion directly from the floating quick-edit bar.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/agent-mentions.png" width="100%" alt="OpenTV BYOA Agent Sidebar with @ Mentions"><br>
<strong>BYOA Agent Sidebar</strong> · <code>@model · @node · @asset Mentions</code><br>
Direct your canvas in natural language with live tool streaming, or detach the agent into a draggable floating window.
</td>
<td width="50%" valign="top">
<img src="docs/assets/usage-analytics.png" width="100%" alt="OpenTV Usage and 10x Cost Savings Analytics"><br>
<strong>10× Cost &amp; Usage Analytics</strong> · <code>Real Spend vs. Flagship Benchmark</code><br>
Audit exact per-project and per-model spend across image, video, audio, and LLM calls with real-time savings percentages.
</td>
</tr>
</table>

<details>
<summary><strong>Browse 4 more Studio views &amp; all built-in workflow templates (Light Theme, Model Manager, Local Agents, Floating Agent)</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-models.png" width="100%" alt="Dual-Mode Model Manager"><br><strong>Dual-Mode Model Manager</strong> · OpenDesign Go sign-in + AtlasCloud (631+), Fal, WaveSpeed &amp; custom BYOK endpoints.</td>
<td width="50%" valign="top"><img src="docs/assets/settings-agents.png" width="100%" alt="Local CLI Agent Discovery"><br><strong>Local CLI Agent Discovery</strong> · Auto-discovers Codex, Antigravity, Claude Code, OpenCode, Gemini CLI &amp; Cursor.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/agent-floating.png" width="100%" alt="Floating Agent Window"><br><strong>Floating Agent Window</strong> · Switch between docked sidebar, draggable floating window, and collapsed canvas mode.</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="Light Theme Studio"><br><strong>Light Theme Studio</strong> · Full dark/light semantic token parity across Canvas, Storyboard, and Settings Center.</td>
</tr>
</table>

| Template ID | Genre / Use Case | Format | Production DAG |
| --- | --- | --- | --- |
| `tpl-short-drama-9x16` | Urban Suspense Short Drama | `9:16` | Premise → AI Director → `Nano Banana 3` → `MiniMax H3 Dev` + `Gemini TTS` → FFmpeg |
| `tpl-comic-changan-16x9` | Guofeng Cyber Motion Comic | `16:9` | Script → `GPT Image 2.5` + `Nano Banana 3` → `MiniMax H3` + `MAGI-2` + `Gemini TTS` → FFmpeg |
| `tpl-digital-human-lipsync` | AI Presenter & UGC Lip-Sync Ad | `9:16` | Portrait → `MiniMax H3 Dev` + `Gemini TTS` → `VEED Lip-Sync ($0.013)` → FFmpeg |
| `tpl-ab-compare-h3-happywan` | 1/10-Cost Video Arena A/B Test | `9:16` | Single keyframe branched to `MiniMax H3 Dev ($0.015/s)` &amp; `HappyWan ($0.045/s)` |
| *Save Any Canvas* | Custom Reusable Drama Templates | Any | Click **Save as Template (`存为模板`)** to turn any working canvas into a 1-click template |

</details>

<a id="features"></a>

## ✨ Why OpenTV

<p align="center">
  <img src="docs/assets/readme/architecture-flow.webp" width="100%" alt="OpenTV Code-to-Everything Architecture — One Plan to 22 Local Coding Agents, Headless MCP Tools, Infinite Canvas DAG with Rust Sculta 3D, Local H3 ($0/s), 631+ 1/10-Cost Multimodal Models, and Local FFmpeg Masters.">
</p>

### 🧠 1. One Plan, All Local Agents + Infinite Canvas Control (Video-as-Code)

OpenTV separates **repeatable production graphs and locked entity sheets** from **story, cast, and visual style** — giving you both hands-on single-node control and full headless local-agent automation:

- 📁 **Every drama is a clean, inspectable local folder**: `project.json` (metadata + `StoryEntity[]`), `canvases/*.canvas.json` (8 node types incl. `stage3d`, edges, `takeHistory`, `consistencyLock`, SHA-256 `canvasRevision`), `assets/{3d,characters,images,videos,audio,scripts}/`, and `sessions/*.json`.
- 🎛️ **Single-node precision + headless MCP automation**: Semantic multi-ports, drag-wire node spawn, quick-connect, stale-node tracking, inline `@` mention chips, and pre-execution multimodal input validation — let your coding agent build 3D sets, scaffold 12-shot episodes, and run parallel DAG branches with zero cloud single-concurrency queues (`429`), then tweak any shot in the floating Parameter Dock.
- 🔀 **Built-in `cc-switch`-style Agent Model Switching (`server/agent-models/`)**: Sign in with **OpenDesign Go** once (with live sidebar balance & guided first-run setup) to unlock 1/10-cost multimodal models on the canvas and atomically sync frontier LLM configs into **Codex CLI, Claude Code, Antigravity, Hermes & OpenCode** — or run **100% login-free BYOK**.

| Dimension | Closed Video SaaS (LibTV / Higgsfield / OpenArt) | OpenTV |
| --- | --- | --- |
| **Agent Architecture** | Closed built-in chat only | **BYOA + Headless MCP** — GPT 6.3 Astra, Codex, Claude Code, native **DSH** 5-card plugin &amp; WorkBuddy |
| **Concurrency &amp; Batching** | Strict cloud single-job queues (`HTTP 429`) | **Uncapped local scheduling** + pre-run input validation + BYOK multi-provider routing &amp; `canvasRevision` locks |
| **Models &amp; Pricing** | Proprietary credit markups (`~$15–$50+/ep`) | **Local MiniMax H3 (`$0/s`)** + **BYOK** (631+ models) + **OpenDesign Go** (**`~$1.50–$3.50/ep`**) |
| **Agent + Video Plan Sync** | Separate bills for coding agent &amp; video credits | **Built-in Agent Model Switcher**: atomic sync to Codex, Claude Code, Antigravity, Hermes &amp; OpenCode |
| **3D Spatial Previs &amp; V2V** | Cloud-only or none | **Pure-Rust Sculta 3D** (`Stage3DNode` + 5 sets) + **A→B 3D camera-move recording → HappyWan V2V restyle** |
| **Canvas &amp; Ownership** | Cloud-hosted timelines | **8-node DAG** (`@xyflow/react`) + plain local folders + `.opentv.zip` + local **FFmpeg** `.srt` |
| **License &amp; Runtime** | Closed-source SaaS | **Apache-2.0 open source** + native Electron desktop app |

**Try these prompts in your connected Agent:**

```text
# 1. Produce a 9:16 Viral Short Drama Episode (Entity Lock + SRT Subtitles)
Use opentv_create_project and opentv_extract_entities to build a 9:16 cyberpunk rain detective short drama. Lock character consistency, generate keyframes with google/nano-banana-3/text-to-image, render 5s clips with minimax/h3-developer/image-to-video and alibaba/happywan/image-to-video, synthesize dialogue with google/gemini-2.5-flash-tts, and stitch final.mp4 with embedded SRT subtitles.
```

```text
# 2. Convert a Novel Chapter into a 16:9 Motion Comic (漫剧)
Read the story chapter in assets/scripts/, extract characters and scenes with distinct speaker voices (Fenrir, Kore, Puck), generate guofeng cyber panels via openai/gpt-image-2.5-flare/text-to-image and google/nano-banana-3/text-to-image, animate with sand-ai/magi-2/image-to-video, and export a 16:9 MP4.
```

```text
# 3. Run a 1/10-Cost Video Arena A/B Shootout (H3 vs. HappyWan)
Instantiate tpl-ab-compare-h3-happywan on a wet neon alley keyframe, run minimax/h3-developer/image-to-video ($0.015/s) and alibaba/happywan/image-to-video ($0.045/s) side by side, and compare motion fidelity vs. cost in Usage Analytics.
```

<a id="model-wall"></a> <a id="cost-models"></a>

### 💸 2. Full-Stack 1/10-Cost Multimodal Model Wall (BYOK + OpenDesign Go)

A hit drama or commercial needs more than one video model — it needs sharp scriptwriters, consistent character keyframes, fast draft motion, expressive hero acting, crisp lip-sync, and multi-speaker voices. OpenTV wires **631+ live multimodal models** directly into your canvas at raw provider pricing:

<p>
  <img src="docs/assets/readme/models/minimax-h3.svg" width="148" alt="MiniMax H3">
  <img src="docs/assets/readme/models/happywan.svg" width="148" alt="HappyWan">
  <img src="docs/assets/readme/models/magi-2.svg" width="148" alt="MAGI-2">
  <img src="docs/assets/readme/models/seedance.svg" width="148" alt="Seedance 2.5">
  <img src="docs/assets/readme/models/kling.svg" width="148" alt="Kling 4.5">
  <img src="docs/assets/readme/models/veed-lipsync.svg" width="148" alt="VEED Lip-Sync"><br>
  <img src="docs/assets/readme/models/nano-banana.svg" width="148" alt="Nano Banana 3">
  <img src="docs/assets/readme/models/gpt-image.svg" width="148" alt="GPT Image 2.5 / 2.6">
  <img src="docs/assets/readme/models/seedream.svg" width="148" alt="Seedream 5.5">
  <img src="docs/assets/readme/models/flux.svg" width="148" alt="FLUX">
  <img src="docs/assets/readme/models/elevenlabs.svg" width="148" alt="ElevenLabs">
  <img src="docs/assets/readme/models/gemini-tts.svg" width="148" alt="Gemini TTS">
</p>

| Production Layer | 1/10-Cost Recommended Stack | Flagship &amp; Specialty Options |
| --- | --- | --- |
| **📝 Script, Director &amp; Casting LLM** | `DeepSeek V4.1 Flash` (`$0.14/1M tok`), `MiMo V2.6 Pro` | `GPT 6.3 Astra Codex`, `Claude`, `Gemini` |
| **🖼️ Keyframes, Panels &amp; Character Sheets** | `GPT Image 2.5 Flare` (`$0.003/img`), `Nano Banana 3` (`$0.017/img`) | `GPT Image 2.6`, `Seedream 5.5`, `FLUX`, `Image Upscaler` |
| **🎬 Shot Video &amp; Character Motion** | **Local MiniMax H3** (`$0/s` GPU), `MiniMax H3 Dev` (`$0.015/s`), `HappyWan` (`$0.045/s`) | `MAGI-2` (`$0.08/s`), `Kling 3.0 / 4.5`, `Seedance 2.5`, `Veo` |
| **👄 Lip-Sync, Ref2V, Extend &amp; Upscale** | `VEED Lip-Sync` (`$0.013`), `Video Upscaler` (`$0.018`) | `Sync Lip-Sync v3`, `H3 Ref2V`, `HappyWan Extend`, `FLUX First/Last` |
| **🎙️ Multi-Speaker Voice, SFX &amp; BGM** | `Gemini 2.5 Flash TTS` (`$0.004`), `ElevenLabs SFX v3` | `ElevenLabs v3 / Music v2`, `BytePlus Seed Speech`, `Suno` |
| **🧊 3D Blocking &amp; Mastering** | **Sculta** pure-Rust 3D (`stage3d` + `.glb`) &amp; local **FFmpeg** (`1080p` SRT, `$0`) | Interactive 3D Studio camera framing + **Roadmap:** Blender Computer-Use bridge |

#### 📊 10× Episode Economics & Uncapped Local Concurrency

<p align="center">
  <img src="docs/assets/readme/cost-arena-chart.webp" width="100%" alt="OpenTV AI Video Cost Per Second & 60-Second Short Drama Budget Comparison vs. Artlist, Runway, OpenArt, Higgsfield, and Seedance 2.5, plus Uncapped Local Concurrency.">
</p>

<details>
<summary><strong>Inspect full per-second comparison table &amp; 52 curated models / aliases (631+ live via AtlasCloud)</strong></summary>

| Stack / Platform | Representative Models | Indicative Rate | 60s Episode Cost |
| --- | --- | --- | --- |
| **Cloud SaaS Flagship** *(public ref)* | Artlist / Runway flagship video | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **Closed Canvas Platforms** *(public ref)* | Higgsfield / OpenArt credit tiers | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **Direct Flagship Baseline** | `bytedance/seedance-2.5` (I2V) | `$0.125/s` | `~$8.50` |
| **OpenTV Standard Mix** | `alibaba/happywan` · `sand-ai/magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenTV 1/10-Cost Mix** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/img`** | **`~$1.50 – $3.50`** |
| **OpenTV Local H3** *(Live)* | One-click Local MiniMax H3 (`FreeVideo` / `h3.c` / `ComfyUI`) | **`$0 / s` (local GPU)** | **`$0` inference** |

Defined in [`shared/model-presets.ts`](shared/model-presets.ts) with quick aliases (`h3`, `h3-dev`, `happywan`, `magi2`, `kling4.5`, `seedance`, `nano-banana-3`, `lipsync`, `upscale-image`, `upscale-video`, `extend`, `ref2v`, `first-last`):

| Modality | Model ID | Unit Rate | Tier | Best Used For |
| --- | --- | --- | --- | --- |
| **Video** | `minimax/h3-developer/image-to-video` | **`$0.015/s`** | `1/10-cost` | High-volume I2V / T2V shots (8.3× cheaper than Seedance 2.5) |
| **Video** | `minimax/h3-max-turbo/image-to-video` | **`$0.024/s`** | `1/5-cost` | Crisp high-speed I2V |
| **Video** | `minimax/h3/image-to-video` · `h3-fast/reference-to-video` | **`$0.038–$0.044/s`** | `budget` | Stable drama shots &amp; character-consistent `Ref2V` |
| **Video** | `alibaba/happywan/image-to-video` · `video-extend` | **`$0.045/s`** | `budget` | Expressive acting, `Ref2V`, first/last frame &amp; shot extend |
| **Video** | `sand-ai/magi-2/image-to-video` | **`$0.080/s`** | `standard` | Long-motion camera physics &amp; action coherence |
| **Video** | `kwaivgi/kling-v3.0-pro/image-to-video` | **`$0.095/s`** | `standard` | Pro-grade motion &amp; first/last frame interpolation |
| **Video** | `veed/lipsync` · `sync/lipsync-v3` | **`$0.013` / `$0.22`** | `budget` / `flagship` | Audio-driven dialogue lip-sync |
| **Video** | `atlascloud/video-upscaler` | **`$0.018/req`** | `budget` | Temporal HD/4K video upscaling |
| **Image** | `openai/gpt-image-2.5-flare/text-to-image` | **`$0.003/img`** | `1/10-cost` | Ultra-low-cost storyboard &amp; motion-comic panels |
| **Image** | `google/nano-banana-3/text-to-image` · `edit` | **`$0.017/img`** | `budget` | Consistent characters &amp; multi-reference editing |
| **Text / Agent** | `deepseek-ai/deepseek-v4.1-flash` | **`$0.14 / 1M tok`** | `1/10-cost` | Bilingual script breakdown, entity extraction &amp; director LLM |
| **Audio** | `google/gemini-2.5-flash-tts` · `elevenlabs/sfx-v3` | **`$0.004–$0.010`** | `budget` | Multi-speaker TTS (`Zephyr`/`Puck`/`Kore`/`Fenrir`), SFX &amp; BGM |

</details>

> OpenTV charges zero software subscription for the local open-source stack. Bring your own keys in **Settings → Model Providers** (AtlasCloud, Fal, WaveSpeed, OpenRouter, OpenAI-compatible, ComfyUI) or connect **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_en)** for unified multimodal access.

### 🎞️ 3. Automated Production Pipeline — Entity Lock, Multi-Take & FFmpeg Mastering

OpenTV turns raw AI generation into a repeatable, debuggable production loop before rendering your final cut:

1. 🎭 **Auto Entity Extraction &amp; Voice Casting (`opentv_extract_entities`)** — Parses any script or novel chapter into persistent `StoryEntity[]` characters, scenes, and props with distinct speaker voices.
2. 🔒 **Character &amp; Style Consistency Lock** — Injects locked visual identity, palette, and reference frames into every downstream `image` and `video` node (`Nano Banana 3 Edit` + `Ref2V`).
3. 🔀 **A/B Model Branching, `v1/v2` Take History &amp; Live Job Control** — Fork any shot across competing models, switch takes without losing prior renders, and cancel active jobs cleanly via `AbortController`.
4. 📋 **Storyboard Mode &amp; Multi-Track Timeline** — Review cuts sequentially, edit dialogue and voices inline, and align Video, Dialogue TTS, SFX, and BGM stems.
5. 🎬 **Deterministic Local FFmpeg Mastering (`opentv_stitch_video`)** — Normalizes aspect ratios (`9:16` / `16:9`), mixes audio stems, and exports broadcast-ready `1080p` MP4 with embedded `mov_text` SRT subtitles and an itemized `cost-report.json`.

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 End-to-End Distribution, Monetization & Roadmap

Turn ideas into **1M-view viral shorts** and **$100K serialized dramas** — whether publishing vertical short dramas, motion comics, AI films, or high-converting UGC video ads across global social and drama platforms:

| Stage | Available Today | Roadmap (In Progress) |
| --- | --- | --- |
| **Viral Drama &amp; Ad Templates (200+ Library)** | **8 built-in one-click remix templates** + **Prism CMS + R2** zero-bloat catalog pipeline + **Save Any Canvas as Template** + `.opentv.zip` archives (with conversation history) | **200+ Global Viral Short Drama, Motion Comic &amp; UGC Ad Templates** spanning CN/EN/JA/KO markets (suspense, fantasy/xianxia, romance, werewolf/vampire, product ads) |
| **Global Short-Video &amp; Drama Distribution** | Local FFmpeg `9:16` / `16:9` `1080p` mastering with embedded `mov_text` SRT &amp; external `.srt` subtitles + itemized episode cost ledger | **One-Click Multi-Platform Publishing &amp; EN/ZH/JA/KO Localization** for **TikTok, YouTube Shorts, Instagram Reels, Douyin (抖音), Xiaohongshu (小红书), Bilibili, ReelShort &amp; DramaBox** |
| **One-Plan Agent Sync &amp; Native DSH** | **Built-in `cc-switch`-style Agent Model Switcher** + **Desktop auto-sync MCP, host matrix &amp; `opentv://` deeplinks** + **Native DSH Plugin** (5 cinema inline cards &amp; HITL tools) + **headless MCP** | Expanded agent presets, **WorkBuddy** &amp; **ChatGPT** cloud connectors, and team workspace credential profiles |
| **3D White-Box Previs &amp; V2V (Pure-Rust Sculta)** | **Live `Stage3DNode` + 5 Built-In `.glb` Sets** (`examples/sets/`) + **A→B 3D camera-move MP4 recording → auto-wired HappyWan V2V restyle** + Sculta MCP tools &amp; [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) | **Blender Computer-Use Bridge**, multi-character rigged 3D staging, and expanded community 3D set packs |
| **Local GPU Video Runtime (`$0/s` Inference)** | **Live One-Click Local MiniMax H3** ([`scripts/local-h3/`](scripts/local-h3/README.md)): hardware doctor, live sharded weight download progress &amp; ETA (`opentv_local_h3_status`), macOS/Win/Linux setup (`FreeVideo`, `h3.c`, `--mirror cn`) + **ComfyUI / SGLang** | Multi-GPU worker pools &amp; additional local open-weights video models |
| **Performance Ads &amp; OpenGame Synergy** | `tpl-digital-human-lipsync` talking-head workflow (`VEED Lip-Sync $0.013`) + multi-branch A/B shot generation on one canvas | **OpenTV × [OpenGame](https://github.com/nexu-io/opengame) Growth Loop** — pair viral 9:16 acquisition dramas &amp; batch UGC creative matrices with playable games from one idea, ready for **TikTok Ads, Meta Reels, YouTube Ads &amp; AppLovin** |
| **Advanced Multimodal LLM / VLM Nodes** | Dedicated `text`, `script`, and `director` LLM nodes + pre-execution multimodal input validation &amp; capability-aware model filtering | **GPT 6.3 Astra &amp; VLM Video-Reading Nodes** — frame-by-frame visual continuity QA, automatic beat/subtitle alignment, smart cut detection &amp; auto-reshoot loops |
| **Skill Marketplace &amp; Cinema Handbooks** | Headless MCP tools + **4 built-in production Skills** exposed via 5 MCP Resources + *Last Ferry* / *Night Shift* / *Signal* craft guides | **OpenTV Skill Marketplace &amp; 300+ Cinema Craft Skills** — Casting Director, Micro-Expression Acting, Camera Language, Color Grading, Action Choreography &amp; Viral 3-Second Hook Pacing |
| **Live Video Arena &amp; Team Doc Plugins** | Side-by-side canvas A/B branching, Usage &amp; Cost Analytics, local folder mounting &amp; live `fs.watch` sync | **Multi-Model Live Video Arena** (blind quality-per-dollar leaderboards) + **Feishu / Lark Docs, Notion &amp; Novel-Platform Plugins** to pull scripts and story bibles straight onto the canvas |

<a id="technical-guide"></a>

## 🛠️ Headless Setup & Video/3D MCP Tools

<a id="agent-setup"></a> <a id="choose-agent"></a>

### 🔌 Connect Your Local Agent (Zero OAuth · Dedicated `/mcp-hub` UI)

OpenTV works as a **100% Headless Programmable Video & 3D Studio** over local Stdio (`~/.opentv/run-mcp.mjs`) or Streamable HTTP (`http://127.0.0.1:41730/mcp`), with **zero QR login**, **no cloud upload review queue**, **no artificial local concurrency limits**, **64-char SHA-256 canvas optimistic locking**, and a **1200s (20 min) long-render timeout**.

Run one-command setup (`npm run setup -- --host codex|claude|agy|cursor|opencode|workbuddy|deepseek`, see [`install.md`](install.md)), or open the dedicated **MCP** page (`/mcp-hub`) inside Studio for one-click install, live handshake checks (`npm run mcp:check`), and the interactive tool catalog:

<p>
  <a href="#codex-setup"><img src="docs/assets/readme/agents/codex-badge.svg" width="144" height="34" alt="Codex CLI" /></a>
  <a href="#claude-setup"><img src="docs/assets/readme/agents/claude-code-badge.svg" width="144" height="34" alt="Claude Code" /></a>
  <a href="#antigravity-setup"><img src="docs/assets/readme/agents/antigravity-badge.svg" width="144" height="34" alt="Antigravity" /></a>
  <a href="#deepseek-setup"><img src="docs/assets/readme/agents/deepseek-badge.svg" width="144" height="34" alt="DeepSeek TUI / Harness" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/workbuddy-badge.svg" width="144" height="34" alt="WorkBuddy" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/opencode-badge.svg" width="144" height="34" alt="OpenCode" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/hermes-badge.svg" width="144" height="34" alt="Hermes" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/gemini-badge.svg" width="144" height="34" alt="Gemini CLI" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/grok-build-badge.svg" width="144" height="34" alt="Grok Build" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/kimi-badge.svg" width="144" height="34" alt="Kimi CLI" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/cursor-badge.svg" width="144" height="34" alt="Cursor Agent" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/qwen-badge.svg" width="144" height="34" alt="Qwen Code" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/qoder-badge.svg" width="144" height="34" alt="Qoder CLI" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/copilot-badge.svg" width="144" height="34" alt="GitHub Copilot" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/pi-badge.svg" width="144" height="34" alt="Pi" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/kiro-badge.svg" width="144" height="34" alt="Kiro CLI" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/kilo-badge.svg" width="144" height="34" alt="Kilo" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/vibe-badge.svg" width="144" height="34" alt="Mistral Vibe" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/reasonix-badge.svg" width="144" height="34" alt="Reasonix" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/aider-badge.svg" width="144" height="34" alt="Aider" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/devin-badge.svg" width="144" height="34" alt="Devin" /></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/trae-badge.svg" width="144" height="34" alt="Trae CLI" /></a>
</p>

- <a id="codex-setup"></a>**Codex CLI (`~/.codex/config.toml`)** · Run `npm run setup -- --host codex` or add `[mcp_servers.opentv]` with `url = "http://127.0.0.1:41730/mcp"` and `tool_timeout_sec = 1200`.
- <a id="claude-setup"></a>**Claude Code (`.mcp.json`)** · Run `npm run setup -- --host claude` or add `{"mcpServers":{"opentv":{"type":"http","url":"http://127.0.0.1:41730/mcp"}}}` and run `/mcp` to confirm all OpenTV tools are active.
- <a id="antigravity-setup"></a>**Antigravity (`~/.gemini/config/mcp_config.json`)** · Run `npm run setup -- --host agy` or add `{"mcpServers":{"opentv":{"url":"http://127.0.0.1:41730/mcp","timeoutSeconds":1200}}}`.
- <a id="deepseek-setup"></a>**WorkBuddy, DeepSeek (DSH), ChatGPT &amp; Other MCP Clients** · Run `npm run setup -- --host workbuddy` (or `deepseek` / `chatgpt`) to generate `~/.opentv/run-mcp.mjs`, or copy ready-made configs directly from Studio's dedicated **MCP** page (`/mcp-hub` / `GET /api/mcp/config`).

<a id="manual-mcp"></a>

#### ⚙️ Manual Stdio MCP Configuration (Works in Any MCP Client)

```json
{
  "mcpServers": {
    "opentv": {
      "command": "node",
      "args": ["--experimental-strip-types", "/absolute/path/to/opentv/mcp/index.ts"]
    }
  }
}
```

### 🔗 Stable Interfaces

- Studio's published default port is `41730`. Set `PORT` to override it. `OPENTV_PORT` takes precedence. Desktop tries the preferred port and selects a free port if it is busy.
- Published MCP tool names and required parameters are stable. Extend the interface only with optional parameters or new tools. The [contract snapshot](tests/mcp-agent.test.ts) checks every MCP tool over both stdio and HTTP.
- Local MCP calls remain synchronous from the client's perspective. For example, `opentv_run_node` and `opentv_run_workflow` return the execution result in the same call.
- **Workflow API change.** For `opentv_run_workflow` and `POST /api/projects/:id/canvases/:cid/run`, send either non-empty, unique `nodeIds` or explicit `all: true`. Missing, ambiguous or empty scopes are rejected. If an Agent run has an unknown outcome, check the job and provider before manually regenerating in Studio.
- In Studio, select nodes to identify the subject. Choose the execution scope and media source explicitly to constrain the turn. For a partial result in a Studio session, use the tool named by `readMore.tool` with the returned call ID and offset. Standalone MCP clients can pin a media source with `requiredProviderId` on run calls.

### 🧰 Headless Video, Drama & 3D MCP Tools

OpenTV exposes a complete headless surface across projects, 8-node canvas graphs, pure-Rust Sculta 3D blocking, Local MiniMax H3 status, local asset management, job control, FFprobe verification, and FFmpeg mastering over both Streamable HTTP (`/mcp`) and Stdio (`~/.opentv/run-mcp.mjs`):

| Category | MCP Tools | Purpose |
| --- | --- | --- |
| **Account (2)** | `opentv_account_login`, `opentv_account_status` | [Sign in to OpenDesign](docs/MCP.md) in a browser and check sign-in or API key status |
| **Projects &amp; Doctor (7)** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_open_preview`, `opentv_list_canvases`, `opentv_create_canvas` | Check workspace/FFmpeg/provider readiness, manage local or linked project folders, open Studio previews, and manage multi-canvas tabs |
| **Canvas Graph Authoring (8)** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | Read full graphs or single nodes (with `takeHistory`), switch takes, and atomically wire 8-node DAGs (`incl. stage3d`) with SHA-256 optimistic locking |
| **Assets, Entities &amp; Media QA (4)** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | Import local files into `assets/` and attach to canvas nodes in 1 step, extract characters/voices, and validate media playability with FFprobe |
| **Execution, Jobs &amp; Models (6)** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | Execute single shots or full DAGs, inspect/cancel jobs, and query 631+ models with real-time `inputContract` parameter constraints |
| **3D Spatial Blocking &amp; Local H3 (4)** | `opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update`, `opentv_local_h3_status` | Build watertight `.glb` sets &amp; zero-GPU multi-angle views via external Rust **Sculta**, update `stage3d` cameras, and check local MiniMax H3 GPU readiness |
| **Export &amp; Templates (4)** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | Master MP4 + multi-track audio + SRT subtitles locally via FFmpeg, export `.opentv.zip` bundles, and instantiate workflow templates |

### 📚 Production Skills & 5 MCP Resources

Every connected agent can read the 4 built-in playbooks directly from [`skills/`](skills/) or via MCP Resources:

| Skill | MCP Resource | Scope |
| --- | --- | --- |
| [`opentv-director`](skills/opentv-director/SKILL.md) | `opentv://skills/director` | Infinite-canvas DAG authoring, local folder inspection, and multi-take orchestration |
| [`opentv-short-drama`](skills/opentv-short-drama/SKILL.md) | `opentv://skills/short-drama` | `9:16` vertical short-drama pacing, character/voice lock, and 1/10-cost rendering |
| [`opentv-comic-drama`](skills/opentv-comic-drama/SKILL.md) | `opentv://skills/comic-drama` | Novel-to-panel adaptation, stylized character consistency, and motion-comic mastering |
| [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) | `opentv://skills/sculta-3d` | Pure-Rust **Sculta** 3D white-box blocking, 6 semantic material slots &amp; multi-angle video anchoring |
| **Live Canvas State** | `opentv://project/current/canvas` | Real-time JSON snapshot of the active project's canvas graph, entities, and assets |

### 🏗️ Tech Stack & Source Map

| Layer | Technology | Entry Points |
| --- | --- | --- |
| **OpenTV Studio UI** | React 19, TypeScript 5.9, Vite 6, `@xyflow/react` v12, `@base-ui/react`, Zustand | [`web/src/App.tsx`](web/src/App.tsx) · [`CanvasWorkspace.tsx`](web/src/components/canvas/CanvasWorkspace.tsx) · [`StoryboardView.tsx`](web/src/components/storyboard/StoryboardView.tsx) |
| **Backend &amp; FFmpeg Engine** | Node.js 22.18+, Hono 5, SSE EventBus, FFmpeg / FFprobe | [`server/index.ts`](server/index.ts) · [`server/workflows/executor.ts`](server/workflows/executor.ts) · [`server/media/ffmpeg.ts`](server/media/ffmpeg.ts) |
| **Multimodal &amp; Local H3 Gateway** | OpenDesign Go (`vela`) + AtlasCloud (`631+`) + Fal + WaveSpeed + Local H3 (`FreeVideo`/`h3.c`/`ComfyUI`) | [`server/providers/`](server/providers/) · [`scripts/local-h3/`](scripts/local-h3/README.md) · [`shared/model-presets.ts`](shared/model-presets.ts) |
| **Agent Model Switcher &amp; DSH** | Atomic transactional config adapters (`codex`/`claude`/`agy`/`hermes`/`opencode`) + DSH Cordis Plugin | [`server/agent-models/`](server/agent-models/) · [`integrations/dsh/`](integrations/dsh/README.md) |
| **MCP Tools &amp; Local Agents** | `@modelcontextprotocol/sdk` (Stdio + `/mcp`) + Rust Sculta subprocess bridge + CLI Discovery | [`mcp/index.ts`](mcp/index.ts) · [`server/mcp/tools.ts`](server/mcp/tools.ts) · [`server/agents/discovery.ts`](server/agents/discovery.ts) |
| **Desktop Shell** | Electron + Loopback Sidecar + Native Folder Picker + Auto-Updates | [`desktop/src/main.ts`](desktop/src/main.ts) · [`desktop/electron-builder.yml`](desktop/electron-builder.yml) |

<details>
<summary><strong>Development, Specs &amp; Release Verification Commands</strong></summary>

- **Specs &amp; Guides**: [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) · [`docs/REFERENCES.md`](docs/REFERENCES.md) · [`docs/TEST_CASES.md`](docs/TEST_CASES.md) · [`desktop/README.md`](desktop/README.md) · [`scripts/local-h3/README.md`](scripts/local-h3/README.md) · [`integrations/dsh/README.md`](integrations/dsh/README.md)
- **Dev Proxy Note**: During `npm run dev`, use the local Vite URL when changing agent model configs so the proxy preserves browser `Host` and `Origin` headers for same-origin checks.

```sh
npm run typecheck && npx tsc -p desktop/tsconfig.json --noEmit
npm run build
npm test && npm run test:scenarios
npm run test:e2e
npm run verify:release   # Full gate: typecheck + build + tests + Chrome E2E + secret/path hygiene
```

</details>

<a id="community"></a>

## 🤝 Build OpenTV Together

Share a viral short-drama or UGC ad template, a director or cinema-craft Skill, a local model adapter (MiniMax H3, ComfyUI, Blender / Rust Sculta), a platform publishing connector, or a Studio UI improvement:

| Contribution | What to Include |
| --- | --- |
| **Drama &amp; Ad Templates** | Reusable multi-node canvas JSON + entity definitions in [`server/projects/templates.ts`](server/projects/templates.ts) |
| **Director &amp; Cinema Skills** | Focused `SKILL.md` playbooks under [`skills/`](skills/) (casting, micro-expressions, camera language, UGC hooks) |
| **Model &amp; Local Runtimes** | New BYOK providers or local GPU video adapters under [`server/providers/`](server/providers/) |
| **Publishing &amp; 3D Bridges** | TikTok / Douyin / DramaBox exporters, Feishu / Notion doc plugins, or Blender / Sculta 3D workflow connectors |

[Open an Issue](https://github.com/nexu-io/opentv/issues) · [Join Discord](https://discord.com/invite/M7NnHS9gNa) · [Follow @OpenDesignHQ](https://x.com/OpenDesignHQ) · [Follow @OpenDesignDevs](https://x.com/OpenDesignDevs)

**OpenDesign Open-Source Family:** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenTV**

<a id="acknowledgements"></a>

## 🙏 Acknowledgements & Open-Source Attribution

OpenTV is built on and inspired by the open-source AI creative tooling, video production, and coding agent community (full parity notes in [`docs/REFERENCES.md`](docs/REFERENCES.md)):

| Project | License | How OpenTV Builds On / References It |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | Shared OpenDesign family architecture: dual-mode `vela` + BYOK Model Gateway, Electron sidecar shell, BYOA local agent discovery, and MCP design patterns |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** | MIT | Core infinite-canvas node graph editor powering multi-branch DAG authoring |
| **[Model Context Protocol (MCP) SDK](https://github.com/modelcontextprotocol/typescript-sdk)** | MIT | Standard protocol connecting 22 local coding &amp; reasoning agents over Stdio and Streamable HTTP |
| **[FFmpeg](https://ffmpeg.org/)** | LGPL / GPL | Local deterministic video normalization, multi-track audio mixing, and `mov_text` SRT subtitle mastering |
| **LibTV, BeefTV, Nomi, Toonflow-app, WaooWaoo &amp; Infinite-Canvas Ecosystem** | Community Reference | Inspiration for dark-cinema infinite-canvas UX, Material Square presets, floating Parameter Dock, Storyboard ergonomics, and serialized AI drama workflows |

## 👥 Contributors

Thanks to everyone who contributes code, drama templates, director skills, feedback, and issues — view the full list on [GitHub Contributors](https://github.com/nexu-io/opentv/graphs/contributors).

<!-- Re-enable contrib.rocks avatar wall once the repository is switched from Private to Public:
<a href="https://github.com/nexu-io/opentv/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nexu-io/opentv&amp;max=500&amp;columns=20&amp;anon=1" alt="OpenTV contributors" />
</a>
-->

## ⭐ Star History

<a href="https://www.star-history.com/#nexu-io/opentv&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date&amp;theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
    <img alt="OpenTV Star History" src="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
  </picture>
</a>

## 📄 License

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
