<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenTV"></p>

<p align="center"><strong>Open-Source Alternative to Higgsfield &amp; LibTV — Cut AI Video Cost 10×, Ship 1M-View Viral Hits &amp; $100K Dramas</strong></p>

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

<p align="center"><a href="#quick-start">Quick Start</a> · <a href="#agent-wall">Agents</a> · <a href="#showcase">Showcase</a> · <a href="#features">Why OpenTV</a> · <a href="#publish-monetize">Platforms &amp; Roadmap</a> · <a href="#technical-guide">Setup &amp; MCP</a> · <a href="#community">Community</a></p>

<div align="center">

**English** · [简体中文](README.zh-CN.md)

</div>

# Introducing OpenTV

OpenTV is the **open-source, local-first alternative to Higgsfield & LibTV** — and the **best open-source tool to both make and watch hit short dramas & motion comics** for **ReelShort, DramaBox, PineDrama, and Hongguo Short Drama** at **1/10 the production cost**.

- 🚀 **Native BYOA — Direct Full Dramas with Your Coding Agent.** Drive script breakdown, infinite-canvas DAGs, keyframes, video, lip-sync, and FFmpeg mastering straight from **GPT-6.3 Astra** (frame reading / 3D / subtitles), **Codex**, **Claude Code**, **DeepSeek (DSH)**, **Antigravity**, or **WorkBuddy** over **28 Headless MCP tools**.
- 🎬 **One-Click Remixable Drama Workflows.** Start from built-in drama, motion comic, lip-sync ad, and A/B templates — swap cast, art style, voices, and languages in minutes.
- 💰 **10× Lower Production Cost.** Mix **MiniMax H3**, **HappyWan**, **MAGI-2**, and **Nano Banana 3** to cut 60s episode production costs by 10× for global short-drama & motion-comic hits.
- 💻 **Local-First & Uncapped Concurrency.** Plain local folders + native Electron desktop app. Run **100% login-free with BYOK** (`631+` models), or sign in with **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_en)** for unified access to frontier LLMs and multimodal models.

<a id="quick-start"></a>

## ⚡ Quick Start

Requires **Node.js `>= 22.18.0`** and **FFmpeg / FFprobe** (`brew install ffmpeg` on macOS).

### 1. Launch Native Desktop App (macOS, Windows & Linux)

Includes a bundled local engine, native folder picker, and automatic local CLI agent discovery (installers coming to [GitHub Releases](https://github.com/nexu-io/opentv/releases)):

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 2. Connect 22 Local Coding Agents in One Command (BYOA)

Configures your host, installs built-in Skills, and verifies the MCP handshake (see [`install.md`](install.md) or `/mcp-hub` inside Studio):

```sh
npm run setup -- --host codex   # also: claude | agy | cursor | opencode | workbuddy | deepseek
npm run mcp:check
```

Then prompt your agent directly:

```text
Use OpenTV MCP tools and opentv://skills/short-drama to create a 9:16 cyberpunk mystery short drama with locked character & style consistency, render shots with MiniMax H3 and HappyWan, voice with Gemini TTS, and stitch final.mp4 with embedded SRT subtitles via FFmpeg.
```

### 3. Built-in Production Skills

Located in [`skills/`](skills/) and exposed as MCP Resources:
- **`opentv-director`** (`opentv://skills/director`): Infinite-canvas DAGs, entity locks, and multi-take control.
- **`opentv-short-drama`** (`opentv://skills/short-drama`): `9:16` vertical hook pacing and 1/10-cost model routing.
- **`opentv-comic-drama`** (`opentv://skills/comic-drama`): Novel-to-storyboard panels, character sheets, and animated synthesis.

### 4. Run Web Studio from Source (Browser Mode)

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install
cp .env.example .env.local   # add ATLASCLOUD_API_KEY (or sign in to OpenDesign Go in Settings)
npm run build && npm start   # open http://127.0.0.1:41730 (`npm run dev` for hot reload)
```

<a id="agent-wall"></a>

**Works with 22 Local Agents (BYOA)** · [Choose your agent](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 Real Rendered Cases & Studio Preview

End-to-end rendered films ([`examples/`](examples/)) and remixable templates ([`server/projects/templates.ts`](server/projects/templates.ts)) with editable DAGs, per-shot bills, and locally stitched `final.mp4` masters.

### Real Rendered Examples

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="Neon Rain — 9:16 cyberpunk short drama preview"></picture><br>
<strong>Neon Rain</strong> · <code>9:16 Short Drama · $0.338 · 76% saved</code><br>
<code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg.<br>
<a href="examples/short-drama-neon-rain/final.mp4">Watch final.mp4</a> · <a href="examples/short-drama-neon-rain/cost-report.json">Per-shot bill →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="Cyber Chang'an — 16:9 motion comic preview"></picture><br>
<strong>Cyber Chang’an</strong> · <code>16:9 Motion Comic · $0.614 · Codex CLI</code><br>
Directed end-to-end by local <strong>Codex CLI</strong>: <code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → FFmpeg.<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">Watch final.mp4</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">Per-shot bill →</a>
</td>
</tr>
</table>

### Community Inspiration & Remixable Archetypes

Curated hit AI short dramas, animated comics, and viral ad archetypes shared by creators across Bilibili, Douyin, Xiaohongshu, YouTube, and X — credited to their original authors with direct links:

| Category | Featured Work | Original Creator / Channel | Remixable Archetype | Watch Original |
| --- | --- | --- | --- | --- |
| **Rules-Horror Drama** | *Full Moon Rules* (《圆月守则》) | **博仙汤剧馆** | High-retention mystery survival hook structure | [Bilibili →](https://www.bilibili.com/video/BV1H4kHzpEX3/) |
| **Eastern Fantasy Film** | *Fu Chun Xing* (《负春行》, 6 min) | **小团长安铺子** | Cinematic mythic art direction & storyboard pacing | [Bilibili →](https://www.bilibili.com/video/BV1m5CXzREZJ/) |
| **Sci-Fi Twist Short** | *Cat's Eye* (《猫眼》) | **Ziv生成中** | "Foresight" 3-second hook + tight plot twist | [Bilibili →](https://www.bilibili.com/video/BV18pxw6xE64/) |
| **Wholesome Sci-Fi** | *Someone's Still Here* (《这儿还有人》) | **Beichen_** | Comedic contrast: alien visiting a village for paperwork | [Douyin →](https://v.douyin.com/pWD83bRcOo8/) |
| **Daily Pet IP** | *Orange Cat Doudou* / *Spring Breeze* | **大壮二壮动漫馆** · **泥头葵的小世界** | Character-locked cozy daily animated shorts | [Bilibili →](https://www.bilibili.com/video/BV1PgVR6wE9S/) · [RedNote →](https://www.xiaohongshu.com/explore/6b019327000000001601a010) |
| **Serialized Comic Drama** | *Fierce Wife* / *Reborn in the 70s* | **红果短剧圈** · **籽籽漫剧场** | Multi-season Hongguo-style comeback drama pacing | [YouTube 1 →](https://www.youtube.com/watch?v=sCGqQQA-B88) · [YouTube 2 →](https://www.youtube.com/watch?v=pAP9wrhug0E) |
| **AI Commerce Ad** | Viral AI Alien Explainer Ad (40K orders) | **理想de梁 (@XLiang5699)** | Curiosity hook + sci-fi scan explainer + product CTA | [X Post →](https://x.com/XLiang5699/status/2132288961095864698) |
| **Drama × Game UA** | *Whiteout Survival Hoarding Drama* | **盛世短剧** | Frost-apocalypse base-building UA drama (Game×TV) | [YouTube →](https://www.youtube.com/watch?v=XdI-OqUMIFg) |

### Studio Core Workspace

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV Infinite Canvas DAG"><br>
<strong>Infinite Canvas DAG</strong> · 7 node types, A/B branches, v1/v2 takes &amp; live per-node spend.
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenTV Storyboard Mode"><br>
<strong>Storyboard &amp; Locks</strong> · Lock character/style across shots; export 1080p + SRT via local FFmpeg.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/agent-mentions.png" width="100%" alt="OpenTV BYOA Agent Panel"><br>
<strong>BYOA Agent Copilot</strong> · <code>@model / @node / @asset</code> mentions in docked or floating modes.
</td>
<td width="50%" valign="top">
<img src="docs/assets/node-param-dock.png" width="100%" alt="OpenTV Floating Parameter Dock"><br>
<strong>Floating Parameter Dock</strong> · Tune model, aspect, duration, lip-sync, Ref2V &amp; live cost.
</td>
</tr>
</table>

<details>
<summary><strong>Expand 6 more workspace views &amp; built-in template table</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/usage-analytics.png" width="100%" alt="Usage Analytics"><br><strong>10× Spend Analytics</strong> · Real per-shot ledger vs. flagship baselines.</td>
<td width="50%" valign="top"><img src="docs/assets/home-dashboard.png" width="100%" alt="Home Dashboard"><br><strong>Home &amp; Local Library</strong> · Mount folders, import <code>.opentv.zip</code>, or remix templates.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-models.png" width="100%" alt="Model Settings"><br><strong>Dual-Mode Providers</strong> · OpenDesign Go login + AtlasCloud / Fal / WaveSpeed BYOK.</td>
<td width="50%" valign="top"><img src="docs/assets/settings-agents.png" width="100%" alt="Local Agent Discovery"><br><strong>Auto Agent Discovery</strong> · Detects Codex, Claude Code, Antigravity, Cursor &amp; more.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/agent-floating.png" width="100%" alt="Floating Window"><br><strong>Floating Copilot</strong> · Detachable window for full-screen canvas focus.</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="Light Mode"><br><strong>Dark &amp; Light Themes</strong> · Full parity across Canvas, Storyboard, and Settings.</td>
</tr>
</table>

| Template ID | Genre | Aspect | Pipeline |
| --- | --- | --- | --- |
| `tpl-short-drama-9x16` | Urban Mystery Short Drama | `9:16` | Brief → Director → `Nano Banana 3` → `MiniMax H3 Dev` + `Gemini TTS` → FFmpeg |
| `tpl-comic-changan-16x9` | Cyber-Tang Motion Comic | `16:9` | Script → `GPT Image 2.5` + `Nano Banana 3` → `MiniMax H3` + `MAGI-2` → FFmpeg |
| `tpl-digital-human-lipsync` | AI Presenter & UGC Ad | `9:16` | Portrait → `MiniMax H3 Dev` + `Gemini TTS` → `VEED Lip-Sync ($0.013)` → FFmpeg |
| `tpl-ab-compare-h3-happywan` | Video Arena A/B | `9:16` | Single keyframe split to `MiniMax H3 Dev ($0.015/s)` vs `HappyWan ($0.045/s)` |

</details>

<a id="features"></a>

## ✨ Why OpenTV

### 1. Compared to Closed SaaS Studios (LibTV / Higgsfield / OpenArt)

| Dimension | Closed SaaS Studios | OpenTV |
| --- | --- | --- |
| **Agent Architecture** | Closed built-in assistant | **Native BYOA + 28 Headless MCP Tools** (GPT-6.3 Astra / Codex / Claude Code / DeepSeek DSH) |
| **Concurrency** | Single-job cloud queues (`HTTP 429`) | **Uncapped local scheduling** + multi-provider BYOK + SHA-256 optimistic locks |
| **Models & Cost** | Proprietary credits (`~$15–$50+`/ep) | **Open BYOK** (631+ models) + **OpenDesign Go** at-cost (**`~$1.50–$3.50`/ep**) |
| **One-Plan Sync** | Separate agent & video bills | **Desktop `cc-switch` sync**: one plan for coding agents & multimodal video |
| **Canvas & LLM Nodes** | Fixed web flows | **Single-node polish + Agent DAG** + advanced LLM/VLM nodes (breakdown, frame reading, subtitles) |
| **Ownership & License** | Cloud-hosted, closed | **Plain local folders** + `.opentv.zip` + **FFmpeg** + **Apache-2.0 Open Source** |

**Try these prompts in your agent:**

```text
# 1. 9:16 vertical mystery short drama (locked cast + SRT)
Use opentv_create_project and opentv_extract_entities for a 9:16 cyberpunk detective drama. Lock character/style, generate keyframes with nano-banana-3, render 5s shots with minimax/h3-developer and happywan, voice with gemini-2.5-flash-tts, and stitch final.mp4 with SRT.
```

```text
# 2. Novel chapter to 16:9 motion comic
Read assets/scripts/, cast distinct character voices, generate panels with gpt-image-2.5-flare and nano-banana-3, animate with magi-2, and export a 16:9 master.
```

<a id="model-wall"></a> <a id="cost-models"></a>

### 2. Full-Stack 1/10-Cost Multimodal Model Wall (BYOK + OpenDesign Go)

<p>
  <img src="docs/assets/readme/models/minimax-h3.svg" width="144" alt="MiniMax H3">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/happywan.svg" width="144" alt="HappyWan">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/magi-2.svg" width="144" alt="MAGI-2">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/seedance.svg" width="144" alt="Seedance 2.5">
</p>
<p>
  <img src="docs/assets/readme/models/kling.svg" width="144" alt="Kling 4.5">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/veed-lipsync.svg" width="144" alt="VEED Lip-Sync">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/nano-banana.svg" width="144" alt="Nano Banana 3">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/gpt-image.svg" width="144" alt="GPT Image 2.5 / 2.6">
</p>
<p>
  <img src="docs/assets/readme/models/seedream.svg" width="144" alt="Seedream 5.5">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/flux.svg" width="144" alt="FLUX">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/elevenlabs.svg" width="144" alt="ElevenLabs">&nbsp;&nbsp;
  <img src="docs/assets/readme/models/gemini-tts.svg" width="144" alt="Gemini TTS">
</p>

| Layer | 1/10-Cost Workhorses | Flagship & Specialist Options |
| --- | --- | --- |
| **Script, Director & Vision** | `DeepSeek V4.1 Flash` (`$0.14/1M`), `MiMo V2.6` | `GPT-6.3 Astra` (frame reading / 3D / subtitles), `Claude`, `Gemini` |
| **Keyframes & Panels** | `GPT Image 2.5 Flare` (`$0.003/img`), `Nano Banana 3` (`$0.017/img`) | `GPT Image 2.6`, `Seedream 5.5`, `FLUX`, `Image Upscaler` |
| **Shot Video & Acting** | `MiniMax H3 Dev` (`$0.015/s`), `HappyWan` (`$0.045/s`) | `MAGI-2` (`$0.08/s`), `Kling 4.5`, `Seedance 2.5`, `Veo` |
| **Lip-Sync, Extend & Upscale** | `VEED Lip-Sync` (`$0.013`), `Video Upscaler` (`$0.018`) | `Sync Lip-Sync v3`, `H3 Ref2V`, `HappyWan Extend` |
| **Audio & Mastering** | `Gemini 2.5 Flash TTS` (`$0.004`), Local **FFmpeg** (`$0`) | `ElevenLabs v3`, `BytePlus Speech`, `Suno`, 3D Previz (Roadmap) |

#### 10× Cost Reduction Breakdown

| Stack / Platform | Representative Models | Rate | 60s Episode |
| --- | --- | --- | --- |
| **Global Cloud Flagships** (ref) | Artlist / Runway | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **Closed Canvas Studios** (ref) | Higgsfield / OpenArt / LibTV | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **Flagship API Baseline** | `bytedance/seedance-2.5` | `$0.125/s` | `~$8.50` |
| **OpenTV Standard Mix** | `happywan` · `magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenTV 1/10-Cost Mix** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/img`** | **`~$1.50 – $3.50`** |
| **OpenTV Local H3** (Roadmap) | One-click desktop local MiniMax H3 | **`$0/s`** | **`$0` inference** |

<details>
<summary><strong>Expand 52 curated models &amp; aliases (<code>shared/model-presets.ts</code>)</strong></summary>

| Modality | Model ID | Rate | Best For |
| --- | --- | --- | --- |
| **Video** | `minimax/h3-developer/image-to-video` | **`$0.015/s`** | High-volume shot rendering (8.3× cheaper than Seedance 2.5) |
| **Video** | `minimax/h3-max-turbo/image-to-video` | **`$0.024/s`** | Fast, crisp image-to-video |
| **Video** | `alibaba/happywan/image-to-video` · `video-extend` | **`$0.045/s`** | Expressive acting, `Ref2V`, first/last frame & extend |
| **Video** | `sand-ai/magi-2/image-to-video` | **`$0.080/s`** | Long-horizon physics & action continuity |
| **Video** | `kwaivgi/kling-v3.0-pro/image-to-video` | **`$0.095/s`** | Cinematic camera choreography |
| **Video** | `veed/lipsync` · `atlascloud/video-upscaler` | **`$0.013` / `$0.018`** | Lip-sync & HD/4K video upscaling |
| **Image** | `openai/gpt-image-2.5-flare/text-to-image` | **`$0.003/img`** | Ultra-cheap storyboard drafts & comic panels |
| **Image** | `google/nano-banana-3/text-to-image` · `edit` | **`$0.017/img`** | Consistent character lookdev & multi-ref edits |
| **Text / Audio** | `deepseek-v4.1-flash` · `gemini-2.5-flash-tts` | **`$0.14/1M` · `$0.004`** | Script breakdown, casting & multi-voice TTS |

</details>

> OpenTV charges zero software subscription fees. Add your own keys under **Settings → Providers** (AtlasCloud, Fal, WaveSpeed, OpenRouter, OpenAI-compatible) or sign in to **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_en)**.

### 3. Automated Production Loop

1. **Script Breakdown & Casting**: Extract characters, locations, props, and assign voices.
2. **Consistency Locks**: Inject locked visual traits and reference frames into every downstream image and `Ref2V` shot.
3. **A/B Branches & Multi-Take History**: Compare parallel models per shot, switch takes, or cancel active jobs cleanly.
4. **Storyboard & Multi-Track Timeline**: Review shots sequentially, edit lines/voices inline, and align TTS + BGM/SFX.
5. **Deterministic Local FFmpeg Mastering**: Normalize `9:16` / `16:9` `1080p`, mix audio, and mux SRT.

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 Global Short-Drama Platforms & Roadmap

### Built for Top-Grossing Short-Drama & Short-Video Platforms

| Region | Top Platforms | Delivery Fit |
| --- | --- | --- |
| **🇺🇸 United States (#1 IAP Market)** | **ReelShort**, **DramaBox**, **PineDrama** | 9:16 high-hook serialized dramas with English multi-voice TTS & SRT |
| **🇬🇧🇨🇦🇦🇺🇪🇺 UK, CA, AU & Europe** | **ReelShort**, **DramaBox**, **FlickReels** | Reuse one storyboard DAG for EN/FR/DE/ES dubbing & lip-sync |
| **🇨🇳 Mainland China** | **Hongguo (红果短剧)**, **Douyin**, **Kuaishou**, **Xiaohongshu**, **Bilibili** | 9:16 viral dramas & multi-episode motion comics with Chinese subtitles |
| **🇯🇵🇰🇷 Japan & South Korea** | **NetShort**, **DramaBox**, **DramaWave**, **BUMP**, **Million**, **Vigloo** | Anime/comic dramas & vertical thrillers with JP/KR localization |
| **🇮🇩🇮🇳 Southeast Asia & India** | **Melolo**, **PineDrama**, **FreeReels**, **Story TV**, **QuickTV**, **Kuku TV** | `$1.50–$3.50` per-episode economics for high-volume regional scale |
| **🌍 Global Social & Ads** | **Instagram Reels**, **TikTok**, **YouTube Shorts**, **Meta / AppLovin** | 3-second-hook ad creatives, UGC ads & **OpenTV × OpenGame** UA loops |

### Shipped Today vs. Roadmap

| Area | Shipped Today | Roadmap (In Progress) |
| --- | --- | --- |
| **100+ Viral Templates** | 4 built-in templates + Save Any Canvas + `.opentv.zip` | **TOP 100 Short-Drama, Multi-Episode Comic & Ad Templates** (ReelShort / DramaBox / Hongguo) |
| **One-Plan Agent Sync** | OpenDesign Go login + `npm run setup` + 28 MCP tools | **Desktop `cc-switch` LLM Sync** into Codex / Claude / Antigravity / Hermes / OpenCode + **DSH / WorkBuddy / ChatGPT** |
| **VLM & 3D Blockout Previz** | Dedicated `text`, `script`, and `director` LLM nodes | **GPT-6.3 Astra frame reading & auto-subtitling** + **Computer Use Blender / pure-Rust 3D (`Sculta`)** blockout rendering for another 10× cost drop |
| **Local `$0/s` GPU Runtime** | Dual-mode gateway (OpenDesign Go + BYOK) + Electron app | **One-click desktop local MiniMax H3 / ComfyUI** for unlimited `$0/s` local generation |
| **Plugins & Skill Marketplace** | 3 built-in Skills + MCP Resources | **Feishu / Notion / Web-Novel Plugins** (pull scripts straight to canvas) + **Skill Marketplace** |
| **UA Loop & Video Arena** | Lip-sync ad template + same-shot A/B branching | **OpenTV × [OpenGame](https://github.com/nexu-io/opengame)** acquisition dramas + playable ads & **Live Video Arena** |

<a id="technical-guide"></a>

## 🛠️ Headless Setup & 28 MCP Tools

<a id="agent-setup"></a> <a id="choose-agent"></a>

### Connect Your Local Agent (Zero QR · Dedicated `/mcp-hub`)

Exposes full headless control via managed Stdio (`~/.opentv/run-mcp.mjs`) or Streamable HTTP (`http://127.0.0.1:41730/mcp`): zero OAuth QR, direct local asset import, uncapped local execution, SHA-256 optimistic locking, and 1200s render timeouts. Run `npm run setup -- --host <agent>` or open `/mcp-hub`:

<p>
  <a href="#codex-setup"><img src="docs/assets/readme/agents/codex-badge.svg" width="138" height="32" alt="Codex CLI" /></a>&nbsp;&nbsp;
  <a href="#claude-setup"><img src="docs/assets/readme/agents/claude-code-badge.svg" width="138" height="32" alt="Claude Code" /></a>&nbsp;&nbsp;
  <a href="#antigravity-setup"><img src="docs/assets/readme/agents/antigravity-badge.svg" width="138" height="32" alt="Antigravity" /></a>&nbsp;&nbsp;
  <a href="#deepseek-setup"><img src="docs/assets/readme/agents/deepseek-badge.svg" width="138" height="32" alt="DeepSeek TUI / Harness" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/workbuddy-badge.svg" width="138" height="32" alt="WorkBuddy" /></a>
</p>
<p>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/opencode-badge.svg" width="138" height="32" alt="OpenCode" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/hermes-badge.svg" width="138" height="32" alt="Hermes" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/gemini-badge.svg" width="138" height="32" alt="Gemini CLI" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/grok-build-badge.svg" width="138" height="32" alt="Grok Build" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/kimi-badge.svg" width="138" height="32" alt="Kimi CLI" /></a>
</p>
<p>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/cursor-badge.svg" width="138" height="32" alt="Cursor Agent" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/qwen-badge.svg" width="138" height="32" alt="Qwen Code" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/qoder-badge.svg" width="138" height="32" alt="Qoder CLI" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/copilot-badge.svg" width="138" height="32" alt="GitHub Copilot" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/pi-badge.svg" width="138" height="32" alt="Pi" /></a>
</p>
<p>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/kiro-badge.svg" width="138" height="32" alt="Kiro CLI" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/kilo-badge.svg" width="138" height="32" alt="Kilo" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/vibe-badge.svg" width="138" height="32" alt="Mistral Vibe" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/reasonix-badge.svg" width="138" height="32" alt="Reasonix" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/aider-badge.svg" width="138" height="32" alt="Aider" /></a>
</p>
<p>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/devin-badge.svg" width="138" height="32" alt="Devin" /></a>&nbsp;&nbsp;
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/trae-badge.svg" width="138" height="32" alt="Trae CLI" /></a>
</p>

- <a id="codex-setup"></a>**Codex CLI**: `npm run setup -- --host codex` (or `http://127.0.0.1:41730/mcp` + `tool_timeout_sec = 1200`)
- <a id="claude-setup"></a>**Claude Code**: `npm run setup -- --host claude`, then `/mcp`
- <a id="antigravity-setup"></a>**Antigravity**: `npm run setup -- --host agy`
- <a id="deepseek-setup"></a>**DeepSeek (DSH) / WorkBuddy / ChatGPT**: `npm run setup -- --host deepseek|workbuddy|chatgpt` or copy from `/mcp-hub`

<a id="manual-mcp"></a>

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

### 28 Headless MCP Tools

| Group | Tools | Purpose |
| --- | --- | --- |
| **Projects & Doctor (6)** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_list_canvases`, `opentv_create_canvas` | FFmpeg/provider diagnostics, projects & canvas tabs |
| **Canvas Graph (8)** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | Node CRUD, take switching, atomic DAG batch build & locks |
| **Assets & QA (4)** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | Direct file import, entity/voice extraction & FFprobe QA |
| **Execution & Models (6)** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | Single-shot/DAG execution, async jobs & 631+ models |
| **Mastering & Templates (4)** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | FFmpeg stitching + SRT mux, `.opentv.zip` & templates |

### Tech Stack & Source Map

| Layer | Core Stack | Entry Points |
| --- | --- | --- |
| **Studio UI** | React 19, TypeScript 5.9, Vite 6, `@xyflow/react`, Zustand | [`web/src/App.tsx`](web/src/App.tsx) · [`CanvasWorkspace.tsx`](web/src/components/canvas/CanvasWorkspace.tsx) |
| **Backend & FFmpeg** | Node.js 22.18+, Hono 5, SSE, FFmpeg / FFprobe | [`server/index.ts`](server/index.ts) · [`server/media/ffmpeg.ts`](server/media/ffmpeg.ts) |
| **Model Gateway** | OpenDesign Go (`vela`) + AtlasCloud / Fal / WaveSpeed | [`server/providers/`](server/providers/) · [`shared/model-presets.ts`](shared/model-presets.ts) |
| **MCP & Desktop** | `@modelcontextprotocol/sdk` + Electron Sidecar | [`mcp/index.ts`](mcp/index.ts) · [`desktop/src/main.ts`](desktop/src/main.ts) |

<a id="community"></a>

## 🤝 Build OpenTV Together

Contributions welcome across drama/ad templates ([`server/projects/templates.ts`](server/projects/templates.ts)), craft Skills ([`skills/`](skills/)), local GPU / BYOK adapters ([`server/providers/`](server/providers/)), and Feishu / Notion / 3D bridge plugins.

[Open an Issue](https://github.com/nexu-io/opentv/issues) · [Discord](https://discord.com/invite/M7NnHS9gNa) · [@OpenDesignHQ](https://x.com/OpenDesignHQ) · [@OpenDesignDevs](https://x.com/OpenDesignDevs)

**OpenDesign Open-Source Family:** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenTV**

<a id="acknowledgements"></a>

## 🙏 Acknowledgements

| Project | License | Role |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | Shared model gateway, Electron sidecar, BYOA & MCP foundation |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** · **[MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)** · **[FFmpeg](https://ffmpeg.org/)** | MIT / LGPL | Infinite canvas graph, 22-agent MCP protocol & local mastering |
| **[Toonflow-app](https://github.com/HBAI-Ltd/Toonflow-app)** · **[WaooWaoo](https://github.com/waooAI/waoowaoo)** · **[BeefTV](https://github.com/glanderness/BeefTV)** · **[Nomi](https://github.com/aqm857886159/Nomi)** · **[open-ai-canvas](https://github.com/ddcat-ai/open-ai-canvas)** · **[infinite-canvas](https://github.com/basketikun/infinite-canvas)** · **[video-canvas](https://github.com/zaylora/video-canvas)** | Community Ref | Inspiration across drama/comic pipelines, canvas & storyboard UX ([`docs/REFERENCES.md`](docs/REFERENCES.md)) |

### Community Creator Credits & Copyright Notice

Special thanks to the creators and channels who publicly shared their inspiring AI short dramas, motion comics, and creative shorts across Bilibili, Douyin, Xiaohongshu, YouTube, and X:

- **博仙汤剧馆** ([*Full Moon Rules*](https://www.bilibili.com/video/BV1H4kHzpEX3/)) · **小团长安铺子** ([*Fu Chun Xing*](https://www.bilibili.com/video/BV1m5CXzREZJ/)) · **Ziv生成中** ([*Cat's Eye*](https://www.bilibili.com/video/BV18pxw6xE64/)) · **Beichen_** ([*Someone's Still Here*](https://v.douyin.com/pWD83bRcOo8/)) · **大壮二壮动漫馆** ([*Orange Cat Doudou*](https://www.bilibili.com/video/BV1PgVR6wE9S/)) · **泥头葵的小世界** ([*Spring Breeze*](https://www.xiaohongshu.com/explore/6b019327000000001601a010)) · **理想de梁 (@XLiang5699)** ([AI Alien Commerce Ad](https://x.com/XLiang5699/status/2132288961095864698)) · **红果短剧圈** · **籽籽漫剧场** · **盛世短剧**.

> **Copyright Notice**: The community works above are featured solely as inspiration with external links to their original posts; OpenTV does not host or copy third-party media, and all copyrights remain with the original creators. If any creator would like to update attribution, edit links, or request removal, please [open an Issue](https://github.com/nexu-io/opentv/issues) and we will address it promptly.

## Contributors

<a href="https://github.com/nexu-io/opentv/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nexu-io/opentv&amp;max=500&amp;columns=20&amp;anon=1" alt="OpenTV Contributors" />
</a>

## Star History

<a href="https://www.star-history.com/#nexu-io/opentv&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date&amp;theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
    <img alt="OpenTV Star History" src="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
  </picture>
</a>

## License

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
