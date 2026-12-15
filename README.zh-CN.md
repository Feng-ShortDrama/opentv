<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenTV"></p>

<p align="center"><strong>🎬 开源版 LibTV &amp; Higgsfield 替代品 — 1/10 成本直出短剧、漫剧与 AI 电影 ⚡</strong></p>

<p align="center">
  <img src="docs/assets/readme/opentv-hero.webp" width="100%" alt="OpenTV —— Higgsfield & LibTV 开源替代。用 22 个本地 AI Agent 与 1/10 成本多模态模型，在无限画布上一站式创作 9:16 短剧、漫剧与商业大片。">
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.zh-CN.svg" alt="Apache 2.0 许可证"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.zh-CN.svg" alt="OpenDesign 出品"></a>
</p>

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_zh"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go 模型订阅" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="加入 OpenTV Discord 社区" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="OpenDesign 官方 X 账号 @OpenDesignHQ" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="OpenDesign 开发者 X 账号 @OpenDesignDevs" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign 的 YouTube 频道" /></a>
</p>

<p align="center"><a href="#quick-start">⚡ 快速开始</a> · <a href="#agent-wall">🤖 支持的 Agent</a> · <a href="#showcase">🎬 模板与案例</a> · <a href="#features">✨ 核心能力</a> · <a href="#publish-monetize">🚀 发布与路线图</a> · <a href="#technical-guide">🛠️ 接入与 MCP</a> · <a href="#community">🤝 社区共建</a></p>

<div align="center">

[English](README.md) · **简体中文** · [日本語](README.ja.md) · [한국어](README.ko.md)

</div>

# 🎥 认识 OpenTV

**OpenTV** 是**开源、本地优先的 Higgsfield & LibTV 替代方案**——把 **GPT 6.3 Astra**、**Codex**、**Claude Code**、**DeepSeek** 或任意 22 个本地编程 Agent 变成一座全栈 AI Film、短剧与漫剧生产工作站。从一句话创意或小说原文出发，以 **1/10 制作成本**跑通**百万播放爆款短视频**与 **10 万美金级 AI 短剧**。

- 🚀 **用你自己的 Agent 执导整部作品、3D 运镜与成片（BYOA + Headless MCP）。** 通过 **Headless MCP 工具**，直接让 **Codex**、**Claude Code**、**DeepSeek（DSH）**、**Antigravity**、**WorkBuddy** 或 **GPT 6.3 Astra** 驱动环境自检、本地素材导入、剧本拆镜、纯 Rust **Sculta 3D** 白模分镜 + **A→B 3D 运镜录屏自动串联 HappyWan V2V 风格化重绘**、8 类节点无限画布 DAG（语义多端口、拖线建节点、过期追踪）、口型同步与 FFmpeg 字幕成片（零扫码、本地无并发限制、20 分钟长任务超时）。
- 🎬 **一键复刻模板、内置 3D 预设布景与电影工艺范例。** 开箱即带 **3 套完整样本工程**（`examples/`，含可一键导入的 `.opentv.zip`）、**8 套内置高热题材工作流模板**（依托 **Prism CMS + R2** 管线持续上线 **200+ 模板与 300+ 工艺 Skill**）以及 **5 套纯 Rust Sculta 3D 预设布景** —— 几分钟内完成换角色、换画风、换音色与出海本地化改版。
- 💰 **`$0` 本地 MiniMax H3 或 1/10 成本云端 → 打造百万播放爆款与 10 万美金短剧。** 一条命令部署**本地 MiniMax H3**（[`scripts/local-h3/`](scripts/local-h3/README.md)，支持实时分片下载速度与 ETA 进度追踪）实现 **`$0/s` 免费无限生视频**，或混搭云端 **MiniMax H3**（`$0.015/s`）、**HappyWan**（`$0.045/s` + V2V 风格重绘）、**MAGI-2**（`$0.080/s`）与 **Nano Banana 3**（`$0.017/张`），将 60 秒单集制作成本从 `$15–$50+` 直降至 **`~$1.50–$3.50`**。
- 💻 **本地桌面端、原生 DSH 5 卡片双屏插件与一套套餐同步 Agent。** 每个项目都是透明本地目录，`.opentv.zip` 便携包现已同步归档 Agent 对话历史；原生 **Electron 桌面端**内置自动同步 MCP、宿主状态矩阵与 `opentv://` 深度链接；**DeepSeek Harness（`DSH`）** 原生双屏插件提供 **5 张影院级行内卡片与人机协同确认工具**（[`integrations/dsh/`](integrations/dsh/README.md)）；可 **100% 免登录 BYOK** 直连 `631+` 模型，或一键登录 **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_zh)**（侧边栏实时余额展示 + 内置 `cc-switch` 风格 **Agent 模型切换器**）。

<a id="quick-start"></a> <a id="快速开始"></a>

## ⚡ 快速开始

环境要求：**Node.js `>= 22.18.0`** 与 **FFmpeg / FFprobe**（macOS 执行 `brew install ffmpeg`）。

### 💻 1. 启动 OpenTV 桌面客户端（macOS / Windows / Linux）

OpenTV 内置原生 **Electron 桌面客户端**（`desktop/`），自动托管本地引擎、支持原生文件夹选择与本地 CLI Agent 自动探测（预编译安装包将发布在 **[GitHub Releases](https://github.com/nexu-io/opentv/releases)**）：

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 🤖 2. 接入任意 22 个本地编程 Agent（BYOA）

查看 [`install.md`](install.md)，或一行命令写入宿主机配置（生成固定受管入口 `~/.opentv/run-mcp.mjs`、复制内置 Skill 并完成真实协议握手自检）：

```sh
npm run setup -- --host codex   # 可选：claude | agy | cursor | opencode | <agent>
npm run mcp:check
```

在 OpenTV Studio 运行时（`http://127.0.0.1:41730`），把 **Codex CLI**、**Claude Code**、**Antigravity**、**DeepSeek**、**Cursor**、**Gemini CLI** 或任意 MCP 客户端连到 `http://127.0.0.1:41730/mcp`（或使用 Stdio 命令 `npm run mcp`），直接发送指令即可出片：

```text
使用 OpenTV MCP 工具与 opentv://skills/short-drama 创建一部 9:16 赛博悬疑短剧，锁定角色与画风一致性，用 MiniMax H3 和 HappyWan 生成分镜视频，Gemini TTS 配音，并用 FFmpeg 导出带内嵌 SRT 字幕的 final.mp4。
```

### 🎭 3. 内置生产 Skill（4 套手册 + 5 个 MCP 资源）

接入的 Agent 可直接读取 [`skills/`](skills/) 中的 4 套工业级生产手册（同步暴露为 MCP Resources `opentv://skills/director`、`opentv://skills/short-drama`、`opentv://skills/comic-drama`、`opentv://skills/sculta-3d`，外加实时画布状态 `opentv://project/current/canvas`）：

- **`opentv-director`** —— 无限画布 DAG 自动搭建、角色实体锁与多版本管理规范。
- **`opentv-short-drama`** —— `9:16` 竖屏短剧黄金三秒节奏、多音色分配与 1/10 成本模型路由。
- **`opentv-comic-drama`** —— 小说原文拆镜、漫剧三视图风格锁定与动态化合成流程。
- **`opentv-3d-sculta`** —— 零 GPU 纯 Rust **Sculta** 3D 白模搭分镜（`front`/`left`/`right`/`iso`/`top`/`quad`）接入风格化关键帧与 `HappyWan` / `MAGI-2` / `H3 Ref2VA`。

### 🔋 4. 启动 OpenTV Studio、本地 MiniMax H3（`$0/s`）或原生 DSH 插件

```sh
# 本地源码启动 OpenTV Studio（浏览器模式）
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install
cp .env.example .env.local   # 填入 ATLASCLOUD_API_KEY（或在设置里一键登录 OpenDesign Go）
npm run build && npm start   # 打开 http://127.0.0.1:41730（热更新开发用 npm run dev）

# 可选：一键部署本地 MiniMax H3（$0/s 无限免费生视频，支持 FreeVideo / h3.c / ComfyUI）
node scripts/local-h3/doctor-h3.mjs
bash scripts/local-h3/setup-h3.sh   # Windows：scripts/local-h3/setup-h3.ps1

# 可选：一键启动 DeepSeek Harness (DSH) 原生双屏插件
node --experimental-strip-types integrations/dsh/start.ts
```

> **实验性 Agent 模型一键切换（`OPENTV_AGENT_MODELS=1`）：** 将本地 Agent（`Codex`、`Claude Code`、`Antigravity`、`Hermes`、`OpenCode`）切换到 OpenDesign Go 默认关闭；启动服务端时设置 `OPENTV_AGENT_MODELS=1` 即可体验。已生效的切换不受影响，随时可在 **设置 → 本地 Agent** 中还原原配置。使用 `npm run dev` 开发时，请通过本机 Vite 地址访问。

<a id="agent-wall"></a>

**支持 22 个本地 Agent（BYOA）** · [选择你的 Agent](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 真机成片案例、内置模板、3D 预设布景与全量开箱资源

OpenTV 开箱即内置 **3 套完整样本工程**（`examples/`，含可一键导入的 `.opentv.zip`）、**8 套一键复刻高热题材模板**（依托 **Prism CMS + R2** 管线持续扩容至 **200+ 模板与 300+ 工艺 Skill**）、**5 套纯 Rust Sculta 3D 预设布景**、**2 套影视光影声音练习**与 **4 套工业级导演 Skill** —— 全部纯本地可读可编辑，clone 即可直接拍片。

### 🎞️ 1. 真机端到端成片（动态预览、可播 MP4 与逐镜账单）

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="霓虹雨夜 Neon Rain — 9:16 赛博短剧真机实拍成片动图 $0.3383"></picture><br>
<strong>《霓虹雨夜 · Neon Rain》</strong> · <code>9:16 竖屏短剧 · 总价 $0.338 · 省 76%</code><br>
真机双镜成片动态预览：<code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg 字幕成片。<br>
<a href="examples/short-drama-neon-rain/final.mp4">观看 final.mp4</a> · <a href="examples/short-drama-neon-rain/canvases/canvas-1.canvas.json">画布 DAG</a> · <a href="examples/short-drama-neon-rain/cost-report.json">逐镜账单 →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="赛博长安 Cyber Chang'an — Codex CLI 端到端执导 16:9 国风漫剧成片动图"></picture><br>
<strong>《赛博长安 · Cyber Chang’an》</strong> · <code>16:9 国风漫剧 · 总价 $0.614 · Codex CLI</code><br>
由本地 <strong>Codex CLI</strong> 读取故事原文自动执导：<code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → <code>Gemini TTS</code> → FFmpeg。<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">观看 final.mp4</a> · <a href="examples/comic-drama-cyber-changan/canvases/canvas-1.canvas.json">画布 DAG</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">逐镜账单 →</a>
</td>
</tr>
</table>

### 🧊 2. 纯 Rust Sculta 3D 白模 → V2V 实景成片 & 首页模板墙

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/readme/showcase/sculta-3d-to-cinema.webp" width="100%" alt="纯 Rust Sculta 3D 白模 1:1 机位还原赛博雨夜实景成片"><br>
<strong>纯 Rust Sculta 3D 白模 → 1:1 机位与 V2V 风格化重绘</strong> · <code>38ms 零 GPU · stage3d</code><br>
零 GPU 毫秒级生成精准焦段 <code>.glb</code> 3D 白模，支持直接录制 <strong>A→B 3D 运镜 MP4</strong> 并自动串联 <strong>HappyWan V2V</strong> 重绘或 <code>Nano Banana 3</code> → <code>MiniMax H3</code>。<br>
<a href="skills/opentv-3d-sculta/SKILL.md">Sculta 3D 手册</a> · <a href="examples/sets/README.md">5 套内置 3D 预设布景 →</a>
</td>
<td width="50%" valign="top">
<img src="docs/assets/home-flow-featured.png" width="100%" alt="OpenTV 首页内置精选短剧、漫剧、数字人与模型盲测模板墙"><br>
<strong>精选模板墙</strong> · <code>内置 8 套 · Prism CMS + R2 扩容至 200+</code><br>
覆盖竖屏短剧、国风仙侠漫剧、废土机甲、心理惊悚、数字人口播与双模型盲测，在首页直接预览成片或一键克隆完整多节点画布。<br>
<a href="templates/README.md">模板发布与 R2 管线 →</a>
</td>
</tr>
</table>

### 🎥 3. 独立短片工程包、5 套内置 3D 布景与影视工艺范例

<table width="100%">
<tr>
<td width="33.3%" valign="top">
<img src="examples/last-ferry/tape.webp" width="100%" alt="末班渡轮 — Sculta 3D 磁带道具转 35mm 胶片级实景特写"><br>
<strong>《末班渡轮 · Last Ferry》</strong><br>
<code>.opentv.zip · 手绘分镜 + Sculta 3D 道具</code><br>
含三格<a href="docs/assets/readme/stills/ferry-boards.webp">手绘铅笔分镜</a> + 原创 <a href="examples/last-ferry/cassette.sculta">cassette.sculta</a> 3D 磁带模型 → 实景悬疑短片关键帧。<br>
<a href="examples/last-ferry/README.md">制作拆解</a> · <a href="examples/last-ferry/last-ferry.opentv.zip">下载 ZIP 项目包 →</a>
</td>
<td width="33.3%" valign="top">
<img src="docs/assets/readme/stills/night-shift.webp" width="100%" alt="夜班 — 16mm 港式面馆纪录片声音与剪辑练习"><br>
<strong>《夜班 · Night Shift》</strong><br>
<code>16mm 纪录片 · 声音桥与剪辑练习</code><br>
凌晨港式面档光影与多轨环境声/动作声桥剪辑练习，附完整原始英文提示词记录。<br>
<a href="examples/sets/README.md#sound">声音练习</a> · <a href="docs/assets/readme/stills/README.md">原始提示词 →</a>
</td>
<td width="33.3%" valign="top">
<img src="docs/assets/readme/stills/signal.webp" width="100%" alt="信号 — 微缩定格 3D 动画与打光练习"><br>
<strong>《信号 · Signal》</strong><br>
<code>微缩 3D 动画 · 分镜悬念与环境光练习</code><br>
悬崖气象站微缩场景范例，演示分镜留白悬念、Blender/GLB 景别调度与 HDRI 光照对照。<br>
<a href="examples/sets/README.md#trailer">布景指南</a> · <a href="docs/assets/readme/stills/README.md">原始提示词 →</a>
</td>
</tr>
</table>

> **5 套内置 Sculta 3D 预设布景（含可下载 `.glb` 与机位练习，见 [`examples/sets/`](examples/sets/README.md)）：** [`interior-stage-room`](examples/sets/interior-stage-room.png) · [`cyber-street-lamp`](examples/sets/cyber-street-lamp.png) · [`tang-pavilion-base`](examples/sets/tang-pavilion-base.png) · [`scifi-airlock-door`](examples/sets/scifi-airlock-door.png) · [`hero-prop-pedestal`](examples/sets/hero-prop-pedestal.png)

### 🧩 4. 更多开箱即用一键复刻模板（6 大高热题材）

<table width="100%">
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/xianxia-sword.jpg" width="100%" alt="青锋破云 — 9:16 仙侠动态漫剧模板"><br>
<strong>《青锋破云 · Cloudbreaker》</strong><br>
<code>9:16 仙侠漫剧 · 7 节点 · ~$0.26</code><br>
悬崖御剑 + 万剑归宗双镜动态漫（<code>NB3</code> + <code>GPT Image 2.5</code> → <code>H3</code> + <code>MAGI-2</code> + 配音）。<br>
<a href="web/src/data/featuredCases.ts">查看工作流定义 →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/twist-revenge.jpg" width="100%" alt="黑卡归来 — 9:16 都市反转爽剧模板"><br>
<strong>《黑卡归来 · Black Card Reveal》</strong><br>
<code>9:16 反转爽剧 · 7 节点 · ~$0.24</code><br>
黄金 3 秒宴会厅钩子 + 亮牌反转特写（<code>NB3</code> → <code>H3</code> + <code>HappyWan</code> + 强冲突对白）。<br>
<a href="web/src/data/featuredCases.ts">查看工作流定义 →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/mecha-wasteland.jpg" width="100%" alt="铁穹纪元 — 16:9 废土机甲科幻漫剧模板"><br>
<strong>《铁穹纪元 · Iron Dome》</strong><br>
<code>16:9 废土机甲 · 5 节点 · ~$0.20</code><br>
宽银幕重型机甲定妆 + 沙暴低角度推镜 + <code>ElevenLabs SFX</code> 机甲轰鸣混音。<br>
<a href="web/src/data/featuredCases.ts">查看工作流定义 →</a>
</td>
</tr>
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/midnight-call.jpg" width="100%" alt="午夜来电 — 9:16 心理惊悚微短剧模板"><br>
<strong>《午夜来电 · Midnight Call》</strong><br>
<code>9:16 心理惊悚 · 5 节点 · ~$0.14</code><br>
末班地铁冷光闪烁推镜 + 倒影悬疑低语配音 + 竖屏 1080p 成片合成。<br>
<a href="web/src/data/featuredCases.ts">查看工作流定义 →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/digital-lipsync.jpg" width="100%" alt="数字人口型同步与带货播报模板"><br>
<strong>数字人口型同步播报</strong><br>
<code>9:16 主播口播 · 5 节点 · ~$0.18</code><br>
单张形象照 + 脚本 → 自然动态底片 + <code>Gemini TTS</code> + <code>VEED Lip-Sync</code> 精准对口型。<br>
<a href="templates/workflows/tpl-digital-human-lipsync/template.json">模板 JSON →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/ab-compare.jpg" width="100%" alt="MiniMax H3 vs HappyWan 同镜双模型 A/B 盲测模板"><br>
<strong>H3 vs HappyWan 同镜盲测</strong><br>
<code>1/10 成本对照 · 4 节点 · ~$0.31</code><br>
单张首帧并行分叉跑 <code>MiniMax H3</code> 与 <code>HappyWan</code>，同镜量化动态质量与单秒成本。<br>
<a href="templates/workflows/tpl-ab-compare-h3-happywan/template.json">模板 JSON →</a>
</td>
</tr>
</table>

### 📦 5. 仓库内置全量资源清单（Clone 即得）

| 内置资源包 | 数量 | 目录位置 | 开箱可用内容 |
| --- | --- | --- | --- |
| **端到端样本工程** | **3 套完整工程** | [`examples/`](examples/) | 《霓虹雨夜》（`final.mp4` + 账单）、《赛博长安》（`final.mp4` + 账单）、《末班渡轮》（`.opentv.zip` + 分镜 + Sculta 3D 道具） |
| **内置 3D 布景与工艺练习** | **5 套 `.glb` + 2 范例** | [`examples/sets/`](examples/sets/README.md) · [`stills/`](docs/assets/readme/stills/README.md) | 5 套开箱即用的 Sculta 3D 预设场景与渲染图，《夜班》《信号》声音/打光练习与完整提示词库 |
| **一键复刻工作流模板** | **8 套本地 → 200+ R2** | [`featuredCases.ts`](web/src/data/featuredCases.ts) · [`templates/`](templates/README.md) | 本地内置 8 套多题材工作流；Prism CMS + R2 管线持续上线 **200+ 模板**，零 Git 仓库体积膨胀 |
| **导演与 3D 专项 Skill** | **4 套内置 → 300+ 生态** | [`skills/`](skills/) | `opentv-director`、`opentv-short-drama`、`opentv-comic-drama`、`opentv-3d-sculta`（同步暴露为 MCP 资源） |
| **Headless MCP 接口面** | **工具与资源** | [`server/mcp/tools.ts`](server/mcp/tools.ts) | 项目管理、角色实体锁、Sculta 3D、画布 DAG、实时预览交接（`opentv_open_preview`）、FFmpeg 导出与本地 H3 进度监控 |
| **Agent 与 IDE 集成** | **22 Agent + DSH 插件** | [`scripts/setup-mcp.ts`](scripts/setup-mcp.ts) · [`integrations/dsh/`](integrations/dsh/) | 桌面端自动同步 MCP、宿主状态矩阵、`opentv://` 深度链接，及 DeepSeek Harness 5 影院卡片 + HITL 原生双屏插件 |
| **视频与多模态模型网关** | **本地 H3（`$0/s`）+ 631+ 云端** | [`scripts/local-h3/`](scripts/local-h3/README.md) · [`server/providers/`](server/providers/) | 一键部署本地 MiniMax H3（`FreeVideo`/`h3.c`/`ComfyUI`）+ HappyWan V2V 重绘 + 免登录 BYOK 或 OpenDesign Go |

### 🖥️ 6. Studio 工作台核心界面

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV 无限画布工作台"><br>
<strong>无限画布 DAG</strong> · <code>8 类节点（含 Stage3D）· A/B 分支 · v1/v2 多版本</code><br>
可视化串联剧本、导演、3D 舞台、生图、视频、配音与剪辑节点，支持 50 步撤销重做与单节点实时费用追踪。
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenTV 分镜故事板与一致性锁定"><br>
<strong>故事板与一致性锁</strong> · <code>角色/画风锁定 · 多轨时间轴 · SRT 导出</code><br>
跨镜头锁死角色外观与画风，行内微调台词与音色，一键调用本地 FFmpeg 合成 1080p 成片。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/export-video.png" width="100%" alt="OpenTV 本地 FFmpeg 成片导出弹窗"><br>
<strong>本地 FFmpeg 一键导出成片</strong> · <code>1080p H.264 + AAC · 音轨混音 · .opentv.zip</code><br>
行内预览全部串联分镜并直接导出 1080p 成片或发回剪辑节点，全程本地零算力费。
</td>
<td width="50%" valign="top">
<img src="docs/assets/changan-quick-edit.png" width="100%" alt="OpenTV 模板复用后快捷改剧本、角色与运镜浮条"><br>
<strong>模板复用快捷微调</strong> · <code>改故事 · 换角色与画面 · 调运镜</code><br>
一键复刻模板后直接通过悬浮快捷栏改写剧情、替换角色与运镜参数，几分钟出二创成片。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/agent-mentions.png" width="100%" alt="OpenTV BYOA Agent 侧边栏与 @ 引用"><br>
<strong>BYOA Agent 协作栏</strong> · <code>@模型 · @节点 · @素材 精准引用</code><br>
用自然语言直接操控整张画布并实时流式查看工具调用，支持停靠侧边栏或拖拽悬浮窗。
</td>
<td width="50%" valign="top">
<img src="docs/assets/usage-analytics.png" width="100%" alt="OpenTV 10 倍降本与消耗统计面板"><br>
<strong>10 倍降本与用量统计</strong> · <code>真实账单 vs 旗舰基准</code><br>
按项目与按模型实时汇总生图、视频、音频和文本消耗，直观展示省下的每一笔制作预算。
</td>
</tr>
</table>

<details>
<summary><strong>展开查看另外 4 张工作台截图与全部内置模板清单（浅色模式、模型供应商、本地 Agent、悬浮窗）</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-models.png" width="100%" alt="双模模型管理"><br><strong>双模模型管理</strong> · 支持 OpenDesign Go 一键登录，以及 AtlasCloud（631+）、Fal、WaveSpeed 与自定义 BYOK 接入。</td>
<td width="50%" valign="top"><img src="docs/assets/settings-agents.png" width="100%" alt="本地 CLI Agent 自动探测"><br><strong>本地 CLI Agent 自动探测</strong> · 自动发现 Codex、Antigravity、Claude Code、OpenCode、Gemini CLI 与 Cursor。</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/agent-floating.png" width="100%" alt="悬浮 Agent 窗口"><br><strong>悬浮 Agent 窗口</strong> · 支持右侧停靠、自由拖拽悬浮与全屏沉浸画布三种布局切换。</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="浅色主题工作台"><br><strong>浅色主题工作台</strong> · 无限画布、故事板与设置中心完整适配深/浅双色主题。</td>
</tr>
</table>

| 模板 ID | 题材与场景 | 画幅 | 工作流管线 |
| --- | --- | --- | --- |
| `tpl-short-drama-9x16` | 都市悬疑短剧 | `9:16` | 梗概 → AI 导演 → `Nano Banana 3` → `MiniMax H3 Dev` + `Gemini TTS` → FFmpeg |
| `tpl-comic-changan-16x9` | 国风赛博漫剧 | `16:9` | 剧本 → `GPT Image 2.5` + `Nano Banana 3` → `MiniMax H3` + `MAGI-2` + `Gemini TTS` → FFmpeg |
| `tpl-digital-human-lipsync` | 数字人口播与 UGC 广告 | `9:16` | 形象照 → `MiniMax H3 Dev` + `Gemini TTS` → `VEED Lip-Sync ($0.013)` → FFmpeg |
| `tpl-ab-compare-h3-happywan` | 1/10 成本 Video Arena 同镜对比 | `9:16` | 单关键帧分叉至 `MiniMax H3 Dev ($0.015/s)` 与 `HappyWan ($0.045/s)` |
| *自定义模板* | 任意画布沉淀为模板 | 任意 | 点击顶部 **存为模板**，将已跑通的爆款工作流一键沉淀供全团队复刻 |

</details>

<a id="features"></a>

## ✨ 核心能力

<p align="center">
  <img src="docs/assets/readme/architecture-flow.webp" width="100%" alt="OpenTV 全链路架构图：一套套餐打通 22 个本地编程 Agent、Headless MCP 工具、含 Rust Sculta 3D 的无限画布 DAG、本地 MiniMax H3（$0/s）、631+ 1/10 成本多模态模型与本地 FFmpeg 成片交付">
</p>

### 🧠 1. 一套套餐打通本地 Agent + 无限画布掌控（Video-as-Code）

OpenTV 将**可复用的分镜生产 DAG 与角色实体表**和**具体剧本、角色、画风**解耦，同时保留可视化单节点精调与 Headless 级本地 Agent 批量自动化：

- 📁 **每部作品都是清晰可读的本地工程目录**：`project.json`（元数据与 `StoryEntity[]`）、`canvases/*.canvas.json`（含 `stage3d` 的 8 类节点、连线、`takeHistory`、`consistencyLock` 与 SHA-256 乐观锁 `canvasRevision`）、`assets/{3d,characters,images,videos,audio,scripts}/` 以及 `sessions/*.json`。
- 🎛️ **单节点精调 + Headless MCP 无并发限制批量生产**：支持语义多端口、拖线建节点、快速连线、过期状态追踪、行内 `@` 引用芯片与执行前多模态入参校验；告别闭源云端单并发 `429` 排队瓶颈，先让编程 Agent 自动搭 3D 场景与 12 镜工作流并发出片，再随时点选任意单镜在悬浮参数坞精调模型、运镜或配音。
- 🔀 **内置 `cc-switch` 式 Agent 模型一键切换（`server/agent-models/`）**：登录 **OpenDesign Go**（侧边栏实时余额展示 + 首次运行向导）即可解锁 1/10 成本多模态模型，并在**设置**中通过原子事务一键写入本地 **Codex CLI、Claude Code、Antigravity、Hermes 与 OpenCode**（亦完全支持 **100% 免登录 BYOK**）。

| 对比维度 | 闭源 SaaS 视频平台（LibTV / Higgsfield / OpenArt） | OpenTV |
| --- | --- | --- |
| **Agent 架构** | 仅限平台内置助手 | **BYOA + Headless MCP** —— GPT 6.3 Astra / Codex / Claude Code / 原生 **DSH** 5 卡片插件 / WorkBuddy |
| **任务并发与批量出片** | 云端严格单并发排队（频繁 `HTTP 429`） | **本地调度不锁并发** + 执行前入参校验 + BYOK 多厂商路由 + `canvasRevision` 乐观锁 |
| **模型与成本** | 平台积分体系（单集 `~$15–$50+`） | **本地 MiniMax H3（`$0/s`）** + **BYOK**（631+ 模型）+ **OpenDesign Go**（**单集 `~$1.50–$3.50`**） |
| **Agent + 多模态套餐打通** | 编程 Agent 与视频积分分开付费 | **内置 Agent 模型切换器**：原子写入 Codex / Claude Code / Antigravity / Hermes / OpenCode |
| **3D 白模空间分镜与 V2V** | 闭源黑盒或无支持 | **纯 Rust Sculta 3D**（`Stage3DNode` + 5 套预设布景）+ **A→B 3D 运镜录屏 → HappyWan V2V 自动重绘** |
| **画布与资产主权** | 时间轴与素材托管在云端 | **8 类节点 DAG**（`@xyflow/react`）+ 本地真实文件夹 + `.opentv.zip` + 本地 **FFmpeg** `.srt` |
| **开源与形态** | 闭源 SaaS | **Apache-2.0 完全开源** + 原生 Electron 桌面端 |

**直接在接入的 Agent 中试试这些指令：**

```text
# 1. 一键制作 9:16 竖屏爆款短剧（含角色锁定与内嵌字幕）
调用 opentv_create_project 与 opentv_extract_entities 创建一部 9:16 赛博雨夜侦探短剧。锁定角色与画风一致性，使用 google/nano-banana-3/text-to-image 生成关键帧，使用 minimax/h3-developer/image-to-video 与 alibaba/happywan/image-to-video 渲染 5 秒分镜，用 google/gemini-2.5-flash-tts 配音，最后合成带 SRT 字幕的 final.mp4。
```

```text
# 2. 小说章节直出 16:9 国风赛博漫剧
读取 assets/scripts/ 下的故事章节，提取角色与场景并分配 Fenrir、Kore、Puck 音色，使用 openai/gpt-image-2.5-flare/text-to-image 与 google/nano-banana-3/text-to-image 绘制漫剧画格，用 sand-ai/magi-2/image-to-video 生成动态镜头并输出 16:9 成片。
```

```text
# 3. 1/10 成本 Video Arena：同镜双模型盲测（H3 vs HappyWan）
使用 tpl-ab-compare-h3-happywan 模板在雨夜霓虹关键帧上同时运行 minimax/h3-developer/image-to-video ($0.015/s) 与 alibaba/happywan/image-to-video ($0.045/s)，并在积分与成本面板对比动态表现与花费。
```

<a id="model-wall"></a> <a id="cost-models"></a>

### 💸 2. 全栈 1/10 成本多模态模型墙（BYOK + OpenDesign Go）

一部能跑出百万播放的短剧或漫剧，需要编剧模型、一致性分镜绘图、高性价比动态视频、旗舰演戏镜头、精准口型同步与多音色配音协同配合。OpenTV 将 **631+ 实时多模态模型** 原价直连到你的无限画布：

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

| 制作环节 | 1/10 成本主力推荐 | 旗舰与特种扩展选项 |
| --- | --- | --- |
| **📝 剧本拆镜、导演与选角 LLM** | `DeepSeek V4.1 Flash`（`$0.14/1M tok`）、`MiMo V2.6 Pro` | `GPT 6.3 Astra Codex`、`Claude`、`Gemini` |
| **🖼️ 关键帧、漫剧画格与角色三视图** | `GPT Image 2.5 Flare`（`$0.003/张`）、`Nano Banana 3`（`$0.017/张`） | `GPT Image 2.6`、`Seedream 5.5`、`FLUX`、`Image Upscaler` |
| **🎬 分镜视频与角色表演** | **本地 MiniMax H3**（`$0/s` GPU）、`MiniMax H3 Dev`（`$0.015/s`）、`HappyWan`（`$0.045/s`） | `MAGI-2`（`$0.08/s`）、`Kling 3.0 / 4.5`、`Seedance 2.5`、`Veo` |
| **👄 口型同步、Ref2V、续写与超分** | `VEED Lip-Sync`（`$0.013`）、`Video Upscaler`（`$0.018`） | `Sync Lip-Sync v3`、`H3 Ref2V`、`HappyWan Extend`、`FLUX 首尾帧` |
| **🎙️ 多角色配音、音效与配乐** | `Gemini 2.5 Flash TTS`（`$0.004`）、`ElevenLabs SFX v3` | `ElevenLabs v3 / Music v2`、`BytePlus Seed Speech`、`Suno` |
| **🧊 3D 白模分镜与成片剪辑** | **Sculta** 纯 Rust 3D（`stage3d` + `.glb`）与本地 **FFmpeg**（`1080p` SRT，`$0`） | 交互式 3D 演播厅自由取景 + **路线图：** Blender Computer-Use 桥接 |

#### 📊 10 倍降本单集预算与本地无并发限制对比

<p align="center">
  <img src="docs/assets/readme/cost-arena-chart.webp" width="100%" alt="OpenTV AI 视频单秒成本对比与 60 秒短剧单集预算可视化（对比 Artlist、Runway、OpenArt、Higgsfield 与 Seedance 2.5）及本地无并发限制优势">
</p>

<details>
<summary><strong>展开查看完整单秒比价表与 52 款精选模型 / 别名（实时同步 AtlasCloud 631+ 目录）</strong></summary>

| 方案 / 平台 | 代表模型 | 参考单秒价格 | 60 秒单集预算 |
| --- | --- | --- | --- |
| **海外云端旗舰平台**（公开参考） | Artlist / Runway 旗舰视频 | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **闭源画布视频平台**（公开参考） | Higgsfield / OpenArt 积分档位 | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **纯旗舰 API 直连基准** | `bytedance/seedance-2.5`（I2V） | `$0.125/s` | `~$8.50` |
| **OpenTV 标准混搭** | `alibaba/happywan` · `sand-ai/magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenTV 1/10 价混搭** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/张`** | **`~$1.50 – $3.50`** |
| **OpenTV 本地 H3**（已上线） | 一键部署本地 MiniMax H3（`FreeVideo` / `h3.c` / `ComfyUI`） | **`$0 / s`（本地算力）** | **`$0` 推理费** |

完整配置位于 [`shared/model-presets.ts`](shared/model-presets.ts)，内置 `h3`、`h3-dev`、`happywan`、`magi2`、`kling4.5`、`seedance`、`nano-banana-3`、`lipsync`、`upscale-image`、`upscale-video`、`extend`、`ref2v`、`first-last` 等快捷别名：

| 模态 | 模型 ID | 单价 | 档位 | 适用场景 |
| --- | --- | --- | --- | --- |
| **视频** | `minimax/h3-developer/image-to-video` | **`$0.015/s`** | `1/10价` | 批量分镜出片（比 Seedance 2.5 便宜 8.3 倍） |
| **视频** | `minimax/h3-max-turbo/image-to-video` | **`$0.024/s`** | `1/5价` | 高速清晰图生视频 |
| **视频** | `minimax/h3/image-to-video` · `h3-fast/reference-to-video` | **`$0.038–$0.044/s`** | `高性价比` | 稳定短剧镜头与角色一致 `Ref2V` |
| **视频** | `alibaba/happywan/image-to-video` · `video-extend` | **`$0.045/s`** | `高性价比` | 强表演力镜头、`Ref2V`、首尾帧与镜头续写 |
| **视频** | `sand-ai/magi-2/image-to-video` | **`$0.080/s`** | `标准` | 长时序物理运动与动作连贯性 |
| **视频** | `kwaivgi/kling-v3.0-pro/image-to-video` | **`$0.095/s`** | `标准` | 电影级运镜与首尾帧过渡 |
| **视频** | `veed/lipsync` · `sync/lipsync-v3` | **`$0.013` / `$0.22`** | `高性价比` / `旗舰` | 音频驱动角色口型同步 |
| **视频** | `atlascloud/video-upscaler` | **`$0.018/次`** | `高性价比` | 时序一致 HD/4K 视频超分 |
| **图片** | `openai/gpt-image-2.5-flare/text-to-image` | **`$0.003/张`** | `1/10价` | 极低成本分镜草图与漫剧画格 |
| **图片** | `google/nano-banana-3/text-to-image` · `edit` | **`$0.017/张`** | `高性价比` | 高一致性角色定妆与多图参考改图 |
| **文本 / Agent** | `deepseek-ai/deepseek-v4.1-flash` | **`$0.14 / 1M tok`** | `1/10价` | 双语分镜剧本、实体提取与导演台推理 |
| **音频** | `google/gemini-2.5-flash-tts` · `elevenlabs/sfx-v3` | **`$0.004–$0.010`** | `高性价比` | 多角色配音（`Zephyr`/`Puck`/`Kore`/`Fenrir`）、音效与配乐 |

</details>

> OpenTV 本地开源栈不收取任何软件订阅费。你可以在 **设置 → 模型供应商** 填入自有 Key（AtlasCloud、Fal、WaveSpeed、OpenRouter、OpenAI 兼容接口、ComfyUI），或一键接入 **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_zh)** 统一多模态订阅。

### 🎞️ 3. 自动化制作闭环 —— 角色一致锁、多版本回溯与 FFmpeg 成片交付

OpenTV 将生成式视频纳入可复现、可调试的工程化管线：

1. 🎭 **自动剧本拆镜与角色选角（`opentv_extract_entities`）** —— 从小说或大纲自动提取持久化 `StoryEntity[]` 角色、场景、道具，并绑定差异化配音音色。
2. 🔒 **角色与画风一致性锁定** —— 将锁定的视觉特征、色彩基调与参考帧自动注入下游所有生图与视频节点（`Nano Banana 3 Edit` + `Ref2V`）。
3. 🔀 **同镜 A/B 分支、`v1/v2` 版本历史与任务实时取消** —— 同一镜头可并排跑多模型对比，随时切换历史版本并通过 `AbortController` 优雅中止运行中的任务。
4. 📋 **故事板模式与多轨时间轴** —— 按镜头顺序审片、行内编辑台词和音色，并对齐视频轨、对白 TTS 轨与 BGM/SFX 音轨。
5. 🎬 **本地确定性 FFmpeg 成片合成（`opentv_stitch_video`）** —— 自动统一 `9:16` / `16:9` 分辨率与帧率、混音并导出带内嵌 `mov_text` SRT 字幕的 `1080p` 成片及逐镜 `cost-report.json`。

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 端到端分发变现与产品路线图

让每一部作品都不止停留在画布里，而是以 **1/10 制作成本**跑通 **百万播放爆款** 与 **10 万美金级短剧 / 漫剧 / 信息流广告** 商业闭环：

| 环节 | 当前已支持 | 路线图（推进中） |
| --- | --- | --- |
| **200+ 爆款短剧与广告模板库** | **内置 8 套一键复刻模板** + **Prism CMS + R2** 零膨胀模板管线 + **任意画布一键存为模板** + `.opentv.zip` 便携归档（含对话历史） | **200+ 全球爆款短剧、漫剧与带货广告模板库**，覆盖中/英/日/韩主流市场（悬疑、仙侠、甜宠、吸血鬼/狼人、反转爽剧、UGC 带货） |
| **全球短视频与短剧平台分发** | 本地 FFmpeg 导出 `9:16` / `16:9` `1080p` 成片 + 内嵌 `mov_text` 与外挂 `.srt` 字幕 + 逐镜成本账单 | **一键多平台发布与中/英/日/韩本地化**，打通 **TikTok、YouTube Shorts、Instagram Reels、抖音、小红书、B 站、ReelShort、DramaBox** |
| **一套套餐同步 Agent 与原生 DSH** | **内置 `cc-switch` 式 Agent 模型切换器** + **桌面端自动同步 MCP、宿主状态矩阵与 `opentv://` 深度链接** + **原生 DSH 插件**（5 张影院卡片与 HITL）+ **Headless MCP 工具** | 扩展更多 Agent 预设、**WorkBuddy** 与 **ChatGPT** 云端连接器及团队凭证配置 |
| **3D 白模搭分镜与 V2V（纯 Rust Sculta）** | **已上线 `Stage3DNode` + 5 套内置 `.glb` 布景**（`examples/sets/`）+ **A→B 3D 运镜录屏自动串联 HappyWan V2V 风格重绘** + Sculta MCP 工具与 [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) | **Blender Computer-Use 桥接**、多角色骨骼绑定 3D 调度与社区扩展 3D 场景库 |
| **本地算力视频运行时（`$0/s` 推理）** | **已上线一键部署本地 MiniMax H3**（[`scripts/local-h3/`](scripts/local-h3/README.md)）：硬件自检、实时分片权重下载速度与 ETA（`opentv_local_h3_status`）、macOS/Win/Linux 安装脚本（`FreeVideo`、`h3.c`、`--mirror cn`）+ **ComfyUI / SGLang** | 多卡 GPU 任务池与更多本地开源视频模型 |
| **买量广告与 OpenGame 联动变现** | 内置 `tpl-digital-human-lipsync` 数字人口播模板（`VEED Lip-Sync $0.013`）+ 单画布多分支 A/B 出片 | **OpenTV × [OpenGame](https://github.com/nexu-io/opengame) 联动闭环** —— 一个创意同时产出爆款 9:16 买量短剧/UGC 矩阵与可玩游戏，直出 **TikTok Ads、Meta Reels、YouTube Ads、AppLovin** 投放素材 |
| **高级多模态 LLM / VLM 节点** | 独立 `text`、`script`、`director` LLM 节点 + 执行前多模态入参校验与按能力过滤模型列表 | **GPT 6.3 Astra 与 VLM 视频读帧节点** —— 自动逐帧质检穿帮与角色一致性、智能卡点剪辑、自动对轨字幕与失败镜头自动重拍闭环 |
| **Skill 市场与影视工业手册** | Headless MCP 工具 + **4 套内置生产 Skill**（通过 5 个 MCP Resources 暴露）+ 《末班渡轮》/《夜班》/《信号》工艺指南 | **OpenTV Skill 市场与 300+ 影视创作 Skill** —— 涵盖选角导演、微表情表演控制、电影镜头语言、影视调色、动作武指与短视频黄金三秒节奏 |
| **实时 Video Arena 与团队文档插件** | 画布同镜 A/B 对比、用量与节省统计、本地文件夹挂载与 `fs.watch` 实时热同步 | **多模型实时 Video Arena**（盲测画质与性价比排行榜）+ **飞书文档、Notion 与网文平台插件**，直接拉取剧本与设定集上画布 |

<a id="technical-guide"></a>

## 🛠️ Headless 接入配置与视频/3D MCP 工具

<a id="agent-setup"></a> <a id="choose-agent"></a>

### 🔌 接入你的本地 Agent（零扫码 · 独立 `/mcp-hub` 接入页）

OpenTV 作为 **100% 无头可编程本地视频与 3D 工作站**，通过受管 Stdio（`~/.opentv/run-mcp.mjs`）或本地 Streamable HTTP（`http://127.0.0.1:41730/mcp`）开放全套能力：**免扫码授权、本地文件一步导入无需机审、使用本机资源无人工并发限制、64 位 SHA-256 画布乐观锁防并发覆盖、默认 1200s（20 分钟）长视频超时**。

点击下方图标查看配置，或直接运行一行安装命令（`npm run setup -- --host codex|claude|agy|cursor|opencode|workbuddy|deepseek`，详见 [`install.md`](install.md)），也可以打开 Studio 左侧独立 **MCP** 页面（`/mcp-hub`）一键写入配置、浏览完整工具目录并运行真实协议握手自检（`npm run mcp:check`）：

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

- <a id="codex-setup"></a>**Codex CLI（`~/.codex/config.toml`）** · 执行 `npm run setup -- --host codex`，或添加 `[mcp_servers.opentv]` + `url = "http://127.0.0.1:41730/mcp"` + `tool_timeout_sec = 1200`。
- <a id="claude-setup"></a>**Claude Code（`.mcp.json`）** · 执行 `npm run setup -- --host claude`，或添加 `{"mcpServers":{"opentv":{"type":"http","url":"http://127.0.0.1:41730/mcp"}}}`，执行 `/mcp` 确认全部 OpenTV 工具已就绪。
- <a id="antigravity-setup"></a>**Antigravity（`~/.gemini/config/mcp_config.json`）** · 执行 `npm run setup -- --host agy`，或添加 `{"mcpServers":{"opentv":{"url":"http://127.0.0.1:41730/mcp","timeoutSeconds":1200}}}`。
- <a id="deepseek-setup"></a>**WorkBuddy、DeepSeek（DSH）、ChatGPT 及其他客户端** · 执行 `npm run setup -- --host workbuddy`（或 `deepseek` / `chatgpt`）生成受管入口，或在 Studio 独立 **MCP** 页面（`/mcp-hub` / `GET /api/mcp/config`）一键复制对应配置。

<a id="manual-mcp"></a>

#### ⚙️ 通用手动 Stdio MCP 配置（适用于所有支持 MCP 的客户端）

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

### 🔗 稳定接口

- Studio 默认端口 `41730` 发布后保持不变。可用 `PORT` 覆盖，`OPENTV_PORT` 优先级更高。桌面端优先尝试指定端口，端口占用时动态选择空闲端口。
- 已发布的 MCP 工具名和必填参数保持不变。扩展时只添加可选参数或新工具。[契约快照](tests/mcp-agent.test.ts) 覆盖 stdio 和 HTTP 两种传输方式下的全部 MCP 工具。
- 本地 MCP 保持同步调用语义。例如，`opentv_run_node` 和 `opentv_run_workflow` 会在本次调用中返回执行结果。
- **工作流接口变更**　调用 `opentv_run_workflow` 或 `POST /api/projects/:id/canvases/:cid/run` 时，局部执行传非空、不重复的 `nodeIds`，整图执行单独传 `all: true`。缺参、空数组或同时传两项都会被拒绝。Agent 任务结果未知时，先核实任务和服务商状态，再决定是否在 Studio 手动重新生成。
- 在 Studio 中，选中节点用于指明对象。要限制本轮可执行范围或指定媒体来源，请在发送前从菜单选择。绑定本轮的 MCP 若只返回摘要，可用返回的调用 ID 和偏移量调用 `readMore.tool` 指定的工具，分页取回详情。外部独立 MCP 可在执行时传 `requiredProviderId` 指定媒体来源。

### 🧰 Headless 视频、短剧与 3D 专用 MCP 工具

OpenTV 同时通过 Streamable HTTP（`/mcp`）与受管本地 Stdio（`~/.opentv/run-mcp.mjs`）暴露完整的无头项目、8 类节点画布编排、纯 Rust Sculta 3D 白模、本地 MiniMax H3 体检、资源导入、异步任务查询、FFprobe 质检与 FFmpeg 合成工具集：

| 分组 | MCP 工具 | 用途 |
| --- | --- | --- |
| **账号（2）** | `opentv_account_login`, `opentv_account_status` | [在浏览器中登录 OpenDesign](docs/MCP.md)，查询登录进度和自带密钥配置状态 |
| **项目与诊断（7）** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_open_preview`, `opentv_list_canvases`, `opentv_create_canvas` | 一键自检环境/FFmpeg/供应商就绪态，管理本地或挂载目录项目、打开 Studio 预览与多画布 Tab |
| **画布图谱编排（8）** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | 全画布或单节点详情（含 `takeHistory`）读取、切 take、原子批建 8 类节点 DAG（含 `stage3d`）与 SHA-256 乐观锁 |
| **资源管理与质检（4）** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | 本地文件一步导入 `assets/` 并挂节点、自动抽角色/场景/音色、调用 FFprobe 验收媒体可播性与规格 |
| **执行、任务与模型（6）** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | 运行单镜或全流程、查询/取消异步任务、检索 631+ 模型并附带实时 `inputContract` 参数约束 |
| **3D 空间分镜与本地 H3（4）** | `opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update`, `opentv_local_h3_status` | 调用外部纯 Rust **Sculta** 生成水密 `.glb` 与零 GPU 多视角白模图、更新 `stage3d` 机位并检测本地 MiniMax H3 显卡就绪态 |
| **成片导出与模板（4）** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | 本地 FFmpeg 归一化拼接混音与 SRT 字幕导出、打包 `.opentv.zip` 及一键实例化短漫剧模板 |

### 📚 内置生产 Skill 与 5 个 MCP 资源

接入的 Agent 可直接读取 [`skills/`](skills/) 目录下的 4 套手册或通过 MCP Resources 获取最新制作规范：

| Skill | MCP Resource | 适用场景 |
| --- | --- | --- |
| [`opentv-director`](skills/opentv-director/SKILL.md) | `opentv://skills/director` | 无限画布 DAG 编排、本地目录检查与多版本工作流控制 |
| [`opentv-short-drama`](skills/opentv-short-drama/SKILL.md) | `opentv://skills/short-drama` | `9:16` 竖屏短剧节奏、角色与音色锁定及 1/10 成本模型路由 |
| [`opentv-comic-drama`](skills/opentv-comic-drama/SKILL.md) | `opentv://skills/comic-drama` | 小说章节拆镜、风格化角色三视图与漫剧动态合成 |
| [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) | `opentv://skills/sculta-3d` | 纯 Rust **Sculta** 3D 白模搭景、6 大语义材质槽与多视角生视频空间锁定 |
| **实时画布快照** | `opentv://project/current/canvas` | 实时读取当前项目的完整画布节点、连线、角色表与素材清单 |

### 🏗️ 技术栈与源码导航

| 层级 | 核心技术 | 源码入口 |
| --- | --- | --- |
| **OpenTV Studio 界面** | React 19, TypeScript 5.9, Vite 6, `@xyflow/react` v12, `@base-ui/react`, Zustand | [`web/src/App.tsx`](web/src/App.tsx) · [`CanvasWorkspace.tsx`](web/src/components/canvas/CanvasWorkspace.tsx) · [`StoryboardView.tsx`](web/src/components/storyboard/StoryboardView.tsx) |
| **后端与 FFmpeg 引擎** | Node.js 22.18+, Hono 5, SSE EventBus, FFmpeg / FFprobe | [`server/index.ts`](server/index.ts) · [`server/workflows/executor.ts`](server/workflows/executor.ts) · [`server/media/ffmpeg.ts`](server/media/ffmpeg.ts) |
| **多模态与本地 H3 网关** | OpenDesign Go（`vela`）+ AtlasCloud（`631+`）+ Fal + WaveSpeed + 本地 H3（`FreeVideo`/`h3.c`/`ComfyUI`） | [`server/providers/`](server/providers/) · [`scripts/local-h3/`](scripts/local-h3/README.md) · [`shared/model-presets.ts`](shared/model-presets.ts) |
| **Agent 模型切换与 DSH** | 原子事务配置适配器（`codex`/`claude`/`agy`/`hermes`/`opencode`）+ DSH Cordis 双屏插件 | [`server/agent-models/`](server/agent-models/) · [`integrations/dsh/`](integrations/dsh/README.md) |
| **MCP 工具与本地 Agent** | `@modelcontextprotocol/sdk`（Stdio + `/mcp`）+ Rust Sculta 子进程桥接 + CLI 自动发现 | [`mcp/index.ts`](mcp/index.ts) · [`server/mcp/tools.ts`](server/mcp/tools.ts) · [`server/agents/discovery.ts`](server/agents/discovery.ts) |
| **桌面客户端** | Electron + 本地 Sidecar 引擎 + 原生文件夹选择器 + 自动更新 | [`desktop/src/main.ts`](desktop/src/main.ts) · [`desktop/electron-builder.yml`](desktop/electron-builder.yml) |

<details>
<summary><strong>展开查看开发规范文档与发布门禁命令</strong></summary>

- **设计文档与专题指南**：[`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) · [`docs/REFERENCES.md`](docs/REFERENCES.md) · [`docs/TEST_CASES.md`](docs/TEST_CASES.md) · [`desktop/README.md`](desktop/README.md) · [`scripts/local-h3/README.md`](scripts/local-h3/README.md) · [`integrations/dsh/README.md`](integrations/dsh/README.md)
- **开发代理提示**：在 `npm run dev` 模式下修改 Agent 模型配置时，请使用本地 Vite 地址，代理会保留浏览器的 `Host` 与 `Origin` 请求头以通过同源校验。

```sh
npm run typecheck && npx tsc -p desktop/tsconfig.json --noEmit
npm run build
npm test && npm run test:scenarios
npm run test:e2e
npm run verify:release   # 全量发布门禁：类型检查 + 构建 + 单测 + Chrome E2E + 密钥/路径脱敏检查
```

</details>

<a id="community"></a>

## 🤝 一起共建 OpenTV

欢迎贡献爆款短剧与带货广告模板、导演与影视风格 Skill、本地算力模型适配（MiniMax H3、ComfyUI、Blender / Rust Sculta）、多平台发布脚本或工作台体验优化：

| 贡献方向 | 建议包含内容 |
| --- | --- |
| **短剧、漫剧与广告模板** | 可复用的多节点画布 JSON 与角色实体定义，位于 [`server/projects/templates.ts`](server/projects/templates.ts) |
| **导演与影视工艺 Skill** | 聚焦单一工艺的 `SKILL.md` 手册，位于 [`skills/`](skills/)（选角、微表情、镜头语言、信息流钩子） |
| **模型与本地算力适配** | 新增 BYOK 供应商或本地 GPU 视频推理适配器，位于 [`server/providers/`](server/providers/) |
| **发布插件与 3D 桥接** | TikTok / 抖音 / DramaBox 导出工具、飞书 / Notion 文档插件，或 Blender / Sculta 3D 工作流连接器 |

[提交 Issue](https://github.com/nexu-io/opentv/issues) · [加入 Discord 社区](https://discord.com/invite/M7NnHS9gNa) · [关注 @OpenDesignHQ](https://x.com/OpenDesignHQ) · [关注 @OpenDesignDevs](https://x.com/OpenDesignDevs)

**OpenDesign 开源家族：** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenTV**

<a id="acknowledgements"></a>

## 🙏 开源致谢与版权声明

OpenTV 的诞生离不开开源 AI 创作工具、影视管线与编程 Agent 社区的共同积累（完整对标清单见 [`docs/REFERENCES.md`](docs/REFERENCES.md)）：

| 开源项目 | 许可证 | 借鉴与复用说明 |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | 同源 OpenDesign 开源底座：双模 `vela` + BYOK 模型网关、Electron Sidecar 架构、BYOA 本地 Agent 发现与 MCP 工具范式 |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** | MIT | 支撑多分支无限画布 DAG 编排的核心节点图引擎 |
| **[Model Context Protocol (MCP) SDK](https://github.com/modelcontextprotocol/typescript-sdk)** | MIT | 支撑 22 个本地编程与推理 Agent 通过 Stdio 和 Streamable HTTP 标准化接入 |
| **[FFmpeg](https://ffmpeg.org/)** | LGPL / GPL | 负责本地确定性视频归一化、多轨混音与 `mov_text` SRT 字幕封装 |
| **LibTV、BeefTV、Nomi、Toonflow-app、WaooWaoo 与无限画布开源社区** | 社区参考 | 深色影院无限画布体验、素材广场、悬浮参数控制坞、故事板交互与短剧管线启发 |

## 👥 贡献者

感谢每一位贡献代码、短剧模板、导演 Skill、反馈与建议的社区伙伴，完整名单见 [GitHub 贡献者列表](https://github.com/nexu-io/opentv/graphs/contributors)。

<!-- 仓库转为 Public 公开后可取消注释恢复 contrib.rocks 头像墙：
<a href="https://github.com/nexu-io/opentv/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nexu-io/opentv&amp;max=500&amp;columns=20&amp;anon=1" alt="OpenTV 贡献者" />
</a>
-->

## ⭐ Star 趋势

<a href="https://www.star-history.com/#nexu-io/opentv&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date&amp;theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
    <img alt="OpenTV Star 历史趋势" src="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
  </picture>
</a>

## 📄 开源协议

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
