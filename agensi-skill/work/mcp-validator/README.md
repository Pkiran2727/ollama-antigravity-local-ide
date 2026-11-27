# MCP Config Static Validator

A standalone Agensi marketplace skill for verifying the JSON syntax and structural integrity of Model Context Protocol (MCP) configuration files.

## Features
- **Strict Secret Redaction**: Automatically redacts environment variable values, authorization header tokens, embedded URL credentials, and command argument flags.
- **Zero Command Execution**: Never executes commands (`npx`, `python`, `docker`) or launches MCP processes.
- **Zero Network Transmission**: Never pings remote endpoints or transmits configuration data externally.
- **Single-File Isolation**: Reads only the one explicitly specified file path; never scans folders or directories.
- **Zero Environment Variable Harvesting**: Does not read system environment variables.
- **Standard Library Only**: Requires Python 3.8+ standard library without external dependencies.

## Package Layout
```text
.
├── SKILL.md
├── README.md
└── scripts/
    └── validate_mcp_config.py
```

## Quick Start
```bash
# Validate an MCP configuration file
python3 scripts/validate_mcp_config.py /path/to/mcp_config.json

# Produce JSON report for automated linting pipelines
python3 scripts/validate_mcp_config.py /path/to/mcp_config.json --json
```

## Limitations
- Validates syntax and structural schema only; does not guarantee runtime server startup or tool behavior.
- Supported structure is standard `mcpServers` JSON format.
