#!/usr/bin/env bash
# Downloads the quantized English MiniLM model and copies the ONNX WASM runtime
# into public/ so the Chrome build ships them with the extension.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL_DIR="$ROOT/public/models/Xenova/all-MiniLM-L6-v2"
ORT_DIR="$ROOT/public/ort"
BASE="https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main"

mkdir -p "$MODEL_DIR/onnx" "$ORT_DIR"

download() {
  local url="$1"
  local dest="$2"
  if [[ -f "$dest" ]]; then
    return
  fi
  echo "Downloading $(basename "$dest")"
  curl -fsSL "$url" -o "$dest"
}

download "$BASE/config.json" "$MODEL_DIR/config.json"
download "$BASE/tokenizer.json" "$MODEL_DIR/tokenizer.json"
download "$BASE/tokenizer_config.json" "$MODEL_DIR/tokenizer_config.json"
download "$BASE/special_tokens_map.json" "$MODEL_DIR/special_tokens_map.json"
download "$BASE/onnx/model_quantized.onnx" "$MODEL_DIR/onnx/model_quantized.onnx"

ORT_SRC="$ROOT/node_modules/onnxruntime-web/dist"
cp "$ORT_SRC/ort-wasm-simd-threaded.asyncify.wasm" "$ORT_DIR/"
# The .mjs factory is bundled into the service worker. Shipping it separately
# would invite a dynamic import(), which Chrome blocks in service workers.
rm -f "$ORT_DIR/ort-wasm-simd-threaded.asyncify.mjs"

echo "MiniLM model and ONNX WASM runtime are in public/"
