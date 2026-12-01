# Agensi Marketplace Listing: MCP Config Static Validator

## 1. Product Name
MCP Config Static Validator

## 2. Summary (Max 300 Characters)
Validates the JSON syntax and structural schema of a single user-authorized Model Context Protocol (MCP) configuration file. Catches missing fields, type errors, and conflicting entries with automatic secret redaction and zero command execution.

## 3. Full Markdown Description
The **MCP Config Static Validator** is a dedicated static analysis skill for developers and AI agents configuring Model Context Protocol (MCP) integrations. Manual edits to JSON MCP configs often fail due to subtle syntax errors, missing required keys, invalid URLs, conflicting server definitions, or malformed environment maps.

This skill performs a non-destructive, read-only audit of **one single configuration file** explicitly authorized by you. It identifies syntax and schema issues while strictly redacting environment variable values, HTTP header tokens, URL credentials, query tokens, URL fragments, and command arguments so sensitive values are never exposed in reports.

## 4. What It Does
- **Strict JSON Syntax Check**: Reports exact line and column numbers for syntax errors such as trailing commas or unclosed brackets.
- **Root Schema Validation**: Verifies the standard `mcpServers` object structure and identifies unsupported vendor-specific root keys.
- **Server Entry Audit**: Validates both command-based (stdio) and URL-based (HTTP/HTTPS remote) server definitions.
- **Type & Conflict Detection**: Catches non-string commands, non-array or non-string `args`, non-string `env` or `headers` values, invalid URLs, and entries defining both `command` and `url`.
- **Automatic Secret Redaction**: Redacts sensitive values across `env`, `headers`, URL userinfo, query parameters, URL fragments, CLI arguments, and malformed fields.

## 5. How It Works
1. You explicitly authorize one specific MCP JSON configuration file path to audit.
2. The agent retrieves the bundled standalone script `scripts/validate_mcp_config.py` and writes it to a temporary file.
3. The script opens only that authorized file in read-only mode, parses JSON strictly, and validates the `mcpServers` structure.
4. It sanitizes all sensitive values and outputs a structured text or JSON audit report with documented exit codes.
5. The temporary script is deleted immediately after execution completes.

## 6. What It Does NOT Do
- **Zero Command Execution**: Never executes commands (`npx`, `python`, `docker`, etc.) listed inside the configuration.
- **Zero Network Transmission**: Never pings remote URLs, connects to MCP servers, or sends configuration data externally.
- **No Directory Scanning**: Never scans folders, searches your home directory, or inspects other files.
- **No Automatic File Modification**: Opens the authorized file read-only; never edits, auto-repairs, or deletes files.
- **No Environment Harvesting**: Does not read host environment variables.
- **No Runtime Server Verification**: Does not guarantee that a server binary is installed or will start successfully at runtime.

## 7. Compatibility Requirements
- **Python**: Python 3.8 or later (Python standard library only; zero external dependencies).
- **Operating Systems**: Tested on Linux; compatible with Python 3.8+ environments.
- **Target Format**: UTF-8 encoded JSON files using the standard `mcpServers` configuration structure.

## 8. Permissions & Safety Disclosures
- **Local File Read Access**: Reads strictly the **one single file** explicitly authorized by the buyer, opened in read-only mode.
- **Network Access**: **NONE**. Zero HTTP or socket libraries are imported.
- **Command Execution**: **NONE**. Configured server commands are treated strictly as untrusted text data.

## 9. Use Cases
- Pre-flight validation of an MCP configuration JSON file before loading it into an AI IDE or client.
- Pinpointing exact line/column JSON syntax mistakes and schema type mismatches.
- Generating sanitized validation summaries without leaking API keys, tokens, or credentials.

## 10. Categories (Max 3)
1. Developer Tools
2. Code Quality & Linters
3. Security & Auditing

## 11. Search Tags & Keywords
- **Tags**: `mcp`, `model-context-protocol`, `validator`, `linter`, `static-analysis`, `secret-redaction`
- **Keywords**: `mcp config`, `mcpServers`, `json schema`, `static validator`, `stdio`, `sse`

## 12. Limitations
- Validates static JSON syntax and documented `mcpServers` schema rules only.
- Does not verify whether configured binaries exist on disk, whether remote endpoints are online, or whether MCP tools are safe at runtime.
- Alternative vendor-specific root keys (such as `servers` or `contextServers`) are reported as unsupported rather than guessed.

## 13. Frequently Asked Questions (FAQ)

**Q: Does this validator test whether my MCP server actually starts and works?**
A: No. It performs static JSON and schema validation only. It never launches commands or opens network connections to servers.

**Q: Are my API tokens, passwords, and environment values protected?**
A: Yes. Environment variable values, header values, URL userinfo/queries, URL fragments, command argument arrays, and malformed field values are redacted from both human-readable and JSON reports.

**Q: Will this skill modify or automatically fix my configuration file?**
A: No. It opens only your authorized file in read-only mode and reports the manual changes needed.

## 14. Demonstration Request & Output
*(Output generated directly by running `validate_mcp_config.py` against a synthetic multi-server MCP configuration fixture containing embedded test tokens.)*

### Demonstration Request:
> "Please validate my MCP configuration file at `/home/developer/project/mcp_config.json` before I load it into my IDE."

### Demonstration Output (Fixture-Generated):
```text
=================================================================
        MCP CONFIG STATIC VALIDATOR — AUDIT REPORT
=================================================================
Configuration File : /home/developer/project/mcp_config.json
JSON Syntax Valid  : YES
Overall Valid      : YES
Configured Servers : 3
Entry Types        : 2 Command-based, 1 URL-based
-----------------------------------------------------------------
  • [VALID] filesystem (Type: COMMAND_STDIO)
      - Command configured: 'npx'
      - Arguments: 3 configured (values redacted for safety)
      - Environment variables: empty object defined
  • [VALID] git (Type: COMMAND_STDIO)
      - Command configured: 'npx'
      - Arguments: 2 configured (values redacted for safety)
      - Environment variables: 1 key(s): ['GIT_CONFIG'] (values redacted)
  • [VALID] remote_docs (Type: URL_REMOTE)
      - Target URL: https://docs.example.com/sse?token=[REDACTED]
      - HTTP headers: 1 declared: ['Authorization'] (values redacted)
      - Remote transport type: 'sse'
-----------------------------------------------------------------
  > Configuration is statically valid. Safe to use with MCP-compatible clients.
-----------------------------------------------------------------
Static Analysis Limitations:
  * Static analysis validates JSON syntax and schema compliance only.
  * It does NOT execute configured commands, launch binaries, or verify server availability.
  * It does NOT test remote network connectivity or audit tool security implementations.
=================================================================
```
