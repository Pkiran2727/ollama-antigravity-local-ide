# Agensi Marketplace Listing: MCP Config Static Validator

## 1. Product Name (Max 60 Characters)
`MCP Config Static Validator`
*(27 characters)*

## 2. Summary (Max 300 Characters)
Validates the syntax and structural schema of Model Context Protocol (MCP) configuration files. Catches missing fields, type errors, and format issues with automated secret redaction and zero command execution.
*(216 characters)*

---

## 3. Full Markdown Description
The **MCP Config Static Validator** is a dedicated static analysis tool for developers and autonomous agents configuring Model Context Protocol (MCP) integrations. Adding new tool servers to your IDE often involves manual JSON configuration that can fail due to subtle syntax mistakes, missing commands, invalid URLs, or improperly formatted environment variables.

This skill provides an automated, non-destructive audit of a single MCP configuration file explicitly designated by the user. It identifies schema errors, detects conflicting definitions, and validates entry structures while enforcing strict redaction so that sensitive tokens, keys, and credentials are never exposed in reports or logs.

---

## 4. What It Does
- **Strict JSON Syntax Check**: Pinpoints exact line and column numbers for syntax violations like trailing commas or unescaped characters.
- **Root Schema Validation**: Confirms the required `mcpServers` object format and detects unsupported vendor-specific roots.
- **Server Entry Audit**: Validates command-based (stdio) and URL-based (remote/SSE) server configurations.
- **Type Checking**: Flags invalid types in commands, arguments, environment variable values, and HTTP headers.
- **Conflicting Entry Detection**: Prevents ambiguous definitions containing both `command` and `url`.
- **Automatic Secret Redaction**: Obfuscates sensitive values in environment variables, headers, URLs, and CLI arguments.

---

## 5. How It Works
1. The user explicitly provides and authorizes a single configuration file path to audit.
2. The agent retrieves the bundled standalone script `scripts/validate_mcp_config.py` and writes it to a temporary file.
3. The script reads the authorized file in read-only mode, performs strict JSON parsing, and walks the `mcpServers` schema.
4. It sanitizes all embedded secrets, builds a structured audit summary, and returns actionable recommendations with standard exit codes.
5. The temporary script is deleted immediately after execution completes.

---

## 6. What It Does NOT Do
- **Zero Command Execution**: Never executes commands (e.g. `npx`, `python`, `docker`) specified in configurations.
- **Zero Network Transmission**: Never pings remote endpoints or connects to MCP servers.
- **No Directory Scanning**: Does not search your home folder or scan adjacent project files.
- **No File Modifications**: Opens files strictly in read-only mode (`r`); never alters or deletes configurations.
- **No Environment Harvesting**: Does not read system environment variables or scrape credentials.

---

## 7. Compatibility Requirements
- **Python**: Python 3.8 or later (Standard library only; zero external pip dependencies).
- **Operating Systems**: Linux, macOS, Windows (cross-platform).
- **Target Files**: Standard UTF-8 encoded JSON files containing MCP configurations.

---

## 8. Permissions & Safety Disclosures
- **Local File Read Access**: Required exclusively for the **single file** explicitly authorized by the buyer.
- **Network Access**: **NONE**. The script has zero network capabilities.
- **Command Execution**: **NONE**. Configured commands are never executed.

---

## 9. Use Cases
- Pre-flight auditing of MCP configuration files before launching AI IDEs or clients.
- Detecting JSON syntax errors and malformed server definitions safely.
- Sanitizing configuration reports for CI/CD or logging without exposing secrets.

---

## 10. Categories (Max 3)
1. Developer Tools
2. Code Quality & Linters
3. Agent Operations & MCP

---

## 11. Search Tags & Keywords
- **Tags**: `mcp`, `model-context-protocol`, `linter`, `validator`, `static-analysis`, `security`, `config-audit`
- **Keywords**: `mcp config`, `mcpServers`, `schema validation`, `secret redaction`, `stdio mcp`, `sse mcp`

---

## 12. Limitations
- Static analysis validates JSON syntax and schema compliance only.
- Does not test runtime server startup, binary installation status, or tool functionality.
- Does not test network reachability of remote MCP endpoints.

---

## 13. Frequently Asked Questions (FAQ)

**Q: Does this validator verify that the MCP server will start successfully?**
A: No. This is a static schema analyzer. It confirms the configuration structure is correct, but does not launch background processes or check if binaries are installed on your machine.

**Q: Are my API tokens or passwords safe?**
A: Yes. All environment variable values, header tokens, URL passwords, and command flags are automatically masked with `[REDACTED]`.

**Q: Can this tool fix my configuration file automatically?**
A: No. To protect your files from unintended corruption, this tool never writes to your disk. It provides clear, safe remediation steps for you or your agent to review.

---

## 14. Demonstration Request & Output
*(Data source: Synthetic multi-server MCP configuration fixture, 1,320 characters)*

### User Request:
> "Can you validate my new MCP config file at `/home/user/project/mcp_config.json` before I launch my IDE?"

### Sanitized Diagnostic Result:
```text
=================================================================
        MCP CONFIG STATIC VALIDATOR — AUDIT REPORT
=================================================================
Configuration File : /home/user/project/mcp_config.json
JSON Syntax Valid  : YES
Overall Valid      : YES
Configured Servers : 3
Entry Types        : 2 Command-based, 1 URL-based
-----------------------------------------------------------------
Server Entries Audited:
  • [VALID] filesystem (Type: COMMAND_STDIO)
      - Command configured: 'npx'
      - Arguments: 3 configured (values redacted for safety)
      - Environment variables: empty object defined
  • [VALID] git (Type: COMMAND_STDIO)
      - Command configured: 'npx'
      - Arguments: 2 configured (values redacted for safety)
      - Environment variables: 1 key(s): ['GIT_CONFIG'] (values redacted)
  • [VALID] remote_docs (Type: URL_REMOTE)
      - Target URL: https://docs.internal.company.com/sse
      - HTTP headers: 1 declared: ['Authorization'] (values redacted)
      - Remote transport type: 'sse'
-----------------------------------------------------------------
Safe Recommendations:
  > Configuration is statically valid. Safe to use with MCP-compatible clients.
-----------------------------------------------------------------
Static Analysis Limitations:
  * Static analysis validates JSON syntax and schema compliance only.
  * It does NOT execute configured commands, launch binaries, or verify server availability.
  * It does NOT test remote network connectivity or audit tool security implementations.
=================================================================
```

---

## Internal Creator Notes (Not for Marketplace Description)
- **Recommended Listing Price**: **$5.00 (One-time payment)**. No recurring subscription.
- **Packaging**: Single ZIP package `mcp-config-static-validator.zip` containing `SKILL.md`, `README.md`, and `scripts/validate_mcp_config.py`.
- **Payment Method Requirement**: $5.00 qualifies for buyer card or account balance payment. Net payout is 70% ($3.50 net before VAT/processing).
