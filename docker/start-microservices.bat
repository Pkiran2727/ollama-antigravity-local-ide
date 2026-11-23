@echo off
REM Antigravity Microservices Launcher (Windows)
REM Starts Chromium Vision Subagent and MCP services in Docker

cd /d "%~dp0"

echo ==========================================================
echo Starting Antigravity Docker Microservices
echo Chromium Vision Subagent: http://localhost:5050
echo Healthcheck: http://localhost:5050/health
echo ==========================================================

docker --version >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  echo Using Docker Compose...
  docker compose up -d --build
  echo Docker microservices are active!
) else (
  echo Docker not found or not running. Starting local Python Vision Subagent...
  cd vision-browser
  start "Antigravity Vision Subagent" python server.py
  cd ..
)

echo Antigravity Vision Subagent ready.
pause
