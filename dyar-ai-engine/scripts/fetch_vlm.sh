#!/usr/bin/env bash
# Fetch the pinned local vision model and CPU runtime. Free, no account, nothing uploaded.
# Files land outside git in $DYAR_VLM_HOME (default ~/dyar-models). About 2.6 GB.
set -euo pipefail

HOME_DIR="${DYAR_VLM_HOME:-$HOME/dyar-models}"
MODEL_REV="1bc3c9f74ceafd4c8d4411cc9cf188bba3798f91"
MODEL_URL="https://huggingface.co/ggml-org/SmolVLM2-2.2B-Instruct-GGUF/resolve/$MODEL_REV"
RUNTIME="b13893"
RUNTIME_URL="https://github.com/ggml-org/llama.cpp/releases/download/$RUNTIME/llama-$RUNTIME-bin-ubuntu-x64.tar.gz"

mkdir -p "$HOME_DIR"
cd "$HOME_DIR"

fetch() {
  local name="$1" sum="$2"
  if [[ -f "$name" ]] && echo "$sum  $name" | sha256sum --check --status; then
    return
  fi
  curl -fL --retry 4 -o "$name.partial" "$MODEL_URL/$name"
  echo "$sum  $name.partial" | sha256sum --check --quiet
  mv "$name.partial" "$name"
}

fetch SmolVLM2-2.2B-Instruct-Q8_0.gguf \
  c850ffa51b0708be8911766e1d35e8e71365e987c8efb2513a7f237baade074f
fetch mmproj-SmolVLM2-2.2B-Instruct-Q8_0.gguf \
  ae07ea1facd07dd3230c4483b63e8cda96c6944ad2481f33d531f79e892dd024

if [[ ! -x "llama-$RUNTIME/llama-server" ]]; then
  curl -fL --retry 4 -o runtime.tgz "$RUNTIME_URL"
  echo "8122add46729d4a5a0a0f88cdcc8342d54bb48aa4c15ff851c673cc8b73da227  runtime.tgz" | sha256sum --check --quiet
  tar xzf runtime.tgz
  rm runtime.tgz
fi

echo "Local vision ready in $HOME_DIR"
