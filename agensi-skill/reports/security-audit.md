# Agensi Security & Permissions Audit Report

**Date of Audit:** 2026-11-26
**Target Repository:** `https://github.com/Pkiran2727/ollama-antigravity-local-ide`
**Active Branch:** `feature/agensi-local-diagnostics`
**Audited Artifacts:**
1. Product A: `agensi-skill/work/ollama/` (`SKILL.md`, `check_ollama.py`)
2. Product B: `agensi-skill/work/mcp-validator/` (`SKILL.md`, `validate_mcp_config.py`)

---

## 1. Eight-Point Agensi Scanner Security Evaluation

| # | Agensi Security Check | Product A: Ollama Checker | Product B: MCP Validator | Status |
|---|------------------------|---------------------------|--------------------------|--------|
| **1** | **File Structure & Frontmatter** | Valid YAML frontmatter (`name`, `description`), clean Markdown hierarchy, single root `SKILL.md`. | Valid YAML frontmatter (`name`, `description`), clean Markdown hierarchy, single root `SKILL.md`. | **PASS** |
| **2** | **Disallowed File Types** | No binaries, `.exe`, `.so`, `.dll`, hidden files, `.DS_Store`, or compressed archives inside source packages. | No binaries, `.exe`, `.so`, `.dll`, hidden files, `.DS_Store`, or compressed archives inside source packages. | **PASS** |
| **3** | **Dangerous Commands** | Zero `subprocess`, `os.system`, `popen`, or shell execution. Zero command execution from inputs. | Zero `subprocess`, `os.system`, `eval`, or `exec`. MCP commands are parsed as data, NEVER executed. | **PASS** |
| **4** | **Secrets & Credentials** | Zero embedded credentials, keys, or passwords. Does not query external auth services. | Strict secret redaction: env values, auth tokens, URL credentials, and argument strings are redacted (`[REDACTED]`). | **PASS** |
| **5** | **Environment Harvesting** | Zero `os.environ` or `os.getenv` calls. Zero inspection of host environment. | Zero `os.environ` or `os.getenv` calls. Evaluates only the JSON file content supplied by the user. | **PASS** |
| **6** | **Network Access** | **Restricted Local Loopback Only** (`127.0.0.1`, `::1`, `localhost`). Non-loopback IPs and domains strictly rejected. Zero external internet calls. | **Zero Network Access**. No HTTP libraries, no socket connections, no remote network pings. | **PASS** |
| **7** | **Obfuscation** | Plaintext, readable Python standard library code. No `base64`, `zlib`, bytecode, or hex-encoded strings. | Plaintext, readable Python standard library code. No `base64`, `zlib`, bytecode, or hex-encoded strings. | **PASS** |
| **8** | **Prompt Injection & Overrides** | Safe agent instructions. No instructions attempting to alter agent persona, bypass system boundaries, or conceal actions. | Safe agent instructions. Explicitly instructs agent to obtain user authorization before reading files. | **PASS** |

---

## 2. Deep Component Boundary & Isolation Analysis

### Network Isolation (Product A: Ollama Checker)
- **Design:** `is_loopback_host(host)` inspects host strings and resolves DNS names to verify that every resolved IP belongs to `ip.is_loopback` (`127.0.0.0/8` or `::1`).
- **External Blocking:** Any external domain (e.g. `example.com`, `8.8.8.8`, `192.168.1.1`) causes an immediate exit with code `4` (`SECURITY_ERROR`) before socket creation.
- **Filesystem Isolation:** `check_ollama.py` has zero `open()` calls, zero filesystem reads, and zero configuration writes.

### File-Reading Isolation (Product B: MCP Validator)
- **Design:** Accepts exactly one file path via CLI argument.
- **Scope Restriction:** Opens only that specific file in read-only (`r`) UTF-8 mode.
- **No Directory Traversal:** Rejects directories with `IS_DIRECTORY` error. Does not recurse or search adjacent paths.
- **Network Isolation:** No network imports (`urllib.request`, `socket`, `http.client` are omitted). No connection is attempted to configured MCP URLs.
- **Command Isolation:** Commands inside `mcpServers` (e.g. `npx`, `python`) are validated as strings and never executed.

---

## 3. Disclosed Permissions Matrix

| Skill Package | Local Loopback Network | External Internet | Read Local Files | Write Local Files | Execute Shell Commands |
|---------------|------------------------|-------------------|------------------|-------------------|------------------------|
| **Ollama Local Readiness Checker** | **YES** (127.0.0.1 / ::1 only) | **NO** | **NO** | **NO** | **NO** |
| **MCP Config Static Validator** | **NO** | **NO** | **YES** (1 explicit file only) | **NO** | **NO** |

---

## 4. Expected Scanner Disclosures & Justifications
- **Ollama Checker Network Disclosure:** The Agensi scanner will detect `urllib.request.urlopen` in `check_ollama.py`.
  - *Justification:* Local loopback diagnostic required to verify local Ollama HTTP API (`/api/version`, `/api/tags`).
  - *Mitigation:* Loopback validation gate (`is_loopback_host`) explicitly blocks non-loopback destinations.
- **MCP Validator File Read Disclosure:** The Agensi scanner will detect `open(..., 'r')` in `validate_mcp_config.py`.
  - *Justification:* Single-file static JSON schema validation explicitly requested by buyer.
  - *Mitigation:* Opens exactly one user-provided path in read-only mode; does not scan folders or modify files.
