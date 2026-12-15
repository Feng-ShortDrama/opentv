<p align="center"><a href="examples/last-ferry/"><img src="docs/assets/readme/stills/last-ferry.webp" width="100%" alt="OpenTV · 末班渡轮"></a></p>

<p align="center"><strong>用 OpenTV 制作短片、竖屏短剧和漫剧</strong></p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center">
  <a href="#quick-start">快速开始</a> · <a href="#showcase">样片与模板</a> · <a href="#resources">布景与声音</a> · <a href="#model-wall">模型</a> · <a href="#technical-guide">MCP</a> · <a href="#stack">技术栈</a> · <a href="#roadmap">路线图</a> · <a href="#community">贡献者</a>
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.zh-CN.svg" alt="Apache 2.0 许可证"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.zh-CN.svg" alt="OpenDesign 出品"></a>
</p>

OpenTV 是一款开源影视工作室。你可以和 AI 助手一起拆剧本、摆机位、对比不同拍法，再按分镜顺序剪成片。项目、素材和字幕都保存在本地。

## 末班渡轮 · 三个镜头讲一场戏

一盘红色磁带滑过甲板，停在她脚边。身后传来按下播放键的声音。

[![铅笔分镜依次画出海上的渡轮、甲板上的磁带和回头的乘客](docs/assets/readme/stills/ferry-boards.webp)](examples/last-ferry/)

<p align="center"><a href="examples/last-ferry/crossing.webp"><img src="examples/last-ferry/crossing.webp" alt="驶过岬角的渡轮" width="33%"></a><a href="examples/last-ferry/tape.webp"><img src="examples/last-ferry/tape.webp" alt="湿甲板上的磁带" width="33%"></a><a href="examples/last-ferry/turn.webp"><img src="examples/last-ferry/turn.webp" alt="回头的乘客" width="33%"></a></p>

[**下载项目包**](examples/last-ferry/last-ferry.opentv.zip?raw=1) · [分镜表与机位说明](examples/last-ferry/) · [磁带模型](examples/last-ferry/cassette.glb?raw=1) · [生图提示词](docs/assets/readme/stills/)

这份前期练习包含三张生成的关键帧和一张独立的 3D 布景画布，视频还没生成。试着让磁带特写比渡轮先出现。观众还没见到乘客，心里会先冒出什么问题？

<a id="quick-start"></a> <a id="快速开始"></a>

## 在本地运行 OpenTV

准备好 **Node.js 22.18+**、Git、**FFmpeg** 和 **FFprobe**。macOS 上执行 `brew install ffmpeg` 就能装好两个媒体工具。

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv
npm ci
npm run build
npm start
```

打开[工作室](http://127.0.0.1:41730/projects)，点击**导入项目包**，直接选择 `examples/last-ferry/last-ferry.opentv.zip`，无需解压。浏览两张画布不需要模型密钥。生成视频前，请先[选好模型](#model-wall)并确认费用。

<details>
<summary>桌面版、本地视频生成与 DeepSeek Harness</summary>

- **[桌面版](desktop/README.md)** · 根目录构建完成后，运行 `cd desktop && npm install && npm run dev`。Electron 会启动本地服务，可用系统文件选择器打开项目。[查看发布版本](https://github.com/nexu-io/opentv/releases)。
- **[本地 MiniMax H3](scripts/local-h3/README.md)** · 在仓库根目录运行 `node scripts/local-h3/doctor-h3.mjs` 检查硬件与运行环境。指南包括 FreeVideo、h3.c、已有的 ComfyUI 或 SGLang 服务，以及离线权重安装。
- **[DeepSeek Harness](integrations/dsh/README.md)** · 从根目录运行 `node --experimental-strip-types integrations/dsh/start.ts`，启动 Cordis 插件。

</details>

<a id="showcase"></a>

## 看成片，拆镜头

下方两张图都截自对应的 MP4。费用来自各自项目的一次生成记录，更换服务商、调整参数或重拍都会改变总价。

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="examples/short-drama-neon-rain/final.mp4"><img src="web/public/stills/neon-rain.webp" alt="霓虹雨夜 · 9:16 · 10.23 s" width="100%"></a><br>
      <strong>霓虹雨夜 · 9:16 · 10.23 s</strong><br>
      是谁把记忆芯片留在了巷子里的积水中？<br>本次生成费用 $0.3383<br>
      <a href="examples/short-drama-neon-rain/final.mp4">看成片</a> · <a href="docs/assets/readme/showcase/neon-rain-preview.gif">动图</a> · <a href="examples/short-drama-neon-rain/final.srt">字幕</a> · <a href="examples/short-drama-neon-rain/canvases/canvas-1.canvas.json">画布</a> · <a href="examples/short-drama-neon-rain/cost-report.json">明细</a>
    </td>
    <td width="50%" valign="top">
      <a href="examples/comic-drama-cyber-changan/final.mp4"><img src="web/public/stills/cyber-changan.webp" alt="赛博长安 · 16:9 · 10.39 s" width="100%"></a><br>
      <strong>赛博长安 · 16:9 · 10.39 s</strong><br>
      长安宵禁，只有一只铜羽机关雀还在穿街走巷。<br>本次生成费用 $0.614<br>
      <a href="examples/comic-drama-cyber-changan/final.mp4">看成片</a> · <a href="docs/assets/readme/showcase/cyber-changan-preview.gif">动图</a> · <a href="examples/comic-drama-cyber-changan/final.srt">字幕</a> · <a href="examples/comic-drama-cyber-changan/canvases/canvas-1.canvas.json">画布</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">明细</a>
    </td>
  </tr>
</table>

对照[《赛博长安》故事原稿](examples/comic-drama-cyber-changan/assets/scripts/cyber-changan-story.md)和两句字幕，可以看到改编时留下的两个信息点。第一镜交代宵禁，第二镜揭开地下通道。

### 六个可以改拍的场景

从[工作室首页](http://127.0.0.1:41730/)选择模板开始改拍。下方是概念封面，点击图片可查看对应的工作流源码，标注的比例为成片画幅。

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L42"><img src="web/public/stills/xianxia-sword.webp" alt="青锋破云 · 9:16" width="100%"></a><br>
      <strong>青锋破云 · 9:16</strong><br>
      等一道闪电劈开云层，借那一瞬的白光，从远景切到人物。<br>
      <a href="web/src/data/featuredCases.ts#L42">查看工作流 →</a>
    </td>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L168"><img src="web/public/stills/twist-revenge.webp" alt="黑卡归来 · 9:16" width="100%"></a><br>
      <strong>黑卡归来 · 9:16</strong><br>
      先听宴会厅安静下来，等黑卡递出去，再切到对方的表情。<br>
      <a href="web/src/data/featuredCases.ts#L168">查看工作流 →</a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L316"><img src="web/public/stills/mecha-wasteland.webp" alt="铁穹纪元 · 16:9" width="100%"></a><br>
      <strong>铁穹纪元 · 16:9</strong><br>
      机甲还在画外，先让脚步声和震起的沙尘交代它的分量。<br>
      <a href="web/src/data/featuredCases.ts#L316">查看工作流 →</a>
    </td>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L406"><img src="web/public/stills/midnight-call.webp" alt="午夜来电 · 9:16" width="100%"></a><br>
      <strong>午夜来电 · 9:16</strong><br>
      电话里说“别在下一站下车”。挂断后，让车窗里的倒影多停一拍。<br>
      <a href="web/src/data/featuredCases.ts#L406">查看工作流 →</a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="server/projects/templates.ts#L255"><img src="web/public/stills/digital-lipsync.webp" alt="虚拟主播 · 9:16" width="100%"></a><br>
      <strong>虚拟主播 · 9:16</strong><br>
      换一句旁白，检查开口的第一个音和句尾换气时的嘴形。<br>
      <a href="server/projects/templates.ts#L255">查看工作流 →</a>
    </td>
    <td width="50%" valign="top">
      <a href="server/projects/templates.ts#L345"><img src="web/public/stills/ab-compare.webp" alt="雨夜街巷 · 9:16" width="100%"></a><br>
      <strong>雨夜街巷 · 9:16</strong><br>
      同一张首帧分别交给 H3 和 HappyWan。推进镜头时，观察积水里的倒影。<br>
      <a href="server/projects/templates.ts#L345">查看工作流 →</a>
    </td>
  </tr>
</table>

<a id="features"></a>

## 在工作室里剪一场戏

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/canvas-light.png">
  <img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV 工作室的节点画布">
</picture>

1. **拆分镜。** 在[分镜视图](docs/assets/storyboard-mode.png)里把剧本拆成镜头。换景时复用角色参考图和声音，保持人物连贯。
2. **比较不同拍法。** 从同一张首帧拉出两条分支，调整[镜头参数](docs/assets/node-param-dock.png)。选用远景之后，还能切回原先的特写。
3. **在本地出片。** 用 FFmpeg 拼接片段、混合对白与配乐，导出带字幕的 MP4。重拍前可以先看[用量明细](docs/assets/usage-analytics.png)。

[项目库](docs/assets/home-dashboard.png) · [与助手对话](docs/assets/agent-floating.png) · [引用画布节点](docs/assets/agent-mentions.png) · [助手设置](docs/assets/settings-agents.png) · [模型设置](docs/assets/settings-models.png)

<a id="resources"></a>

## 布景、道具与声音

<p align="center">
  <a href="examples/sets/interior-stage-room.glb?raw=1"><img src="examples/sets/interior-stage-room.png" alt="内景房间 · GLB" width="19%"></a> <a href="examples/sets/cyber-street-lamp.glb?raw=1"><img src="examples/sets/cyber-street-lamp.png" alt="霓虹路灯 · GLB" width="19%"></a> <a href="examples/sets/tang-pavilion-base.glb?raw=1"><img src="examples/sets/tang-pavilion-base.png" alt="亭台基座 · GLB" width="19%"></a> <a href="examples/sets/scifi-airlock-door.glb?raw=1"><img src="examples/sets/scifi-airlock-door.png" alt="气闸门 · GLB" width="19%"></a> <a href="examples/sets/hero-prop-pedestal.glb?raw=1"><img src="examples/sets/hero-prop-pedestal.png" alt="展台 · GLB" width="19%"></a>
</p>

上面是用 **Sculta** 实际渲染的五个预设。依次点击内景房间、霓虹路灯、亭台基座、气闸门或展台，可打开对应的 GLB 模型。[布景库与机位练习](examples/sets/) · [参数化建模源码](server/media/sculta.ts)

### 两组概念练习

<p><a href="examples/sets/#sound"><img src="docs/assets/readme/stills/night-shift.webp" alt="Night Shift · 夜班" width="49%"></a> <a href="examples/sets/#trailer"><img src="docs/assets/readme/stills/signal.webp" alt="Signal · 信号" width="49%"></a></p>

**《夜班》** · 漏勺敲上锅沿之前，先从沸水切到厨师的手。[练习用声音接镜](examples/sets/#sound)。

**《信号》** · 先跟一辆远处的货车，等它转过弯才露出天线。[用 Blender 和 Kenney 素材预演游戏预告片](examples/sets/#trailer)。

<a id="model-wall"></a> <a id="cost-models"></a>

## 按镜头选模型

<p align="center">
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/gpt-image.svg" alt="GPT Image" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/seedream.svg" alt="Seedream" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/minimax-h3.svg" alt="MiniMax H3" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/happywan.svg" alt="HappyWan" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/magi-2.svg" alt="MAGI-2" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/gemini-tts.svg" alt="Gemini TTS" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/elevenlabs.svg" alt="ElevenLabs" width="23%"></a>
  <a href="shared/model-presets.ts"><img src="docs/assets/readme/models/veed-lipsync.svg" alt="VEED Lip Sync" width="23%"></a>
</p>

| 环节 | 可以怎么试 |
| --- | --- |
| 关键帧 | 用[同一段提示词](docs/assets/readme/stills/#comparison)比较 GPT Image 2.5 Flare、2.6 Flare 和 2.6 Sunburst。看磁带的红条和两个卷轴间距是否稳定。 |
| 动态镜头 | 用 H3 和 HappyWan 分别从同一首帧起拍，比较尾浪、地平线和每条可用素材的费用。 |
| 声音 | 用 Gemini TTS 或 ElevenLabs 试音。先听对白能否对上剪辑点，再加配乐或做口型同步。 |

可以使用 [OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_zh)，也可以在[模型设置](docs/assets/settings-models.png)填写自己的服务商密钥。调用云端模型会把所选输入发给服务商，可能产生费用。可用输入和限制见[模型预设](shared/model-presets.ts)及 `opentv_list_models`。

<a id="technical-guide"></a> <a id="agent-wall"></a> <a id="agent-setup"></a>

## 通过 MCP 接入助手

<p align="center">
  <a href="#codex-setup"><img src="docs/assets/readme/agents/codex-badge.svg" alt="Codex" width="23%"></a>
  <a href="#claude-setup"><img src="docs/assets/readme/agents/claude-code-badge.svg" alt="Claude Code" width="23%"></a>
  <a href="#antigravity-setup"><img src="docs/assets/readme/agents/antigravity-badge.svg" alt="Antigravity" width="23%"></a>
  <a href="#choose-agent"><img src="docs/assets/readme/agents/cursor-badge.svg" alt="Cursor" width="23%"></a>
  <a href="#choose-agent"><img src="docs/assets/readme/agents/opencode-badge.svg" alt="OpenCode" width="23%"></a>
  <a href="#deepseek-setup"><img src="docs/assets/readme/agents/deepseek-badge.svg" alt="DeepSeek" width="23%"></a>
  <a href="#deepseek-setup"><img src="docs/assets/readme/agents/workbuddy-badge.svg" alt="WorkBuddy" width="23%"></a>
  <a href="#manual-mcp"><img src="docs/assets/readme/agents/gemini-badge.svg" alt="Gemini CLI" width="23%"></a>
</p>

在仓库根目录新开一个终端，依次预览改动、安装并验证连接。

```sh
npm run setup -- --host codex --dry-run
npm run setup -- --host codex
npm run mcp:check
```

<a id="choose-agent"></a> <a id="codex-setup"></a> <a id="claude-setup"></a> <a id="antigravity-setup"></a> <a id="deepseek-setup"></a>

- **Codex、Claude Code、Antigravity、Cursor、OpenCode** · 按客户端选择参数 `codex`、`claude`、`agy`、`cursor` 或 `opencode`。安装器会注册本地启动程序并复制技能。Codex 和 Antigravity 的单次工具调用默认超时为 1,200 秒。
- **WorkBuddy、DeepSeek 及其他客户端** · 使用 `--host workbuddy` 或 `--host deepseek` 生成配置，再粘贴到客户端。[各客户端安装说明](install.md) · [工作室接入设置](http://127.0.0.1:41730/mcp-hub) · [DeepSeek 插件](integrations/dsh/README.md)

导入《末班渡轮》后，可以先让助手做一次只读检查。

> 用 OpenTV 找到 Last Ferry 项目，读取第一张画布，按顺序列出三个镜头的机位、时长和首帧文件，指出缺失的素材。只检查，不改项目，也不启动生成。

<a id="manual-mcp"></a>

<details>
<summary>手动配置与稳定接口</summary>

**Streamable HTTP** · 启动工作室后，连接 `http://127.0.0.1:41730/mcp`。默认端口为 `41730`，`OPENTV_PORT` 优先于 `PORT`。首选端口被占用时，桌面版会另选空闲端口。实际地址见 `~/.opentv/runtime.json`。

**stdio** · 安装器默认使用 `~/.opentv/run-mcp.mjs`。如果想让客户端直接运行仓库里的入口，请将下方路径替换为本地绝对路径。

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

**稳定接口** · 已发布的工具名和必填参数保持兼容，扩展时增加可选参数或新工具。`opentv_run_node` 和 `opentv_run_workflow` 在同一次调用中返回结果。多人同时编辑时，把上次读取的 `canvasRevision` 作为 `expectedRevision` 传入，冲突后重新读取。[接口测试](tests/mcp-agent.test.ts)

</details>

<details>
<summary>按任务查找 32 个工具和 5 项资源</summary>

| 任务 | [工具定义](server/mcp/tools.ts) |
| --- | --- |
| 检查环境、打开项目 | `opentv_doctor`、`opentv_list_projects`、`opentv_create_project`、`opentv_open_project`、`opentv_list_canvases`、`opentv_create_canvas` |
| 查看和编辑镜头 | `opentv_get_canvas`、`opentv_get_node`、`opentv_add_node`、`opentv_update_node`、`opentv_delete_node` |
| 连接镜头 | `opentv_connect_nodes`、`opentv_disconnect_nodes`、`opentv_batch_build_workflow` |
| 导入和检查素材 | `opentv_list_assets`、`opentv_import_asset`、`opentv_extract_entities`、`opentv_inspect_media` |
| 搭景和调整机位 | `opentv_build_3d_sculta`、`opentv_render_3d_views`、`opentv_stage_update` |
| 选模型、生成镜头 | `opentv_list_models`、`opentv_local_h3_status`、`opentv_run_node`、`opentv_run_workflow` |
| 跟进生成任务 | `opentv_get_job`、`opentv_list_jobs`、`opentv_cancel_job` |
| 导出和复用 | `opentv_stitch_video`、`opentv_export_project`、`opentv_list_templates`、`opentv_instantiate_template` |

| 资源 | 地址 |
| --- | --- |
| [导演与多镜头调度](skills/opentv-director/SKILL.md) | `opentv://skills/director` |
| [竖屏短剧](skills/opentv-short-drama/SKILL.md) | `opentv://skills/short-drama` |
| [漫剧改编](skills/opentv-comic-drama/SKILL.md) | `opentv://skills/comic-drama` |
| [3D 布景](skills/opentv-3d-sculta/SKILL.md) | `opentv://skills/sculta-3d` |
| 当前画布快照 | `opentv://project/current/canvas` |

</details>

<a id="stack"></a>

## 技术栈与自研模块

| 模块 | OpenTV 在仓库里实现的部分 | 基础技术 |
| --- | --- | --- |
| 工作室 | [节点画布](web/src/components/canvas/CanvasWorkspace.tsx)与[分镜排序](web/src/components/storyboard/StoryboardView.tsx)共用同一份项目数据。 | React 19、React Flow、Zustand、Vite |
| 项目 | [项目读写](server/projects/store.ts)、[跨设备打包](server/projects/archive.ts)与[文件变更监听](server/projects/watcher.ts)。 | Node.js、TypeScript、JSZip |
| 生成 | [按依赖执行节点](server/workflows/executor.ts)、保存不同版本，将请求[转发到所选服务商](server/providers/)。 | Hono、Node.js、模型服务接口 |
| 媒体 | [搭景和多角度出图](server/media/sculta.ts)，再[统一片段规格、混音并封装字幕](server/media/ffmpeg.ts)。 | Sculta、Three.js、FFmpeg、FFprobe |
| 助手 | [发现本地助手](server/agents/discovery.ts)，让 [stdio](mcp/index.ts) 和 [HTTP](server/index.ts) 复用[同一套工具定义](server/mcp/tools.ts)。 | Model Context Protocol SDK |
| 桌面端 | [启动本地服务、选择项目文件夹](desktop/src/main.ts)。 | Electron |

**实验功能** · [助手模型切换](server/agent-models/adapters/)支持 Codex、Claude Code、Antigravity、Hermes 和 OpenCode。默认关闭，启动服务时设置 `OPENTV_AGENT_MODELS=1` 可开启。已经切换过的配置仍可在**设置 → 本地助手**中恢复。

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 路线图

| 方向 | 已经可用 | 后续计划 |
| --- | --- | --- |
| 剧本与分镜 | 工作流模板、项目包、镜头历史 | 更多类型片模板、跨镜头连续性检查、分镜导演手册 |
| 3D 预演 | Sculta 布景、演员站位、保存机位 | 可编辑的运镜轨迹和 Blender 联动 |
| 本地生成 | H3 硬件检查与安装脚本 | 在桌面端下载模型权重、多显卡任务调度 |
| 发布 | 横竖屏 MP4、字幕文件、费用报告 | 自动画幅调整、多语配音、视频平台分发 |
| 协作 | 本地目录同步、双版本比较、DSH 插件 | 从协作文档导入剧本、匿名对比镜头、与 [OpenGame](https://github.com/nexu-io/opengame) 联动制作预告片 |

<a id="community"></a>

## 贡献者

<p align="center">
  <a href="https://github.com/heggria"><img src="https://avatars.githubusercontent.com/u/34475327?s=112" alt="heggria" width="56"></a>
  <a href="https://github.com/lefarcen"><img src="https://avatars.githubusercontent.com/u/20859779?s=112" alt="lefarcen" width="56"></a>
  <a href="https://github.com/luogao"><img src="https://avatars.githubusercontent.com/u/22949684?s=112" alt="luogao" width="56"></a>
  <a href="https://github.com/pftom"><img src="https://avatars.githubusercontent.com/u/26423749?s=112" alt="pftom" width="56"></a>
  <a href="https://github.com/zoeforfun"><img src="https://avatars.githubusercontent.com/u/254622774?s=112" alt="zoeforfun" width="56"></a>
</p>

感谢 [heggria](https://github.com/heggria)、[lefarcen](https://github.com/lefarcen)、[luogao](https://github.com/luogao)、[pftom](https://github.com/pftom)、[zoeforfun](https://github.com/zoeforfun)、[joey](https://github.com/nexu-io/opentv/commit/20e16ffcebcdde970b1126eb69f0b239b5afba96)，也感谢每一位试用工作室、分享镜头的创作者。

[全部贡献者](https://github.com/nexu-io/opentv/graphs/contributors) · [收藏项目的人](https://github.com/nexu-io/opentv/stargazers) · [反馈问题](https://github.com/nexu-io/opentv/issues/new)

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_zh"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go 模型订阅" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="加入 OpenTV Discord 社区" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="OpenDesign 官方 X 账号 @OpenDesignHQ" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="OpenDesign 开发者 X 账号 @OpenDesignDevs" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign 的 YouTube 频道" /></a>
</p>

### 从一个镜头开始贡献

- **贡献一个场景。** 在 [examples/](examples/) 放入预览、可编辑项目、署名和简短的改拍说明。移除密钥、个人路径和无权分发的素材。
- **贡献一套布景。** 向 [Sculta 预设](server/media/sculta.ts)添加模型，附源码、尺寸单位和能说明机位的渲染图。
- **改进工作流。** 修改[内置模板](server/projects/templates.ts)或[创作技能](skills/)，在[合并请求](.github/pull_request_template.md)中写明预期效果和验证方法。

<details>
<summary>开发与验证</summary>

[仓库指南](AGENTS.md) · [产品规格](docs/PRODUCT_SPEC.md) · [测试用例](docs/TEST_CASES.md) · [发布清单](docs/TODO.md)

运行 `npm run dev` 启动开发环境。修改本地助手设置时请使用 Vite 提供的地址，保留同源检查需要的请求头。

```sh
npm run typecheck
npm run lint:ui
npm run build
node --experimental-strip-types --test tests/tracert-tracking.test.ts tests/router-spa.test.ts tests/unit.test.ts tests/mcp-agent.test.ts
```

</details>

<a id="acknowledgements"></a>

## 致谢与许可

[OpenDesign](https://github.com/nexu-io/open-design) 和 [OpenGame](https://github.com/nexu-io/opengame) 为桌面端和助手接入提供了参考。画布基于 [React Flow](https://github.com/xyflow/xyflow)，客户端通过 [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) 接入，成片由 [FFmpeg](https://ffmpeg.org/) 合成。另见[设计参考](docs/REFERENCES.md)与[图像来源](docs/assets/readme/stills/)。

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
