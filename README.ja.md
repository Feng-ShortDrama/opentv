<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenTV"></p>

<p align="center"><strong>🎬 オープンソースの LibTV &amp; Higgsfield 代替 — 1/10 のコストで AI 映画・ショートドラマを制作 ⚡</strong></p>

<p align="center">
  <img src="docs/assets/readme/opentv-hero.webp" width="100%" alt="OpenTV — Higgsfield & LibTV のオープンソース代替。22 種類のローカル AI エージェントと 1/10 コストのマルチモーダルモデルで、無限キャンバス上で 9:16 ショートドラマ、モーションコミック、AI 映画を制作。">
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.ja.svg" alt="Apache 2.0 ライセンス"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.ja.svg" alt="OpenDesign 開発"></a>
</p>

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_ja"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go モデルサブスクリプション" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="OpenTV Discord コミュニティに参加" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="OpenDesign 公式 X (@OpenDesignHQ)" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="OpenDesign Developers X (@OpenDesignDevs)" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign YouTube チャンネル" /></a>
</p>

<p align="center"><a href="#quick-start">⚡ クイックスタート</a> · <a href="#agent-wall">🤖 対応エージェント</a> · <a href="#showcase">🎬 制作事例 &amp; テンプレート</a> · <a href="#features">✨ 選ばれる理由</a> · <a href="#publish-monetize">🚀 ロードマップ</a> · <a href="#technical-guide">🛠️ セットアップ &amp; MCP</a> · <a href="#community">🤝 コミュニティ</a></p>

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [한국어](README.ko.md)

</div>

# 🎥 OpenTV の紹介

**OpenTV** は、**オープンソースかつローカルファーストの Higgsfield & LibTV 代替デスクトップアプリ**です。**GPT 6.3 Astra**、**Codex**、**Claude Code**、**DeepSeek** など 22 種類のローカルコーディングエージェントを、フルスタックの AI 映画・ショートドラマ（縦型ドラマ）・モーションコミック制作スタジオへと変えます。小説や一行のプロットから、**100 万再生クラスのバズ動画**や **$100K 規模の連続ショートドラマ**を**従来の 1/10 の制作コスト**で生み出せます。

- 🚀 **手元のエージェント（BYOA）でドラマ全編・3D ブロッキング・AI 映画を演出。** 脚本分解、キャラクターキャスティング、8 ノードの無限キャンバス DAG（純 Rust 製 **Sculta 3D** ホワイトボックス `stage3d` ブロッキングを含む）、ローカル素材インポート、動画生成、リップシンク、FFmpeg マスタリングまで、**Codex**、**Claude Code**、**DeepSeek (DSH)**、**Antigravity**、**WorkBuddy**、**GPT 6.3 Astra** から **32 個のヘッドレス MCP ツール**経由で一気通貫制御（OAuth QR 不要・ローカル並列実行数無制限・1200 秒長時間レンダリング対応）。
- 🎬 **あらゆるドラマワークフローをワンクリックでリミックス＆スタイル変更。** 組み込みの**ショートドラマ、モーションコミック、AI プレゼンターリップシンク、Video Arena 比較テンプレート**（**100 以上のバイラルドラマ＆広告テンプレート**へ拡充中）から即開始でき、実績あるカット割りのテンポを保ったままキャスト・世界観・声・画風を数分で差し替え可能。
- 💰 **`$0` ローカル H3 または 1/10 コストのクラウドで 100 万再生ヒット＆ $100K ドラマを量産。** ワンコマンドで **Local MiniMax H3**（[`scripts/local-h3/`](scripts/local-h3/README.md)）を導入すれば **`$0/秒` で GPU 無制限生成**が可能。クラウドの **MiniMax H3**（`$0.015/秒`）、**HappyWan**（`$0.045/秒`）、**MAGI-2**（`$0.080/秒`）、**Nano Banana 3**（`$0.017/枚`）と組み合わせれば、60 秒エピソードの制作費を `$15–$50+` から **`~$1.50–$3.50`** まで削減できます。
- 💻 **ローカルファーストのデスクトップアプリ、内蔵エージェントモデル切替＆ネイティブ DSH プラグイン。** プロジェクトはそのまま見通せるローカルフォルダとして保存され、`.opentv.zip` での可搬性、ローカル並列 DAG 実行（クラウド特有の単一並列 `429` 待ち行列なし）、ネイティブ **Electron デスクトップアプリ**、**DeepSeek Harness (`DSH`)** ネイティブ分割ペインプラグイン（[`integrations/dsh/`](integrations/dsh/README.md)）を備えています。**ログイン不要の 100% BYOK**（`631+` モデル）で動作し、**[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_ja)** にサインインすれば、内蔵 `cc-switch` 風 **Agent Model Switcher** で **Codex・Claude Code・Antigravity・Hermes・OpenCode** へ最新 LLM 設定をアトミック同期できます。

<a id="quick-start"></a> <a id="快速开始"></a>

## ⚡ クイックスタート

動作要件：**Node.js `>= 22.18.0`** および **FFmpeg / FFprobe**（macOS の場合は `brew install ffmpeg`）。

### 💻 1. OpenTV デスクトップアプリを起動（macOS / Windows / Linux）

OpenTV にはローカルサイドカーエンジン内蔵・ネイティブフォルダ選択・ローカル CLI エージェント自動検出を備えたネイティブ **Electron デスクトップアプリ**（`desktop/`）が同梱されています（ビルド済みインストーラーは **[GitHub Releases](https://github.com/nexu-io/opentv/releases)** で配布予定）：

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 🤖 2. 22 種類のローカルコーディングエージェントを接続（BYOA）

[`install.md`](install.md) に従うか、ワンコマンドのホストインストーラーを実行して固定ランチャー（`~/.opentv/run-mcp.mjs`）の作成、組み込み Skills のインストール、MCP ハンドシェイク疎通確認を一括で行えます：

```sh
npm run setup -- --host codex   # その他: claude | agy | cursor | opencode | <agent>
npm run mcp:check
```

OpenTV Studio（`http://127.0.0.1:41730`）の起動中に、**Codex CLI**、**Claude Code**、**Antigravity**、**DeepSeek**、**Cursor**、**Gemini CLI** などの MCP クライアントを `http://127.0.0.1:41730/mcp` に接続（または `npm run mcp` で Stdio 接続）し、以下を貼り付けます：

```text
Use OpenTV MCP tools and opentv://skills/short-drama to create a 9:16 cyber-suspense short drama episode with character consistency locked, MiniMax H3 + HappyWan video shots, Gemini TTS dialogue, and an FFmpeg final.mp4 with embedded SRT subtitles.
```

### 🎭 3. 組み込み制作 Skills（4 プレイブック + 5 MCP リソース）

接続したすべてのエージェントは、[`skills/`](skills/) にある 4 つの制作プレイブック（MCP リソース `opentv://skills/director`、`opentv://skills/short-drama`、`opentv://skills/comic-drama`、`opentv://skills/sculta-3d`、およびライブキャンバス状態 `opentv://project/current/canvas` としても公開）へ自動アクセスできます：

- **`opentv-director`** — 無限キャンバス DAG のオーケストレーション、エンティティロック、マルチテイク管理。
- **`opentv-short-drama`** — `9:16` 縦型ショートドラマのテンポ設計、ボイスキャスティング、1/10 コストモデルルーティング。
- **`opentv-comic-drama`** — 小説からのコマ割り脚色、統一画風キャラクターシート、モーションコミックマスタリング。
- **`opentv-3d-sculta`** — GPU 不要の純 Rust **Sculta** 3D ホワイトボックスセット配置（`front`/`left`/`right`/`iso`/`top`/`quad`）からキーフレーム生成・`HappyWan` / `MAGI-2` / `H3 Ref2VA` への連携。

### 🔋 4. OpenTV Studio、Local MiniMax H3（`$0/秒`）、ネイティブ DSH プラグインを起動

```sh
# ローカル OpenTV Studio（ブラウザ版）
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install
cp .env.example .env.local   # ATLASCLOUD_API_KEY を設定（または Settings から OpenDesign Go にログイン）
npm run build && npm start   # http://127.0.0.1:41730 を開く（開発時は `npm run dev`）

# オプション: ワンクリック Local MiniMax H3（$0/秒 ローカル GPU 無制限 — FreeVideo / h3.c / ComfyUI）
node scripts/local-h3/doctor-h3.mjs
bash scripts/local-h3/setup-h3.sh   # Windows: scripts/local-h3/setup-h3.ps1

# オプション: ネイティブ DeepSeek Harness (DSH) 分割ペイン IDE プラグイン
node --experimental-strip-types integrations/dsh/start.ts
```

> **実験的機能：エージェントモデル切替（`OPENTV_AGENT_MODELS=1`）:** ローカルエージェント（`Codex`、`Claude Code`、`Antigravity`、`Hermes`、`OpenCode`）を OpenDesign Go へ切り替える機能はデフォルト無効です。有効にするには `OPENTV_AGENT_MODELS=1` を付けてサーバーを起動してください。適用済みの切替設定は維持され、いつでも **Settings → Local Agents** から元に戻せます。

<a id="agent-wall"></a>

**22 種類のローカルエージェントに対応（BYOA）** · [エージェントを選ぶ](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 実制作サンプル、8 つの組み込みテンプレート＆スタジオリソース

OpenTV には **2 本の完全なエンドツーエンド実制作サンプル**（`examples/`）、**8 つのワンクリックリミックステンプレート**（`web/src/data/featuredCases.ts` + `templates/workflows/`）、**純 Rust 製 Sculta 3D ホワイトボックスブロッキング**、**4 つの組み込み監督スキル**が初期搭載されており、すべてローカルで編集・即実行できます。

### 🎞️ 1. エンドツーエンド実制作サンプル（アニメーションプレビュー・再生可能 MP4・検証済みコスト明細）

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="Neon Rain — $0.3383 で制作された 9:16 ショートドラマ実例"></picture><br>
<strong>《霓虹雨夜 · Neon Rain》</strong> · <code>9:16 ショートドラマ · 合計 $0.338 · コスト −76%</code><br>
実生成 2 カット構成マスター：<code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg SRT。<br>
<a href="examples/short-drama-neon-rain/final.mp4">final.mp4 を視聴</a> · <a href="examples/short-drama-neon-rain/canvases/canvas-1.canvas.json">キャンバス DAG</a> · <a href="examples/short-drama-neon-rain/cost-report.json">コスト明細 →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="Cyber Chang'an — Codex CLI で制作された 16:9 サイバー国風モーションコミック実例"></picture><br>
<strong>《赛博长安 · Cyber Chang’an》</strong> · <code>16:9 モーションコミック · 合計 $0.614 · Codex CLI</code><br>
<strong>Codex CLI</strong> による全自動制作：<code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → <code>Gemini TTS</code> → FFmpeg。<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">final.mp4 を視聴</a> · <a href="examples/comic-drama-cyber-changan/canvases/canvas-1.canvas.json">キャンバス DAG</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">コスト明細 →</a>
</td>
</tr>
</table>

### 🧊 2. 純 Rust Sculta 3D ブロッキング → シネマショット＆テンプレートギャラリー

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/readme/showcase/sculta-3d-to-cinema.webp" width="100%" alt="純 Rust Sculta 3D ホワイトボックスブロッキングからカメラ構図完全一致のネオン雨夜シネマフレームへ変換"><br>
<strong>純 Rust Sculta 3D → カメラ一致シネマショット</strong> · <code>38ms GPU 不要 · stage3d</code><br>
純 Rust <code>.glb</code> ホワイトボックスビューでレンズ画角・高架モノレール・人物配置を正確に決め、<code>Nano Banana 3</code> → <code>HappyWan</code> / <code>MiniMax H3</code> で 1:1 スタイル化。<br>
<a href="skills/opentv-3d-sculta/SKILL.md">Sculta 3D スキルを読む →</a>
</td>
<td width="50%" valign="top">
<img src="docs/assets/home-flow-featured.png" width="100%" alt="8 つのショートドラマ・モーションコミック・リップシンク・A/B 比較ワークフローを備えた OpenTV ホームテンプレートウォール"><br>
<strong>8 テンプレート内蔵ホームウォール</strong> · <code>1 クリックローカルリミックス · Prism CMS + R2</code><br>
縦型ショートドラマ、国風モーションコミック、リップシンク広告、A/B モデル比較を絞り込み、任意のマルチノードグラフをワンクリックでローカル複製。<br>
<a href="templates/README.md">テンプレートパイプラインを見る →</a>
</td>
</tr>
</table>

### 🧩 3. ワンクリックリミックス対応ワークフロー（さらに 6 ジャンルを即実行）

<table width="100%">
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/xianxia-sword.jpg" width="100%" alt="Cloudbreaker — 9:16 仙侠モーションコミックテンプレート"><br>
<strong>Cloudbreaker · 《青锋破云》</strong><br>
<code>9:16 仙侠コミック · 7 ノード · ~$0.26</code><br>
絶壁の剣士＋霊剣陣（<code>NB3</code> + <code>GPT Image 2.5</code> → <code>H3</code> + <code>MAGI-2</code> + TTS）。<br>
<a href="web/src/data/featuredCases.ts">DAG を見る →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/twist-revenge.jpg" width="100%" alt="Black Card Reveal — 9:16 都市逆転ショートドラマテンプレート"><br>
<strong>Black Card Reveal · 《黑卡归来》</strong><br>
<code>9:16 逆転劇ドラマ · 7 ノード · ~$0.24</code><br>
冒頭 3 秒の舞踏会フック＋正体判明クローズアップ（<code>NB3</code> → <code>H3</code> + <code>HappyWan</code> + TTS）。<br>
<a href="web/src/data/featuredCases.ts">DAG を見る →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/mecha-wasteland.jpg" width="100%" alt="Iron Dome — 16:9 メカ荒野モーションコミックテンプレート"><br>
<strong>Iron Dome · 《铁穹纪元》</strong><br>
<code>16:9 メカ SF · 5 ノード · ~$0.20</code><br>
ワイド画面の砂嵐メカキーフレーム＋トラッキング映像＋<code>ElevenLabs SFX</code> ミックス。<br>
<a href="web/src/data/featuredCases.ts">DAG を見る →</a>
</td>
</tr>
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/midnight-call.jpg" width="100%" alt="Midnight Call — 9:16 心理スリラーショートドラマテンプレート"><br>
<strong>Midnight Call · 《午夜来电》</strong><br>
<code>9:16 スリラー · 5 ノード · ~$0.14</code><br>
点滅する深夜地下鉄のサスペンス・プッシュイン＋不気味な囁きナレーション＋1080p 書き出し。<br>
<a href="web/src/data/featuredCases.ts">DAG を見る →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/digital-lipsync.jpg" width="100%" alt="デジタルヒューマン・リップシンク広告テンプレート"><br>
<strong>Digital Human Lip-Sync</strong><br>
<code>9:16 UGC &amp; プレゼンター · 5 ノード · ~$0.18</code><br>
ポートレート 1 枚＋フック台本 → ベース動作 + <code>Gemini TTS</code> + <code>VEED Lip-Sync</code>。<br>
<a href="templates/workflows/tpl-digital-human-lipsync/template.json">テンプレート JSON →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/ab-compare.jpg" width="100%" alt="MiniMax H3 vs HappyWan A/B 比較テンプレート"><br>
<strong>H3 vs. HappyWan A/B Arena</strong><br>
<code>1/10 コスト比較 · 4 ノード · ~$0.31</code><br>
1 枚のキーフレームを <code>MiniMax H3</code> と <code>HappyWan</code> に分岐させ、コスパと動きを並列比較。<br>
<a href="templates/workflows/tpl-ab-compare-h3-happywan/template.json">テンプレート JSON →</a>
</td>
</tr>
</table>

### 📦 4. 同梱リソース一覧（リポジトリに収録済みの資産）

| リソースパック | 収録数 | 場所 | すぐに使える内容 |
| --- | --- | --- | --- |
| **エンドツーエンド実制作サンプル** | **2 フルプロジェクト** | [`examples/`](examples/) | 完全な `canvas-1.canvas.json`、キーフレーム、動画クリップ、TTS 音声、`final.mp4`、`final.srt`、明細付き `cost-report.json` |
| **ワンクリックリミックステンプレート** | **8 ワークフロー** | [`featuredCases.ts`](web/src/data/featuredCases.ts) · [`templates/`](templates/) | サーバー / R2 テンプレート 4 種 + 追加ジャンルテンプレート 4 種（ショートドラマ、仙侠、メカ、スリラー、リップシンク、A/B 比較） |
| **監督＆ 3D スキル** | **4 `SKILL.md` プレイブック** | [`skills/`](skills/) | `opentv-director`、`opentv-short-drama`、`opentv-comic-drama`、`opentv-3d-sculta`（MCP リソースとして自動公開） |
| **ヘッドレス MCP インターフェース** | **32 ツール + 5 リソース** | [`server/mcp/tools.ts`](server/mcp/tools.ts) | プロジェクト、エンティティ、Sculta 3D、キャンバス DAG、非同期生成、FFmpeg 書き出し、Local H3 状態確認を完全制御 |
| **エージェント＆ IDE 連携** | **22 エージェント + DSH プラグイン** | [`scripts/setup-mcp.ts`](scripts/setup-mcp.ts) · [`integrations/dsh/`](integrations/dsh/README.md) | 22 CLI エージェント向け 1 コマンド MCP セットアップ、実験的 `cc-switch` モデル同期、ネイティブ DeepSeek Harness 分割ペイン |
| **動画＆マルチモーダルモデル** | **Local H3 (`$0/秒`) + 631+ クラウド** | [`scripts/local-h3/`](scripts/local-h3/README.md) · [`server/providers/`](server/providers/) | ワンクリック Local MiniMax H3（`FreeVideo`/`h3.c`/`ComfyUI`）+ ログイン不要 BYOK（`AtlasCloud`、`Fal`、`WaveSpeed`）または OpenDesign Go |

### 🖥️ 5. スタジオワークスペース＆制作ビュー

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV 無限キャンバスワークスペース"><br>
<strong>無限キャンバス DAG</strong> · <code>8 ノード種別（Stage3D 含む）· A/B 分岐 · v1/v2 テイク</code><br>
脚本、監督、3D ステージ、画像、動画、音声、編集ノードを視覚的に連結。50 段階の Undo/Redo とノード別リアルタイムコスト計測に対応。
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenTV ストーリーボードモード＆一貫性ロック"><br>
<strong>ストーリーボード＆一貫性ロック</strong> · <code>マルチトラックタイムライン · SRT 書き出し</code><br>
全カットでキャラクターと画風の一貫性をロックし、セリフとボイスをインライン編集して FFmpeg でローカル 1080p MP4 書き出し。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/export-video.png" width="100%" alt="OpenTV ローカル FFmpeg 動画書き出しダイアログ"><br>
<strong>ワンクリックローカル FFmpeg 書き出し</strong> · <code>1080p H.264 + AAC · 音声ミックス · .opentv.zip</code><br>
結合後の映像をインラインプレビューし、配信品質の MP4 をローカルへ書き出すか編集ノードへ戻せます（計算コスト <code>$0</code>）。
</td>
<td width="50%" valign="top">
<img src="docs/assets/changan-quick-edit.png" width="100%" alt="OpenTV クイックストーリー・ビジュアル・カメラ編集バー"><br>
<strong>ストーリー・キャスト・カメラのクイックリミックス</strong> · <code>リミックス後 1 クリック調整</code><br>
テンプレートを複製した直後に、フローティング編集バーから展開変更、新キャラロック、カメラワーク調整を即実行。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/agent-mentions.png" width="100%" alt="@ メンション対応 OpenTV BYOA エージェントサイドバー"><br>
<strong>BYOA エージェントサイドバー</strong> · <code>@model · @node · @asset メンション</code><br>
ツール実行をリアルタイム表示しながら自然言語でキャンバスを演出。ドラッグ可能なフローティングウィンドウへの切り離しも可能。
</td>
<td width="50%" valign="top">
<img src="docs/assets/usage-analytics.png" width="100%" alt="OpenTV 使用量＆10倍コスト削減アナリティクス"><br>
<strong>10 倍コスト＆利用量アナリティクス</strong> · <code>実支出 vs フラッグシップ基準</code><br>
プロジェクト別・モデル別の画像 / 動画 / 音声 / LLM コストと節約率をリアルタイムに可視化。
</td>
</tr>
</table>

<details>
<summary><strong>さらに 4 つのスタジオビュー＆組み込みテンプレート一覧を見る（ライトテーマ、モデル管理、ローカルエージェント、フローティングエージェント）</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-models.png" width="100%" alt="デュアルモードモデル管理"><br><strong>デュアルモードモデル管理</strong> · OpenDesign Go サインイン + AtlasCloud (631+)、Fal、WaveSpeed、カスタム BYOK エンドポイント。</td>
<td width="50%" valign="top"><img src="docs/assets/settings-agents.png" width="100%" alt="ローカル CLI エージェント自動検出"><br><strong>ローカル CLI エージェント自動検出</strong> · Codex、Antigravity、Claude Code、OpenCode、Gemini CLI、Cursor を自動検出。</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/agent-floating.png" width="100%" alt="フローティングエージェントウィンドウ"><br><strong>フローティングエージェントウィンドウ</strong> · ドック型サイドバー、ドラッグ可能なフローティングウィンドウ、折りたたみモードを自在に切替。</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="ライトテーマスタジオ"><br><strong>ライトテーマスタジオ</strong> · キャンバス、ストーリーボード、設定センター全体でダーク / ライト両テーマに完全対応。</td>
</tr>
</table>

| テンプレート ID | ジャンル / 用途 | 比率 | 制作 DAG |
| --- | --- | --- | --- |
| `tpl-short-drama-9x16` | 都市サスペンスショートドラマ | `9:16` | プロット → AI 監督 → `Nano Banana 3` → `MiniMax H3 Dev` + `Gemini TTS` → FFmpeg |
| `tpl-comic-changan-16x9` | 国風サイバーモーションコミック | `16:9` | 脚本 → `GPT Image 2.5` + `Nano Banana 3` → `MiniMax H3` + `MAGI-2` + `Gemini TTS` → FFmpeg |
| `tpl-digital-human-lipsync` | AI プレゼンター＆ UGC リップシンク広告 | `9:16` | ポートレート → `MiniMax H3 Dev` + `Gemini TTS` → `VEED Lip-Sync ($0.013)` → FFmpeg |
| `tpl-ab-compare-h3-happywan` | 1/10 コスト Video Arena A/B テスト | `9:16` | 単一キーフレームを `MiniMax H3 Dev ($0.015/s)` と `HappyWan ($0.045/s)` へ並列分岐 |
| *任意のキャンバスを保存* | 再利用可能なカスタムドラマテンプレート | 任意 | **Save as Template (`存为模板`)** をクリックして任意のキャンバスを 1 クリックテンプレート化 |

</details>

<a id="features"></a>

## ✨ OpenTV が選ばれる理由

<p align="center">
  <img src="docs/assets/readme/architecture-flow.webp" width="100%" alt="OpenTV Code-to-Everything アーキテクチャ — 1 プランで 22 ローカルエージェント、32 ヘッドレス MCP ツール、Rust Sculta 3D 搭載無限キャンバス DAG、Local H3 ($0/s)、631+ の 1/10 コストモデル、ローカル FFmpeg マスタリングを統合。">
</p>

### 🧠 1. 1 プランで全ローカルエージェント＋無限キャンバス制御（Video-as-Code）

OpenTV は**再現可能な制作グラフとロック済みエンティティシート**を**ストーリー・キャスト・画風**から分離し、単一ノード単位の緻密な手動調整とヘッドレス自動制作を両立します：

- 📁 **すべての作品が透明で検査可能なローカルフォルダ**：`project.json`（メタデータ + `StoryEntity[]`）、`canvases/*.canvas.json`（`stage3d` を含む 8 ノード種別、エッジ、`takeHistory`、`consistencyLock`、SHA-256 `canvasRevision`）、`assets/{3d,characters,images,videos,audio,scripts}/`、`sessions/*.json`。
- 🎛️ **単一ノード精密操作＋32 ツール MCP ヘッドレス自動化**：コーディングエージェントに 3D ホワイトボックスセット構築・12 カット構成の足場作り・クラウド `429` 制限なしの並列 DAG 実行を任せつつ、気になる 1 カットだけフローティング Parameter Dock で微調整可能。
- 🔀 **`cc-switch` 風エージェントモデル切替を内蔵（`server/agent-models/`）**：**OpenDesign Go** に一度サインインするだけでキャンバス上の 1/10 コストマルチモーダルモデルが使え、**Settings** から **Codex CLI・Claude Code・Antigravity・Hermes・OpenCode** へ最新 LLM 設定をアトミック同期できます（ログイン不要の **100% BYOK** 運用も可）。

| 比較軸 | クローズド動画 SaaS（LibTV / Higgsfield / OpenArt） | OpenTV |
| --- | --- | --- |
| **エージェント構造** | クローズドな内蔵チャットのみ | **BYOA + 32 ヘッドレス MCP** — GPT 6.3 Astra、Codex、Claude Code、ネイティブ **DSH** プラグイン＆WorkBuddy |
| **並列数＆バッチ処理** | 厳格なクラウド単一ジョブ待ち行列（`HTTP 429`） | **無制限ローカル並列スケジューリング** + BYOK マルチプロバイダルーティング＆`canvasRevision` ロック |
| **モデル＆料金** | 独自クレジット上乗せ（`~$15–$50+/話`） | **Local MiniMax H3（`$0/秒`）** + **BYOK**（631+ モデル）+ **OpenDesign Go**（**`~$1.50–$3.50/話`**） |
| **エージェント＋動画プラン同期** | コーディングエージェントと動画クレジットが別契約 | **内蔵 Agent Model Switcher**：Codex・Claude Code・Antigravity・Hermes・OpenCode へ一括同期 |
| **3D 空間プリビズ** | クラウド限定または非対応 | **純 Rust Sculta 3D** + `Stage3DNode` + インタラクティブ 3D Studio（`front`/`iso`/`quad` → 動画） |
| **キャンバス＆データ所有権** | クラウド依存タイムライン | **8 ノード DAG**（`@xyflow/react`）+ ローカルフォルダ + `.opentv.zip` + ローカル **FFmpeg** `.srt` |
| **ライセンス＆実行環境** | クローズドソース SaaS | **Apache-2.0 オープンソース** + ローカルファースト Electron デスクトップアプリ |

**接続したエージェントで試せるプロンプト例：**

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

### 💸 2. フルスタック 1/10 コスト・マルチモーダルモデルウォール（BYOK + OpenDesign Go）

ヒットするショートドラマや広告には、単一の動画モデルだけでなく、鋭い脚本 LLM、一貫したキャラキーフレーム、高速ラフ動画、表情豊かなメイン演技、自然なリップシンク、多話者ボイスが必要です。OpenTV は **631 以上のライブマルチモーダルモデル**をプロバイダ原価のままキャンバスに直結します：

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

| 制作レイヤー | 1/10 コスト推奨スタック | フラッグシップ＆特化オプション |
| --- | --- | --- |
| **📝 脚本・監督・キャスティング LLM** | `DeepSeek V4.1 Flash`（`$0.14/1M tok`）、`MiMo V2.6 Pro` | `GPT 6.3 Astra Codex`、`Claude`、`Gemini` |
| **🖼️ キーフレーム・コマ・設定画** | `GPT Image 2.5 Flare`（`$0.003/枚`）、`Nano Banana 3`（`$0.017/枚`） | `GPT Image 2.6`、`Seedream 5.5`、`FLUX`、`Image Upscaler` |
| **🎬 カット動画＆キャラクター演技** | **Local MiniMax H3**（`$0/秒` GPU）、`MiniMax H3 Dev`（`$0.015/秒`）、`HappyWan`（`$0.045/秒`） | `MAGI-2`（`$0.08/秒`）、`Kling 3.0 / 4.5`、`Seedance 2.5`、`Veo` |
| **👄 リップシンク・Ref2V・延長・高画質化** | `VEED Lip-Sync`（`$0.013`）、`Video Upscaler`（`$0.018`） | `Sync Lip-Sync v3`、`H3 Ref2V`、`HappyWan Extend`、`FLUX First/Last` |
| **🎙️ 多話者ボイス・効果音・BGM** | `Gemini 2.5 Flash TTS`（`$0.004`）、`ElevenLabs SFX v3` | `ElevenLabs v3 / Music v2`、`BytePlus Seed Speech`、`Suno` |
| **🧊 3D ブロッキング＆マスタリング** | **Sculta** 純 Rust 3D（`stage3d` + `.glb`）＆ローカル **FFmpeg**（`1080p` SRT、`$0`） | インタラクティブ 3D Studio カメラ構図 + **ロードマップ：** Blender Computer-Use ブリッジ |

#### 📊 10 倍エピソード経済性＆無制限ローカル並列実行

<p align="center">
  <img src="docs/assets/readme/cost-arena-chart.webp" width="100%" alt="OpenTV AI 動画の秒単価および 60 秒ショートドラマ予算比較（Artlist、Runway、OpenArt、Higgsfield、Seedance 2.5 との比較）および無制限ローカル並列実行。">
</p>

<details>
<summary><strong>秒単価の完全比較表＆厳選 52 モデル / エイリアスを見る（AtlasCloud 経由で 631+ ライブ対応）</strong></summary>

| スタック / プラットフォーム | 代表モデル | 目安単価 | 60 秒エピソード費用 |
| --- | --- | --- | --- |
| **クラウド SaaS フラッグシップ** *（公開参考値）* | Artlist / Runway フラッグシップ動画 | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **クローズドキャンバス系** *（公開参考値）* | Higgsfield / OpenArt クレジット帯 | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **直接 API フラッグシップ基準** | `bytedance/seedance-2.5` (I2V) | `$0.125/s` | `~$8.50` |
| **OpenTV スタンダード構成** | `alibaba/happywan` · `sand-ai/magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenTV 1/10 コスト構成** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/img`** | **`~$1.50 – $3.50`** |
| **OpenTV Local H3** *（稼働中）* | ワンクリック Local MiniMax H3（`FreeVideo` / `h3.c` / `ComfyUI`） | **`$0 / s`（ローカル GPU）** | **`$0` 推論** |

[`shared/model-presets.ts`](shared/model-presets.ts) にてクイックエイリアス（`h3`, `h3-dev`, `happywan`, `magi2`, `kling4.5`, `seedance`, `nano-banana-3`, `lipsync`, `upscale-image`, `upscale-video`, `extend`, `ref2v`, `first-last`）を定義：

| モダリティ | モデル ID | 単価 | ティア | 最適な用途 |
| --- | --- | --- | --- | --- |
| **動画** | `minimax/h3-developer/image-to-video` | **`$0.015/s`** | `1/10-cost` | 大量カットの I2V / T2V（Seedance 2.5 比 8.3 倍安価） |
| **動画** | `minimax/h3-max-turbo/image-to-video` | **`$0.024/s`** | `1/5-cost` | 高速・高精細 I2V |
| **動画** | `minimax/h3/image-to-video` · `h3-fast/reference-to-video` | **`$0.038–$0.044/s`** | `budget` | 安定したドラマカット＆キャラ一貫 `Ref2V` |
| **動画** | `alibaba/happywan/image-to-video` · `video-extend` | **`$0.045/s`** | `budget` | 豊かな演技、`Ref2V`、先頭 / 最終フレーム＆尺延長 |
| **動画** | `sand-ai/magi-2/image-to-video` | **`$0.080/s`** | `standard` | 長尺カメラ物理＆アクション一貫性 |
| **動画** | `kwaivgi/kling-v3.0-pro/image-to-video` | **`$0.095/s`** | `standard` | プロ品質モーション＆前後フレーム補間 |
| **動画** | `veed/lipsync` · `sync/lipsync-v3` | **`$0.013` / `$0.22`** | `budget` / `flagship` | 音声連動セリフリップシンク |
| **動画** | `atlascloud/video-upscaler` | **`$0.018/req`** | `budget` | 時間軸一貫 HD/4K 動画アップスケール |
| **画像** | `openai/gpt-image-2.5-flare/text-to-image` | **`$0.003/img`** | `1/10-cost` | 超低コスト絵コンテ＆モーションコミックコマ生成 |
| **画像** | `google/nano-banana-3/text-to-image` · `edit` | **`$0.017/img`** | `budget` | キャラクター一貫生成＆マルチ参照編集 |
| **テキスト / エージェント** | `deepseek-ai/deepseek-v4.1-flash` | **`$0.14 / 1M tok`** | `1/10-cost` | 多言語脚本分解、エンティティ抽出、監督 LLM |
| **音声** | `google/gemini-2.5-flash-tts` · `elevenlabs/sfx-v3` | **`$0.004–$0.010`** | `budget` | 多話者 TTS（`Zephyr`/`Puck`/`Kore`/`Fenrir`）、効果音＆BGM |

</details>

> OpenTV のローカルオープンソース環境はソフトウェア購読料 `$0` です。**Settings → Model Providers** で手持ちの API キー（AtlasCloud、Fal、WaveSpeed、OpenRouter、OpenAI 互換、ComfyUI）を設定するか、**[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_ja)** を接続して統合マルチモーダルアクセスを利用できます。

### 🎞️ 3. 自動制作パイプライン — エンティティロック、マルチテイク＆FFmpeg マスタリング

OpenTV は単発の AI 生成を、最終書き出し前に検証・デバッグ可能な再現性ある制作ループへ昇華させます：

1. 🎭 **自動エンティティ抽出＆ボイスキャスティング（`opentv_extract_entities`）** — 脚本や小説の章を解析し、永続的な `StoryEntity[]` キャラクター・背景・小道具と固有ボイスを割り当て。
2. 🔒 **キャラクター＆画風の一貫性ロック** — 固定されたビジュアル ID、配色、参照フレームを下流のすべての `image` / `video` ノード（`Nano Banana 3 Edit` + `Ref2V`）へ自動注入。
3. 🔀 **A/B モデル分岐、`v1/v2` テイク履歴＆ライブジョブ制御** — 1 カットを複数モデルへ分岐させて比較し、過去の生成を失わずにテイクを切り替え、`AbortController` で実行中ジョブを安全にキャンセル。
4. 📋 **ストーリーボードモード＆マルチトラックタイムライン** — カットを時系列で確認し、セリフと声をインライン編集して映像・セリフ TTS・効果音・BGM ステムを同期。
5. 🎬 **決定論的ローカル FFmpeg マスタリング（`opentv_stitch_video`）** — アスペクト比（`9:16` / `16:9`）を正規化し、音声ステムをミックスして `mov_text` SRT 字幕埋め込み済み `1080p` MP4 と明細付き `cost-report.json` を書き出し。

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 エンドツーエンド配信・収益化＆ロードマップ

縦型ショートドラマ、モーションコミック、AI 映画、高 CVR の UGC 動画広告まで、アイデアを **100 万再生バイラル動画**や **$100K 連続ドラマ**へと展開します：

| ステージ | 現在利用可能 | ロードマップ（開発中） |
| --- | --- | --- |
| **バイラルドラマ＆広告テンプレート（100+ ライブラリ）** | 4 つの組み込みワンクリックリミックステンプレート（`Short Drama`、`Motion Comic`、`AI Presenter Lip-Sync`、`Video Arena A/B`）+ **任意キャンバスをテンプレート保存** + `.opentv.zip` 可搬アーカイブ | ジャンル・冒頭フック別に厳選した **Top 100 バイラルショートドラマ・モーションコミック・UGC 広告テンプレート**（サスペンス、恋愛、転生・逆転劇、武侠、商品広告）を 1 クリックでリミックス |
| **グローバルショート動画＆ドラマ配信** | ローカル FFmpeg による `9:16` / `16:9` `1080p` マスタリング（`mov_text` 内蔵 SRT & 外部 `.srt` 字幕 + 話数別コスト台帳） | **TikTok、YouTube Shorts、Instagram Reels、Douyin (抖音)、Xiaohongshu (小红书)、Bilibili、ReelShort、DramaBox** 向けワンクリック多拠点配信＆ローカライズ（自動リフレーム、多言語吹き替え / 字幕、バズるサムネ＆タイトル生成） |
| **1 プランエージェント同期＆ネイティブ DSH** | **内蔵 `cc-switch` 風 Agent Model Switcher**（`Codex`、`Claude Code`、`Antigravity`、`Hermes`、`OpenCode`）+ **ネイティブ DeepSeek Harness (`DSH`) Cordis プラグイン**（[`integrations/dsh/`](integrations/dsh/README.md)）+ SHA-256 `canvasRevision` ロック付き 32 ツール MCP | 対応エージェントプリセット拡充、**WorkBuddy** & **ChatGPT** クラウドコネクタ、チームワークスペース認証プロファイル |
| **3D ホワイトボックスプリビズ（純 Rust Sculta）** | **稼働中 `Stage3DNode` + Sculta 3D MCP ツール**（`opentv_build_3d_sculta`、`opentv_render_3d_views`、`opentv_stage_update`）+ インタラクティブ **3D Studio**（`front`/`iso`/`quad` → Nano Banana 3 → HappyWan/MAGI-2/H3）+ [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) スキル | **Blender Computer-Use ブリッジ**、アニメーション 3D カメラパスキーフレーム、ドラマ向け 3D セットライブラリ |
| **ローカル GPU 動画ランタイム（`$0/秒` 推論）** | **稼働中ワンクリック Local MiniMax H3**（[`scripts/local-h3/`](scripts/local-h3/README.md)）：ハードウェア診断、macOS/Win/Linux セットアップ（`FreeVideo`、純 C `h3.c`、ミラー `--mirror cn`、オフライン重み）+ 既存 **ComfyUI / SGLang** 自動登録（`local/minimax-h3-fl2va`、`local/minimax-h3-ref2va`） | デスクトップ GUI 内蔵ダウンローダー、マルチ GPU ワーカープール、追加オープンウェイト動画モデル |
| **パフォーマンス広告＆OpenGame 連携** | `tpl-digital-human-lipsync` トーキングヘッドワークフロー（`VEED Lip-Sync $0.013`）+ 1 キャンバス内での A/B カット量産 | **OpenTV × [OpenGame](https://github.com/nexu-io/opengame) グロースループ** — 1 つのアイデアから 9:16 集客ドラマ＆UGC クリエイティブ群とプレイアブルゲームを同時生成し、**TikTok Ads・Meta Reels・YouTube Ads・AppLovin** へ展開 |
| **高度マルチモーダル LLM / VLM ノード** | 脚本執筆・カット分解・エンティティ抽出・キャスティング専用の `text`、`script`、`director` LLM ノード | **GPT 6.3 Astra & VLM 動画読解ノード** — フレーム単位の連続性 QA、ビート / 字幕自動同期、スマートカット検出＆自動撮り直しループ |
| **スキルマーケット＆映画制作ハンドブック** | 32 ヘッドレス MCP ツール + 5 MCP リソース公開の 4 制作スキル（`opentv-director`、`opentv-short-drama`、`opentv-comic-drama`、`opentv-3d-sculta`） | **OpenTV スキルマーケット＆20 以上の映像演出ハンドブック** — キャスティング監督、微表情演技、カメラ文法、カラーグレーディング、アクション振付、冒頭 3 秒フック構成 |
| **ライブ Video Arena＆チームドキュメント連携** | キャンバス並列 A/B 分岐、利用量＆コスト分析、ローカルフォルダマウント＆リアルタイム `fs.watch` 同期 | **マルチモデルライブ Video Arena**（ブラインド品質対コストランキング）+ **Feishu / Lark Docs・Notion・小説プラットフォームプラグイン**で脚本や設定資料をキャンバスへ直接取り込み |

<a id="technical-guide"></a>

## 🛠️ ヘッドレスセットアップ＆32 種類の動画 / 3D MCP ツール

<a id="agent-setup"></a> <a id="choose-agent"></a>

### 🔌 ローカルエージェントを接続（OAuth 不要 · 専用 `/mcp-hub` UI）

OpenTV はローカル Stdio（`~/.opentv/run-mcp.mjs`）または Streamable HTTP（`http://127.0.0.1:41730/mcp`）経由で **100% ヘッドレス制御可能な動画＆3D スタジオ**として動作します。**QR ログイン不要**、**クラウド審査待ちなし**、**人為的なローカル並列制限なし**、**64 文字 SHA-256 キャンバス楽観ロック**、**1200 秒（20 分）長時間レンダリング対応**です。

ワンコマンドセットアップ（`npm run setup -- --host codex|claude|agy|cursor|opencode|workbuddy|deepseek`、詳細は [`install.md`](install.md)）を実行するか、Studio 内の専用 **MCP** ページ（`/mcp-hub`）からワンクリック導入・疎通テスト（`npm run mcp:check`）・32 ツール一覧の確認ができます：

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

- <a id="codex-setup"></a>**Codex CLI（`~/.codex/config.toml`）** · `npm run setup -- --host codex` を実行するか、`[mcp_servers.opentv]` に `url = "http://127.0.0.1:41730/mcp"` と `tool_timeout_sec = 1200` を追加します。
- <a id="claude-setup"></a>**Claude Code（`.mcp.json`）** · `npm run setup -- --host claude` を実行するか、`{"mcpServers":{"opentv":{"type":"http","url":"http://127.0.0.1:41730/mcp"}}}` を追加し、`/mcp` で全 32 ツールが有効か確認します。
- <a id="antigravity-setup"></a>**Antigravity（`~/.gemini/config/mcp_config.json`）** · `npm run setup -- --host agy` を実行するか、`{"mcpServers":{"opentv":{"url":"http://127.0.0.1:41730/mcp","timeoutSeconds":1200}}}` を追加します。
- <a id="deepseek-setup"></a>**WorkBuddy、DeepSeek (DSH)、ChatGPT およびその他の MCP クライアント** · `npm run setup -- --host workbuddy`（または `deepseek` / `chatgpt`）で `~/.opentv/run-mcp.mjs` を生成するか、Studio の **MCP** ページ（`/mcp-hub` / `GET /api/mcp/config`）から設定をコピーします。

<a id="manual-mcp"></a>

#### ⚙️ 手動 Stdio MCP 設定（あらゆる MCP クライアントで動作）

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

### 🔗 安定インターフェース

- Studio の既定ポートは `41730` です。`PORT` で上書きでき、`OPENTV_PORT` が最優先されます。デスクトップアプリは優先ポートを試行し、使用中なら空きポートを自動選択します。
- 公開済み MCP ツール名と必須パラメータは安定仕様です。拡張はオプション引数または新ツール追加のみで行い、[コントラクトスナップショット](tests/mcp-agent.test.ts)で stdio・HTTP 両方の 32 ツールを検証します。
- ローカル MCP 呼び出しはクライアント視点で同期完結します。たとえば `opentv_run_node` や `opentv_run_workflow` は同一呼び出し内で実行結果を返します。

### 🧰 32 種類のヘッドレス動画・ドラマ・3D MCP ツール

OpenTV はプロジェクト管理、8 ノードキャンバスグラフ、純 Rust Sculta 3D ブロッキング、Local MiniMax H3 状態確認、ローカル素材管理、ジョブ制御、FFprobe 検証、FFmpeg マスタリングのすべてを Streamable HTTP（`/mcp`）および Stdio（`~/.opentv/run-mcp.mjs`）で公開しています：

| カテゴリ | MCP ツール | 用途 |
| --- | --- | --- |
| **アカウント** | `opentv_account_login`, `opentv_account_status` | [ブラウザで OpenDesign にログイン](docs/MCP.md)し、ログイン状況と API キーの設定を確認 |
| **プロジェクト＆診断 (7)** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_open_preview`, `opentv_list_canvases`, `opentv_create_canvas` | ワークスペース・FFmpeg・プロバイダの準備状況診断、ローカル / リンクフォルダ管理、Studio プレビュー起動、複数キャンバスタブ管理 |
| **キャンバスグラフ編集 (8)** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | グラフ全体や単一ノード（`takeHistory` 含む）の取得、テイク切替、SHA-256 楽観ロック付き 8 ノード DAG（`stage3d` 含む）一括構築 |
| **素材・エンティティ・メディア QA (4)** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | ローカルファイルを `assets/` へ取り込みノードへ 1 ステップ接続、キャラ / ボイス抽出、FFprobe による再生品質検証 |
| **実行・ジョブ・モデル (6)** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | 単一カットまたは DAG 全体を実行、ジョブ監視 / キャンセル、`inputContract` パラメータ制約付きで 631+ モデルを検索 |
| **3D 空間ブロッキング＆Local H3 (4)** | `opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update`, `opentv_local_h3_status` | 外部 Rust **Sculta** で `.glb` セットと GPU 不要多視点レンダリングを生成、`stage3d` カメラ更新、Local MiniMax H3 の GPU 稼働確認 |
| **書き出し＆テンプレート (4)** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | ローカル FFmpeg での MP4 + マルチトラック音声 + SRT 字幕マスタリング、`.opentv.zip` 出力、ワークフローテンプレート展開 |

### 📚 制作 Skills＆5 つの MCP リソース

接続したエージェントは [`skills/`](skills/) から直接、または MCP リソース経由で 4 つの組み込みプレイブックを参照できます：

| スキル | MCP リソース | 対象範囲 |
| --- | --- | --- |
| [`opentv-director`](skills/opentv-director/SKILL.md) | `opentv://skills/director` | 無限キャンバス DAG 構築、ローカルフォルダ調査、マルチテイク演出 |
| [`opentv-short-drama`](skills/opentv-short-drama/SKILL.md) | `opentv://skills/short-drama` | `9:16` 縦型ショートドラマのテンポ構成、キャラ / ボイス固定、1/10 コスト生成 |
| [`opentv-comic-drama`](skills/opentv-comic-drama/SKILL.md) | `opentv://skills/comic-drama` | 小説からのコマ割り脚色、統一画風キャラクター設計、モーションコミックマスタリング |
| [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) | `opentv://skills/sculta-3d` | 純 Rust **Sculta** 3D ホワイトボックス配置、6 セマンティックマテリアル＆多視点動画アンカリング |
| **ライブキャンバス状態** | `opentv://project/current/canvas` | アクティブプロジェクトのキャンバスグラフ・エンティティ・素材のリアルタイム JSON スナップショット |

### 🏗️ 技術スタック＆ソースマップ

| レイヤー | 技術 | エントリーポイント |
| --- | --- | --- |
| **OpenTV Studio UI** | React 19, TypeScript 5.9, Vite 6, `@xyflow/react` v12, `@base-ui/react`, Zustand | [`web/src/App.tsx`](web/src/App.tsx) · [`CanvasWorkspace.tsx`](web/src/components/canvas/CanvasWorkspace.tsx) · [`StoryboardView.tsx`](web/src/components/storyboard/StoryboardView.tsx) |
| **バックエンド＆FFmpeg エンジン** | Node.js 22.18+, Hono 5, SSE EventBus, FFmpeg / FFprobe | [`server/index.ts`](server/index.ts) · [`server/workflows/executor.ts`](server/workflows/executor.ts) · [`server/media/ffmpeg.ts`](server/media/ffmpeg.ts) |
| **マルチモーダル＆Local H3 ゲートウェイ** | OpenDesign Go (`vela`) + AtlasCloud (`631+`) + Fal + WaveSpeed + Local H3 (`FreeVideo`/`h3.c`/`ComfyUI`) | [`server/providers/`](server/providers/) · [`scripts/local-h3/`](scripts/local-h3/README.md) · [`shared/model-presets.ts`](shared/model-presets.ts) |
| **エージェントモデル切替＆DSH** | トランザクション設定アダプタ（`codex`/`claude`/`agy`/`hermes`/`opencode`）+ DSH Cordis プラグイン | [`server/agent-models/`](server/agent-models/) · [`integrations/dsh/`](integrations/dsh/README.md) |
| **32 ツール MCP＆ローカルエージェント** | `@modelcontextprotocol/sdk` (Stdio + `/mcp`) + Rust Sculta サブプロセスブリッジ + CLI 自動検出 | [`mcp/index.ts`](mcp/index.ts) · [`server/mcp/tools.ts`](server/mcp/tools.ts) · [`server/agents/discovery.ts`](server/agents/discovery.ts) |
| **デスクトップシェル** | Electron + Loopback サイドカー + ネイティブフォルダ選択 + 自動アップデート | [`desktop/src/main.ts`](desktop/src/main.ts) · [`desktop/electron-builder.yml`](desktop/electron-builder.yml) |

<details>
<summary><strong>開発・仕様書・リリース検証コマンド</strong></summary>

- **仕様書＆ガイド**: [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) · [`docs/REFERENCES.md`](docs/REFERENCES.md) · [`docs/TEST_CASES.md`](docs/TEST_CASES.md) · [`desktop/README.md`](desktop/README.md) · [`scripts/local-h3/README.md`](scripts/local-h3/README.md) · [`integrations/dsh/README.md`](integrations/dsh/README.md)
- **開発プロキシに関する注意**: `npm run dev` 実行中にエージェントモデル設定を変更する際は、プロキシが同一オリジン検証用の `Host` / `Origin` ヘッダーを保持できるようローカル Vite URL を使用してください。

```sh
npm run typecheck && npx tsc -p desktop/tsconfig.json --noEmit
npm run build
npm test && npm run test:scenarios
npm run test:e2e
npm run verify:release   # フルゲート: 型チェック + ビルド + テスト + Chrome E2E + シークレット/パス衛生検査
```

</details>

<a id="community"></a>

## 🤝 OpenTV を一緒に創ろう

バイラルショートドラマや UGC 広告のテンプレート、監督・映像演出スキル、ローカルモデルアダプタ（MiniMax H3、ComfyUI、Blender / Rust Sculta）、配信プラットフォーム連携、Studio UI 改善などのコントリビューションを歓迎します：

| 貢献分野 | 含める内容 |
| --- | --- |
| **ドラマ＆広告テンプレート** | [`server/projects/templates.ts`](server/projects/templates.ts) の再利用可能なマルチノードキャンバス JSON + エンティティ定義 |
| **監督＆映像演出スキル** | [`skills/`](skills/) 配下の特化型 `SKILL.md` プレイブック（キャスティング、微表情、カメラ文法、UGC フック） |
| **モデル＆ローカルランタイム** | [`server/providers/`](server/providers/) 配下の新規 BYOK プロバイダやローカル GPU 動画アダプタ |
| **配信＆3D ブリッジ** | TikTok / Douyin / DramaBox エクスポーター、Feishu / Notion ドキュメントプラグイン、Blender / Sculta 3D ワークフロー連携 |

[Issue を作成](https://github.com/nexu-io/opentv/issues) · [Discord に参加](https://discord.com/invite/M7NnHS9gNa) · [@OpenDesignHQ をフォロー](https://x.com/OpenDesignHQ) · [@OpenDesignDevs をフォロー](https://x.com/OpenDesignDevs)

**OpenDesign オープンソースファミリー:** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenTV**

<a id="acknowledgements"></a>

## 🙏 謝辞＆オープンソースクレジット

OpenTV はオープンソースの AI クリエイティブツール、映像制作、コーディングエージェントコミュニティの知見に支えられています（詳細な比較・参照ノートは [`docs/REFERENCES.md`](docs/REFERENCES.md)）：

| プロジェクト | ライセンス | OpenTV での活用・参照内容 |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | OpenDesign ファミリー共通アーキテクチャ：デュアルモード `vela` + BYOK モデルゲートウェイ、Electron サイドカーシェル、BYOA ローカルエージェント検出、MCP 設計パターン |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** | MIT | マルチ分岐 DAG 編集を支える無限キャンバスノードグラフエディタ |
| **[Model Context Protocol (MCP) SDK](https://github.com/modelcontextprotocol/typescript-sdk)** | MIT | Stdio および Streamable HTTP で 22 種類のローカルエージェントを接続する標準プロトコル |
| **[FFmpeg](https://ffmpeg.org/)** | LGPL / GPL | ローカルでの決定論的な映像正規化、マルチトラック音声ミックス、`mov_text` SRT 字幕マスタリング |
| **LibTV、BeefTV、Nomi、Toonflow-app、WaooWaoo＆無限キャンバスエコシステム** | コミュニティ参照 | ダークシネマ調の無限キャンバス UX、マテリアルスクエアプリセット、フローティング Parameter Dock、ストーリーボード操作感、連続 AI ドラマワークフローの着想 |

## 👥 コントリビューター

コード、ドラマテンプレート、監督スキル、フィードバック、Issue を寄せてくださったすべての皆様に感謝します。全一覧は [GitHub Contributors](https://github.com/nexu-io/opentv/graphs/contributors) をご覧ください。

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

## 📄 ライセンス

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
