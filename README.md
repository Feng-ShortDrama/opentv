<p align="center"><a href="examples/last-ferry/"><img src="docs/assets/readme/stills/last-ferry.webp" width="100%" alt="OpenTV · Last Ferry"></a></p>

<p align="center"><strong>OpenTV · An open-source studio for short films, vertical dramas and motion comics</strong></p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#showcase">Films &amp; templates</a> · <a href="#resources">3D &amp; sound</a> · <a href="#model-wall">Models</a> · <a href="#technical-guide">MCP</a> · <a href="#stack">Source</a> · <a href="#roadmap">Roadmap</a> · <a href="#community">Contributors</a>
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.svg" alt="Apache 2.0 license"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.svg" alt="Built by OpenDesign"></a>
</p>

Break a script into shots, set camera angles and compare takes with your AI agent on one canvas. Check the cut in Storyboard. OpenTV keeps the project, media and subtitles together in a local folder.

## Last Ferry · A scene in three shots

A red cassette slides across the deck and stops at her boot. Behind her, someone presses play.

[![Pencil storyboard of the crossing, the cassette and the turn](docs/assets/readme/stills/ferry-boards.webp)](examples/last-ferry/)

<p align="center"><a href="examples/last-ferry/crossing.webp"><img src="examples/last-ferry/crossing.webp" alt="Ferry off the headland" width="33%"></a><a href="examples/last-ferry/tape.webp"><img src="examples/last-ferry/tape.webp" alt="Cassette on the wet deck" width="33%"></a><a href="examples/last-ferry/turn.webp"><img src="examples/last-ferry/turn.webp" alt="The passenger turns" width="33%"></a></p>

[**Download the project**](examples/last-ferry/last-ferry.opentv.zip?raw=1) · [Shot list and camera notes](examples/last-ferry/) · [3D prop](examples/last-ferry/cassette.glb?raw=1) · [Image prompts](docs/assets/readme/stills/)

This preproduction study includes three generated stills and a separate 3D stage. The video shots are ready for you to direct. Try moving the close-up of the cassette ahead of the ferry. What does the audience know before they see the passenger?

<a id="quick-start"></a> <a id="快速开始"></a>

## Run OpenTV locally

Install **Node.js 22.18+**, Git and **FFmpeg** with **FFprobe**. On macOS, `brew install ffmpeg` supplies both media tools.

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv
npm ci
npm run build
npm start
```

Open [Studio](http://127.0.0.1:41730/projects), choose **Import archive** and select `examples/last-ferry/last-ferry.opentv.zip` without unzipping it. You can inspect both canvases without a model key. Before generating clips, [choose a model](#model-wall) and check its price.

<details>
<summary>Desktop, local video generation and DeepSeek Harness</summary>

- **[Desktop](desktop/README.md)** · After the root build, run `cd desktop && npm install && npm run dev`. Electron starts a local server and provides a native folder picker. Check [Releases](https://github.com/nexu-io/opentv/releases) for packaged builds.
- **[Local MiniMax H3](scripts/local-h3/README.md)** · From the repository root, run `node scripts/local-h3/doctor-h3.mjs` to check hardware and installed runtimes. The guide covers FreeVideo, h3.c, existing ComfyUI or SGLang servers and offline weights.
- **[DeepSeek Harness](integrations/dsh/README.md)** · Run `node --experimental-strip-types integrations/dsh/start.ts` from the root for the Cordis integration.

</details>

<a id="showcase"></a>

## Watch the finished films

Both images are crops from the linked MP4s. Each cost report records one production run. Your provider, settings and retakes will change the total.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="examples/short-drama-neon-rain/final.mp4"><img src="web/public/stills/neon-rain.webp" alt="Neon Rain · 9:16 · 10.23 s" width="100%"></a><br>
      <strong>Neon Rain · 9:16 · 10.23 s</strong><br>
      Who left a memory chip in the flooded alley?<br>Recorded cost $0.3383<br>
      <a href="examples/short-drama-neon-rain/final.mp4">Watch</a> · <a href="docs/assets/readme/showcase/neon-rain-preview.gif">GIF</a> · <a href="examples/short-drama-neon-rain/final.srt">Subtitles</a> · <a href="examples/short-drama-neon-rain/canvases/canvas-1.canvas.json">Canvas</a> · <a href="examples/short-drama-neon-rain/cost-report.json">Costs</a>
    </td>
    <td width="50%" valign="top">
      <a href="examples/comic-drama-cyber-changan/final.mp4"><img src="web/public/stills/cyber-changan.webp" alt="Cyber Chang’an · 16:9 · 10.39 s" width="100%"></a><br>
      <strong>Cyber Chang’an · 16:9 · 10.39 s</strong><br>
      A mechanical sparrow slips through a city under curfew.<br>Recorded cost $0.614<br>
      <a href="examples/comic-drama-cyber-changan/final.mp4">Watch</a> · <a href="docs/assets/readme/showcase/cyber-changan-preview.gif">GIF</a> · <a href="examples/comic-drama-cyber-changan/final.srt">Subtitles</a> · <a href="examples/comic-drama-cyber-changan/canvases/canvas-1.canvas.json">Canvas</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">Costs</a>
    </td>
  </tr>
</table>

[Read the original Cyber Chang’an story](examples/comic-drama-cyber-changan/assets/scripts/cyber-changan-story.md) and compare it with the two subtitle cues. The first shot establishes curfew. The second reveals the way underground.

### Six scenes to try

Open a template on the [Studio home page](http://127.0.0.1:41730/). These concept covers link to the workflow definitions. The aspect ratios describe the output.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L42"><img src="web/public/stills/xianxia-sword.webp" alt="Cloudbreaker · 9:16" width="100%"></a><br>
      <strong>Cloudbreaker · 9:16</strong><br>
      Hold on the lone figure until lightning splits the cloud. Cut on the same flash.<br>
      <a href="web/src/data/featuredCases.ts#L42">View workflow →</a>
    </td>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L168"><img src="web/public/stills/twist-revenge.webp" alt="Black Card Reveal · 9:16" width="100%"></a><br>
      <strong>Black Card Reveal · 9:16</strong><br>
      Delay the reverse shot. Let the room go quiet before the card changes hands.<br>
      <a href="web/src/data/featuredCases.ts#L168">View workflow →</a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L316"><img src="web/public/stills/mecha-wasteland.webp" alt="Iron Dome · 16:9" width="100%"></a><br>
      <strong>Iron Dome · 16:9</strong><br>
      Put the first footstep off screen. Let the dust move before the machine appears.<br>
      <a href="web/src/data/featuredCases.ts#L316">View workflow →</a>
    </td>
    <td width="50%" valign="top">
      <a href="web/src/data/featuredCases.ts#L406"><img src="web/public/stills/midnight-call.webp" alt="Midnight Call · 9:16" width="100%"></a><br>
      <strong>Midnight Call · 9:16</strong><br>
      “Stay on the train.” Hold her reflection for a beat after the call ends.<br>
      <a href="web/src/data/featuredCases.ts#L406">View workflow →</a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="server/projects/templates.ts#L255"><img src="web/public/stills/digital-lipsync.webp" alt="Virtual Presenter · 9:16" width="100%"></a><br>
      <strong>Virtual Presenter · 9:16</strong><br>
      Replace one line of narration. Check the lips at the first consonant and the last breath.<br>
      <a href="server/projects/templates.ts#L255">View workflow →</a>
    </td>
    <td width="50%" valign="top">
      <a href="server/projects/templates.ts#L345"><img src="web/public/stills/ab-compare.webp" alt="Rainy Alley · 9:16" width="100%"></a><br>
      <strong>Rainy Alley · 9:16</strong><br>
      Send one frame to H3 and HappyWan. Watch the puddle reflection as the camera moves in.<br>
      <a href="server/projects/templates.ts#L345">View workflow →</a>
    </td>
  </tr>
</table>

<a id="features"></a>

## Inside Studio

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/canvas-light.png">
  <img src="docs/assets/canvas-workspace.png" width="100%" alt="Shot branches in the OpenTV canvas">
</picture>

1. **Plan the cut.** Break the script into shots in [Storyboard](docs/assets/storyboard-mode.png). Reuse character references and voices when the scene changes.
2. **Compare takes.** Branch from a single frame and adjust the [shot settings](docs/assets/node-param-dock.png). Keep the wider take, or switch back without losing the close-up.
3. **Finish locally.** Use FFmpeg to assemble clips, mix voices and music, and export an MP4 with subtitles. Check the [usage report](docs/assets/usage-analytics.png) before ordering another take.

[Project library](docs/assets/home-dashboard.png) · [Ask an agent](docs/assets/agent-floating.png) · [Reference a node](docs/assets/agent-mentions.png) · [Agent settings](docs/assets/settings-agents.png) · [Model settings](docs/assets/settings-models.png)

<a id="resources"></a>

## Sets, props and sound

<p align="center">
  <a href="examples/sets/interior-stage-room.glb?raw=1"><img src="examples/sets/interior-stage-room.png" alt="Room · GLB" width="19%"></a> <a href="examples/sets/cyber-street-lamp.glb?raw=1"><img src="examples/sets/cyber-street-lamp.png" alt="Street lamp · GLB" width="19%"></a> <a href="examples/sets/tang-pavilion-base.glb?raw=1"><img src="examples/sets/tang-pavilion-base.png" alt="Pavilion · GLB" width="19%"></a> <a href="examples/sets/scifi-airlock-door.glb?raw=1"><img src="examples/sets/scifi-airlock-door.png" alt="Airlock · GLB" width="19%"></a> <a href="examples/sets/hero-prop-pedestal.glb?raw=1"><img src="examples/sets/hero-prop-pedestal.png" alt="Pedestal · GLB" width="19%"></a>
</p>

Five **Sculta** renders, show a room, street lamp, pavilion base, airlock and display stand. Click any one to download its GLB. [Set library and camera exercises](examples/sets/) · [Parametric source](server/media/sculta.ts)

### Two concept studies

<p><a href="examples/sets/#sound"><img src="docs/assets/readme/stills/night-shift.webp" alt="Night Shift · 夜班" width="49%"></a> <a href="examples/sets/#trailer"><img src="docs/assets/readme/stills/signal.webp" alt="Signal · 信号" width="49%"></a></p>

**Night Shift** · Cut from boiling water to the cook’s hands before the strainer hits the pot. [Try a sound bridge](examples/sets/#sound).

**Signal** · Start on a distant truck. Reveal the antenna only when the truck rounds the bend. [Block a game trailer](examples/sets/#trailer) with Blender and Kenney assets.

<a id="model-wall"></a> <a id="cost-models"></a>

## Choose models by shot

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

| Step | What to try |
| --- | --- |
| Keyframes | Compare GPT Image 2.5 Flare, 2.6 Flare and 2.6 Sunburst with [one prompt](docs/assets/readme/stills/#comparison). Check the red stripe and reel spacing on the cassette. |
| Motion | Try the same starting frame in H3 and HappyWan. Compare the wake, the horizon and the cost per usable take. |
| Voice and music | Cast a voice with Gemini TTS or ElevenLabs. Check the read against the cut before adding music or lip sync. |

Use [OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_en) or enter your provider key in [Model settings](docs/assets/settings-models.png). Cloud requests send the selected inputs to the provider and can incur charges. Check [presets](shared/model-presets.ts) and `opentv_list_models` for available inputs and limits.

<a id="technical-guide"></a> <a id="agent-wall"></a> <a id="agent-setup"></a>

## Connect an agent with MCP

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

In a second terminal at the repository root, preview the setup, apply it and verify the connection.

```sh
npm run setup -- --host codex --dry-run
npm run setup -- --host codex
npm run mcp:check
```

<a id="choose-agent"></a> <a id="codex-setup"></a> <a id="claude-setup"></a> <a id="antigravity-setup"></a> <a id="deepseek-setup"></a>

- **Codex, Claude Code, Antigravity, Cursor, OpenCode** · Choose `codex`, `claude`, `agy`, `cursor` or `opencode`. The installer registers a local launcher and copies the skills. Codex and Antigravity allow 1,200 seconds per tool call by default.
- **WorkBuddy, DeepSeek and other clients** · Use `--host workbuddy` or `--host deepseek` for a configuration to paste into your client. [Host instructions](install.md) · [Studio connection settings](http://127.0.0.1:41730/mcp-hub) · [DeepSeek plugin](integrations/dsh/README.md)

After importing *Last Ferry*, try a read-only request.

> Use OpenTV to find the Last Ferry project. Read its first canvas and list the three shots in order, with the camera angle, duration and source image for each. Flag missing media. Do not edit the project or start generation.

<a id="manual-mcp"></a>

<details>
<summary>Manual setup and stable interfaces</summary>

**Streamable HTTP** · With Studio running, connect to `http://127.0.0.1:41730/mcp`. The default port is `41730`. `OPENTV_PORT` overrides `PORT`. Desktop tries a free port if the preferred one is busy. See `~/.opentv/runtime.json` for the active address.

**stdio** · Setup uses `~/.opentv/run-mcp.mjs` by default. To point a client directly at this checkout, replace the absolute path below.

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

**Stable interfaces** · Published tool names and required parameters stay stable. Add optional parameters or new tools when extending the API. `opentv_run_node` and `opentv_run_workflow` return results in the same call. For concurrent edits, pass the last `canvasRevision` as `expectedRevision` and reread on conflict. [Contract tests](tests/mcp-agent.test.ts)

</details>

<details>
<summary>32 tools by task · 5 resources</summary>

| Task | [Tools](server/mcp/tools.ts) |
| --- | --- |
| Open a project | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_list_canvases`, `opentv_create_canvas` |
| Read and edit a shot | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node` |
| Connect shots | `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` |
| Check media | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` |
| Stage a scene | `opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update` |
| Choose and run models | `opentv_list_models`, `opentv_local_h3_status`, `opentv_run_node`, `opentv_run_workflow` |
| Monitor jobs | `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job` |
| Export and reuse | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` |

| Resource | URI |
| --- | --- |
| [Direct a sequence](skills/opentv-director/SKILL.md) | `opentv://skills/director` |
| [Vertical drama](skills/opentv-short-drama/SKILL.md) | `opentv://skills/short-drama` |
| [Motion comic](skills/opentv-comic-drama/SKILL.md) | `opentv://skills/comic-drama` |
| [3D blocking](skills/opentv-3d-sculta/SKILL.md) | `opentv://skills/sculta-3d` |
| Current canvas | `opentv://project/current/canvas` |

</details>

<a id="stack"></a>

## Tech stack and source map

| Layer | What OpenTV implements | Built with |
| --- | --- | --- |
| Studio | [Canvas editing](web/src/components/canvas/CanvasWorkspace.tsx) and [storyboard ordering](web/src/components/storyboard/StoryboardView.tsx) share one project. | React 19, React Flow, Zustand, Vite |
| Projects | [Project storage](server/projects/store.ts), [portable archives](server/projects/archive.ts) and [file watching](server/projects/watcher.ts). | Node.js, TypeScript, JSZip |
| Generation | [Run connected nodes](server/workflows/executor.ts), track takes and [route requests](server/providers/) to the selected provider. | Hono, Node.js, provider APIs |
| Media | [Build sets and render views](server/media/sculta.ts), then [normalize clips, mix audio and mux subtitles](server/media/ffmpeg.ts). | Sculta, Three.js, FFmpeg, FFprobe |
| Agents | [Discover local tools](server/agents/discovery.ts) and share [one catalog](server/mcp/tools.ts) across [stdio](mcp/index.ts) and [HTTP](server/index.ts). | Model Context Protocol SDK |
| Desktop | [Launch the local server and select folders](desktop/src/main.ts). | Electron |

**Experimental** · [Agent model switching](server/agent-models/adapters/) supports Codex, Claude Code, Antigravity, Hermes and OpenCode. It is off by default. Start with `OPENTV_AGENT_MODELS=1` to enable it. Restore existing switches in **Settings → Local Agents**.

<a id="publish-monetize"></a> <a id="roadmap"></a>

## Product roadmap

| Area | Available today | Proposed next steps |
| --- | --- | --- |
| Stories | Reusable workflows, project archives, shot history | More genre templates, continuity checks and shot-by-shot directing guides |
| 3D | Sculta sets, actor placement and saved camera angles | Animated camera paths and a Blender bridge |
| Local video | H3 hardware checks and setup scripts | In-app weight downloads and scheduling across GPUs |
| Publishing | Vertical and widescreen MP4, subtitle files and cost reports | Reframing, multilingual dubbing and publishing to video platforms |
| Collaboration | Local folder sync, paired takes and the DSH plugin | Script imports from shared documents, blind comparisons and [OpenGame](https://github.com/nexu-io/opengame) trailers |

<a id="community"></a>

## Contributors

<p align="center">
  <a href="https://github.com/heggria"><img src="https://avatars.githubusercontent.com/u/34475327?s=112" alt="heggria" width="56"></a>
  <a href="https://github.com/lefarcen"><img src="https://avatars.githubusercontent.com/u/20859779?s=112" alt="lefarcen" width="56"></a>
  <a href="https://github.com/luogao"><img src="https://avatars.githubusercontent.com/u/22949684?s=112" alt="luogao" width="56"></a>
  <a href="https://github.com/pftom"><img src="https://avatars.githubusercontent.com/u/26423749?s=112" alt="pftom" width="56"></a>
  <a href="https://github.com/zoeforfun"><img src="https://avatars.githubusercontent.com/u/254622774?s=112" alt="zoeforfun" width="56"></a>
</p>

Thanks to [heggria](https://github.com/heggria), [lefarcen](https://github.com/lefarcen), [luogao](https://github.com/luogao), [pftom](https://github.com/pftom), [zoeforfun](https://github.com/zoeforfun), [joey](https://github.com/nexu-io/opentv/commit/20e16ffcebcdde970b1126eb69f0b239b5afba96) and everyone who has tested a build or shared a shot.

[All contributors](https://github.com/nexu-io/opentv/graphs/contributors) · [Stargazers](https://github.com/nexu-io/opentv/stargazers) · [Open an issue](https://github.com/nexu-io/opentv/issues/new)

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_en"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go model subscriptions" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="Join the OpenTV Discord" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="OpenDesign on X (@OpenDesignHQ)" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="OpenDesign Developers on X (@OpenDesignDevs)" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign on YouTube" /></a>
</p>

### Make a first contribution

- **Share a scene** in [examples/](examples/). Include a preview, the editable project, credits and a short note on what to change. Remove credentials, personal paths and media you cannot redistribute.
- **Add a set** to [Sculta presets](server/media/sculta.ts). Include the source, units and a render that shows the intended angle.
- **Improve a workflow** in [templates](server/projects/templates.ts) or [skills](skills/). Describe the expected result and how you verified it in the [pull request](.github/pull_request_template.md).

<details>
<summary>Development and verification</summary>

[Repository guide](AGENTS.md) · [Product spec](docs/PRODUCT_SPEC.md) · [Test cases](docs/TEST_CASES.md) · [Release checklist](docs/TODO.md)

Run `npm run dev` for live updates. Use the Vite URL when changing local agent settings so the proxy preserves same-origin headers.

```sh
npm run typecheck
npm run lint:ui
npm run build
node --experimental-strip-types --test tests/tracert-tracking.test.ts tests/router-spa.test.ts tests/unit.test.ts tests/mcp-agent.test.ts
```

</details>

<a id="acknowledgements"></a>

## Credits and license

[OpenDesign](https://github.com/nexu-io/open-design) and [OpenGame](https://github.com/nexu-io/opengame) shaped the desktop and agent integrations. [React Flow](https://github.com/xyflow/xyflow) powers the canvas, the [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) connects clients, and [FFmpeg](https://ffmpeg.org/) handles the final cut. See the [design references](docs/REFERENCES.md) and [artwork notes](docs/assets/readme/stills/).

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
