#!/usr/bin/env bash
# Downloads the quantized English MiniLM model and copies the ONNX WASM runtime
# into public/ so the Chrome build ships them with the extension.
# Files come from a pinned Hugging Face revision and must match the SHA-256
# hashes below, so resolve/main cannot change the weights without a Taber commit.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL_DIR="$ROOT/public/models/Xenova/all-MiniLM-L6-v2"
ORT_DIR="$ROOT/public/ort"
# Hugging Face commit for Xenova/all-MiniLM-L6-v2. Same bytes as resolve/main
# when this pin was recorded (2026-12-27).
REVISION="751bff37182d3f1213fa05d7196b954e230abad9"
BASE="https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/${REVISION}"

mkdir -p "$MODEL_DIR/onnx" "$ORT_DIR"

checksum_ok() {
  local dest="$1"
  local expected="$2"
  [[ -f "$dest" ]] || return 1
  local actual
  actual="$(sha256sum "$dest" | awk '{print $1}')"
  [[ "$actual" == "$expected" ]]
}

download() {
  local url="$1"
  local dest="$2"
  local expected="$3"
  if checksum_ok "$dest" "$expected"; then
    return
  fi
  echo "Downloading $(basename "$dest")"
  local tmp
  tmp="$(mktemp "${dest}.XXXXXX")"
  curl -fsSL "$url" -o "$tmp"
  if ! checksum_ok "$tmp" "$expected"; then
    echo "Checksum mismatch for $(basename "$dest")" >&2
    rm -f "$tmp"
    exit 1
  fi
  mv "$tmp" "$dest"
}

download "$BASE/config.json" "$MODEL_DIR/config.json" \
  "7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7"
download "$BASE/tokenizer.json" "$MODEL_DIR/tokenizer.json" \
  "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"
download "$BASE/tokenizer_config.json" "$MODEL_DIR/tokenizer_config.json" \
  "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3"
download "$BASE/special_tokens_map.json" "$MODEL_DIR/special_tokens_map.json" \
  "b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3"
download "$BASE/onnx/model_quantized.onnx" "$MODEL_DIR/onnx/model_quantized.onnx" \
  "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"

ORT_SRC="$ROOT/node_modules/onnxruntime-web/dist"
cp "$ORT_SRC/ort-wasm-simd-threaded.wasm" "$ORT_DIR/"
rm -f "$ORT_DIR/ort-wasm-simd-threaded.asyncify.wasm" \
  "$ORT_DIR/ort-wasm-simd-threaded.asyncify.mjs" \
  "$ORT_DIR/ort-wasm-simd-threaded.mjs"

echo "MiniLM model and ONNX WASM runtime are in public/"
