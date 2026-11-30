# Agensi Security & Permissions Audit Report

**Date of Audit:** 2026-11-30
**Target Repository:** `https://github.com/Pkiran2727/ollama-antigravity-local-ide`
**Active Branch:** `feature/agensi-local-diagnostics`
**Audited Artifacts:**
1. Product A: `agensi-skill/work/ollama/` (`SKILL.md`, `check_ollama.py`)
2. Product B: `agensi-skill/work/mcp-validator/` (`SKILL.md`, `validate_mcp_config.py`)

---

## 1. Eight-Point Agensi Scanner Security Evaluation

| # | Agensi Security Check | Product A: Ollama Checker | Product B: MCP Validator | Status |
|---|------------------------|---------------------------|--------------------------|--------|
| **1** | **File Structure & Frontmatter** | Valid YAML frontmatter (`name`, `description`, `summary`, `version`, `tags`, `keywords`, `use_cases`), clean Markdown hierarchy, single root `SKILL.md`. | Valid YAML frontmatter (`name`, `description`, `summary`, `version`, `tags`, `keywords`, `use_cases`), clean Markdown hierarchy, single root `SKILL.md`. | **PASS** |
| **2** | **Disallowed File Types** | No binaries, `.exe`, `.so`, `.dll`, hidden files, `.DS_Store`, or compiled Python bytecode inside packages. | No binaries, `.exe`, `.so`, `.dll`, hidden files, `.DS_Store`, or compiled Python bytecode inside packages. | **PASS** |
| **3** | **Dangerous Commands** | Zero `subprocess`, `os.system`, `popen`, or shell execution. Zero command execution from inputs. | Zero `subprocess`, `os.system`, `eval`, or `exec`. MCP commands are parsed as data, NEVER executed. | **PASS** |
| **4** | **Secrets & Credentials** | Zero embedded credentials, keys, or passwords. Does not query external auth services. | Strict secret redaction: env values, auth tokens, URL credentials, and argument strings are redacted (`[REDACTED]`). | **PASS** |
| **5** | **Environment Harvesting** | Zero `os.environ` or `os.getenv` calls. Zero inspection of host environment. | Zero `os.environ` or `os.getenv` calls. Evaluates only the authorized JSON file content. | **PASS** |
| **6** | **Network Access** | **Restricted Local Loopback Only** (`127.0.0.1`, `::1`, `localhost`). Non-loopback IPs and domains strictly rejected with exit code 4. Zero external internet calls. | **Zero Network Access**. No HTTP libraries, no socket connections, no remote network pings. | **PASS** |
| **7** | **Obfuscation** | Plaintext, readable Python standard library code. No `base64`, `zlib`, bytecode, or hex-encoded strings. | Plaintext, readable Python standard library code. No `base64`, `zlib`, bytecode, or hex-encoded strings. | **PASS** |
| **8** | **Prompt Injection & Overrides** | Safe agent instructions. No instructions attempting to alter agent persona, bypass system boundaries, or conceal actions. | Safe agent instructions. Explicitly instructs agent to obtain user authorization before reading files. | **PASS** |

---

## 2. Product-by-Product Detailed Audit

### Product A: Ollama Local Readiness Checker

- **File Access**: **None**. The script contains zero `open()` calls, zero filesystem reads, and zero configuration writes.
- **Network Access**: **Local Loopback Only**. Connects strictly to `http://127.0.0.1:<PORT>` or `http://[::1]:<PORT>`. `is_loopback_host(host)` resolves hostnames and verifies that all resolved IP addresses satisfy `ip.is_loopback`. Any non-loopback destination (e.g. `192.168.1.1`, `example.com`, `8.8.8.8`) is rejected with an immediate `SECURITY_ERROR` (exit code 4) prior to opening sockets.
- **Shell & Process Execution**: **None**. Subprocess modules are not imported.
- **Environment Access**: **None**. Does not read `os.environ` or call `os.getenv`.
- **Secret Handling**: Does not process or require authentication tokens.
- **Input Validation**: Validates port is an integer between 1 and 65535. Validates host strictly as loopback.
- **Prompt Injection Considerations**: Instructions describe exact script execution without overriding agent behavior or attempting to hijack conversational context.
- **Dependencies**: Python standard library only (`urllib.request`, `urllib.error`, `json`, `argparse`, `sys`, `socket`, `ipaddress`).
- **Permissions Required**: Local loopback network access (`127.0.0.1` / `::1`).

### Product B: MCP Config Static Validator

- **File Access**: **Single-File Read-Only**. Accepts exactly one file path explicitly designated by the user. Opens the file in read-only (`r`) UTF-8 mode. Rejects directories and does not traverse the filesystem.
- **Network Access**: **None**. The script imports no network libraries (`urllib.request` and `socket` are omitted). No connection is made to configured MCP server URLs.
- **Shell & Process Execution**: **None**. Validates configured commands (`command`, `args`) strictly as text data; never passes them to a shell or child process.
- **Environment Access**: **None**. Evaluates static JSON only; does not read system environment variables.
- **Secret Handling**: Strict redaction enforced:
  - Environment variable values masked with count/key list only (e.g. `1 key(s): ['API_KEY'] (values redacted)`).
  - Authorization headers masked (e.g. `1 declared: ['Authorization'] (values redacted)`).
  - Embedded URL user credentials and query string tokens sanitized (`[REDACTED_USER_INFO]`, `token=[REDACTED]`).
  - Command argument tokens redacted.
- **Input Validation**: Strict JSON decoding with line/col syntax reporting; strict type checking of all keys and values in `mcpServers`.
- **Prompt Injection Considerations**: Mandates explicit user authorization before reading any file; prohibits dumping raw config contents.
- **Dependencies**: Python standard library only (`argparse`, `json`, `os`, `re`, `sys`, `urllib.parse`).
- **Permissions Required**: Read-only access to one buyer-specified file.

---

## 3. Findings, Warnings & Recommendations

| Item | Classification | Description | Status / Remediation |
|---|---|---|---|
| `urllib.request` in `check_ollama.py` | **Expected Permission** | Automated scanners flag outbound HTTP capabilities. | **Controlled**: Hardened by `is_loopback_host()`, blocking non-loopback IPs/domains before socket creation. |
| `open(..., 'r')` in `validate_mcp_config.py` | **Expected Permission** | Automated scanners flag local file reading. | **Controlled**: Operates strictly on one user-authorized path in read-only mode with zero file mutation. |
| Potential Argument Secrets | **Confirmed Finding (Remediated)** | CLI arguments inside MCP entries could leak API tokens. | **Remediated**: `validate_mcp_config.py` redacts argument values and echoes only argument count in reports. |
| External Scanner Claim Policy | **Policy Compliance** | External commercial scanners (e.g. Agensi Marketplace Scanner) are not run locally. | **Compliant**: No unperformed scanner passes are claimed. Local standard-library audits and tests serve as evidence. |

---

## 4. Disclosed Permissions Matrix

| Skill Package | Local Loopback Network | External Internet | Read Local Files | Write Local Files | Execute Shell Commands |
|---------------|------------------------|-------------------|------------------|-------------------|------------------------|
| **Ollama Local Readiness Checker** | **YES** (127.0.0.1 / ::1 only) | **NO** | **NO** | **NO** | **NO** |
| **MCP Config Static Validator** | **NO** | **NO** | **YES** (1 explicit file only) | **NO** | **NO** |
