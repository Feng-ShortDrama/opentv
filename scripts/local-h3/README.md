# Local MiniMax H3 Deployment Guide · 本地免费部署指南

Run **MiniMax H3** locally for **$0 generation cost** and auto-connect it to OpenDesign TV — zero manual URL/port copy-pasting.

本地免费运行 **MiniMax H3**（文本生视频 / 图生视频 / 首尾帧 / 音画同步），脚本执行完成后自动写入 `~/.opentv/config.json`，打开 OpenDesign TV 即可直接选用 `local/minimax-h3-fl2va` 与 `local/minimax-h3-ref2va`。

---

## 1. Hardware Requirements / 硬件门槛

| Platform / 平台 | Recommended Spec / 推荐配置 | Recommended Engine / 推荐引擎 |
| --- | --- | --- |
| **Windows / Linux (NVIDIA)** | RTX 30xx / 40xx / 50xx (`Compute >= 8.0`), **>= 8 GB VRAM** | `FreeVideo` (或已有 `ComfyUI` / `SGLang`) |
| **macOS (Apple Silicon)** | M1 / M2 / M3 / M4, **>= 24 GB Unified Memory** | `FreeVideo.app` 或 `h3.c` |
| **Disk / 磁盘空间** | h3.c 自动下载 FL2VA 权重约 **135 GB**，请预留 **140 GB**（含已缓存部分） | 可用 `--offline-dir` 指定外接盘上已有的权重 |

> **硬件不足怎么办？** 如果本机没有满足上述门槛的显卡/统一内存，无需折腾本地环境，直接在 OpenDesign TV 中使用云端 `minimax/h3-developer`（约 **$0.015/s**）即可。

先跑一次硬件与本地服务体检：

```bash
node scripts/local-h3/doctor-h3.mjs
```

---

## 2. One-Command Setup & Start / 一键安装与启动

### Windows (PowerShell / 双击)

```powershell
# 首次安装并自动接入 OpenDesign TV
powershell -ExecutionPolicy Bypass -File scripts/local-h3/setup-h3.ps1

# 日常启动（也可以直接双击 scripts/local-h3/start-h3.cmd）
powershell -ExecutionPolicy Bypass -File scripts/local-h3/start-h3.ps1
```

### macOS & Linux

```bash
# 首次安装并自动接入 OpenDesign TV
bash scripts/local-h3/setup-h3.sh

# 日常启动（等待服务就绪并自动注册到 OpenDesign TV）
bash scripts/local-h3/start-h3.sh
```

### Apple Silicon / Linux 纯 C 轻量版 (`h3.c`)

如果你更倾向于零 Python 依赖的纯 C 推理引擎 [`antirez/h3.c`](https://github.com/antirez/h3.c)：

```bash
bash scripts/local-h3/setup-h3.sh --engine h3c
bash scripts/local-h3/start-h3.sh --engine h3c
```

需要 macOS 15 或更新系统及对应的 Xcode Command Line Tools SDK。安装脚本固定使用 `antirez/h3.c` 的 `8974cc0`，会在重试时切换已有的干净仓库并重新编译。旧 SDK 通过兼容头补齐 Metal 4 的枚举值 `5002`，运行时仍由 macOS 版本和设备能力决定是否启用 Metal 4。

仅验证编译时可执行 `bash scripts/local-h3/setup-h3.sh --engine h3c --install-dir "$(mktemp -d)" --build-only`。这个命令不下载权重，也不写入 OpenDesign TV 配置。

---

## 3. China Mirror & Offline Weights / 国内镜像与离线权重包

网络访问 Hugging Face 较慢时，只需加上 `--mirror cn`（Windows 为 `-Mirror cn`），脚本会自动设置 `HF_ENDPOINT=https://hf-mirror.com`：

```bash
# macOS / Linux
bash scripts/local-h3/setup-h3.sh --mirror cn

# Windows PowerShell
powershell -ExecutionPolicy Bypass -File scripts/local-h3/setup-h3.ps1 -Mirror cn
```

如果你已经通过 **ModelScope（魔搭）** 或 **夸克网盘（FreeVideo 离线权重包）** 下好了权重目录，可直接传入 `--offline-dir`（跳过重复下载）：

```bash
# macOS / Linux
bash scripts/local-h3/setup-h3.sh --offline-dir /path/to/MiniMax-H3

# Windows PowerShell
powershell -ExecutionPolicy Bypass -File scripts/local-h3/setup-h3.ps1 -OfflineDir D:\models\MiniMax-H3
```

---

## 4. Reusing Existing ComfyUI / SGLang / 复用已有服务

如果本机已经运行了 **ComfyUI**（默认 `http://127.0.0.1:8188`）或 **SGLang**（默认 `http://127.0.0.1:30000` / `:8000`）：

- `setup-h3` / `start-h3` 会自动发现运行中的服务并直接复用，不会重复下载。
- 也可以直接调用注册脚本秒连：

```bash
# 接入已有 ComfyUI
node scripts/local-h3/register-h3.mjs --base-url http://127.0.0.1:8188 --engine comfyui

# 接入已有 SGLang / OpenAI-compatible 视频服务
node scripts/local-h3/register-h3.mjs --base-url http://127.0.0.1:30000 --engine sglang
```

如需自定义 ComfyUI 工作流 JSON，可设置环境变量 `OPENTV_LOCAL_H3_WORKFLOW=/path/to/workflow.json`（支持 `{{PROMPT}}`、`{{WIDTH}}`、`{{HEIGHT}}`、`{{FRAMES}}`、`{{SEED}}`、`{{FIRST_FRAME}}`、`{{LAST_FRAME}}` 占位符）。

---

## Upstream Licenses & Attribution / 上游开源协议参考

OpenDesign TV does **not** bundle any model weights or third-party runtimes. The helper scripts download or connect to upstream open-source tools on user request:

- **FreeVideo** (`FlashML-org/FreeVideo`): Apache License 2.0
- **h3.c** (`antirez/h3.c`): Open-source C inference implementation (see upstream repository LICENSE)
- **MiniMax-H3 Model Weights** (`MiniMaxAI/MiniMax-H3`): Subject to MiniMax's upstream model license terms. Please review the model card and license before commercial use.
