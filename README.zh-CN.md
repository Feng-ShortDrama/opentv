<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenTV"></p>

<p align="center"><strong>Higgsfield &amp; LibTV 开源替代 —— 成本直降 10 倍，打造百万播放爆款与 10 万美金 AI 短剧</strong></p>

<p align="center">
  <img src="docs/assets/readme/opentv-hero.zh-CN.webp" width="100%" alt="OpenTV —— Higgsfield & LibTV 开源替代。用 22 个本地 AI Agent 与 1/10 成本多模态模型，在无限画布上一站式创作 9:16 短剧、漫剧与商业大片。">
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

<p align="center"><a href="#quick-start">快速开始</a> · <a href="#agent-wall">支持的 Agent</a> · <a href="#showcase">短剧与漫剧案例</a> · <a href="#features">核心能力</a> · <a href="#publish-monetize">全球平台与路线图</a> · <a href="#technical-guide">接入与 MCP</a> · <a href="#community">社区共建</a></p>

<div align="center">

[English](README.md) · **简体中文**

</div>

# 认识 OpenTV

OpenTV 是**开源、本地优先的 Higgsfield & LibTV 替代方案**，也是面向 **ReelShort、DramaBox、PineDrama、红果短剧** 等平台的**最佳开源短漫剧创作与观看工具——不仅能以 1/10 成本一站式制作，还能在本地影院直接追看与复刻**。

- 🚀 **原生 BYOA，用编程 Agent 执导整部短剧。** 通过 **28 个 Headless MCP 工具**，让 **GPT-6.3 Astra**（读帧 / 3D 理解 / 转字幕）、**Codex**、**Claude Code**、**DeepSeek（DSH）**、**Antigravity** 或 **WorkBuddy** 直接编排无限画布、生图生视频、配音口型同步与 FFmpeg 字幕成片。
- 🎬 **一键复刻爆款工作流。** 内置短剧、漫剧、数字人口型广告与同镜对比模板，几分钟完成换角色、换画风、换音色与多语种改版。
- 💰 **成本直降 10 倍，直通全球短剧变现市场。** 自由混搭 **MiniMax H3**、**HappyWan**、**MAGI-2** 与 **Nano Banana 3**，将 60 秒单集制作成本直降 10 倍，轻松跑通海内外爆款短剧与漫剧生产。
- 💻 **本地优先，不限并发。** 透明本地目录 + 原生 Electron 桌面端，支持 **100% 免登录 BYOK**（631+ 模型），或一键登录 **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_zh)** 统一调用前沿语言模型与多模态模型。

<a id="quick-start"></a> <a id="快速开始"></a>

## ⚡ 快速开始

环境要求：**Node.js `>= 22.18.0`** 与 **FFmpeg / FFprobe**（macOS：`brew install ffmpeg`）。

### 1. 启动原生桌面客户端（macOS / Windows / Linux）

内置原生 **Electron 客户端**（`desktop/`），自动托管本地引擎、支持原生文件夹选择与本地 CLI Agent 自动探测（预编译包将发布在 [GitHub Releases](https://github.com/nexu-io/opentv/releases)）：

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 2. 一行命令接入 22 个本地编程 Agent（BYOA）

自动写入宿主机配置、安装内置 Skill 并完成协议握手自检（详见 [`install.md`](install.md)，也可在 Studio `/mcp-hub` 页面一键配置）：

```sh
npm run setup -- --host codex   # 支持：claude | agy | cursor | opencode | workbuddy | deepseek
npm run mcp:check
```

接入后直接对你的 Agent 下指令：

```text
使用 OpenTV MCP 工具与 opentv://skills/short-drama 创建一部 9:16 赛博悬疑短剧，锁定角色与画风，用 MiniMax H3 和 HappyWan 生成分镜，Gemini TTS 配音，并用 FFmpeg 导出带内嵌 SRT 字幕的 final.mp4。
```

### 3. 内置生产 Skill

位于 [`skills/`](skills/)，同时暴露为 MCP Resources：
- **`opentv-director`**（`opentv://skills/director`）：无限画布 DAG 编排、角色锁与多版本管理。
- **`opentv-short-drama`**（`opentv://skills/short-drama`）：9:16 竖屏短剧黄金三秒节奏与 1/10 成本模型路由。
- **`opentv-comic-drama`**（`opentv://skills/comic-drama`）：小说拆镜、漫剧三视图风格锁定与动态合成。

### 4. 源码启动 Web Studio（浏览器模式）

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install
cp .env.example .env.local   # 填入 ATLASCLOUD_API_KEY（或在设置中登录 OpenDesign Go）
npm run build && npm start   # 访问 http://127.0.0.1:41730（开发热更新用 npm run dev）
```

<a id="agent-wall"></a>

**支持 22 个本地 Agent（BYOA）** · [选择你的 Agent](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 真机实拍案例与工作台预览

内置真机跑通的成片工程（[`examples/`](examples/)）与可复刻工作流模板（[`server/projects/templates.ts`](server/projects/templates.ts)），包含完整画布 DAG、逐镜成本账单与本地 FFmpeg 合成的 `final.mp4`。

### 真机成片案例

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="霓虹雨夜 Neon Rain — 9:16 赛博短剧成片动图"></picture><br>
<strong>《霓虹雨夜 · Neon Rain》</strong> · <code>9:16 短剧 · $0.338 · 省 76%</code><br>
<code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg。<br>
<a href="examples/short-drama-neon-rain/final.mp4">观看 final.mp4</a> · <a href="examples/short-drama-neon-rain/cost-report.json">逐镜账单 →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="赛博长安 Cyber Chang'an — 16:9 国风漫剧成片动图"></picture><br>
<strong>《赛博长安 · Cyber Chang’an》</strong> · <code>16:9 漫剧 · $0.614 · Codex CLI</code><br>
本地 <strong>Codex CLI</strong> 全自动执导：<code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → FFmpeg。<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">观看 final.mp4</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">逐镜账单 →</a>
</td>
</tr>
</table>

### 社区爆款灵感与可复刻骨架

以下精选来自 B 站、抖音、小红书、YouTube 与 X 的高口碑 AI 短剧、漫剧与带货案例，均附原作者署名与原帖直达链接，供创作者拉片学习与灵感参考：

| 赛道分类 | 代表作品 | 原作者 / 频道 | 可复刻骨架亮点 | 原片链接 |
| --- | --- | --- | --- | --- |
| **规则悬疑短剧** | 《圆月守则》（3 章） | **博仙汤剧馆** | 小区大逃杀 + 规则怪谈高留存结构 | [Bilibili →](https://www.bilibili.com/video/BV1H4kHzpEX3/) |
| **国风奇幻动画** | 《负春行》（6 分钟） | **小团长安铺子** | 东方志怪美学与电影级分镜节奏 | [Bilibili →](https://www.bilibili.com/video/BV1m5CXzREZJ/) |
| **脑洞反转短片** | 《猫眼》 | **Ziv生成中** | “预知未来”强钩子 + 极简反转叙事 | [Bilibili →](https://www.bilibili.com/video/BV18pxw6xE64/) |
| **治愈科幻短片** | 《这儿还有人》 | **Beichen_** | “外星人进村办手续”反差感治愈科幻 | [抖音 →](https://v.douyin.com/pWD83bRcOo8/) |
| **日更动物 IP** | 《橘猫豆豆的一家》 / 《瓦上春风》 | **大壮二壮动漫馆** · **泥头葵的小世界** | 固定萌宠角色一致锁 + 治愈日更短剧 | [Bilibili →](https://www.bilibili.com/video/BV1PgVR6wE9S/) · [小红书 →](https://www.xiaohongshu.com/explore/6b019327000000001601a010) |
| **红果连载漫剧** | 《悍妻进门，扶起一屋软骨头》 / 《七零：咱父女俩都是混子》 | **红果短剧圈** · **籽籽漫剧场** | 古装/年代重生逆袭爽剧连载节奏 | [YouTube 1 →](https://www.youtube.com/watch?v=sCGqQQA-B88) · [YouTube 2 →](https://www.youtube.com/watch?v=pAP9wrhug0E) |
| **AI 商业带货** | AI 外星人科普带货（单条 4 万单） | **理想de梁 (@XLiang5699)** | 猎奇抓停 + 扫描科普 + 商品自然植入 | [X 原帖 →](https://x.com/XLiang5699/status/2132288961095864698) |
| **短剧 × 游戏买量** | 《无尽冬日：我靠囤货躺赢》 | **盛世短剧** | 极寒末日建城买量套路（Game×TV 联动） | [YouTube →](https://www.youtube.com/watch?v=XdI-OqUMIFg) |

### Studio 核心界面

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV 无限画布工作台"><br>
<strong>无限画布 DAG</strong> · 7 类节点、A/B 同镜对比、v1/v2 多版本与单节点实时计费。
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenTV 分镜故事板"><br>
<strong>故事板与一致性锁</strong> · 跨镜锁死角色画风，多轨时间轴一键 FFmpeg 导出 1080p + SRT。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/agent-mentions.png" width="100%" alt="OpenTV BYOA Agent 协作栏"><br>
<strong>BYOA Agent 协作栏</strong> · <code>@模型 / @节点 / @素材</code> 精准引用，支持侧边停靠或悬浮窗。
</td>
<td width="50%" valign="top">
<img src="docs/assets/node-param-dock.png" width="100%" alt="OpenTV 悬浮参数控制坞"><br>
<strong>悬浮参数控制坞</strong> · 选中节点即调模型、画幅、时长、口型同步、Ref2V 与预估费用。
</td>
</tr>
</table>

<details>
<summary><strong>展开查看其余 6 张工作台截图与内置模板清单</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/usage-analytics.png" width="100%" alt="用量与节省统计"><br><strong>10 倍降本统计</strong> · 对比旗舰基准实时追踪每镜花费。</td>
<td width="50%" valign="top"><img src="docs/assets/home-dashboard.png" width="100%" alt="首页工作台"><br><strong>首页与本地资产库</strong> · 挂载本地文件夹、导入 <code>.opentv.zip</code> 或复刻模板。</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-models.png" width="100%" alt="双模模型管理"><br><strong>双模模型管理</strong> · OpenDesign Go 登录 + AtlasCloud / Fal / WaveSpeed 自带 Key。</td>
<td width="50%" valign="top"><img src="docs/assets/settings-agents.png" width="100%" alt="本地 Agent 探测"><br><strong>本地 Agent 自动探测</strong> · 一键发现 Codex、Claude Code、Antigravity、Cursor 等。</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/agent-floating.png" width="100%" alt="悬浮 Agent 窗口"><br><strong>悬浮 Agent 窗口</strong> · 自由拖拽，支持全屏沉浸画布。</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="浅色主题"><br><strong>深浅双主题</strong> · 完整适配深色影院与浅色工作台。</td>
</tr>
</table>

| 模板 ID | 场景 | 画幅 | 管线 |
| --- | --- | --- | --- |
| `tpl-short-drama-9x16` | 都市悬疑短剧 | `9:16` | 梗概 → 导演 → `Nano Banana 3` → `MiniMax H3 Dev` + `Gemini TTS` → FFmpeg |
| `tpl-comic-changan-16x9` | 国风赛博漫剧 | `16:9` | 剧本 → `GPT Image 2.5` + `Nano Banana 3` → `MiniMax H3` + `MAGI-2` → FFmpeg |
| `tpl-digital-human-lipsync` | 数字人口播与 UGC 广告 | `9:16` | 形象照 → `MiniMax H3 Dev` + `Gemini TTS` → `VEED Lip-Sync ($0.013)` → FFmpeg |
| `tpl-ab-compare-h3-happywan` | Video Arena 同镜盲测 | `9:16` | 单关键帧分叉对比 `MiniMax H3 Dev ($0.015/s)` vs `HappyWan ($0.045/s)` |

</details>

<a id="features"></a>

## ✨ 核心能力

### 1. 对比闭源平台（LibTV / Higgsfield / OpenArt）

| 对比维度 | 闭源 SaaS 视频平台 | OpenTV |
| --- | --- | --- |
| **Agent 架构** | 封闭内置助手 | **原生 BYOA + 28 工具 Headless MCP**（GPT-6.3 Astra / Codex / Claude Code / DeepSeek DSH） |
| **并发与批量出片** | 云端单并发排队（频繁 `429`） | **本地调度不锁并发** + 多 Provider 路由 + SHA-256 乐观锁 |
| **模型与成本** | 闭源积分（单集 `~$15–$50+`） | **开放 BYOK**（631+ 模型）+ **OpenDesign Go** 原价直连（**`~$1.50–$3.50`/集**） |
| **一套套餐打通** | 编程 Agent 与视频积分分开付 | **桌面端 `cc-switch` 同步**：一套套餐同时供本地 Agent 与多模态出片 |
| **画布与 LLM 节点** | 固定 Web 流程 | **单节点精调 + Agent DAG** + 高级 LLM/VLM 节点（拆镜、视频读帧、转字幕） |
| **资产与开源** | 云端托管、闭源 | **本地真实文件夹** + `.opentv.zip` + **FFmpeg** + **Apache-2.0 开源** |

**在你的 Agent 中试试这些指令：**

```text
# 1. 9:16 竖屏短剧（含角色锁定与内嵌字幕）
调用 opentv_create_project 与 opentv_extract_entities 创建 9:16 赛博侦探短剧，锁定角色画风，用 nano-banana-3 生图，minimax/h3-developer 与 happywan 生成 5 秒镜头，gemini-2.5-flash-tts 配音并合成带 SRT 字幕的 final.mp4。
```

```text
# 2. 小说章节直出 16:9 漫剧
读取 assets/scripts/ 章节，提取角色并分配不同音色，用 gpt-image-2.5-flare 与 nano-banana-3 绘制画格，magi-2 动态化后导出 16:9 成片。
```

<a id="model-wall"></a> <a id="cost-models"></a>

### 2. 全栈 1/10 成本多模态模型墙（BYOK + OpenDesign Go）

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

| 环节 | 1/10 成本主力 | 旗舰与扩展 |
| --- | --- | --- |
| **剧本、导演与读帧 LLM** | `DeepSeek V4.1 Flash`（`$0.14/1M`）、`MiMo V2.6` | `GPT-6.3 Astra`（视频读帧 / 3D / 字幕）、`Claude`、`Gemini` |
| **关键帧与漫剧画格** | `GPT Image 2.5 Flare`（`$0.003/张`）、`Nano Banana 3`（`$0.017/张`） | `GPT Image 2.6`、`Seedream 5.5`、`FLUX`、`Image Upscaler` |
| **分镜视频与表演** | `MiniMax H3 Dev`（`$0.015/s`）、`HappyWan`（`$0.045/s`） | `MAGI-2`（`$0.08/s`）、`Kling 4.5`、`Seedance 2.5`、`Veo` |
| **口型同步、续写与超分** | `VEED Lip-Sync`（`$0.013`）、`Video Upscaler`（`$0.018`） | `Sync Lip-Sync v3`、`H3 Ref2V`、`HappyWan Extend` |
| **配音、音效与成片** | `Gemini 2.5 Flash TTS`（`$0.004`）、本地 **FFmpeg**（`$0`） | `ElevenLabs v3`、`BytePlus Speech`、`Suno`、3D 预演（路线图） |

#### 10 倍降本单集预算对比

| 方案 / 平台 | 代表模型 | 单秒价格 | 60 秒单集预算 |
| --- | --- | --- | --- |
| **海外云端旗舰**（公开参考） | Artlist / Runway | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **闭源画布平台**（公开参考） | Higgsfield / OpenArt / LibTV | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **旗舰 API 基准** | `bytedance/seedance-2.5` | `$0.125/s` | `~$8.50` |
| **OpenTV 标准混搭** | `happywan` · `magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenTV 1/10 价混搭** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/张`** | **`~$1.50 – $3.50`** |
| **OpenTV 本地 H3**（路线图） | 桌面端一键本地部署 MiniMax H3 | **`$0/s`** | **`$0` 推理费** |

<details>
<summary><strong>展开查看 52 款精选模型与快捷别名（<code>shared/model-presets.ts</code>）</strong></summary>

| 模态 | 模型 ID | 单价 | 适用场景 |
| --- | --- | --- | --- |
| **视频** | `minimax/h3-developer/image-to-video` | **`$0.015/s`** | 批量分镜出片（比 Seedance 2.5 便宜 8.3 倍） |
| **视频** | `minimax/h3-max-turbo/image-to-video` | **`$0.024/s`** | 高速清晰图生视频 |
| **视频** | `alibaba/happywan/image-to-video` · `video-extend` | **`$0.045/s`** | 强表演力镜头、`Ref2V`、首尾帧与续写 |
| **视频** | `sand-ai/magi-2/image-to-video` | **`$0.080/s`** | 长时序物理运动与动作连贯性 |
| **视频** | `kwaivgi/kling-v3.0-pro/image-to-video` | **`$0.095/s`** | 电影级运镜与首尾帧过渡 |
| **视频** | `veed/lipsync` · `atlascloud/video-upscaler` | **`$0.013` / `$0.018`** | 口型同步与 HD/4K 超分 |
| **图片** | `openai/gpt-image-2.5-flare/text-to-image` | **`$0.003/张`** | 极低成本分镜草图与漫剧画格 |
| **图片** | `google/nano-banana-3/text-to-image` · `edit` | **`$0.017/张`** | 高一致性角色定妆与多图参考改图 |
| **文本 / 音频** | `deepseek-v4.1-flash` · `gemini-2.5-flash-tts` | **`$0.14/1M` · `$0.004`** | 剧本拆镜、实体提取与多角色配音 |

</details>

> OpenTV 本地栈完全免费，支持在 **设置 → 模型供应商** 填入自有 Key（AtlasCloud、Fal、WaveSpeed、OpenRouter、OpenAI 兼容接口），或一键登录 **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_zh)**。

### 3. 工程化自动化成片闭环

1. **自动拆镜与选角**：从小说或梗概提取角色、场景、道具并分配音色。
2. **角色与画风一致锁**：自动把参考帧与视觉设定注入下游所有生图与 `Ref2V` 视频节点。
3. **同镜 A/B 分支与多版本回溯**：同镜头并排跑多模型对比，随时切换历史 take 或取消运行任务。
4. **故事板与多轨时间轴**：按镜头审片、行内改台词音色，对齐视频、对白 TTS 与 BGM/SFX。
5. **本地确定性 FFmpeg 交付**：一键归一化 `9:16` / `16:9` `1080p`、混音并内嵌 SRT 字幕。

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 全球短剧变现平台与产品路线图

### 适配全球高收入短剧与短视频平台

| 市场区域 | 核心热门平台 | 内容与交付适配 |
| --- | --- | --- |
| **🇨🇳 中国大陆** | **红果短剧**、**抖音**、**快手**、**小红书**、**B 站** | 9:16 竖屏爽剧、多集连载漫剧，角色锁定与中文字幕直出 |
| **🇺🇸 美国（全球收入第一）** | **ReelShort**、**DramaBox**、**PineDrama** | 9:16 强冲突欧美短剧，多角色英文配音 + 内嵌 SRT |
| **🇬🇧🇨🇦🇦🇺🇪🇺 英 / 加 / 澳 / 欧洲** | **ReelShort**、**DramaBox**、**FlickReels** | 同一分镜画布一键英/法/德/西多语种配音与口型同步 |
| **🇯🇵🇰🇷 日本 & 韩国** | **NetShort**、**DramaBox**、**DramaWave**、**BUMP**、**Million**、**Vigloo** | 二次元漫剧与都市悬疑竖屏剧，日韩语本地化配音 |
| **🇮🇩🇮🇳 东南亚 & 印度** | **Melolo**、**PineDrama**、**FreeReels**、**Story TV**、**QuickTV**、**Kuku TV** | `$1.50–$3.50` 超低单集成本批量本地化量产 |
| **🌍 全球社媒与买量** | **Instagram Reels**、**TikTok**、**YouTube Shorts**、**Meta / AppLovin** | 黄金三秒信息流买量短剧、UGC 口播广告 + **OpenTV × OpenGame** 联动 |

### 当前已支持与路线图

| 方向 | 当前已支持 | 路线图（推进中） |
| --- | --- | --- |
| **100+ 爆款模板库** | 4 套内置模板 + 任意画布一键存为模板 + `.opentv.zip` | **TOP 100 短剧 / 多集漫剧 / 带货广告模板**（对标红果、ReelShort、DramaBox） |
| **一套套餐同步 Agent** | OpenDesign Go 登录 + `npm run setup` + 28 MCP 工具 | **桌面端 `cc-switch` 一键写入模型**至 Codex / Claude / Antigravity / Hermes / OpenCode + **DSH / WorkBuddy / ChatGPT** 适配 |
| **高级 VLM 与 3D 白模分镜** | 独立 `text` / `script` / `director` LLM 节点 | **GPT-6.3 Astra 视频读帧与自动转字幕** + **Computer Use 驱动 Blender / 纯 Rust 无头 3D 引擎（Sculta）** 白模分镜渲染，成本再降 10x |
| **本地 `$0/s` 视频推理** | 双模网关（OpenDesign Go + 100% BYOK）+ Electron 桌面端 | **桌面端一键部署本地 MiniMax H3 / ComfyUI**，本地 GPU 免费无限生成 |
| **插件与技能市场** | 3 套内置生产 Skill + MCP Resources | **飞书文档 / Notion / 网文插件**（剧本直连上画布）+ **OpenTV 技能市场** |
| **买量联动与 Video Arena** | 数字人口播模板 + 画布同镜 A/B 对比 | **OpenTV × [OpenGame](https://github.com/nexu-io/opengame)** 短剧买量 + 试玩游戏联动 + **实时 Video Arena 排行榜** |

<a id="technical-guide"></a>

## 🛠️ Headless 接入与 28 个 MCP 工具

<a id="agent-setup"></a> <a id="choose-agent"></a>

### 接入本地 Agent（零扫码 · 独立 `/mcp-hub` 页面）

通过受管 Stdio（`~/.opentv/run-mcp.mjs`）或本地 Streamable HTTP（`http://127.0.0.1:41730/mcp`）开放全套无头能力：免扫码、本地素材直导、无人工并发限制、SHA-256 乐观锁、1200s 长视频超时。运行 `npm run setup -- --host <agent>` 或打开 `/mcp-hub` 一键配置：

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

- <a id="codex-setup"></a>**Codex CLI**：`npm run setup -- --host codex`（或配置 `http://127.0.0.1:41730/mcp` + `tool_timeout_sec = 1200`）
- <a id="claude-setup"></a>**Claude Code**：`npm run setup -- --host claude`，运行 `/mcp` 确认就绪
- <a id="antigravity-setup"></a>**Antigravity**：`npm run setup -- --host agy`
- <a id="deepseek-setup"></a>**DeepSeek（DSH）/ WorkBuddy / ChatGPT**：`npm run setup -- --host deepseek|workbuddy|chatgpt` 或在 `/mcp-hub` 复制配置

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

### 28 个 Headless MCP 工具

| 分组 | 工具 | 用途 |
| --- | --- | --- |
| **项目与诊断（6）** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_list_canvases`, `opentv_create_canvas` | 环境/FFmpeg 自检、项目管理与多画布切换 |
| **画布编排（8）** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | 节点读写、多版本切换、原子批建 DAG 与乐观锁 |
| **资源与质检（4）** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | 本地文件直导、实体/音色提取与 FFprobe 质检 |
| **执行与模型（6）** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | 单镜/全流执行、异步任务控制与 631+ 模型检索 |
| **成片与模板（4）** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | FFmpeg 合成与 SRT 封装、`.opentv.zip` 导出与模板实例化 |

### 技术栈与源码导航

| 层级 | 核心技术 | 入口 |
| --- | --- | --- |
| **Studio 界面** | React 19, TypeScript 5.9, Vite 6, `@xyflow/react`, Zustand | [`web/src/App.tsx`](web/src/App.tsx) · [`CanvasWorkspace.tsx`](web/src/components/canvas/CanvasWorkspace.tsx) |
| **后端与 FFmpeg** | Node.js 22.18+, Hono 5, SSE, FFmpeg / FFprobe | [`server/index.ts`](server/index.ts) · [`server/media/ffmpeg.ts`](server/media/ffmpeg.ts) |
| **多模态网关** | OpenDesign Go (`vela`) + AtlasCloud / Fal / WaveSpeed | [`server/providers/`](server/providers/) · [`shared/model-presets.ts`](shared/model-presets.ts) |
| **MCP 与桌面端** | `@modelcontextprotocol/sdk` + Electron Sidecar | [`mcp/index.ts`](mcp/index.ts) · [`desktop/src/main.ts`](desktop/src/main.ts) |

<a id="community"></a>

## 🤝 一起共建 OpenTV

欢迎贡献短漫剧与广告模板（[`server/projects/templates.ts`](server/projects/templates.ts)）、影视工艺 Skill（[`skills/`](skills/)）、本地 GPU / BYOK 模型适配（[`server/providers/`](server/providers/)）以及飞书 / Notion / 3D 桥接插件。

[提交 Issue](https://github.com/nexu-io/opentv/issues) · [Discord 社区](https://discord.com/invite/M7NnHS9gNa) · [@OpenDesignHQ](https://x.com/OpenDesignHQ) · [@OpenDesignDevs](https://x.com/OpenDesignDevs)

**OpenDesign 开源家族：** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenTV**

<a id="acknowledgements"></a>

## 🙏 开源致谢

| 项目 | 许可证 | 说明 |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | 同源模型网关、Electron Sidecar、BYOA 与 MCP 底座 |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** · **[MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)** · **[FFmpeg](https://ffmpeg.org/)** | MIT / LGPL | 无限画布引擎、22 Agent 协议接入与本地视频合成 |
| **[Toonflow-app](https://github.com/HBAI-Ltd/Toonflow-app)** · **[WaooWaoo](https://github.com/waooAI/waoowaoo)** · **[BeefTV](https://github.com/glanderness/BeefTV)** · **[Nomi](https://github.com/aqm857886159/Nomi)** · **[open-ai-canvas](https://github.com/ddcat-ai/open-ai-canvas)** · **[infinite-canvas](https://github.com/basketikun/infinite-canvas)** · **[video-canvas](https://github.com/zaylora/video-canvas)** | 社区参考 | 短剧/漫剧管线、无限画布与故事板工作流启发（详见 [`docs/REFERENCES.md`](docs/REFERENCES.md)） |

### 社区创作者致谢与版权声明

特别感谢以下在 B 站、抖音、小红书、YouTube 与 X 公开分享精彩 AI 短剧、漫剧与创意短片的创作者与频道，他们的作品为 OpenTV 社区模板与工作流提供了宝贵灵感：

- **博仙汤剧馆**（[《圆月守则》](https://www.bilibili.com/video/BV1H4kHzpEX3/)）· **小团长安铺子**（[《负春行》](https://www.bilibili.com/video/BV1m5CXzREZJ/)）· **Ziv生成中**（[《猫眼》](https://www.bilibili.com/video/BV18pxw6xE64/)）· **Beichen_**（[《这儿还有人》](https://v.douyin.com/pWD83bRcOo8/)）· **大壮二壮动漫馆**（[《橘猫豆豆的一家》](https://www.bilibili.com/video/BV1PgVR6wE9S/)）· **泥头葵的小世界**（[《瓦上春风》](https://www.xiaohongshu.com/explore/6b019327000000001601a010)）· **理想de梁 (@XLiang5699)**（[AI 外星人带货案例](https://x.com/XLiang5699/status/2132288961095864698)）· **红果短剧圈** · **籽籽漫剧场** · **盛世短剧**。

> **版权声明**：上述社区作品仅作灵感展示与原页面外链跳转，不拷贝第三方视频或素材，全部版权归原作者所有。如原作者希望调整署名、更新链接或移除展示，欢迎[提交 Issue](https://github.com/nexu-io/opentv/issues)，我们将第一时间处理。

## 贡献者

<a href="https://github.com/nexu-io/opentv/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nexu-io/opentv&amp;max=500&amp;columns=20&amp;anon=1" alt="OpenTV 贡献者" />
</a>

## Star History

<a href="https://www.star-history.com/#nexu-io/opentv&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date&amp;theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
    <img alt="OpenTV Star History" src="https://api.star-history.com/svg?repos=nexu-io%2Fopentv&amp;type=Date" />
  </picture>
</a>

## 开源协议

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
