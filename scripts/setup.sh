#!/usr/bin/env bash
# One-time setup: whisper.cpp, the Whisper + VAD models, and the server's npm packages.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v whisper-server >/dev/null; then
  echo "Installing whisper.cpp with Homebrew..."
  brew install whisper.cpp
fi

download() {
  local file="server/models/$1" url="$2"
  if [ -f "$file" ]; then
    echo "Already have $file"
    return
  fi
  echo "Downloading $1..."
  curl -L --fail --progress-bar -o "$file.part" "$url"
  mv "$file.part" "$file"
}

mkdir -p server/models
# Multilingual, quantized large-v3-turbo (~550 MB): accurate and fast on Apple Silicon.
download ggml-large-v3-turbo-q5_0.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
# Voice activity detection, so silence and music aren't transcribed as hallucinated words.
download ggml-silero-v5.1.2.bin https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin

(cd server && npm install)

./scripts/install-native-host.sh

echo
echo "Done. Load the extension, then use its Start server button (or run  cd server && npm start)."
