# Ollama Local Readiness Checker

A lightweight, standalone Agensi marketplace skill for verifying the reachability, software version, and installed model inventory of a locally running Ollama LLM service.

## Features
- **Strict Literal Loopback Isolation**: Accepts ONLY literal loopback IP addresses (`127.0.0.0/8` such as `127.0.0.1`, and IPv6 `::1`). All hostnames (without DNS resolution) and non-loopback IPs are rejected.
- **Proxy & Redirect Hardening**: Explicitly disables environment proxy lookup (`ProxyHandler({})`) and blocks all HTTP redirects (`3xx`).
- **Read-Only Inspection**: Queries `/api/version` and `/api/tags` only. Never executes inference, never initiates downloads, never leaks raw HTTP error bodies.
- **Zero Local Disk Access**: Reads no local configuration files and touches no filesystem paths.
- **Zero Environment Variable Access**: Does not read environment variables or extract secrets.
- **Standard Library Only**: Requires Python 3.8+ standard library without third-party dependencies.

## Package Layout
```text
.
├── SKILL.md
├── README.md
└── scripts/
    └── check_ollama.py
```

## Quick Start
```bash
# Diagnose default Ollama instance (127.0.0.1:11434)
python3 scripts/check_ollama.py

# Query custom loopback port
python3 scripts/check_ollama.py --port 11435

# Query IPv6 loopback
python3 scripts/check_ollama.py --host ::1

# Check if a specific model is ready
python3 scripts/check_ollama.py --model qwen2.5-coder:7b

# Output machine-readable JSON
python3 scripts/check_ollama.py --json
```

## Limitations
- Does not test GPU acceleration, VRAM allocation, or inference performance.
- Does not automatically install or start the Ollama service.
- Hostnames (including `localhost`) are rejected by design; pass literal `127.0.0.1` or `::1`.
