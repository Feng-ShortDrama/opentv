<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenDesign TV"></p>

<p align="center"><strong>Higgsfield &amp; LibTV のオープンソース代替 —— AI 動画制作コストを 1/10 に削減し、100 万再生ヒットと 10 万ドル級ショートドラマを実現</strong></p>

<p align="center">
  <img src="docs/assets/readme/opentv-hero.ja.webp" width="100%" alt="OpenDesign TV —— Higgsfield & LibTV のオープンソース代替。22 のローカル AI Agent と 1/10 コストのマルチモーダルモデルで、9:16 ショートドラマ・モーションコミック・AI 映像を制作。">
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.19+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.ja.svg" alt="Apache 2.0 ライセンス"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.ja.svg" alt="OpenDesign 制作"></a>
</p>

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_ja"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="OpenDesign TV Discord" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="@OpenDesignHQ" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="@OpenDesignDevs" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign YouTube" /></a>
</p>

<p align="center"><a href="#quick-start">クイックスタート</a> · <a href="#agent-wall">対応 Agent</a> · <a href="#showcase">制作事例</a> · <a href="#features">主な特徴</a> · <a href="#publish-monetize">配信プラットフォームとロードマップ</a> · <a href="#technical-guide">MCP 設定</a> · <a href="#community">コミュニティ</a></p>

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [한국어](README.ko.md)

</div>

# OpenDesign TV とは

OpenDesign TV は、**オープンソース・ローカルファーストの Higgsfield & LibTV 代替ツール**であり、**ReelShort・DramaBox・PineDrama・NetShort・BUMP・Million** などのショートドラマ／モーションコミックを **「作る」だけでなく「観る」こともできる** フルスタック AI 映像制作スタジオです。

- 🚀 **ネイティブ BYOA：手元のコーディング Agent でドラマ全編を演出。** **41 個の Headless MCP ツール**を通じ、**GPT-6.3 Astra**（フレーム読解・3D 理解・字幕生成）、**Codex**、**Claude Code**、**DeepSeek（DSH）**、**Antigravity**、**WorkBuddy** から無限キャンバス DAG、画像・動画生成、リップシンク、FFmpeg マスタリングまで一気通貫で自動化。
- 🎬 **ヒット作のワークフローをワンクリックでリミックス。** ショートドラマ、モーションコミック、デジタルヒューマン広告、A/B 比較テンプレートを標準搭載。キャラ・画風・ボイス・多言語吹き替えを数分で差し替え可能。
- 💰 **1 本作って世界中で収益化：制作 → 多言語展開 → グローバル配信。** **MiniMax H3**、**HappyWan**、**MAGI-2**、**Nano Banana 3** で 1/10 コストで完成させた 1 つの絵コンテから、日・英・韓・西の多言語吹き替え＆リップシンクを一括生成し、**BUMP・Million・ReelShort・DramaBox・PineDrama・Vigloo・TikTok・Instagram Reels** へ同時配信。
- 💻 **ローカルファースト＆並列制限なし。** 透過的なローカルフォルダ管理＋ネイティブ Electron デスクトップアプリ。**ログイン不要の 100% BYOK**（631+ モデル）に対応し、**[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_ja)** での一括利用も可能です。

<a id="quick-start"></a>

## ⚡ クイックスタート

動作要件：**Node.js `>= 22.19.0`** および **FFmpeg / FFprobe**（macOS：`brew install ffmpeg`）。

### 1. ネイティブデスクトップアプリを起動（macOS / Windows / Linux）

ローカルエンジン内蔵、ネイティブフォルダ選択、ローカル CLI Agent 自動検出に対応（プリビルド版は [GitHub Releases](https://github.com/nexu-io/opendesign-tv/releases) で順次公開予定）：

```sh
git clone https://github.com/nexu-io/opendesign-tv.git
cd opendesign-tv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 2. ワンコマンドで 22 のローカル Agent を接続（BYOA）

ホスト設定・内蔵 Skill 導入・MCP ハンドシェイク検証を自動実行します（詳細は [`install.md`](install.md) または Studio 内の `/mcp-hub` を参照）：

```sh
npm run setup -- --host codex   # 対応：claude | agy | cursor | opencode | workbuddy | deepseek
npm run mcp:check
```

接続後、そのまま Agent に指示できます：

```text
OpenDesign TV MCP ツールと opentv://skills/short-drama を使って、9:16 サイバーパンク推理ショートドラマを作成してください。キャラクターと画風を固定し、MiniMax H3 と HappyWan で各カットを生成、Gemini TTS で吹き替え、FFmpeg で SRT 字幕付き final.mp4 を書き出してください。
```

### 3. 内蔵プロダクション Skill

[`skills/`](skills/) に収録され、5 つの MCP Resources（ライブキャンバス状態 `opentv://project/current/canvas` を含む）として公開されます：
- **`opentv-director`**（`opentv://skills/director`）：無限キャンバス DAG 設計、キャラクター固定、マルチテイク管理。
- **`opentv-short-drama`**（`opentv://skills/short-drama`）：9:16 縦型ドラマの冒頭 3 秒フック構成と 1/10 コストモデル設計。
- **`opentv-drama-adaptation`** (`opentv://skills/drama-adaptation`) — シーンの分析から脚本の翻案、演出までの手順を案内します。
- **`opentv-comic-drama`**（`opentv://skills/comic-drama`）：小説からの絵コンテ分解、キャラ三面図固定、モーションコミック合成。
- **`opentv-3d-sculta`**（`opentv://skills/sculta-3d`）：GPU 不要の純 Rust **Sculta** 3D ホワイトボックス配置と多視点レンダリング連携。

### 4. ソースから Web Studio を起動（ブラウザモード）

```sh
git clone https://github.com/nexu-io/opendesign-tv.git
cd opendesign-tv && npm install
cp .env.example .env.local   # ATLASCLOUD_API_KEY を設定（または設定画面で OpenDesign Go にログイン）
npm run build && npm start   # http://127.0.0.1:41730 を開く（開発時は npm run dev）
```

<a id="agent-wall"></a>

**22 のローカル Agent に対応（BYOA）** · [Agent を選ぶ](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 実機レンダリング事例・内蔵テンプレート & Studio プレビュー

実機で完走した完成作品（[`examples/`](examples/)）、ワンクリック複製可能な 8 種テンプレート（[`featuredCases.ts`](web/src/data/featuredCases.ts)）、5 種の純 Rust **Sculta** 3D セット（[`examples/sets/`](examples/sets/)）、16 種の監督 Skills（[`skills/`](skills/)）を同梱。

### 実機完成作品 & 3D セット

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="Neon Rain — 9:16 サイバーパンク短編ドラマ"></picture><br>
<strong>Neon Rain（ネオンレイン）</strong> · <code>9:16 ショートドラマ · $0.338 · 76% 削減</code><br>
<code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg。<br>
<a href="examples/short-drama-neon-rain/final.mp4">final.mp4 を視聴</a> · <a href="examples/short-drama-neon-rain/cost-report.json">コスト明細 →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="Cyber Chang'an — 16:9 モーションコミック"></picture><br>
<strong>Cyber Chang’an（サイバー長安）</strong> · <code>16:9 モーションコミック · $0.614 · Codex CLI</code><br>
ローカル <strong>Codex CLI</strong> が自動演出：<code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → FFmpeg。<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">final.mp4 を視聴</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">コスト明細 →</a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="examples/last-ferry/crossing.webp" width="100%" alt="Last Ferry — 3D 補助サスペンス短編"><br>
<strong>Last Ferry（最終フェリー）</strong> · <code>16:9 サスペンス · 3D 小道具 + .opentv.zip</code><br>
ストーリーボード 3 枚と Sculta 3D カセット（<code>cassette.glb</code>）の 2 アングルを組み合わせた即導入パッケージ。<br>
<a href="examples/last-ferry/README.md">解説を読む</a> · <a href="examples/last-ferry/last-ferry.opentv.zip">.opentv.zip を取得 →</a>
</td>
<td width="50%" valign="top">
<img src="examples/sets/tang-pavilion-base.png" width="100%" alt="Rust Sculta 3D セット"><br>
<strong>5 種の GPU 不要 Sculta 3D セット</strong> · <code>.glb + 多視点構図</code><br>
唐風楼閣、サイバー街灯、室内ステージ、SF エアロック、プロップ台座を <code>stage3d</code> へそのまま展開。<br>
<a href="examples/sets/README.md">5 つの 3D セットを見る →</a>
</td>
</tr>
</table>

### ワンクリック複製できる 8 種テンプレート

<table width="100%">
<tr>
<td width="25%" valign="top"><img src="web/public/covers/neon-rain.jpg" width="100%" alt="Neon Rain"><br><strong>ネオンレイン</strong><br><code>9:16 · ~$0.21</code> · 都市ミステリー</td>
<td width="25%" valign="top"><img src="web/public/covers/cyber-changan.jpg" width="100%" alt="Cyber Chang'an"><br><strong>サイバー長安</strong><br><code>16:9 · ~$0.34</code> · 中華サイバー漫劇</td>
<td width="25%" valign="top"><img src="web/public/covers/xianxia-sword.jpg" width="100%" alt="Cloudbreaker"><br><strong>青鋒破雲</strong><br><code>9:16 · ~$0.26</code> · 仙侠モーション漫劇</td>
<td width="25%" valign="top"><img src="web/public/covers/twist-revenge.jpg" width="100%" alt="Black Card Reveal"><br><strong>ブラックカード逆転</strong><br><code>9:16 · ~$0.24</code> · 逆転爽快ドラマ</td>
</tr>
<tr>
<td width="25%" valign="top"><img src="web/public/covers/digital-lipsync.jpg" width="100%" alt="Digital Lip-Sync"><br><strong>デジタルリップシンク</strong><br><code>9:16 · ~$0.18</code> · UGC 広告・解説</td>
<td width="25%" valign="top"><img src="web/public/covers/ab-compare.jpg" width="100%" alt="H3 vs HappyWan"><br><strong>H3 vs HappyWan</strong><br><code>9:16 · ~$0.31</code> · 同カット A/B 比較</td>
<td width="25%" valign="top"><img src="web/public/covers/mecha-wasteland.jpg" width="100%" alt="Iron Dome"><br><strong>アイアンドーム</strong><br><code>16:9 · ~$0.20</code> · 終末メカ漫劇</td>
<td width="25%" valign="top"><img src="web/public/covers/midnight-call.jpg" width="100%" alt="Midnight Call"><br><strong>深夜の着信</strong><br><code>9:16 · ~$0.14</code> · 心理スリラー</td>
</tr>
</table>

### Studio コア画面

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenDesign TV 無限キャンバス DAG"><br>
<strong>無限キャンバス DAG</strong> · 8 種ノード（<code>stage3d</code> 含む）、A/B 比較、v1/v2 テイク管理、リアルタイムコスト計測。
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenDesign TV ストーリーボード"><br>
<strong>ストーリーボード &amp; 一貫性ロック</strong> · キャラ・画風を全カット固定し、ローカル FFmpeg で 1080p + SRT 出力。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="examples/last-ferry/stage.webp" width="100%" alt="OpenDesign TV Stage3D"><br>
<strong>Stage3D · Rust Sculta 3D 配置</strong> · GPU 不要でカメラワーク（<code>A → B</code>）を組み、キーフレームと動画生成へ直結。
</td>
<td width="50%" valign="top">
<img src="docs/assets/remake/studio-entry.png" width="100%" alt="OpenDesign TV リメイクスタジオ"><br>
<strong>ワンクリック短編ドラマ翻案スタジオ</strong> · バズ動画や短編小説を入れるだけで構成解析・配役・翻案・書き出しまで完結。
</td>
</tr>
</table>

<details>
<summary><strong>その他 6 枚の画面スクリーンショットとテンプレート / Skill 一覧を展開</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/home-dashboard.png" width="100%" alt="ホーム画面"><br><strong>ホーム &amp; テンプレート集</strong> · フォルダ直開き、<code>.opentv.zip</code> 移行、8 種テンプレート即起動。</td>
<td width="50%" valign="top"><img src="docs/assets/agent-mentions.png" width="100%" alt="OpenDesign TV BYOA Agent パネル"><br><strong>BYOA Agent コパイロット</strong> · <code>@model / @node / @asset</code> 参照に対応。サイドバー／フローティング切替可。</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/node-param-dock.png" width="100%" alt="OpenDesign TV パラメータドック"><br><strong>フローティング設定ドック</strong> · モデル・比率・秒数・リップシンク・Ref2V・見積り費用を即座に調整。</td>
<td width="50%" valign="top"><img src="docs/assets/usage-analytics.png" width="100%" alt="コスト分析"><br><strong>10 倍コスト削減アナリティクス</strong> · フラグシップ基準との差額をリアルタイム可視化。</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-default-models-en.png" width="100%" alt="モデル設定"><br><strong>デフォルトモデル &amp; プロバイダ</strong> · OpenDesign Go ログイン＋AtlasCloud / Fal / WaveSpeed BYOK。</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="ライトテーマ"><br><strong>ダーク / ライト両対応</strong> · キャンバス・ストーリーボード・翻案・設定画面まで完全対応。</td>
</tr>
</table>

> 全 16 種の組み込み監督 Skills は [`skills/catalog.json`](skills/catalog.json)、ワークフローテンプレート定義は [`server/projects/templates.ts`](server/projects/templates.ts) を参照してください。

</details>

<a id="features"></a>

## ✨ 主な特徴

### 1. クローズド SaaS（LibTV / Higgsfield / OpenArt）との比較

| 比較項目 | クローズド SaaS 動画ツール | OpenDesign TV |
| --- | --- | --- |
| **Agent 構成** | 固定の組み込みアシスタントのみ | **ネイティブ BYOA + 41 Headless MCP ツール**（GPT-6.3 Astra / Codex / Claude Code / DeepSeek DSH） |
| **並列実行** | クラウド側の厳格な直列制限 | **ローカル並列スケジューリング** + マルチプロバイダ BYOK + SHA-256 楽観ロック |
| **モデルとコスト** | 独自クレジット制（1 話 `~$15–$50+`） | **オープン BYOK**（631+ モデル）+ **OpenDesign Go** 原価直結（**`~$1.50–$3.50`/話**） |
| **統合プラン** | Agent と動画クレジットが別課金 | **ワンストップ統合**：デスクトップ `cc-switch` 連携（予定）で Agent と動画を 1 プランでカバー |
| **キャンバス & LLM** | 固定 Web フロー | **単ノード微調整 + Agent DAG** + 高度 LLM/VLM ノード（絵コンテ分解・フレーム読解・字幕化） |
| **資産主権 & 公開** | クラウド専有・クローズド | **ローカルフォルダ保存** + `.opentv.zip` + **FFmpeg** + **Apache-2.0 オープンソース** |

<a id="model-wall"></a> <a id="cost-models"></a>

### 2. フルスタック 1/10 コスト・マルチモーダルモデル（BYOK + OpenDesign Go）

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

| レイヤー | 1/10 コスト主力 | フラグシップ / 専門モデル |
| --- | --- | --- |
| **脚本・演出・映像理解** | `DeepSeek V4.1 Flash`（`$0.14/1M`）、`MiMo V2.6` | `GPT-6.3 Astra`（フレーム読解 / 3D / 字幕）、`Claude`、`Gemini` |
| **キーフレーム・コミック** | `GPT Image 2.5 Flare`（`$0.003/枚`）、`Nano Banana 3`（`$0.017/枚`） | `GPT Image 2.6`、`Seedream 5.5`、`FLUX`、`Image Upscaler` |
| **動画生成・演技** | `MiniMax H3 Dev`（`$0.015/s`）、`HappyWan`（`$0.045/s`） | `MAGI-2`（`$0.08/s`）、`Kling 4.5`、`Seedance 2.5`、`Veo` |
| **リップシンク・延長・超解像** | `VEED Lip-Sync`（`$0.013`）、`Video Upscaler`（`$0.018`） | `Sync Lip-Sync v3`、`H3 Ref2V`、`HappyWan Extend` |
| **音声・マスタリング** | `Gemini 2.5 Flash TTS`（`$0.004`）、ローカル **FFmpeg**（`$0`） | `ElevenLabs v3`、`BytePlus Speech`、`Suno`、3D プリビズ（予定） |

#### 10 倍コスト削減比較

| プラットフォーム / 構成 | 代表モデル | 秒単価目安 | 60 秒エピソード予算 |
| --- | --- | --- | --- |
| **海外クラウドフラグシップ**（参考） | Artlist / Runway | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **クローズドキャンバス**（参考） | Higgsfield / OpenArt / LibTV | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **フラグシップ API 基準** | `bytedance/seedance-2.5` | `$0.125/s` | `~$8.50` |
| **OpenDesign TV 標準構成** | `happywan` · `magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenDesign TV 1/10 コスト構成** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/枚`** | **`~$1.50 – $3.50`** |
| **OpenDesign TV ローカル H3**（ロードマップ） | デスクトップ内蔵ローカル MiniMax H3 | **`$0/s`** | **`$0` 推論費** |

### 3. 自動化された映像制作ループ

1. **自動脚本分解 & キャスティング**：小説やプロットからキャラ・背景・小道具を抽出しボイスを割り当て。
2. **キャラクター & 画風ロック**：固定したビジュアル特徴と参照フレームを下流の全画像・`Ref2V` 動画ノードへ自動注入。
3. **同カット A/B 比較 & テイク履歴**：複数モデルを並列比較し、履歴の切り替えや実行中ジョブの中断が可能。
4. **ストーリーボード & マルチトラック**：カット単位で台詞・音声を編集し、映像・TTS・BGM/SFX を同期。
5. **ローカル FFmpeg 書き出し**：`9:16` / `16:9` `1080p` 正規化、音声ミックス、SRT 字幕埋め込みを一括完了。

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 1 本作って世界中で収益化

脚本と絵コンテ制作は一度だけ。OpenDesign TV で多言語吹き替え・リップシンク・字幕を一括展開し、世界の高収益ショートドラマ＆広告市場へ同時配信して、最初の **10 万ドル級ヒット作** を実現しましょう：

### グローバル高収益プラットフォーム一覧

| 地域・市場 | 主要プラットフォーム | 収益モデル & 海外展開 |
| --- | --- | --- |
| **🇯🇵 日本** | **NetShort**、**DramaBox**、**BUMP**、**Million（ミリオン）** | **高 ARPU 課金・サブスク市場**：アニメ／モーションコミック＆縦型ドラマ |
| **🇰🇷 韓国** | **NetShort**、**DramaBox**、**DramaWave**、**Vigloo** | **高単価ドラマ市場**：サスペンス・ロマンス縦型劇の韓国語ローカライズ |
| **🇺🇸 米国（世界最大 IAP 市場）** | **ReelShort**、**DramaBox**、**PineDrama** | **世界最大のアプリ内課金市場**：英語吹き替え＋SRT で高単価ユーザーへ直結 |
| **🇬🇧🇨🇦🇦🇺🇪🇺 欧米・豪州** | **ReelShort**、**DramaBox**、**FlickReels** | **単一キャンバスで多言語展開**：再撮影ゼロで英・仏・独・西語へ同時配信 |
| **🇨🇳 中国本土** | **紅果短劇（Hongguo）**、**Douyin**、**Kuaishou**、**Xiaohongshu**、**Bilibili** | **広告レベニューシェア＋有料配信**：9:16 連続ショートドラマ＆長編漫劇 |
| **🇮🇩🇮🇳 東南アジア・インド** | **Melolo**、**PineDrama**、**FreeReels**、**Story TV**、**QuickTV**、**Kuku TV** | **急成長市場への大量展開**：1/10 コストで多言語量産し高成長トラフィックを獲得 |
| **🌍 SNS & 獲得広告** | **Instagram Reels**、**TikTok**、**YouTube Shorts**、**Meta / AppLovin** | **獲得広告・コマース収益**：冒頭 3 秒 UGC 広告＋**OpenDesign TV × OpenGame** 連携 |

### 対応状況とロードマップ

| 領域 | 現在対応済み | ロードマップ（開発中） |
| --- | --- | --- |
| **100+ ヒットテンプレート** | 標準 4 テンプレート + 任意キャンバス保存 + `.opentv.zip` | **TOP 100 ショートドラマ・連続漫劇・広告テンプレート**（BUMP / ReelShort / DramaBox 準拠） |
| **ワン・プラン Agent 連携** | OpenDesign Go ログイン + `npm run setup` + 41 MCP ツール | **デスクトップ `cc-switch` 同期**（Codex / Claude / Antigravity / Hermes / OpenCode）+ **DSH / WorkBuddy / ChatGPT** |
| **高度 VLM & 3D プリビズ** | `text` / `script` / `director` LLM ノード | **GPT-6.3 Astra 映像フレーム読解＆自動字幕** + **Blender / 純 Rust 3D (`Sculta`)** 白箱プリビズ連携 |
| **ローカル `$0/s` GPU 推論** | デュアルゲートウェイ（OpenDesign Go + BYOK）+ Electron | **デスクトップワンクリック MiniMax H3 / ComfyUI ローカル導入**（API 費ゼロで無制限生成） |
| **プラグイン & Skill 市場** | 内蔵 3 Skill + MCP Resources | **Feishu / Notion / 小説プラットフォーム連携プラグイン** + **Skill マーケットプレイス** |
| **広告連携 & Video Arena** | リップシンク広告テンプレート + 同カット A/B 分岐 | **OpenDesign TV × [OpenGame](https://github.com/nexu-io/opengame)** 動画広告＋プレイアブル広告連携 & **リアルタイム Video Arena** |

<a id="technical-guide"></a>

## 🛠️ Headless MCP 設定と 41 ツール

<a id="agent-setup"></a> <a id="choose-agent"></a>

### ローカル Agent を接続（QR 不要 · 専用 `/mcp-hub` 画面）

Stdio（`~/.opentv/run-mcp.mjs`）および Streamable HTTP（`http://127.0.0.1:41730/mcp`）に対応。`npm run setup -- --host <agent>` または `/mcp-hub` からワンクリック設定できます：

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

- <a id="codex-setup"></a>**Codex CLI**：`npm run setup -- --host codex`
- <a id="claude-setup"></a>**Claude Code**：`npm run setup -- --host claude` 実行後、`/mcp` で確認
- <a id="antigravity-setup"></a>**Antigravity**：`npm run setup -- --host agy`
- <a id="deepseek-setup"></a>**DeepSeek（DSH）/ WorkBuddy / ChatGPT**：`npm run setup -- --host deepseek|workbuddy|chatgpt`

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

### 41 個の Headless MCP ツール

| グループ | ツール | 用途 |
| --- | --- | --- |
| **アカウント（2）** | `opentv_account_login`, `opentv_account_status` | ブラウザでの OpenDesign ログインと API キー状態確認 |
| **短編ドラマの翻案 (6)** | `opentv_analyze_reference`, `opentv_adapt_analyze`, `opentv_adapt_list_sources`, `opentv_adapt_get_source`, `opentv_adapt_draft_script`, `opentv_adapt_build_workflow` | 参考映像の分析、素材の検索、脚本の下書き、編集可能なワークフローの作成 |
| **プロジェクト・診断（7）** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_open_preview`, `opentv_list_canvases`, `opentv_create_canvas` | 環境・FFmpeg 診断、プロジェクト、プレビュー・キャンバスタブ管理 |
| **キャンバス構成（8）** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | ノード操作、テイク切替、DAG 一括構築＆楽観ロック |
| **素材・検査（4）** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | ローカル素材取込、キャラ・音声抽出、FFprobe 検証 |
| **実行・モデル（6）** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | 単カット／全工程実行、ジョブ管理、631+ モデル検索 |
| **3D 空間配置・Local H3（4）** | `opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update`, `opentv_local_h3_status` | Rust Sculta `.glb` 生成、多視点レンダリング、`stage3d` カメラ更新、Local H3 GPU 確認 |
| **書き出し・テンプレート（4）** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | FFmpeg 結合・SRT 埋込、`.opentv.zip`、テンプレート展開 |

<a id="community"></a>

## 🤝 OpenDesign TV を一緒に育てましょう

ショートドラマ／広告テンプレート（[`server/projects/templates.ts`](server/projects/templates.ts)）、演出 Skill（[`skills/`](skills/)）、ローカル GPU／BYOK アダプタ（[`server/providers/`](server/providers/)）などのコントリビューションを歓迎します。

[Issue を投稿](https://github.com/nexu-io/opendesign-tv/issues) · [Discord](https://discord.com/invite/M7NnHS9gNa) · [@OpenDesignHQ](https://x.com/OpenDesignHQ) · [@OpenDesignDevs](https://x.com/OpenDesignDevs)

**OpenDesign オープンソースファミリー：** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenDesign TV**

<a id="acknowledgements"></a>

## 🙏 謝辞

| プロジェクト | ライセンス | 役割 |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | 共通モデルゲートウェイ、Electron Sidecar、BYOA・MCP 基盤 |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** · **[MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)** · **[FFmpeg](https://ffmpeg.org/)** | MIT / LGPL | 無限キャンバスエンジン、22 Agent 連携、ローカル動画マスタリング |
| **[Toonflow-app](https://github.com/HBAI-Ltd/Toonflow-app)** · **[WaooWaoo](https://github.com/waooAI/waoowaoo)** · **[BeefTV](https://github.com/glanderness/BeefTV)** · **[Nomi](https://github.com/aqm857886159/Nomi)** · **[open-ai-canvas](https://github.com/ddcat-ai/open-ai-canvas)** · **[infinite-canvas](https://github.com/basketikun/infinite-canvas)** · **[video-canvas](https://github.com/zaylora/video-canvas)** | コミュニティ参考 | ショートドラマ／漫劇パイプライン、無限キャンバス UX の着想（[`docs/REFERENCES.md`](docs/REFERENCES.md)） |

## コントリビューター

<a href="https://github.com/nexu-io/opendesign-tv/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nexu-io/opendesign-tv&amp;max=500&amp;columns=20&amp;anon=1" alt="OpenDesign TV Contributors" />
</a>

## Star History

<a href="https://www.star-history.com/#nexu-io/opendesign-tv&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopendesign-tv&amp;type=Date&amp;theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=nexu-io%2Fopendesign-tv&amp;type=Date" />
    <img alt="OpenDesign TV Star History" src="https://api.star-history.com/svg?repos=nexu-io%2Fopendesign-tv&amp;type=Date" />
  </picture>
</a>

## ライセンス

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
