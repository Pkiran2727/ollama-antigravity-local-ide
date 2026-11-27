# Agensi Skill Development Workspace

This directory contains the independent marketplace skills, tests, reports, and distribution packages developed from the capabilities of `ollama-antigravity-local-ide`.

## Products Overview

1. **Ollama Local Readiness Checker** (`work/ollama/`)
   - Verifies loopback connectivity, daemon version, and model presence for a locally running Ollama service.
   - Network restricted to local loopback (`127.0.0.1`, `::1`, `localhost`).
   - Zero filesystem reading, zero credential access.

2. **MCP Config Static Validator** (`work/mcp-validator/`)
   - Statically validates JSON syntax and structural schema compliance of an authorized MCP configuration file.
   - Automatic secret redaction for environment variables, headers, URLs, and arguments.
   - Zero network transmission, zero command execution, zero file mutation.

## Directory Structure
```text
agensi-skill/
├── README.md
├── work/
│   ├── ollama/
│   │   ├── SKILL.md
│   │   ├── README.md
│   │   └── scripts/
│   │       └── check_ollama.py
│   └── mcp-validator/
│       ├── SKILL.md
│       ├── README.md
│       └── scripts/
│           └── validate_mcp_config.py
├── listing/
│   ├── ollama-listing.md
│   └── mcp-validator-listing.md
├── tests/
│   ├── test_ollama_checker.py
│   └── test_mcp_validator.py
├── reports/
│   ├── security-audit.md
│   └── test-results.md
└── dist/
    ├── ollama-local-readiness-checker.zip
    └── mcp-config-static-validator.zip
```

## Running Tests
```bash
# Run Ollama checker tests
python3 agensi-skill/tests/test_ollama_checker.py -v

# Run MCP validator tests
python3 agensi-skill/tests/test_mcp_validator.py -v
```
