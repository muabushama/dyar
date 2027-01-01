#!/usr/bin/env bash
# Fetch the pinned local embedding model (Apache-2.0). Free, no account, nothing uploaded.
# Files land outside git in $DYAR_EMBEDDER_HOME (default ~/dyar-models/embedder). About 437 MB.
# Runtime: python -m pip install -e ".[canonical-embed]"
set -euo pipefail

HOME_DIR="${DYAR_EMBEDDER_HOME:-$HOME/dyar-models/embedder}"
REV="d6cffd338414d6a1c1f5decfad5fec62eebc90d5"
URL="https://huggingface.co/ibm-granite/granite-embedding-107m-multilingual/resolve/$REV"

mkdir -p "$HOME_DIR"
cd "$HOME_DIR"

fetch() {
  local name="$1" sum="$2"
  if [[ -f "$name" ]] && echo "$sum  $name" | sha256sum --check --status; then
    return
  fi
  curl -fL --retry 4 -o "$name.partial" "$URL/$name"
  echo "$sum  $name.partial" | sha256sum --check --quiet
  mv "$name.partial" "$name"
}

fetch model.onnx 387e6f91dce3c651cb3dc06661d74fb1d3947f20ed9c3ecf49d2b3b77086b954
fetch tokenizer.json 7fc9e475f2ac473f070052d92b0c46ec2b91d9cd672935feb6fd837a65d33f78

echo "Local embedder ready in $HOME_DIR"
