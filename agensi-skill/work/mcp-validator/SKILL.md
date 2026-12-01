---
name: MCP Config Static Validator
description: Statically validates the JSON syntax and structural schema of Model Context Protocol (MCP) configuration files. Redacts secrets and requires explicit user file authorization.
summary: Validates the syntax and structural schema of Model Context Protocol (MCP) configuration files. Catches missing fields, type errors, and format issues with automated secret redaction and zero command execution.
version: "1.0.0"
tags:
  - mcp
  - model-context-protocol
  - linter
  - validator
  - static-analysis
  - security
  - config-audit
keywords:
  - mcp config
  - mcpServers
  - schema validation
  - secret redaction
  - stdio mcp
  - sse mcp
use_cases:
  - Pre-flight auditing of MCP configuration files before launching AI IDEs or clients.
  - Detecting JSON syntax errors and malformed server definitions safely.
  - Sanitizing configuration reports without exposing credentials or tokens.
---

# MCP Config Static Validator

## 1. Overview & When to Use
Use this skill when a user or developer wants to audit and validate a Model Context Protocol (MCP) configuration file before passing it to an AI IDE or MCP client.

This skill performs a safe, static inspection of a single target JSON file using the bundled script `scripts/validate_mcp_config.py`. It flags syntax errors, invalid schemas, missing required properties, conflicting command/URL declarations, and malformed environment variables.

## 2. Mandatory User Authorization & File Boundaries
- **Explicit Authorization Required**: The agent MUST ask for and obtain the user's explicit authorization before reading any local configuration file.
- **Single File Only**: The validator accepts exactly ONE file path explicitly specified by the user.
- **No Directory Scanning**: The tool never scans directories, searches home folders, or inspects unrelated files.
- **Zero Command Execution**: Configured server commands (e.g. `npx`, `python`, `docker`) are NEVER launched or executed.
- **Zero Network Activity**: Remote URLs in server definitions are NOT pinged or contacted.
- **Zero File Modifications**: The target file is opened in read-only mode (`r`). No files are rewritten, repaired, or deleted.

## 3. Supported Configuration Structure
The validator recognizes the standard MCP configuration format containing a root `mcpServers` object:

```json
{
  "mcpServers": {
    "local-command-server": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path"],
      "env": {
        "CUSTOM_VAR": "value"
      }
    },
    "remote-http-server": {
      "url": "https://mcp.example.com/sse",
      "headers": {
        "Authorization": "Bearer token"
      },
      "type": "sse"
    }
  }
}
```

### Supported Entry Types:
1. **Command-Based (Stdio)**:
   - `command` (required): Non-empty string naming the executable.
   - `args` (optional): Array of strings.
   - `env` (optional): Object mapping string keys to string values.
2. **URL-Based (Remote / SSE)**:
   - `url` (required): Valid absolute HTTP or HTTPS URL.
   - `headers` (optional): Object mapping string header names to string values.
   - `type` (optional): String indicating transport (e.g. `http`, `sse`, `websocket`).

### Unsupported Structures:
Alternative vendor roots (such as `"servers"`, `"contextServers"`, `"tools"`) or non-object root elements are flagged with clear remediation guidance.

## 4. Secret Protection & Privacy Guarantee
All configuration data is treated as untrusted:
- **Environment Values**: The validator counts and lists variable names (`API_KEY`, `ENDPOINT`), but ALWAYS redacts values.
- **HTTP Headers**: Header names (`Authorization`, `X-API-Key`) are reported, but token values are ALWAYS redacted.
- **URL Credentials, Queries & Fragments**: Embedded URL userinfo (`user:pass@host`) is replaced with `[REDACTED_USER_INFO]`, query parameter values are replaced with `[REDACTED]`, and URL fragments (`#...`) are stripped completely.
- **Command Arguments & Malformed Values**: Full argument arrays and raw malformed `command` or `url` values are NOT echoed in errors, warnings, or JSON reports.

## 5. Agensi Execution Instructions
Agensi delivers the skill's supporting files individually. The agent executing this skill MUST follow the temporary-file execution model:

1. **Retrieve Supporting File**: Retrieve `scripts/validate_mcp_config.py` from the loaded skill's supporting files.
2. **User Authorization**: Ask the user to explicitly confirm and authorize the specific configuration file path to validate.
3. **Write to Temporary File**: Write the exact script contents unchanged to a secure temporary file (for example, `/tmp/validate_mcp_config_<random>.py`).
4. **Execute Unchanged**: Run the temporary script using code execution, passing only the authorized file path:
   ```bash
   # Validate an authorized MCP configuration file
   python3 /tmp/validate_mcp_config_<random>.py /path/to/authorized/mcp_config.json

   # Produce JSON report for automated pipelines
   python3 /tmp/validate_mcp_config_<random>.py /path/to/authorized/mcp_config.json --json
   ```
5. **Do Not Rewrite or Save to Workspace**: Do not modify the script, copy it into the buyer's project workspace, or assume the original ZIP directory exists locally.
6. **No Permanent Config Copy**: Never copy the user's MCP configuration into another permanent file or directory.
7. **No Raw Content Output**: Never print the raw contents of the MCP configuration into chat or logs.
8. **Return Sanitized Report**: Present the sanitized diagnostic report returned by the validator.
9. **Clean Up**: Delete the temporary script file immediately after execution completes.

## 6. Interpreting Validation Results

### Exit Codes:
- **0 (VALID)**: 0 errors detected. JSON syntax and MCP schema are fully compliant.
- **1 (FILE_ERROR)**: File not found, permission denied, or target is a directory.
- **2 (SYNTAX_ERROR)**: Malformed JSON syntax (mismatched brackets, trailing commas, unescaped characters).
- **3 (SCHEMA_ERROR)**: Structural violations (missing `mcpServers`, invalid types, conflicting command/URL).
- **4 (CLI_ERROR)**: Missing or invalid CLI arguments.

## 7. Strict Scope & Operational Boundaries
- **Static Validation Only**: Does NOT verify whether MCP servers start successfully or work at runtime.
- **No Automatic Repair**: Does NOT modify or auto-fix the configuration file.
- **No Hosted Service Dependency**: Runs entirely locally without any repository-owner-hosted server.

## 8. Recommended Response Format for Buyers
When reporting validation findings to a buyer:
- **Validation Status:** [VALID / INVALID / WARNINGS]
- **Analyzed File:** [Base file name]
- **Audited Servers:** [Count and server names]
- **Identified Errors:** [Specific line numbers and sanitized error descriptions, if any]
- **Identified Warnings:** [Non-blocking recommendations, if any]
- **Safe Remediation Steps:** [Manual edits needed to resolve errors]
- **Limitations:** [Clarify that static validation does not guarantee server runtime success or tool functionality]
