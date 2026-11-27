# Ollama Local Readiness Checker

A lightweight, standalone Agensi marketplace skill for verifying the reachability, software version, and installed model inventory of a locally running Ollama LLM service.

## Features
- **Loopback-Only Network Safety**: Connects exclusively to `127.0.0.1`, `::1`, or `localhost`. Non-loopback addresses are strictly rejected.
- **Read-Only Inspection**: Queries `/api/version` and `/api/tags` only. Never executes inference, never initiates downloads, never modifies system configuration.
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

# Check if a specific model is ready
python3 scripts/check_ollama.py --model qwen2.5-coder:7b

# Output machine-readable JSON
python3 scripts/check_ollama.py --json
```

## Limitations
- Does not test GPU acceleration, VRAM allocation, or inference performance.
- Does not automatically install or start the Ollama service.
