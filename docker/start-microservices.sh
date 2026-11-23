#!/usr/bin/env bash
# Antigravity Microservices Launcher (Linux)
# Starts Chromium Vision Subagent and MCP services in Docker

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "=========================================================="
echo "🚀 Starting Antigravity Docker Microservices"
echo "• Chromium Vision Subagent: http://localhost:5050"
echo "• Healthcheck: http://localhost:5050/health"
echo "=========================================================="

if command -v docker &> /dev/null && docker info &> /dev/null; then
  echo "🐳 Using Docker Compose..."
  docker compose up -d --build
  echo "✅ Docker microservices are active!"
else
  echo "⚠️ Docker is not running. Starting local Python Vision Subagent..."
  if [ -d "vision-browser" ]; then
    cd vision-browser
    python3 server.py &
    echo "✅ Local Chromium Vision Subagent started on PID $!"
  fi
fi

echo "Antigravity Vision Subagent ready."
