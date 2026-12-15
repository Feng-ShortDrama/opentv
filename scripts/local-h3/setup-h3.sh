#!/usr/bin/env bash
# OpenTV Local MiniMax H3 Setup Script (macOS & Linux)
#
# Idempotently installs or reuses a local MiniMax H3 video runtime
# (FreeVideo, ComfyUI, or h3.c) and auto-registers it in OpenTV's config.
#
# Upstream license notes:
# - FlashML-org/FreeVideo: Apache-2.0 (https://github.com/FlashML-org/FreeVideo)
# - MiniMax-H3 weights: subject to upstream MiniMax model license
# - antirez/h3.c: open-source C inference engine (https://github.com/antirez/h3.c)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIRROR="default"
ENGINE="auto"
INSTALL_DIR="${HOME}/.opentv/local-h3"
PORT="8188"
OFFLINE_DIR=""

usage() {
  cat <<'EOF'
Usage: bash scripts/local-h3/setup-h3.sh [options]

Options:
  --mirror <default|cn>        Use hf-mirror.com + domestic download hints when set to cn
  --engine <auto|freevideo|h3c|comfyui>
                               Target local inference engine (default: auto)
  --dir <path>                 Install directory (default: ~/.opentv/local-h3)
  --port <port>                HTTP port for FreeVideo / ComfyUI (default: 8188)
  --offline-dir <path>         Path to pre-downloaded MiniMax H3 weights directory
  -h, --help                   Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mirror)
      MIRROR="${2:-default}"
      shift 2
      ;;
    --engine)
      ENGINE="${2:-auto}"
      shift 2
      ;;
    --dir)
      INSTALL_DIR="${2:-$INSTALL_DIR}"
      shift 2
      ;;
    --port)
      PORT="${2:-8188}"
      shift 2
      ;;
    --offline-dir)
      OFFLINE_DIR="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[setup-h3] Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

log() {
  printf '[setup-h3] %s\n' "$*"
}

if [[ "$MIRROR" == "cn" ]]; then
  export HF_ENDPOINT="https://hf-mirror.com"
  log "Domestic mirror enabled: HF_ENDPOINT=${HF_ENDPOINT}"
  log "Tip (CN): FreeVideo also supports ModelScope (https://modelscope.cn) and Quark offline weight packs via --offline-dir <path>."
fi

mkdir -p "$INSTALL_DIR"

# 1. Run doctor-h3.mjs first to inspect hardware and existing services
if ! command -v node >/dev/null 2>&1; then
  echo "[setup-h3] Node.js is required (v20+). Please install Node.js and retry." >&2
  exit 1
fi

DOCTOR_JSON="$(node "$SCRIPT_DIR/doctor-h3.mjs" --json --port "$PORT" --install-dir "$INSTALL_DIR")"
node "$SCRIPT_DIR/doctor-h3.mjs" --port "$PORT" --install-dir "$INSTALL_DIR"

# Parse key fields from doctor JSON via Node stdlib
read_doctor_field() {
  node -e 'const d = JSON.parse(process.argv[1]); const v = process.argv[2].split(".").reduce((a, k) => (a ? a[k] : undefined), d); if (v !== undefined && v !== null) process.stdout.write(String(v));' "$DOCTOR_JSON" "$1"
}

ACTIVE_ENDPOINT="$(read_doctor_field "activeEndpoint")"
ACTIVE_ENGINE="$(read_doctor_field "activeEngine")"
RECOMMENDED_ENGINE="$(read_doctor_field "recommendedEngine")"
PLATFORM="$(uname -s)"
ARCH="$(uname -m)"

# 2. Reuse already-running local service immediately without redundant downloads
if [[ -n "$ACTIVE_ENDPOINT" && -n "$ACTIVE_ENGINE" ]]; then
  if [[ "$ENGINE" == "auto" || "$ENGINE" == "$ACTIVE_ENGINE" ]]; then
    log "Detected running ${ACTIVE_ENGINE} service at ${ACTIVE_ENDPOINT} — reusing without re-downloading."
    if [[ "$ACTIVE_ENGINE" == "h3c" ]]; then
      H3C_BIN="$(node -e 'const d = JSON.parse(process.argv[1]); const s = d.services.find(x => x.engine === "h3c"); if (s?.binaryPath) process.stdout.write(s.binaryPath);' "$DOCTOR_JSON")"
      H3C_MODEL_DIR="${ACTIVE_ENDPOINT#h3c://}"
      node "$SCRIPT_DIR/register-h3.mjs" \
        --base-url "$ACTIVE_ENDPOINT" \
        --engine h3c \
        --h3c-bin "$H3C_BIN" \
        --h3c-model-dir "$H3C_MODEL_DIR"
    else
      node "$SCRIPT_DIR/register-h3.mjs" \
        --base-url "$ACTIVE_ENDPOINT" \
        --engine "$ACTIVE_ENGINE"
    fi
    log "OpenTV is now connected to your running local MiniMax H3 service!"
    exit 0
  fi
fi

# 3. Resolve target engine
if [[ "$ENGINE" == "auto" ]]; then
  if [[ "$RECOMMENDED_ENGINE" == "h3c" || "$RECOMMENDED_ENGINE" == "comfyui" || "$RECOMMENDED_ENGINE" == "freevideo" ]]; then
    ENGINE="$RECOMMENDED_ENGINE"
  else
    ENGINE="freevideo"
  fi
fi

log "Selected local engine: ${ENGINE} (platform: ${PLATFORM}/${ARCH}, dir: ${INSTALL_DIR})"

link_offline_weights() {
  local target_models_dir="$1"
  if [[ -n "$OFFLINE_DIR" ]]; then
    if [[ ! -d "$OFFLINE_DIR" ]]; then
      echo "[setup-h3] --offline-dir does not exist: ${OFFLINE_DIR}" >&2
      exit 1
    fi
    mkdir -p "$(dirname "$target_models_dir")"
    if [[ ! -e "$target_models_dir" ]]; then
      ln -s "$OFFLINE_DIR" "$target_models_dir"
      log "Linked offline weights ${OFFLINE_DIR} -> ${target_models_dir}"
    else
      log "Target models directory already exists (${target_models_dir}); skipping symlink."
    fi
  fi
}

# 4A. ComfyUI reuse path
if [[ "$ENGINE" == "comfyui" ]]; then
  log "Configuring OpenTV to connect to ComfyUI at http://127.0.0.1:${PORT}."
  log "Make sure your ComfyUI instance has MiniMax H3 nodes installed and is started on port ${PORT}."
  node "$SCRIPT_DIR/register-h3.mjs" --base-url "http://127.0.0.1:${PORT}" --engine comfyui
  log "Done! Start ComfyUI (or run: bash scripts/local-h3/start-h3.sh --engine comfyui)."
  exit 0
fi

# 4B. h3.c pure-C engine (Apple Silicon & Linux)
if [[ "$ENGINE" == "h3c" ]]; then
  H3C_DIR="${INSTALL_DIR}/h3.c"
  MODEL_DIR="${INSTALL_DIR}/models/MiniMax-H3"

  if [[ -d "${H3C_DIR}/.git" ]]; then
    log "Updating existing h3.c checkout in ${H3C_DIR}..."
    git -C "$H3C_DIR" pull --ff-only || true
  else
    log "Cloning https://github.com/antirez/h3.c.git into ${H3C_DIR}..."
    git clone --depth 1 https://github.com/antirez/h3.c.git "$H3C_DIR"
  fi

  JOBS="$(sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null || echo 4)"
  log "Compiling h3.c with make -j${JOBS}..."
  make -C "$H3C_DIR" -j"$JOBS"

  H3C_BIN="${H3C_DIR}/h3"
  if [[ ! -x "$H3C_BIN" ]]; then
    echo "[setup-h3] Build finished but ${H3C_BIN} was not found." >&2
    exit 1
  fi
  "$H3C_BIN" --help >/dev/null 2>&1 || true
  log "Compiled h3.c successfully: ${H3C_BIN}"

  if [[ -n "$OFFLINE_DIR" ]]; then
    link_offline_weights "$MODEL_DIR"
    if [[ -f "${MODEL_DIR}/FL2VA/transformer/config.json" ]]; then
      touch "${MODEL_DIR}/.fl2va-complete" 2>/dev/null || true
    fi
  else
    mkdir -p "$MODEL_DIR"
    if [[ ! -f "${MODEL_DIR}/.fl2va-complete" ]]; then
      # Account for already-downloaded resumable bytes so retries don't trip the 140 GB preflight guard
      EXISTING_GB="$(du -sk "$MODEL_DIR" 2>/dev/null | awk '{print int($1 / 1024 / 1024)}' || echo 0)"
      FREE_GB="$(node -e 'const fs = require("node:fs"); const s = fs.statfsSync(process.argv[1]); process.stdout.write(String(Math.floor((s.bavail * s.bsize) / 1024 / 1024 / 1024)));' "$INSTALL_DIR" 2>/dev/null || echo 0)"
      EFFECTIVE_GB=$((FREE_GB + EXISTING_GB))
      if [[ "$EFFECTIVE_GB" -lt 140 ]]; then
        log "h3.c Metal binary compiled cleanly at ${H3C_BIN} (zero external client needed)."
        log "Skipping automatic weight download: MiniMaxAI/MiniMax-H3 FL2VA weights require ~135 GB SSD, but only ${FREE_GB} GB is free (${EXISTING_GB} GB already cached)."
        log "To use local weights on an external SSD, run:"
        log "  bash scripts/local-h3/setup-h3.sh --engine h3c --offline-dir /Volumes/<YourSSD>/MiniMax-H3"
        log "Or connect any remote/LAN ComfyUI or SGLang GPU server (e.g. via SSH tunnel to 127.0.0.1:8188)."
      else
        DL_OK=0

        # When --mirror cn is enabled, try ModelScope (MiniMax/MiniMax-H3) FIRST over direct domestic CDN
        if [[ "$MIRROR" == "cn" ]]; then
          MS_CMD=()
          if command -v modelscope >/dev/null 2>&1; then
            MS_CMD=(modelscope download)
          elif command -v uvx >/dev/null 2>&1; then
            MS_CMD=(uvx --from modelscope-hub modelscope download)
          fi
          if [[ ${#MS_CMD[@]} -gt 0 ]]; then
            log "Downloading MiniMax/MiniMax-H3 FL2VA weights via ModelScope domestic CDN (~134 GB, resumable)..."
            if env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy \
              "${MS_CMD[@]}" MiniMax/MiniMax-H3 --include "FL2VA/*" --local_dir "$MODEL_DIR"; then
              DL_OK=1
            else
              log "ModelScope download returned an error; falling back to HuggingFace mirror / Hub..."
            fi
          fi
        fi

        if [[ "$DL_OK" -eq 0 ]]; then
          HF_CMD=()
          if command -v hf >/dev/null 2>&1; then
            HF_CMD=(hf download)
          elif command -v huggingface-cli >/dev/null 2>&1; then
            HF_CMD=(huggingface-cli download)
          elif command -v uvx >/dev/null 2>&1; then
            HF_CMD=(uvx --from huggingface_hub hf download)
          fi
          if [[ ${#HF_CMD[@]} -gt 0 ]]; then
            log "Downloading MiniMaxAI/MiniMax-H3 FL2VA weights (~134 GB, resumable, HF_ENDPOINT=${HF_ENDPOINT:-https://huggingface.co})..."
            if "${HF_CMD[@]}" MiniMaxAI/MiniMax-H3 --include "FL2VA/*" --local-dir "$MODEL_DIR"; then
              DL_OK=1
            elif [[ "${HF_ENDPOINT:-}" == *"hf-mirror.com"* ]]; then
              log "hf-mirror.com returned an error; automatically falling back to https://huggingface.co..."
              if HF_ENDPOINT="https://huggingface.co" "${HF_CMD[@]}" MiniMaxAI/MiniMax-H3 --include "FL2VA/*" --local-dir "$MODEL_DIR"; then
                DL_OK=1
              fi
            fi
          elif [[ "$MIRROR" != "cn" ]]; then
            log "Neither hf, huggingface-cli, nor uvx was found. Install uv or huggingface_hub and run:"
            log "  uvx --from huggingface_hub hf download MiniMaxAI/MiniMax-H3 --include \"FL2VA/*\" --local-dir \"${MODEL_DIR}\""
          else
            log "Neither modelscope, hf, huggingface-cli, nor uvx was found. Install uv and run:"
            log "  uvx --from modelscope-hub modelscope download MiniMax/MiniMax-H3 --include \"FL2VA/*\" --local_dir \"${MODEL_DIR}\""
          fi
        fi

        if [[ "$DL_OK" -eq 1 ]]; then
          if [[ -f "${MODEL_DIR}/FL2VA/transformer/config.json" ]]; then
            touch "${MODEL_DIR}/.fl2va-complete"
            log "Verified MiniMax-H3 FL2VA weights complete in ${MODEL_DIR}!"
          fi
        else
          log "Weight download interrupted — re-run setup-h3.sh / click Retry to resume from downloaded shards."
          exit 1
        fi
      fi
    else
      log "Found verified MiniMax-H3 FL2VA weights in ${MODEL_DIR}; skipping download."
    fi
  fi

  node "$SCRIPT_DIR/register-h3.mjs" \
    --base-url "h3c://${MODEL_DIR}" \
    --engine h3c \
    --h3c-bin "$H3C_BIN" \
    --h3c-model-dir "$MODEL_DIR"

  log "h3.c setup complete and registered in OpenTV!"
  exit 0
fi

# 4C. macOS default -> pure headless Metal h3.c (never install third-party GUI wrapper apps)
if [[ "$PLATFORM" == "Darwin" ]]; then
  log "On macOS Apple Silicon, OpenTV uses pure headless Metal h3.c (no third-party GUI app required)."
  exec bash "$SCRIPT_DIR/setup-h3.sh" --engine h3c --mirror "$MIRROR" --dir "$INSTALL_DIR" --port "$PORT" ${OFFLINE_DIR:+--offline-dir "$OFFLINE_DIR"}
fi

# Linux NVIDIA FreeVideo source setup
FV_DIR="${INSTALL_DIR}/FreeVideo"
if [[ -d "${FV_DIR}/.git" ]]; then
  log "Updating existing FreeVideo checkout in ${FV_DIR}..."
  git -C "$FV_DIR" pull --ff-only || true
else
  log "Cloning https://github.com/FlashML-org/FreeVideo.git into ${FV_DIR}..."
  git clone --depth 1 https://github.com/FlashML-org/FreeVideo.git "$FV_DIR"
fi

if [[ -n "$OFFLINE_DIR" ]]; then
  link_offline_weights "${FV_DIR}/models"
fi

if [[ -f "${FV_DIR}/setup.sh" ]]; then
  log "Running FreeVideo ./setup.sh..."
  (cd "$FV_DIR" && bash ./setup.sh)
else
  log "No setup.sh found inside ${FV_DIR}; check ${FV_DIR}/README.md if extra Python deps are needed."
fi

node "$SCRIPT_DIR/register-h3.mjs" --base-url "http://127.0.0.1:${PORT}" --engine freevideo
log "Setup complete! Start FreeVideo with: bash scripts/local-h3/start-h3.sh"
