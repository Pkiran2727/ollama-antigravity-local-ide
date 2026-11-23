#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export ELECTRON_ENABLE_LOGGING=false
"$SCRIPT_DIR/ollama-antigravity-linux/codium" "$@"
