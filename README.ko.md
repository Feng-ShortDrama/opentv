<p align="center"><img src="docs/assets/readme/opentv-logo.svg" width="400" alt="OpenTV"></p>

<p align="center"><strong>🎬 오픈소스 LibTV &amp; Higgsfield 대안 — 1/10 비용으로 AI 영화와 숏폼 드라마 제작 ⚡</strong></p>

<p align="center">
  <img src="docs/assets/readme/opentv-hero.webp" width="100%" alt="OpenTV — Higgsfield & LibTV의 오픈소스 대안. 22개 로컬 AI 에이전트와 1/10 비용 멀티모달 모델로 무한 캔버스에서 9:16 숏폼 드라마, 모션 코믹, AI 영화를 연출하세요.">
</p>

<p align="center">
  <a href="package.json"><img src="docs/assets/readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="LICENSE"><img src="docs/assets/readme/badges/license.ko.svg" alt="Apache 2.0 라이선스"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="docs/assets/readme/badges/built-by-opendesign.ko.svg" alt="OpenDesign 제작"></a>
</p>

<p align="center">
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=opentv&amp;utm_content=readme_ko"><img src="docs/assets/readme/badges/opendesign-go.svg" alt="OpenDesign Go 모델 구독" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="docs/assets/readme/badges/discord.svg" alt="OpenTV Discord 커뮤니티 참여" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="docs/assets/readme/badges/x-opendesignhq.svg" alt="OpenDesign 공식 X (@OpenDesignHQ)" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="docs/assets/readme/badges/x-opendesigndevs.svg" alt="OpenDesign Developers X (@OpenDesignDevs)" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="docs/assets/readme/badges/youtube.svg" alt="OpenDesign YouTube 채널" /></a>
</p>

<p align="center"><a href="#quick-start">⚡ 빠른 시작</a> · <a href="#agent-wall">🤖 지원 에이전트</a> · <a href="#showcase">🎬 쇼케이스 &amp; 템플릿</a> · <a href="#features">✨ 왜 OpenTV인가</a> · <a href="#publish-monetize">🚀 로드맵</a> · <a href="#technical-guide">🛠️ 설정 &amp; MCP</a> · <a href="#community">🤝 커뮤니티</a></p>

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **한국어**

</div>

# 🎥 OpenTV 소개

**OpenTV**는 **오픈소스 로컬 퍼스트(Local-First) Higgsfield & LibTV 대안 데스크톱 앱**입니다. **GPT 6.3 Astra**, **Codex**, **Claude Code**, **DeepSeek** 등 22개의 로컬 코딩 에이전트를 풀스택 AI 영화·숏폼 드라마(세로형 드라마)·모션 코믹(웹툰 영상화) 제작 스튜디오로 전환합니다. 소설 원고나 한 줄 기획안만으로 **100만 조회수 바이럴 숏폼**과 **$100K 규모 연재 숏폼 드라마**를 **기존의 1/10 제작 비용**으로 완성하세요.

- 🚀 **내 에이전트(BYOA)로 드라마 전편·3D 블로킹·AI 영화 연출.** 대본 분해, 캐릭터 캐스팅, 8종 노드 무한 캔버스 DAG(순수 Rust **Sculta 3D** 화이트박스 `stage3d` 블로킹 포함), 로컬 에셋 임포트, 영상 생성, 립싱크, FFmpeg 마스터링까지 **Codex**, **Claude Code**, **DeepSeek (DSH)**, **Antigravity**, **WorkBuddy**, **GPT 6.3 Astra**에서 **32개 헤드리스 MCP 도구**로 일괄 제어합니다(OAuth QR 불필요, 로컬 동시 실행 제한 없음, 1200초 장기 렌더링 타임아웃 지원).
- 🎬 **원클릭 리믹스 & 스타일 전환.** 기본 내장된 **숏폼 드라마, 모션 코믹, AI 프레젠터 립싱크, Video Arena 비교 템플릿**(**100+ 바이럴 드라마·광고 템플릿**으로 확장 중)으로 바로 시작해, 검증된 컷 리듬을 유지한 채 출연진·세계관·음성·화풍을 몇 분 만에 교체할 수 있습니다.
- 💰 **`$0` 로컬 H3 또는 1/10 비용 클라우드로 100만 뷰 히트작 & $100K 드라마 제작.** 명령어 한 줄로 **Local MiniMax H3**([`scripts/local-h3/`](scripts/local-h3/README.md))를 배포해 **`$0/초` 무제한 로컬 GPU 영상 생성**을 사용하거나, 클라우드 **MiniMax H3**(`$0.015/초`), **HappyWan**(`$0.045/초`), **MAGI-2**(`$0.080/초`), **Nano Banana 3**(`$0.017/장`)를 조합해 60초 에피소드 비용을 `$15–$50+`에서 **`~$1.50–$3.50`** 수준으로 낮춥니다.
- 💻 **로컬 퍼스트 데스크톱 앱, 내장 에이전트 모델 스위처 & 네이티브 DSH 플러그인.** 모든 프로젝트는 투명한 로컬 폴더로 저장되며 `.opentv.zip` 포터블 백업, 로컬 병렬 DAG 실행(클라우드 단일 동시성 `429` 대기열 없음), 네이티브 **Electron 데스크톱 앱**, **DeepSeek Harness (`DSH`)** 네이티브 분할 화면 플러그인([`integrations/dsh/`](integrations/dsh/README.md))을 제공합니다. **로그인 없는 100% BYOK**(`631+` 모델)로 실행하거나 **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_ko)**에 로그인해 내장 `cc-switch` 스타일 **Agent Model Switcher**로 **Codex, Claude Code, Antigravity, Hermes, OpenCode**에 최신 LLM 설정을 원자적으로 동기화할 수 있습니다.

<a id="quick-start"></a> <a id="快速开始"></a>

## ⚡ 빠른 시작

필수 환경: **Node.js `>= 22.18.0`** 및 **FFmpeg / FFprobe**(macOS는 `brew install ffmpeg`).

### 💻 1. OpenTV 데스크톱 앱 실행 (macOS, Windows & Linux)

OpenTV는 번들 로컬 사이드카 엔진, 네이티브 폴더 선택기, 로컬 CLI 에이전트 자동 탐색을 갖춘 네이티브 **Electron 데스크톱 앱**(`desktop/`)을 제공합니다(빌드된 설치 파일은 **[GitHub Releases](https://github.com/nexu-io/opentv/releases)**에 배포 예정):

```sh
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install && npm run build
cd desktop && npm install && npm run dev
```

### 🤖 2. 22개 로컬 코딩 에이전트 연결 (BYOA)

[`install.md`](install.md)를 참고하거나 원커맨드 호스트 설치 스크립트를 실행해 고정 런처(`~/.opentv/run-mcp.mjs`) 생성, 내장 Skills 설치, 실제 MCP 핸드셰이크 점검을 한 번에 완료하세요:

```sh
npm run setup -- --host codex   # 또는: claude | agy | cursor | opencode | <agent>
npm run mcp:check
```

OpenTV Studio(`http://127.0.0.1:41730`)가 실행 중인 상태에서 **Codex CLI**, **Claude Code**, **Antigravity**, **DeepSeek**, **Cursor**, **Gemini CLI** 등 MCP 클라이언트를 `http://127.0.0.1:41730/mcp`에 연결(또는 `npm run mcp` Stdio 실행)한 뒤 아래 프롬프트를 붙여넣으세요:

```text
Use OpenTV MCP tools and opentv://skills/short-drama to create a 9:16 cyber-suspense short drama episode with character consistency locked, MiniMax H3 + HappyWan video shots, Gemini TTS dialogue, and an FFmpeg final.mp4 with embedded SRT subtitles.
```

### 🎭 3. 내장 프로덕션 Skills (4개 플레이북 + 5개 MCP 리소스)

연결된 모든 에이전트는 [`skills/`](skills/)의 4개 제작 플레이북(MCP 리소스 `opentv://skills/director`, `opentv://skills/short-drama`, `opentv://skills/comic-drama`, `opentv://skills/sculta-3d` 및 실시간 캔버스 상태 `opentv://project/current/canvas`로도 노출)에 자동 접근합니다:

- **`opentv-director`** — 무한 캔버스 DAG 오케스트레이션, 엔티티 잠금, 멀티 테이크 워크플로우.
- **`opentv-short-drama`** — `9:16` 세로형 숏폼 드라마 페이싱, 보이스 캐스팅, 1/10 비용 모델 라우팅.
- **`opentv-comic-drama`** — 소설-패널 각색, 일관된 스타일의 캐릭터 시트, 모션 코믹 마스터링.
- **`opentv-3d-sculta`** — GPU 불필요 순수 Rust **Sculta** 3D 화이트박스 세트 블로킹(`front`/`left`/`right`/`iso`/`top`/`quad`)과 스타일화 키프레임 및 `HappyWan` / `MAGI-2` / `H3 Ref2VA` 연동.

### 🔋 4. OpenTV Studio, Local MiniMax H3(`$0/초`) 또는 네이티브 DSH 플러그인 실행

```sh
# 로컬 OpenTV Studio (브라우저)
git clone https://github.com/nexu-io/opentv.git
cd opentv && npm install
cp .env.example .env.local   # ATLASCLOUD_API_KEY 입력 (또는 Settings에서 OpenDesign Go 로그인)
npm run build && npm start   # http://127.0.0.1:41730 접속 (개발 HMR은 `npm run dev`)

# 선택 사항: 원클릭 Local MiniMax H3 ($0/초 무제한 로컬 GPU — FreeVideo / h3.c / ComfyUI)
node scripts/local-h3/doctor-h3.mjs
bash scripts/local-h3/setup-h3.sh   # Windows: scripts/local-h3/setup-h3.ps1

# 선택 사항: 네이티브 DeepSeek Harness (DSH) 분할 화면 IDE 플러그인
node --experimental-strip-types integrations/dsh/start.ts
```

> **실험적 에이전트 모델 전환 (`OPENTV_AGENT_MODELS=1`):** 로컬 에이전트(`Codex`, `Claude Code`, `Antigravity`, `Hermes`, `OpenCode`)를 OpenDesign Go로 전환하는 기능은 기본적으로 비활성화되어 있습니다. 활성화하려면 `OPENTV_AGENT_MODELS=1`로 서버를 시작하세요. 기존 전환 설정은 유지되며 언제든 **Settings → Local Agents**에서 복원할 수 있습니다.

<a id="agent-wall"></a>

**22개 로컬 에이전트 지원 (BYOA)** · [에이전트 선택](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="docs/assets/readme/agents/local-agents.mobile.png"><img src="docs/assets/readme/agents/local-agents.png" width="100%" alt="WorkBuddy, Codex CLI, Claude Code, OpenCode, Hermes, Antigravity, Gemini CLI, Grok Build, Kimi CLI, Cursor Agent, Qwen Code, Qoder CLI, GitHub Copilot, Pi, Kiro CLI, Kilo, Mistral Vibe, DeepSeek TUI, Reasonix, Aider, Devin, Trae CLI"></picture></a></p>

<a id="showcase"></a>

## 🎬 실제 제작 사례, 8개 내장 템플릿 & 스튜디오 리소스

OpenTV에는 **2개의 완전한 엔드투엔드 실제작 샘플**(`examples/`), **8개의 원클릭 리믹스 워크플로우 템플릿**(`web/src/data/featuredCases.ts` + `templates/workflows/`), **순수 Rust Sculta 3D 화이트박스 블로킹**, **4개의 내장 감독 스킬**이 기본 포함되어 있으며 모두 로컬에서 즉시 수정·실행할 수 있습니다.

### 🎞️ 1. 실제 엔드투엔드 제작 샘플 (애니메이션 프리뷰, 재생 가능한 MP4 & 검증된 비용 내역)

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/neon-rain-cover.png"><img src="docs/assets/readme/showcase/neon-rain-preview.gif" width="100%" alt="Neon Rain — $0.3383로 제작된 실제 9:16 숏폼 드라마 프리뷰"></picture><br>
<strong>《霓虹雨夜 · Neon Rain》</strong> · <code>9:16 숏폼 드라마 · 총 $0.338 · 비용 −76%</code><br>
실제 2컷 애니메이션 마스터: <code>DeepSeek V4.1</code> → <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>HappyWan</code> → <code>Gemini TTS</code> → FFmpeg SRT.<br>
<a href="examples/short-drama-neon-rain/final.mp4">final.mp4 보기</a> · <a href="examples/short-drama-neon-rain/canvases/canvas-1.canvas.json">캔버스 DAG</a> · <a href="examples/short-drama-neon-rain/cost-report.json">비용 명세 →</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/showcase/cyber-changan-cover.png"><img src="docs/assets/readme/showcase/cyber-changan-preview.gif" width="100%" alt="Cyber Chang'an — Codex CLI로 제작된 실제 16:9 사이버 국풍 모션 코믹 프리뷰"></picture><br>
<strong>《赛博长安 · Cyber Chang’an》</strong> · <code>16:9 모션 코믹 · 총 $0.614 · Codex CLI</code><br>
<strong>Codex CLI</strong> 전 과정 자동 제작: <code>GPT Image 2.5</code> + <code>Nano Banana 3</code> → <code>MiniMax H3</code> + <code>MAGI-2</code> → <code>Gemini TTS</code> → FFmpeg.<br>
<a href="examples/comic-drama-cyber-changan/final.mp4">final.mp4 보기</a> · <a href="examples/comic-drama-cyber-changan/canvases/canvas-1.canvas.json">캔버스 DAG</a> · <a href="examples/comic-drama-cyber-changan/cost-report.json">비용 명세 →</a>
</td>
</tr>
</table>

### 🧊 2. 순수 Rust Sculta 3D 블로킹 → 시네마 샷 & 템플릿 갤러리

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/readme/showcase/sculta-3d-to-cinema.webp" width="100%" alt="순수 Rust Sculta 3D 화이트박스 블로킹을 1:1 카메라 일치 네온 빗속 시네마 프레임으로 변환"><br>
<strong>순수 Rust Sculta 3D → 카메라 일치 시네마 샷</strong> · <code>38ms GPU 불필요 · stage3d</code><br>
순수 Rust <code>.glb</code> 화이트박스 뷰에서 정확한 렌즈 화각·고가 모노레일·인물 동선을 잡고, <code>Nano Banana 3</code> → <code>HappyWan</code> / <code>MiniMax H3</code>로 1:1 스타일화.<br>
<a href="skills/opentv-3d-sculta/SKILL.md">Sculta 3D 스킬 보기 →</a>
</td>
<td width="50%" valign="top">
<img src="docs/assets/home-flow-featured.png" width="100%" alt="8개 숏폼 드라마, 모션 코믹, 립싱크, A/B 비교 워크플로우를 보여주는 OpenTV 홈 추천 템플릿 월"><br>
<strong>8종 기본 내장 홈 템플릿 월</strong> · <code>원클릭 로컬 리믹스 · Prism CMS + R2</code><br>
세로형 숏폼 드라마, 국풍 모션 코믹, 립싱크 광고, A/B 모델 비교를 필터링하고 원클릭으로 전체 멀티노드 그래프를 로컬 복제.<br>
<a href="templates/README.md">템플릿 파이프라인 살펴보기 →</a>
</td>
</tr>
</table>

### 🧩 3. 원클릭 리믹스 워크플로우 (6개 추가 장르 즉시 실행)

<table width="100%">
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/xianxia-sword.jpg" width="100%" alt="Cloudbreaker — 9:16 선협 모션 코믹 템플릿"><br>
<strong>Cloudbreaker · 《青锋破云》</strong><br>
<code>9:16 선협 코믹 · 7 노드 · ~$0.26</code><br>
절벽 검사 + 영검진(<code>NB3</code> + <code>GPT Image 2.5</code> → <code>H3</code> + <code>MAGI-2</code> + TTS).<br>
<a href="web/src/data/featuredCases.ts">DAG 보기 →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/twist-revenge.jpg" width="100%" alt="Black Card Reveal — 9:16 도시 반전 숏폼 드라마 템플릿"><br>
<strong>Black Card Reveal · 《黑卡归来》</strong><br>
<code>9:16 반전 드라마 · 7 노드 · ~$0.24</code><br>
초반 3초 연회장 훅 + 정체 공개 클로즈업(<code>NB3</code> → <code>H3</code> + <code>HappyWan</code> + TTS).<br>
<a href="web/src/data/featuredCases.ts">DAG 보기 →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/mecha-wasteland.jpg" width="100%" alt="Iron Dome — 16:9 메카 황무지 모션 코믹 템플릿"><br>
<strong>Iron Dome · 《铁穹纪元》</strong><br>
<code>16:9 메카 SF · 5 노드 · ~$0.20</code><br>
와이드스크린 모래폭풍 메카 키프레임 + 트래킹 모션 + <code>ElevenLabs SFX</code> 믹싱.<br>
<a href="web/src/data/featuredCases.ts">DAG 보기 →</a>
</td>
</tr>
<tr>
<td width="33.3%" valign="top">
<img src="web/public/covers/midnight-call.jpg" width="100%" alt="Midnight Call — 9:16 심리 스릴러 숏폼 드라마 템플릿"><br>
<strong>Midnight Call · 《午夜来电》</strong><br>
<code>9:16 스릴러 · 5 노드 · ~$0.14</code><br>
깜빡이는 심야 지하철 서스펜스 푸시인 + 섬뜩한 속삭임 내레이션 + 1080p 출력.<br>
<a href="web/src/data/featuredCases.ts">DAG 보기 →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/digital-lipsync.jpg" width="100%" alt="디지털 휴먼 립싱크 프레젠터 & UGC 광고 템플릿"><br>
<strong>Digital Human Lip-Sync</strong><br>
<code>9:16 UGC &amp; 프레젠터 · 5 노드 · ~$0.18</code><br>
인물 사진 1장 + 훅 대본 → 기본 모션 + <code>Gemini TTS</code> + <code>VEED Lip-Sync</code>.<br>
<a href="templates/workflows/tpl-digital-human-lipsync/template.json">템플릿 JSON →</a>
</td>
<td width="33.3%" valign="top">
<img src="web/public/covers/ab-compare.jpg" width="100%" alt="MiniMax H3 vs HappyWan A/B 모델 비교 템플릿"><br>
<strong>H3 vs. HappyWan A/B Arena</strong><br>
<code>1/10 비용 비교 · 4 노드 · ~$0.31</code><br>
단일 키프레임을 <code>MiniMax H3</code>와 <code>HappyWan</code>으로 분기해 비용 대비 모션 품질을 실시간 비교.<br>
<a href="templates/workflows/tpl-ab-compare-h3-happywan/template.json">템플릿 JSON →</a>
</td>
</tr>
</table>

### 📦 4. 기본 내장 리소스 목록 (저장소 포함 자산)

| 리소스 팩 | 수량 | 위치 | 기본 제공 내용 |
| --- | --- | --- | --- |
| **엔드투엔드 실제작 샘플** | **2개 전체 프로젝트** | [`examples/`](examples/) | 완전한 `canvas-1.canvas.json`, 키프레임, 클립, TTS 오디오, `final.mp4`, `final.srt` 및 항목별 `cost-report.json` |
| **원클릭 리믹스 템플릿** | **8개 워크플로우** | [`featuredCases.ts`](web/src/data/featuredCases.ts) · [`templates/`](templates/) | 서버/R2 워크플로우 템플릿 4종 + 추가 장르 템플릿 4종(숏폼 드라마, 선협, 메카, 스릴러, 립싱크, A/B 아레나) |
| **감독 & 3D 스킬** | **4개 `SKILL.md` 플레이북** | [`skills/`](skills/) | `opentv-director`, `opentv-short-drama`, `opentv-comic-drama`, `opentv-3d-sculta`(MCP 리소스로 자동 노출) |
| **헤드리스 MCP 인터페이스** | **32개 도구 + 5개 리소스** | [`server/mcp/tools.ts`](server/mcp/tools.ts) | 프로젝트, 엔티티, Sculta 3D, 캔버스 DAG, 비동기 생성, FFmpeg 내보내기 및 Local H3 상태 전체 제어 |
| **에이전트 & IDE 연동** | **22개 에이전트 + DSH 플러그인** | [`scripts/setup-mcp.ts`](scripts/setup-mcp.ts) · [`integrations/dsh/`](integrations/dsh/README.md) | 22개 CLI 에이전트 원커맨드 MCP 설정, 실험적 `cc-switch` 모델 동기화, 네이티브 DeepSeek Harness 분할 화면 |
| **영상 & 멀티모달 모델** | **Local H3(`$0/초`) + 631+ 클라우드** | [`scripts/local-h3/`](scripts/local-h3/README.md) · [`server/providers/`](server/providers/) | 원클릭 Local MiniMax H3(`FreeVideo`/`h3.c`/`ComfyUI`) + 무로그인 BYOK(`AtlasCloud`, `Fal`, `WaveSpeed`) 또는 OpenDesign Go |

### 🖥️ 5. 스튜디오 워크스페이스 & 제작 화면

<table width="100%">
<tr>
<td width="50%" valign="top">
<img src="docs/assets/canvas-workspace.png" width="100%" alt="OpenTV 무한 캔버스 워크스페이스"><br>
<strong>무한 캔버스 DAG</strong> · <code>8종 노드(Stage3D 포함) · A/B 분기 · v1/v2 테이크</code><br>
대본, 감독, 3D 스테이지, 이미지, 영상, 오디오, 편집 노드를 시각적으로 연결. 50단계 Undo/Redo와 노드별 실시간 비용 추적 지원.
</td>
<td width="50%" valign="top">
<img src="docs/assets/storyboard-mode.png" width="100%" alt="OpenTV 스토리보드 모드 & 일관성 잠금"><br>
<strong>스토리보드 &amp; 일관성 잠금</strong> · <code>멀티트랙 타임라인 · SRT 내보내기</code><br>
모든 컷에서 캐릭터와 비주얼 정체성을 고정하고, 대사와 음성을 인라인 편집한 뒤 FFmpeg로 로컬 1080p MP4 마스터링.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/export-video.png" width="100%" alt="OpenTV 로컬 FFmpeg 영상 내보내기 다이얼로그"><br>
<strong>원클릭 로컬 FFmpeg 내보내기</strong> · <code>1080p H.264 + AAC · 오디오 믹스 · .opentv.zip</code><br>
합성된 컷을 인라인 미리보기하고 방송용 품질 MP4를 로컬로 내보내거나 편집 노드로 반환(연산 비용 <code>$0</code>).
</td>
<td width="50%" valign="top">
<img src="docs/assets/changan-quick-edit.png" width="100%" alt="OpenTV 퀵 스토리·비주얼·카메라 편집 바"><br>
<strong>스토리·캐스트·카메라 퀵 리믹스</strong> · <code>리믹스 후 원클릭 컨트롤</code><br>
템플릿을 복제한 즉시 플로팅 퀵 편집 바에서 플롯 변경, 신규 캐릭터 잠금, 카메라 무빙을 바로 조정.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/agent-mentions.png" width="100%" alt="@ 멘션을 지원하는 OpenTV BYOA 에이전트 사이드바"><br>
<strong>BYOA 에이전트 사이드바</strong> · <code>@model · @node · @asset 멘션</code><br>
실시간 도구 스트리밍과 함께 자연어로 캔버스를 지휘하고, 드래그 가능한 플로팅 창으로 분리 가능.
</td>
<td width="50%" valign="top">
<img src="docs/assets/usage-analytics.png" width="100%" alt="OpenTV 사용량 & 10배 비용 절감 애널리틱스"><br>
<strong>10배 비용 &amp; 사용량 애널리틱스</strong> · <code>실제 지출 vs 플래그십 기준</code><br>
프로젝트별·모델별 이미지/영상/오디오/LLM 호출 비용과 실시간 절감률을 투명하게 점검.
</td>
</tr>
</table>

<details>
<summary><strong>추가 스튜디오 화면 4종 &amp; 전체 내장 템플릿 보기 (라이트 테마, 모델 관리자, 로컬 에이전트, 플로팅 에이전트)</strong></summary>

<table width="100%">
<tr>
<td width="50%" valign="top"><img src="docs/assets/settings-models.png" width="100%" alt="듀얼 모드 모델 관리자"><br><strong>듀얼 모드 모델 관리자</strong> · OpenDesign Go 로그인 + AtlasCloud(631+), Fal, WaveSpeed 및 커스텀 BYOK 엔드포인트.</td>
<td width="50%" valign="top"><img src="docs/assets/settings-agents.png" width="100%" alt="로컬 CLI 에이전트 자동 탐색"><br><strong>로컬 CLI 에이전트 자동 탐색</strong> · Codex, Antigravity, Claude Code, OpenCode, Gemini CLI, Cursor 자동 감지.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/agent-floating.png" width="100%" alt="플로팅 에이전트 창"><br><strong>플로팅 에이전트 창</strong> · 고정 사이드바, 드래그 가능한 플로팅 창, 접힌 캔버스 모드 간 자유 전환.</td>
<td width="50%" valign="top"><img src="docs/assets/canvas-light.png" width="100%" alt="라이트 테마 스튜디오"><br><strong>라이트 테마 스튜디오</strong> · 캔버스, 스토리보드, 설정 센터 전반에 걸친 완벽한 다크/라이트 시맨틱 토큰 지원.</td>
</tr>
</table>

| 템플릿 ID | 장르 / 용도 | 비율 | 제작 DAG |
| --- | --- | --- | --- |
| `tpl-short-drama-9x16` | 도시 서스펜스 숏폼 드라마 | `9:16` | 시놉시스 → AI 감독 → `Nano Banana 3` → `MiniMax H3 Dev` + `Gemini TTS` → FFmpeg |
| `tpl-comic-changan-16x9` | 국풍 사이버 모션 코믹 | `16:9` | 대본 → `GPT Image 2.5` + `Nano Banana 3` → `MiniMax H3` + `MAGI-2` + `Gemini TTS` → FFmpeg |
| `tpl-digital-human-lipsync` | AI 프레젠터 & UGC 립싱크 광고 | `9:16` | 포트레이트 → `MiniMax H3 Dev` + `Gemini TTS` → `VEED Lip-Sync ($0.013)` → FFmpeg |
| `tpl-ab-compare-h3-happywan` | 1/10 비용 Video Arena A/B 테스트 | `9:16` | 단일 키프레임을 `MiniMax H3 Dev ($0.015/s)` 및 `HappyWan ($0.045/s)`로 분기 |
| *임의 캔버스 저장* | 재사용 가능한 커스텀 드라마 템플릿 | 자유 | **Save as Template (`存为模板`)** 클릭으로 작업 중인 캔버스를 원클릭 템플릿으로 저장 |

</details>

<a id="features"></a>

## ✨ 왜 OpenTV인가

<p align="center">
  <img src="docs/assets/readme/architecture-flow.webp" width="100%" alt="OpenTV Code-to-Everything 아키텍처 — 하나의 플랜으로 22개 로컬 코딩 에이전트, 32개 헤드리스 MCP 도구, Rust Sculta 3D 탑재 무한 캔버스 DAG, Local H3 ($0/s), 631+ 1/10 비용 멀티모달 모델, 로컬 FFmpeg 마스터링 통합.">
</p>

### 🧠 1. 하나의 플랜, 모든 로컬 에이전트 + 무한 캔버스 제어 (Video-as-Code)

OpenTV는 **재현 가능한 제작 그래프와 잠긴 엔티티 시트**를 **스토리·캐스트·비주얼 스타일**로부터 분리해, 개별 노드 정밀 제어와 완전 헤드리스 로컬 에이전트 자동화를 모두 제공합니다:

- 📁 **모든 작품은 깔끔하고 검사 가능한 로컬 폴더**: `project.json`(메타데이터 + `StoryEntity[]`), `canvases/*.canvas.json`(`stage3d` 포함 8종 노드, 엣지, `takeHistory`, `consistencyLock`, SHA-256 `canvasRevision`), `assets/{3d,characters,images,videos,audio,scripts}/`, `sessions/*.json`.
- 🎛️ **개별 노드 정밀 제어 + 32개 도구 MCP 헤드리스 자동화**: 코딩 에이전트가 3D 화이트박스 세트 구축, 12컷 에피소드 스캐폴딩, 클라우드 `429` 대기 없는 병렬 DAG 실행을 처리하고, 원하는 컷만 플로팅 Parameter Dock에서 직접 미세 조정할 수 있습니다.
- 🔀 **`cc-switch` 스타일 에이전트 모델 스위처 내장 (`server/agent-models/`)**: **OpenDesign Go**에 한 번 로그인하면 캔버스에서 1/10 비용 멀티모달 모델을 쓰고 **Settings**에서 **Codex CLI, Claude Code, Antigravity, Hermes, OpenCode**로 최신 LLM 설정을 원자적으로 동기화할 수 있으며, 원한다면 **100% 무로그인 BYOK**로도 동작합니다.

| 비교 항목 | 폐쇄형 영상 SaaS (LibTV / Higgsfield / OpenArt) | OpenTV |
| --- | --- | --- |
| **에이전트 아키텍처** | 폐쇄형 내장 채팅만 지원 | **BYOA + 32 헤드리스 MCP** — GPT 6.3 Astra, Codex, Claude Code, 네이티브 **DSH** 플러그인 &amp; WorkBuddy |
| **동시성 &amp; 배치 처리** | 엄격한 클라우드 단일 작업 대기열 (`HTTP 429`) | **무제한 로컬 병렬 스케줄링** + BYOK 멀티 프로바이더 라우팅 &amp; `canvasRevision` 잠금 |
| **모델 &amp; 가격** | 독자 크레딧 마진 (`~$15–$50+/화`) | **Local MiniMax H3 (`$0/초`)** + **BYOK** (631+ 모델) + **OpenDesign Go** (**`~$1.50–$3.50/화`**) |
| **에이전트 + 영상 플랜 동기화** | 코딩 에이전트와 영상 크레딧 별도 결제 | **내장 Agent Model Switcher**: Codex, Claude Code, Antigravity, Hermes, OpenCode 원자적 동기화 |
| **3D 공간 프리비즈** | 클라우드 전용 또는 미지원 | **순수 Rust Sculta 3D** + `Stage3DNode` + 인터랙티브 3D Studio (`front`/`iso`/`quad` → 영상) |
| **캔버스 &amp; 소유권** | 클라우드 종속 타임라인 | **8종 노드 DAG** (`@xyflow/react`) + 일반 로컬 폴더 + `.opentv.zip` + 로컬 **FFmpeg** `.srt` |
| **라이선스 &amp; 런타임** | 클로즈드 소스 SaaS | **Apache-2.0 오픈소스** + 로컬 퍼스트 Electron 데스크톱 앱 |

**연결된 에이전트에서 바로 실행해 볼 프롬프트:**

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

### 💸 2. 풀스택 1/10 비용 멀티모달 모델 월 (BYOK + OpenDesign Go)

히트 드라마나 광고에는 단일 영상 모델이 아니라 날카로운 대본 LLM, 일관된 캐릭터 키프레임, 빠른 초안 모션, 풍부한 주연 연기, 자연스러운 립싱크, 멀티 화자 음성이 모두 필요합니다. OpenTV는 **631개 이상의 라이브 멀티모달 모델**을 프로바이더 원가 그대로 캔버스에 연결합니다:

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

| 제작 레이어 | 1/10 비용 추천 스택 | 플래그십 &amp; 특화 옵션 |
| --- | --- | --- |
| **📝 대본·감독·캐스팅 LLM** | `DeepSeek V4.1 Flash` (`$0.14/1M tok`), `MiMo V2.6 Pro` | `GPT 6.3 Astra Codex`, `Claude`, `Gemini` |
| **🖼️ 키프레임·패널·캐릭터 시트** | `GPT Image 2.5 Flare` (`$0.003/장`), `Nano Banana 3` (`$0.017/장`) | `GPT Image 2.6`, `Seedream 5.5`, `FLUX`, `Image Upscaler` |
| **🎬 컷 영상 &amp; 캐릭터 모션** | **Local MiniMax H3** (`$0/초` GPU), `MiniMax H3 Dev` (`$0.015/초`), `HappyWan` (`$0.045/초`) | `MAGI-2` (`$0.08/초`), `Kling 3.0 / 4.5`, `Seedance 2.5`, `Veo` |
| **👄 립싱크·Ref2V·연장·업스케일** | `VEED Lip-Sync` (`$0.013`), `Video Upscaler` (`$0.018`) | `Sync Lip-Sync v3`, `H3 Ref2V`, `HappyWan Extend`, `FLUX First/Last` |
| **🎙️ 멀티 화자 음성·SFX·BGM** | `Gemini 2.5 Flash TTS` (`$0.004`), `ElevenLabs SFX v3` | `ElevenLabs v3 / Music v2`, `BytePlus Seed Speech`, `Suno` |
| **🧊 3D 블로킹 &amp; 마스터링** | **Sculta** 순수 Rust 3D (`stage3d` + `.glb`) &amp; 로컬 **FFmpeg** (`1080p` SRT, `$0`) | 인터랙티브 3D Studio 카메라 프레이밍 + **로드맵:** Blender Computer-Use 브리지 |

#### 📊 10배 에피소드 경제성 & 무제한 로컬 동시성

<p align="center">
  <img src="docs/assets/readme/cost-arena-chart.webp" width="100%" alt="Artlist, Runway, OpenArt, Higgsfield, Seedance 2.5 대비 OpenTV AI 영상 초당 단가 및 60초 숏폼 드라마 예산 비교와 무제한 로컬 병렬 처리.">
</p>

<details>
<summary><strong>초당 단가 전체 비교표 &amp; 엄선된 52개 모델 / 별칭 보기 (AtlasCloud 경유 631+ 실시간 지원)</strong></summary>

| 스택 / 플랫폼 | 대표 모델 | 예상 단가 | 60초 에피소드 비용 |
| --- | --- | --- | --- |
| **클라우드 SaaS 플래그십** *(공개 기준)* | Artlist / Runway 플래그십 영상 | `~$0.37 – $0.50/s` | `$25 – $50+` |
| **폐쇄형 캔버스 플랫폼** *(공개 기준)* | Higgsfield / OpenArt 크레딧 티어 | `~$0.12 – $0.265/s` | `$15 – $25+` |
| **직접 API 플래그십 기준** | `bytedance/seedance-2.5` (I2V) | `$0.125/s` | `~$8.50` |
| **OpenTV 스탠다드 조합** | `alibaba/happywan` · `sand-ai/magi-2` | **`$0.045 – $0.080/s`** | **`~$3.00 – $5.10`** |
| **OpenTV 1/10 비용 조합** | `minimax/h3-developer` · `nano-banana-3` | **`$0.015/s` · `$0.017/img`** | **`~$1.50 – $3.50`** |
| **OpenTV Local H3** *(가동 중)* | 원클릭 Local MiniMax H3 (`FreeVideo` / `h3.c` / `ComfyUI`) | **`$0 / s` (로컬 GPU)** | **`$0` 추론** |

[`shared/model-presets.ts`](shared/model-presets.ts)에 빠른 별칭(`h3`, `h3-dev`, `happywan`, `magi2`, `kling4.5`, `seedance`, `nano-banana-3`, `lipsync`, `upscale-image`, `upscale-video`, `extend`, `ref2v`, `first-last`) 정의:

| 모달리티 | 모델 ID | 단가 | 티어 | 최적 용도 |
| --- | --- | --- | --- | --- |
| **영상** | `minimax/h3-developer/image-to-video` | **`$0.015/s`** | `1/10-cost` | 대량 I2V / T2V 컷 (Seedance 2.5 대비 8.3배 저렴) |
| **영상** | `minimax/h3-max-turbo/image-to-video` | **`$0.024/s`** | `1/5-cost` | 선명한 고속 I2V |
| **영상** | `minimax/h3/image-to-video` · `h3-fast/reference-to-video` | **`$0.038–$0.044/s`** | `budget` | 안정적 드라마 컷 &amp; 캐릭터 일관 `Ref2V` |
| **영상** | `alibaba/happywan/image-to-video` · `video-extend` | **`$0.045/s`** | `budget` | 풍부한 연기, `Ref2V`, 첫/끝 프레임 &amp; 컷 연장 |
| **영상** | `sand-ai/magi-2/image-to-video` | **`$0.080/s`** | `standard` | 롱테이크 카메라 물리 &amp; 액션 일관성 |
| **영상** | `kwaivgi/kling-v3.0-pro/image-to-video` | **`$0.095/s`** | `standard` | 프로급 모션 &amp; 첫/끝 프레임 보간 |
| **영상** | `veed/lipsync` · `sync/lipsync-v3` | **`$0.013` / `$0.22`** | `budget` / `flagship` | 오디오 기반 대사 립싱크 |
| **영상** | `atlascloud/video-upscaler` | **`$0.018/req`** | `budget` | 시간축 일관 HD/4K 영상 업스케일 |
| **이미지** | `openai/gpt-image-2.5-flare/text-to-image` | **`$0.003/img`** | `1/10-cost` | 초저가 스토리보드 &amp; 모션 코믹 패널 |
| **이미지** | `google/nano-banana-3/text-to-image` · `edit` | **`$0.017/img`** | `budget` | 일관된 캐릭터 생성 &amp; 멀티 레퍼런스 편집 |
| **텍스트 / 에이전트** | `deepseek-ai/deepseek-v4.1-flash` | **`$0.14 / 1M tok`** | `1/10-cost` | 다국어 대본 분해, 엔티티 추출 &amp; 감독 LLM |
| **오디오** | `google/gemini-2.5-flash-tts` · `elevenlabs/sfx-v3` | **`$0.004–$0.010`** | `budget` | 멀티 화자 TTS (`Zephyr`/`Puck`/`Kore`/`Fenrir`), SFX &amp; BGM |

</details>

> OpenTV는 로컬 오픈소스 스택에 대해 소프트웨어 구독료를 받지 않습니다. **Settings → Model Providers**에서 본인 키(AtlasCloud, Fal, WaveSpeed, OpenRouter, OpenAI 호환, ComfyUI)를 등록하거나 **[OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=opentv&utm_content=readme_ko)**를 연결해 통합 멀티모달 액세스를 이용하세요.

### 🎞️ 3. 자동화 프로덕션 파이프라인 — 엔티티 잠금, 멀티 테이크 & FFmpeg 마스터링

OpenTV는 단순 AI 생성을 최종 컷 렌더링 전에 반복 검증·디버깅할 수 있는 프로덕션 루프로 바꿉니다:

1. 🎭 **자동 엔티티 추출 &amp; 보이스 캐스팅 (`opentv_extract_entities`)** — 대본이나 소설 장을 분석해 영구적인 `StoryEntity[]` 캐릭터, 배경, 소품과 고유 화자 음성을 할당합니다.
2. 🔒 **캐릭터 &amp; 스타일 일관성 잠금** — 고정된 비주얼 정체성, 컬러 팔레트, 레퍼런스 프레임을 하위 `image` 및 `video` 노드(`Nano Banana 3 Edit` + `Ref2V`)에 자동 주입합니다.
3. 🔀 **A/B 모델 분기, `v1/v2` 테이크 히스토리 &amp; 라이브 작업 제어** — 하나의 컷을 경쟁 모델로 분기해 비교하고, 이전 렌더링을 잃지 않고 테이크를 전환하며, `AbortController`로 진행 중인 작업을 깔끔하게 취소합니다.
4. 📋 **스토리보드 모드 &amp; 멀티트랙 타임라인** — 컷을 순차 검토하고 대사와 음성을 인라인 편집하며 영상, 대사 TTS, SFX, BGM 스템을 정렬합니다.
5. 🎬 **결정론적 로컬 FFmpeg 마스터링 (`opentv_stitch_video`)** — 화면 비율(`9:16` / `16:9`)을 정규화하고 오디오 스템을 믹싱해 `mov_text` SRT 자막이 내장된 `1080p` MP4와 항목별 `cost-report.json`을 내보냅니다.

<a id="publish-monetize"></a> <a id="roadmap"></a>

## 🚀 엔드투엔드 배포, 수익화 & 로드맵

세로형 숏폼 드라마, 모션 코믹, AI 영화, 고전환 UGC 영상 광고까지 — 아이디어를 글로벌 소셜 및 드라마 플랫폼의 **100만 조회수 바이럴 숏폼**과 **$100K 연재 드라마**로 확장하세요:

| 단계 | 현재 지원 | 로드맵 (개발 중) |
| --- | --- | --- |
| **바이럴 드라마 &amp; 광고 템플릿 (100+ 라이브러리)** | 4종 내장 원클릭 리믹스 템플릿(`Short Drama`, `Motion Comic`, `AI Presenter Lip-Sync`, `Video Arena A/B`) + **임의 캔버스 템플릿 저장** + `.opentv.zip` 포터블 아카이브 | 장르·초반 훅별로 엄선된 **Top 100 바이럴 숏폼 드라마, 모션 코믹 &amp; UGC 광고 템플릿**(서스펜스, 로맨스, 회귀·사이다, 무협, 상품 광고) 원클릭 리믹스 |
| **글로벌 숏폼 &amp; 드라마 배포** | 로컬 FFmpeg `9:16` / `16:9` `1080p` 마스터링(`mov_text` 내장 SRT &amp; 외부 `.srt` 자막 + 에피소드별 비용 원장) | **TikTok, YouTube Shorts, Instagram Reels, Douyin(抖音), Xiaohongshu(小红书), Bilibili, ReelShort, DramaBox** 원클릭 멀티 플랫폼 배포 및 현지화(자동 리프레이밍, 다국어 더빙/자막, 바이럴 썸네일/제목 생성) |
| **원플랜 에이전트 동기화 &amp; 네이티브 DSH** | **내장 `cc-switch` 스타일 Agent Model Switcher**(`Codex`, `Claude Code`, `Antigravity`, `Hermes`, `OpenCode`) + **네이티브 DeepSeek Harness(`DSH`) Cordis 플러그인**([`integrations/dsh/`](integrations/dsh/README.md)) + SHA-256 `canvasRevision` 잠금 기반 32개 헤드리스 MCP 도구 | 에이전트 프리셋 확대, **WorkBuddy** &amp; **ChatGPT** 클라우드 커넥터, 팀 워크스페이스 자격 증명 프로필 |
| **3D 화이트박스 프리비즈 (순수 Rust Sculta)** | **가동 중 `Stage3DNode` + Sculta 3D MCP 도구**(`opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update`) + 인터랙티브 **3D Studio**(`front`/`iso`/`quad` → Nano Banana 3 → HappyWan/MAGI-2/H3) + [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) 스킬 | **Blender Computer-Use 브리지**, 애니메이션 3D 카메라 패스 키프레임, 사전 제작 드라마 3D 세트 라이브러리 |
| **로컬 GPU 영상 런타임 (`$0/초` 추론)** | **가동 중 원클릭 Local MiniMax H3**([`scripts/local-h3/`](scripts/local-h3/README.md)): 하드웨어 진단, macOS/Win/Linux 설치(`FreeVideo`, 순수 C `h3.c`, 중국 미러 `--mirror cn`, 오프라인 가중치) + 기존 **ComfyUI / SGLang** 자동 등록(`local/minimax-h3-fl2va`, `local/minimax-h3-ref2va`) | 데스크톱 GUI 내장 다운로더, 멀티 GPU 워커 풀 &amp; 추가 오픈웨이트 로컬 영상 모델 |
| **퍼포먼스 광고 &amp; OpenGame 시너지** | `tpl-digital-human-lipsync` 토킹헤드 워크플로우(`VEED Lip-Sync $0.013`) + 단일 캔버스 내 A/B 컷 대량 분기 | **OpenTV × [OpenGame](https://github.com/nexu-io/opengame) 그로스 루프** — 하나의 아이디어로 9:16 바이럴 모객 드라마·UGC 소재 매트릭스와 플레이어블 게임을 결합해 **TikTok Ads, Meta Reels, YouTube Ads, AppLovin**에 즉시 집행 |
| **고급 멀티모달 LLM / VLM 노드** | 대본 집필, 컷 분해, 엔티티 추출, 보이스 캐스팅 전용 `text`, `script`, `director` LLM 노드 | **GPT 6.3 Astra &amp; VLM 영상 독해 노드** — 프레임 단위 시각 연속성 QA, 비트/자막 자동 정렬, 스마트 컷 감지 &amp; 자동 재촬영 루프 |
| **스킬 마켓플레이스 &amp; 시네마 핸드북** | 32개 헤드리스 MCP 도구 + 5개 MCP 리소스로 노출되는 4개 내장 프로덕션 스킬(`opentv-director`, `opentv-short-drama`, `opentv-comic-drama`, `opentv-3d-sculta`) | **OpenTV 스킬 마켓플레이스 &amp; 20+ 시네마 크래프트 핸드북** — 캐스팅 디렉터, 미세 표정 연기, 카메라 문법, 색보정, 액션 안무 &amp; 초반 3초 훅 페이싱 |
| **라이브 Video Arena &amp; 팀 문서 플러그인** | 캔버스 병렬 A/B 분기, 사용량 &amp; 비용 애널리틱스, 로컬 폴더 마운트 &amp; 실시간 `fs.watch` 동기화 | **멀티 모델 라이브 Video Arena**(블라인드 가성비 품질 리더보드) + **Feishu / Lark Docs, Notion &amp; 웹소설 플랫폼 플러그인**으로 대본과 설정집을 캔버스로 직수입 |

<a id="technical-guide"></a>

## 🛠️ 헤드리스 설정 & 32개 영상/3D MCP 도구

<a id="agent-setup"></a> <a id="choose-agent"></a>

### 🔌 로컬 에이전트 연결 (OAuth 불필요 · 전용 `/mcp-hub` UI)

OpenTV는 로컬 Stdio(`~/.opentv/run-mcp.mjs`) 또는 Streamable HTTP(`http://127.0.0.1:41730/mcp`)를 통해 **100% 헤드리스 프로그래머블 영상 & 3D 스튜디오**로 동작합니다. **QR 로그인 없음**, **클라우드 업로드 심사 대기열 없음**, **인위적인 로컬 동시성 제한 없음**, **64자 SHA-256 캔버스 낙관적 잠금**, **1200초(20분) 장기 렌더링 타임아웃**을 지원합니다.

원커맨드 설정(`npm run setup -- --host codex|claude|agy|cursor|opencode|workbuddy|deepseek`, 상세 내용은 [`install.md`](install.md) 참고)을 실행하거나 Studio의 전용 **MCP** 페이지(`/mcp-hub`)에서 원클릭 설치, 실시간 핸드셰이크 점검(`npm run mcp:check`), 32개 도구 카탈로그를 확인하세요:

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

- <a id="codex-setup"></a>**Codex CLI (`~/.codex/config.toml`)** · `npm run setup -- --host codex`를 실행하거나 `[mcp_servers.opentv]`에 `url = "http://127.0.0.1:41730/mcp"`와 `tool_timeout_sec = 1200`을 추가합니다.
- <a id="claude-setup"></a>**Claude Code (`.mcp.json`)** · `npm run setup -- --host claude`를 실행하거나 `{"mcpServers":{"opentv":{"type":"http","url":"http://127.0.0.1:41730/mcp"}}}`를 추가한 뒤 `/mcp`로 32개 도구가 활성화되었는지 확인합니다.
- <a id="antigravity-setup"></a>**Antigravity (`~/.gemini/config/mcp_config.json`)** · `npm run setup -- --host agy`를 실행하거나 `{"mcpServers":{"opentv":{"url":"http://127.0.0.1:41730/mcp","timeoutSeconds":1200}}}`를 추가합니다.
- <a id="deepseek-setup"></a>**WorkBuddy, DeepSeek (DSH), ChatGPT 및 기타 MCP 클라이언트** · `npm run setup -- --host workbuddy`(또는 `deepseek` / `chatgpt`)로 `~/.opentv/run-mcp.mjs`를 생성하거나, Studio의 전용 **MCP** 페이지(`/mcp-hub` / `GET /api/mcp/config`)에서 바로 설정을 복사하세요.

<a id="manual-mcp"></a>

#### ⚙️ 수동 Stdio MCP 설정 (모든 MCP 클라이언트 호환)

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

### 🔗 안정적인 인터페이스

- Studio의 기본 포트는 `41730`입니다. `PORT`로 변경할 수 있으며 `OPENTV_PORT`가 최우선 적용됩니다. 데스크톱 앱은 기본 포트를 먼저 시도하고 사용 중이면 빈 포트를 자동 선택합니다.
- 공개된 MCP 도구 이름과 필수 파라미터는 안정 규격입니다. 인터페이스는 선택 파라미터 또는 신규 도구 추가 방식으로만 확장되며, [계약 스냅샷](tests/mcp-agent.test.ts)이 stdio와 HTTP 양쪽의 32개 도구를 모두 검증합니다.
- 로컬 MCP 호출은 클라이언트 관점에서 동기식으로 완료됩니다. 예를 들어 `opentv_run_node`와 `opentv_run_workflow`는 동일 호출 내에서 실행 결과를 반환합니다.

### 🧰 32개 헤드리스 영상·드라마·3D MCP 도구

OpenTV는 프로젝트, 8종 노드 캔버스 그래프, 순수 Rust Sculta 3D 블로킹, Local MiniMax H3 상태, 로컬 에셋 관리, 작업 제어, FFprobe 검증, FFmpeg 마스터링 전반을 Streamable HTTP(`/mcp`)와 Stdio(`~/.opentv/run-mcp.mjs`)로 제공합니다:

| 카테고리 | MCP 도구 | 용도 |
| --- | --- | --- |
| **계정** | `opentv_account_login`, `opentv_account_status` | [브라우저에서 OpenDesign에 로그인](docs/MCP.md)하고 로그인 진행 상황과 API 키 설정 확인 |
| **프로젝트 &amp; 진단 (7)** | `opentv_doctor`, `opentv_list_projects`, `opentv_create_project`, `opentv_open_project`, `opentv_open_preview`, `opentv_list_canvases`, `opentv_create_canvas` | 워크스페이스/FFmpeg/프로바이더 준비 상태 점검, 로컬·링크 폴더 관리, Studio 미리보기 열기 및 멀티 캔버스 탭 관리 |
| **캔버스 그래프 저작 (8)** | `opentv_get_canvas`, `opentv_get_node`, `opentv_add_node`, `opentv_update_node`, `opentv_delete_node`, `opentv_connect_nodes`, `opentv_disconnect_nodes`, `opentv_batch_build_workflow` | 전체 그래프 또는 단일 노드(`takeHistory` 포함) 조회, 테이크 전환, SHA-256 낙관적 잠금 기반 8종 노드 DAG(`stage3d` 포함) 원자적 구성 |
| **에셋·엔티티·미디어 QA (4)** | `opentv_list_assets`, `opentv_import_asset`, `opentv_extract_entities`, `opentv_inspect_media` | 로컬 파일을 `assets/`로 가져와 캔버스 노드에 1단계 연결, 캐릭터/음성 추출, FFprobe 기반 재생 가능 여부 검증 |
| **실행·작업·모델 (6)** | `opentv_run_node`, `opentv_run_workflow`, `opentv_get_job`, `opentv_list_jobs`, `opentv_cancel_job`, `opentv_list_models` | 단일 컷 또는 전체 DAG 실행, 작업 조회/취소, 실시간 `inputContract` 파라미터 제약과 함께 631+ 모델 검색 |
| **3D 공간 블로킹 &amp; Local H3 (4)** | `opentv_build_3d_sculta`, `opentv_render_3d_views`, `opentv_stage_update`, `opentv_local_h3_status` | 외부 Rust **Sculta**로 수밀 `.glb` 세트와 GPU 불필요 다각도 뷰 생성, `stage3d` 카메라 갱신, Local MiniMax H3 GPU 준비 상태 확인 |
| **내보내기 &amp; 템플릿 (4)** | `opentv_stitch_video`, `opentv_export_project`, `opentv_list_templates`, `opentv_instantiate_template` | 로컬 FFmpeg 기반 MP4 + 멀티트랙 오디오 + SRT 자막 마스터링, `.opentv.zip` 번들 내보내기, 워크플로우 템플릿 인스턴스화 |

### 📚 프로덕션 Skills & 5개 MCP 리소스

연결된 모든 에이전트는 [`skills/`](skills/)에서 직접 또는 MCP 리소스를 통해 4개 내장 플레이북을 읽을 수 있습니다:

| 스킬 | MCP 리소스 | 범위 |
| --- | --- | --- |
| [`opentv-director`](skills/opentv-director/SKILL.md) | `opentv://skills/director` | 무한 캔버스 DAG 저작, 로컬 폴더 검사 및 멀티 테이크 오케스트레이션 |
| [`opentv-short-drama`](skills/opentv-short-drama/SKILL.md) | `opentv://skills/short-drama` | `9:16` 세로형 숏폼 드라마 페이싱, 캐릭터/음성 잠금 및 1/10 비용 렌더링 |
| [`opentv-comic-drama`](skills/opentv-comic-drama/SKILL.md) | `opentv://skills/comic-drama` | 소설-패널 각색, 스타일 캐릭터 일관성 유지 및 모션 코믹 마스터링 |
| [`opentv-3d-sculta`](skills/opentv-3d-sculta/SKILL.md) | `opentv://skills/sculta-3d` | 순수 Rust **Sculta** 3D 화이트박스 블로킹, 6종 시맨틱 머티리얼 슬롯 &amp; 다각도 영상 앵커링 |
| **실시간 캔버스 상태** | `opentv://project/current/canvas` | 활성 프로젝트의 캔버스 그래프, 엔티티, 에셋 실시간 JSON 스냅샷 |

### 🏗️ 기술 스택 & 소스 맵

| 레이어 | 기술 | 진입점 |
| --- | --- | --- |
| **OpenTV Studio UI** | React 19, TypeScript 5.9, Vite 6, `@xyflow/react` v12, `@base-ui/react`, Zustand | [`web/src/App.tsx`](web/src/App.tsx) · [`CanvasWorkspace.tsx`](web/src/components/canvas/CanvasWorkspace.tsx) · [`StoryboardView.tsx`](web/src/components/storyboard/StoryboardView.tsx) |
| **백엔드 &amp; FFmpeg 엔진** | Node.js 22.18+, Hono 5, SSE EventBus, FFmpeg / FFprobe | [`server/index.ts`](server/index.ts) · [`server/workflows/executor.ts`](server/workflows/executor.ts) · [`server/media/ffmpeg.ts`](server/media/ffmpeg.ts) |
| **멀티모달 &amp; Local H3 게이트웨이** | OpenDesign Go (`vela`) + AtlasCloud (`631+`) + Fal + WaveSpeed + Local H3 (`FreeVideo`/`h3.c`/`ComfyUI`) | [`server/providers/`](server/providers/) · [`scripts/local-h3/`](scripts/local-h3/README.md) · [`shared/model-presets.ts`](shared/model-presets.ts) |
| **에이전트 모델 스위처 &amp; DSH** | 원자적 트랜잭션 설정 어댑터(`codex`/`claude`/`agy`/`hermes`/`opencode`) + DSH Cordis 플러그인 | [`server/agent-models/`](server/agent-models/) · [`integrations/dsh/`](integrations/dsh/README.md) |
| **32개 도구 MCP &amp; 로컬 에이전트** | `@modelcontextprotocol/sdk` (Stdio + `/mcp`) + Rust Sculta 서브프로세스 브리지 + CLI 자동 탐색 | [`mcp/index.ts`](mcp/index.ts) · [`server/mcp/tools.ts`](server/mcp/tools.ts) · [`server/agents/discovery.ts`](server/agents/discovery.ts) |
| **데스크톱 셸** | Electron + Loopback 사이드카 + 네이티브 폴더 선택기 + 자동 업데이트 | [`desktop/src/main.ts`](desktop/src/main.ts) · [`desktop/electron-builder.yml`](desktop/electron-builder.yml) |

<details>
<summary><strong>개발, 명세서 &amp; 릴리스 검증 명령어</strong></summary>

- **명세서 &amp; 가이드**: [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) · [`docs/REFERENCES.md`](docs/REFERENCES.md) · [`docs/TEST_CASES.md`](docs/TEST_CASES.md) · [`desktop/README.md`](desktop/README.md) · [`scripts/local-h3/README.md`](scripts/local-h3/README.md) · [`integrations/dsh/README.md`](integrations/dsh/README.md)
- **개발 프록시 참고**: `npm run dev` 실행 중 에이전트 모델 설정을 변경할 때는 프록시가 동일 출처 검사용 `Host` 및 `Origin` 헤더를 보존할 수 있도록 로컬 Vite URL을 사용하세요.

```sh
npm run typecheck && npx tsc -p desktop/tsconfig.json --noEmit
npm run build
npm test && npm run test:scenarios
npm run test:e2e
npm run verify:release   # 전체 게이트: 타입체크 + 빌드 + 테스트 + Chrome E2E + 시크릿/경로 위생 검사
```

</details>

<a id="community"></a>

## 🤝 OpenTV 함께 만들기

바이럴 숏폼 드라마·UGC 광고 템플릿, 감독/시네마 크래프트 스킬, 로컬 모델 어댑터(MiniMax H3, ComfyUI, Blender / Rust Sculta), 플랫폼 배포 커넥터, Studio UI 개선 등 모든 기여를 환영합니다:

| 기여 분야 | 포함 내용 |
| --- | --- |
| **드라마 &amp; 광고 템플릿** | [`server/projects/templates.ts`](server/projects/templates.ts)의 재사용 가능한 멀티노드 캔버스 JSON + 엔티티 정의 |
| **감독 &amp; 시네마 스킬** | [`skills/`](skills/) 하위의 특화 `SKILL.md` 플레이북(캐스팅, 미세 표정, 카메라 문법, UGC 훅) |
| **모델 &amp; 로컬 런타임** | [`server/providers/`](server/providers/) 하위의 신규 BYOK 프로바이더 또는 로컬 GPU 영상 어댑터 |
| **배포 &amp; 3D 브리지** | TikTok / Douyin / DramaBox 익스포터, Feishu / Notion 문서 플러그인, Blender / Sculta 3D 워크플로우 커넥터 |

[이슈 등록](https://github.com/nexu-io/opentv/issues) · [Discord 참여](https://discord.com/invite/M7NnHS9gNa) · [@OpenDesignHQ 팔로우](https://x.com/OpenDesignHQ) · [@OpenDesignDevs 팔로우](https://x.com/OpenDesignDevs)

**OpenDesign 오픈소스 패밀리:** [OpenDesign](https://github.com/nexu-io/open-design) · [OpenMotion](https://github.com/nexu-io/openmotion) · [OpenGame](https://github.com/nexu-io/opengame) · **OpenTV**

<a id="acknowledgements"></a>

## 🙏 감사의 글 & 오픈소스 출처

OpenTV는 오픈소스 AI 크리에이티브 툴링, 영상 프로덕션, 코딩 에이전트 커뮤니티의 성과를 바탕으로 구축되었습니다(상세 비교 노트는 [`docs/REFERENCES.md`](docs/REFERENCES.md) 참고):

| 프로젝트 | 라이선스 | OpenTV에서의 활용 / 참고 내용 |
| --- | --- | --- |
| **[OpenDesign](https://github.com/nexu-io/open-design)** &amp; **[OpenGame](https://github.com/nexu-io/opengame)** | Apache-2.0 | OpenDesign 패밀리 공통 아키텍처: 듀얼 모드 `vela` + BYOK 모델 게이트웨이, Electron 사이드카 셸, BYOA 로컬 에이전트 탐색, MCP 설계 패턴 |
| **[React Flow (`@xyflow/react`)](https://github.com/xyflow/xyflow)** | MIT | 멀티 분기 DAG 저작을 지원하는 핵심 무한 캔버스 노드 그래프 에디터 |
| **[Model Context Protocol (MCP) SDK](https://github.com/modelcontextprotocol/typescript-sdk)** | MIT | Stdio 및 Streamable HTTP로 22개 로컬 코딩·추론 에이전트를 연결하는 표준 프로토콜 |
| **[FFmpeg](https://ffmpeg.org/)** | LGPL / GPL | 로컬 결정론적 영상 정규화, 멀티트랙 오디오 믹싱 및 `mov_text` SRT 자막 마스터링 |
| **LibTV, BeefTV, Nomi, Toonflow-app, WaooWaoo &amp; 무한 캔버스 생태계** | 커뮤니티 레퍼런스 | 다크 시네마 무한 캔버스 UX, Material Square 프리셋, 플로팅 Parameter Dock, 스토리보드 사용성 및 연재 AI 드라마 워크플로우 영감 |

## 👥 기여자

코드, 드라마 템플릿, 감독 스킬, 피드백, 이슈로 기여해 주신 모든 분들께 감사드립니다. 전체 목록은 [GitHub Contributors](https://github.com/nexu-io/opentv/graphs/contributors)에서 확인할 수 있습니다.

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

## 📄 라이선스

[Apache-2.0](LICENSE) · [NOTICE](NOTICE)
