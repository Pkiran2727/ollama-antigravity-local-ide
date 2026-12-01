# Agensi Security & Permissions Audit Report

**Date of Audit:** 2026-12-01
**Target Repository:** `https://github.com/Pkiran2727/ollama-antigravity-local-ide`
**Active Branch:** `feature/agensi-local-diagnostics`
**Audited Artifacts:**
1. Product A: `agensi-skill/work/ollama/` (`SKILL.md`, `README.md`, `scripts/check_ollama.py`)
2. Product B: `agensi-skill/work/mcp-validator/` (`SKILL.md`, `README.md`, `scripts/validate_mcp_config.py`)

*(Note: This is an internal source and runtime-isolation audit. No external Agensi marketplace scanner or M8VEN certification has been executed or claimed as passed.)*

---

## 1. Eight-Point Internal Security Review

| # | Security Review Area | Product A: Ollama Checker | Product B: MCP Validator | Status |
|---|---|---|---|---|
| **1** | **File Structure & Frontmatter** | Valid YAML frontmatter (`name`, `description`, `summary`, `version`, `tags`, `keywords`, `use_cases`), single root `SKILL.md`. | Valid YAML frontmatter (`name`, `description`, `summary`, `version`, `tags`, `keywords`, `use_cases`), single root `SKILL.md`. | **PASS** |
| **2** | **Disallowed File Types** | Only `.md` and `.py` files in package; zero binaries, hidden files, or `__pycache__`. | Only `.md` and `.py` files in package; zero binaries, hidden files, or `__pycache__`. | **PASS** |
| **3** | **Dangerous Commands** | Zero `subprocess`, `os.system`, `popen`, `eval`, or `exec`. | Zero `subprocess`, `os.system`, `eval`, or `exec`. Configured commands are never executed. | **PASS** |
| **4** | **Secrets & Credentials** | Zero embedded credentials; untrusted HTTP response bodies are never echoed in errors or reports. | Redacts `env` values, `headers` values, URL userinfo, query values, URL fragments, `args`, and malformed `command`/`url` values in both text and JSON output. | **PASS** |
| **5** | **Environment Harvesting** | Zero `os.environ` or `os.getenv` calls; explicit `ProxyHandler({})` prevents proxy env lookup. | Zero `os.environ` or `os.getenv` calls. | **PASS** |
| **6** | **Network Access** | Literal loopback IPs only (`127.0.0.0/8`, `::1`). Zero DNS resolution (`getaddrinfo` removed), proxy discovery disabled, HTTP redirects blocked. | Zero network access; no HTTP or socket libraries imported. | **PASS** |
| **7** | **Obfuscation** | Plaintext Python standard library code only; zero encoding/obfuscation. | Plaintext Python standard library code only; zero encoding/obfuscation. | **PASS** |
| **8** | **Prompt Injection & Overrides** | Describes Agensi temporary-file execution model cleanly without prompt overrides or workspace copies. | Enforces explicit user authorization before file reads; forbids echoing raw config contents. | **PASS** |

---

## 2. Product-by-Product Audit Details

### Product A: Ollama Local Readiness Checker (`check_ollama.py`)
- **File Access**: **None**. Zero `open()` calls, zero reads, zero writes.
- **Network Access**: **Literal Loopback IPv4/IPv6 Only**. `is_loopback_host()` parses IP literals in memory via `ipaddress.ip_address()` and accepts only IPv4 `127.0.0.0/8` and IPv6 `::1`. All hostnames (including `localhost` and external domains) and all non-loopback IPs are rejected before socket creation without DNS resolution.
- **Proxy & Redirect Isolation**: `_build_isolated_opener()` uses `OpenerDirector` with `ProxyHandler({})`, `HTTPHandler`, `HTTPDefaultErrorHandler`, `HTTPErrorProcessor`, and `NoRedirectHandler` (which rejects HTTP `3xx` redirects without following them). `FileHandler` and `FTPHandler` are excluded.
- **Shell Execution**: **None**.
- **Environment Access**: **None**. Does not read `os.environ` or call `urllib.request.getproxies()`.
- **Error Handling & Body/Reason Non-Disclosure**: `INVALID_JSON`, `HTTP_ERROR`, and `REDIRECT_BLOCKED` errors omit raw HTTP response bodies, HTTP status reason phrases (`e.reason`), and `Location` headers so untrusted server strings cannot leak into text or JSON reports.
- **Input Validation**: Rejects boolean/non-integer/out-of-range ports (`1..65535`) and non-loopback targets with exit code 4.
- **Dependencies**: Python standard library only (`argparse`, `ipaddress`, `json`, `socket`, `sys`, `urllib.error`, `urllib.request`).
- **Required Permission**: Local loopback network access (`127.0.0.0/8`, `::1`).

### Product B: MCP Config Static Validator (`validate_mcp_config.py`)
- **File Access**: **Single-File Read-Only**. Accepts one path, rejects directories, opens in UTF-8 `'r'` mode, never writes or modifies files.
- **Network Access**: **None**. Only `urllib.parse` (pure string parsing) is imported; no HTTP/socket calls exist.
- **Shell Execution**: **None**.
- **Environment Access**: **None**.
- **Secret Handling**:
  - `sanitize_url()` replaces userinfo with `[REDACTED_USER_INFO]`, query parameter values with `[REDACTED]`, and removes URL fragments (`#...`) completely.
  - Malformed or non-HTTP/HTTPS `url` values and non-string/multi-token `command` values are never echoed in error messages or JSON output.
  - `env` and `headers` values are never printed (only key names and counts).
  - `args` array contents are never echoed (only argument count).
- **Input Validation**: Strict `json.loads()`, root `mcpServers` schema check, mutual exclusion of `command` and `url`, type validation for `args`, `env`, `headers`, and `type`.
- **Dependencies**: Python standard library only (`argparse`, `json`, `os`, `re`, `sys`, `urllib.parse`).
- **Required Permission**: Read-only access to one user-authorized configuration file.

---

## 3. Findings, Warnings & Recommendations

| Item | Classification | Description | Status / Mitigation |
|---|---|---|---|
| `urllib.request` in `check_ollama.py` | **Expected Permission** | Automated scanners detect HTTP client imports. | **Controlled**: Literal loopback IP allowlist, zero DNS, `ProxyHandler({})`, and `NoRedirectHandler`. |
| `open(..., 'r')` in `validate_mcp_config.py` | **Expected Permission** | Automated scanners detect file read call. | **Controlled**: Single explicit user-authorized file opened read-only. |
| External Hostname DNS Leak Risk | **Confirmed Finding (Fixed)** | Previous `socket.getaddrinfo()` fallback could trigger DNS lookups for external hostnames. | **Fixed**: Removed `getaddrinfo()` completely; only literal loopback IPs are accepted. |
| Proxy & Redirect Bypass Risk | **Confirmed Finding (Fixed)** | Default `urlopen()` reads proxy env vars and follows 3xx redirects. | **Fixed**: Replaced with isolated `OpenerDirector` (`ProxyHandler({})` + `NoRedirectHandler`). |
| Warning Formatter `NameError` | **Confirmed Finding (Fixed)** | `format_text_report()` checked `err` instead of `w` in the warning loop. | **Fixed**: Corrected to `"server" in w` and covered by 3 new regression tests. |
| URL Fragment & Malformed Field Leakage | **Confirmed Finding (Fixed)** | `sanitize_url()` preserved fragments and malformed `command`/`url` errors echoed raw values. | **Fixed**: Fragments stripped completely; malformed values redacted in text and JSON. |
| External Platform Scanner Status | **Notice / Not Run** | Agensi Marketplace upload scanner and M8VEN have not been run on this branch yet. | **Owner Action**: Review in Creator Studio upon manual submission. |

---

## 4. Disclosed Permissions Matrix

| Skill Package | Local Loopback Network | External Internet / DNS | Read Local Files | Write Local Files | Execute Shell Commands |
|---|---|---|---|---|---|
| **Ollama Local Readiness Checker** | **YES** (`127.0.0.0/8`, `::1` only) | **NO** | **NO** | **NO** | **NO** |
| **MCP Config Static Validator** | **NO** | **NO** | **YES** (1 explicit file only) | **NO** | **NO** |
