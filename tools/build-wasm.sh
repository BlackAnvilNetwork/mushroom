#!/usr/bin/env bash
set -euo pipefail

if [ -d "$HOME/.cargo/bin" ]; then
  export PATH="$HOME/.cargo/bin:$PATH"
fi

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MANIFEST="$REPO_ROOT/rust/mushroom-core/Cargo.toml"
OUT_DIR="$REPO_ROOT/assets/wasm"
OUT_WASM="$OUT_DIR/mushroom_core.wasm"
RELEASE_WASM="$REPO_ROOT/rust/mushroom-core/target/wasm32-unknown-unknown/release/mushroom_core.wasm"

echo "Building mushroom-core (wasm32-unknown-unknown --release)..."
cargo build --manifest-path "$MANIFEST" --target wasm32-unknown-unknown --release

mkdir -p "$OUT_DIR"
cp "$RELEASE_WASM" "$OUT_WASM"

RAW_BYTES=$(wc -c < "$OUT_WASM" | tr -d " ")
GZIP_BYTES=$(gzip -c -9 "$OUT_WASM" | wc -c | tr -d " ")
RAW_KB=$(awk -v b="$RAW_BYTES" 'BEGIN { printf "%.2f", b / 1024 }')
GZIP_KB=$(awk -v b="$GZIP_BYTES" 'BEGIN { printf "%.2f", b / 1024 }')

echo "Wrote $OUT_WASM"
echo "  Raw:     $RAW_BYTES bytes ($RAW_KB KB)"
echo "  Gzipped: $GZIP_BYTES bytes ($GZIP_KB KB)"
