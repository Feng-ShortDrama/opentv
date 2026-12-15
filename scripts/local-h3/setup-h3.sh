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
  else
    mkdir -p "$MODEL_DIR"
    if [[ -z "$(ls -A "$MODEL_DIR" 2>/dev/null || true)" ]]; then
      if command -v hf >/dev/null 2>&1; then
        log "Downloading MiniMax-H3 weights with hf CLI (HF_ENDPOINT=${HF_ENDPOINT:-https://huggingface.co})..."
        hf download MiniMaxAI/MiniMax-H3 --local-dir "$MODEL_DIR" || log "Weight download interrupted — re-run to resume."
      elif command -v huggingface-cli >/dev/null 2>&1; then
        log "Downloading MiniMax-H3 weights with huggingface-cli (HF_ENDPOINT=${HF_ENDPOINT:-https://huggingface.co})..."
        huggingface-cli download MiniMaxAI/MiniMax-H3 --local-dir "$MODEL_DIR" || log "Weight download interrupted — re-run to resume."
      else
        log "huggingface-cli / hf not found. Download weights into ${MODEL_DIR} using:"
        if [[ "$MIRROR" == "cn" ]]; then
          log "  HF_ENDPOINT=https://hf-mirror.com huggingface-cli download MiniMaxAI/MiniMax-H3 --local-dir \"${MODEL_DIR}\""
        else
          log "  huggingface-cli download MiniMaxAI/MiniMax-H3 --local-dir \"${MODEL_DIR}\""
        fi
      fi
    else
      log "Found existing model files in ${MODEL_DIR}; skipping download."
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

# 4C. FreeVideo setup (macOS Apple Silicon DMG vs Linux NVIDIA Git repo)
if [[ "$PLATFORM" == "Darwin" ]]; then
  APP_PATH=""
  for candidate in "/Applications/FreeVideo.app" "${HOME}/Applications/FreeVideo.app" "${INSTALL_DIR}/FreeVideo.app"; do
    if [[ -d "$candidate" ]]; then
      APP_PATH="$candidate"
      break
    fi
  done

  if [[ -n "$APP_PATH" ]]; then
    log "Found existing FreeVideo app at ${APP_PATH} — skipping download."
  else
    DMG_PATH="${INSTALL_DIR}/FreeVideo-Mac-arm64.dmg"
    DMG_PART="${DMG_PATH}.part"
    DMG_URL="https://github.com/FlashML-org/FreeVideo/releases/latest/download/FreeVideo-Mac-arm64.dmg"

    # Verify any existing DMG with full checksum verification (imageinfo only checks headers);
    # move truncated/corrupt DMGs into .part so curl -C - can resume seamlessly.
    if [[ -f "$DMG_PATH" && ! -f "$DMG_PART" ]]; then
      if ! hdiutil verify "$DMG_PATH" >/dev/null 2>&1; then
        log "Detected incomplete DMG at ${DMG_PATH}; moving to ${DMG_PART} to resume download..."
        mv "$DMG_PATH" "$DMG_PART"
      fi
    fi

    DOWNLOAD_OK=0
    if [[ -f "$DMG_PATH" ]]; then
      log "Reusing verified local DMG: ${DMG_PATH}"
      DOWNLOAD_OK=1
    else
      if [[ -f "$DMG_PART" ]]; then
        log "Resuming FreeVideo macOS download from existing partial file (${DMG_PART})..."
      else
        log "Downloading FreeVideo for macOS Apple Silicon from GitHub Releases (resumable)..."
      fi
      if curl -fL -C - --retry 5 --retry-delay 2 --connect-timeout 15 --speed-time 30 --speed-limit 10240 -o "$DMG_PART" "$DMG_URL"; then
        if hdiutil verify "$DMG_PART" >/dev/null 2>&1; then
          mv "$DMG_PART" "$DMG_PATH"
          DOWNLOAD_OK=1
        else
          log "Downloaded DMG failed integrity verification; keeping partial file at ${DMG_PART} for retry."
        fi
      fi
    fi

    if [[ "$DOWNLOAD_OK" == "1" ]]; then
      log "Downloaded ${DMG_PATH}. Mounting disk image..."
      MOUNT_POINT="$(hdiutil attach -nobrowse -readonly "$DMG_PATH" | awk '/\/Volumes\//{print substr($0, index($0, "/Volumes/"))}' | tail -n 1)"
      if [[ -n "$MOUNT_POINT" && -d "${MOUNT_POINT}/FreeVideo.app" ]]; then
        DEST_APPS="/Applications"
        if [[ ! -w "$DEST_APPS" ]]; then
          DEST_APPS="${HOME}/Applications"
          mkdir -p "$DEST_APPS"
        fi
        log "Installing FreeVideo.app -> ${DEST_APPS}/FreeVideo.app..."
        rm -rf "${DEST_APPS}/FreeVideo.app"
        cp -R "${MOUNT_POINT}/FreeVideo.app" "${DEST_APPS}/FreeVideo.app"
        hdiutil detach "$MOUNT_POINT" -quiet || true
        APP_PATH="${DEST_APPS}/FreeVideo.app"
        log "Installed FreeVideo.app successfully."
      else
        log "Opening DMG so you can drag FreeVideo.app to Applications..."
        open "$DMG_PATH" || true
      fi
    else
      log "Download interrupted — partial file preserved at ${DMG_PART}. Re-run to resume from where it stopped."
      if [[ "$MIRROR" == "cn" ]]; then
        log "CN fallback: download FreeVideo from ModelScope / Quark pack or build h3.c with:"
        log "  bash scripts/local-h3/setup-h3.sh --engine h3c --mirror cn"
      else
        log "Fallback: download from https://github.com/FlashML-org/FreeVideo/releases or run --engine h3c."
      fi
      exit 1
    fi
  fi

  if [[ -n "$OFFLINE_DIR" ]]; then
    link_offline_weights "${INSTALL_DIR}/models/MiniMax-H3"
  fi

  node "$SCRIPT_DIR/register-h3.mjs" --base-url "http://127.0.0.1:${PORT}" --engine freevideo
  log "Setup complete! Start FreeVideo with: bash scripts/local-h3/start-h3.sh"
  exit 0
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
