# Agensi Marketplace Listing: Ollama Local Readiness Checker

## 1. Product Name
Ollama Local Readiness Checker

## 2. Summary (Max 300 Characters)
Instant diagnostics for locally running Ollama services. Safely inspects literal loopback IP connectivity, daemon version, and installed model inventory without DNS lookups, file reads, configuration edits, or external network requests.

## 3. Full Markdown Description
The **Ollama Local Readiness Checker** is a lightweight, non-intrusive diagnostic skill designed for developers, autonomous coding agents, and local AI workflows. Before initiating LLM inference or agent tasks, this skill verifies that your local Ollama daemon is active, responding properly on a literal loopback IP address, and equipped with the models your workflow expects.

By conducting automated read-only health checks over local loopback (`http://127.0.0.1:11434` or `[::1]`), this skill provides immediate visibility into local LLM readiness while strictly enforcing network, proxy, redirect, and filesystem isolation boundaries.

## 4. What It Does
- **Literal Loopback Reachability Check**: Confirms the local Ollama HTTP service is listening and responding on `127.0.0.0/8` or `::1`.
- **Version Discovery**: Retrieves and reports the exact installed Ollama daemon version via `/api/version`.
- **Model Inventory Inspection**: Inspects `/api/tags` to list all installed model tags.
- **Specific Model Verification**: Checks whether a specific target model (e.g. `qwen2.5-coder:7b`) is installed.
- **Actionable Failure Diagnostics**: Provides specific, safe manual remediation steps when the daemon is offline, timed out, returning invalid JSON, or missing models.

## 5. How It Works
1. When invoked, the agent retrieves the bundled standalone script `scripts/check_ollama.py` and writes it to a temporary file.
2. The script validates that the target host is strictly a literal loopback IP address (`127.0.0.0/8` or `::1`) without performing DNS resolution.
3. It disables environment proxy discovery and HTTP redirects, then sends lightweight read-only HTTP GET requests to `/api/version` and `/api/tags` with a short timeout.
4. It parses the JSON responses without leaking untrusted error bodies and formats a terminal or JSON readiness report.
5. The temporary script is deleted immediately after execution completes.

## 6. What It Does NOT Do
- **No Software Installation**: Does not install Ollama, create background services, or modify system settings.
- **No Model Pulling or Execution**: Never initiates model downloads (`ollama pull`) or executes inference prompts.
- **No DNS Lookups, Proxies, or Redirects**: Rejects hostnames without DNS resolution, ignores proxy environment variables, and blocks HTTP redirects.
- **No File Access**: Does not open, read, or write any files on your machine.
- **No Environment Harvesting**: Does not read environment variables, API tokens, or user credentials.
- **No GPU Benchmarking**: Does not measure VRAM, GPU acceleration, token throughput, or model quality.

## 7. Compatibility Requirements
- **Python**: Python 3.8 or later (Python standard library only; zero external dependencies).
- **Operating Systems**: Tested on Linux; compatible with Python 3.8+ environments running Ollama locally.
- **Service Dependency**: Ollama must already be installed and running locally on a loopback IP (`127.0.0.1` or `::1`).

## 8. Permissions & Safety Disclosures
- **Local Loopback Network Access**: Connects exclusively to literal loopback IP addresses (`127.0.0.0/8`, `::1`, default port `11434`). External IPs, hostnames, proxy lookups, and HTTP redirects are blocked by code design.
- **Local Filesystem Access**: **NONE**. Reads zero files.
- **Shell Execution**: **NONE**. Launches zero child processes.

## 9. Use Cases
- Pre-flight diagnostic check before launching local coding assistants or local AI IDEs.
- Verifying whether a required model tag is downloaded before starting an automated task.
- Safe troubleshooting when local LLM HTTP endpoints fail to respond.

## 10. Categories (Max 3)
1. Developer Tools
2. AI Diagnostics
3. Local Infrastructure

## 11. Search Tags & Keywords
- **Tags**: `ollama`, `local-llm`, `readiness-check`, `diagnostics`, `loopback`, `agent-tools`
- **Keywords**: `ollama health`, `local ai`, `model tags`, `loopback check`, `llm diagnostics`

## 12. Limitations
- Does not evaluate GPU availability, CUDA/ROCm drivers, VRAM allocation, context window limits, inference speed, or model output quality.
- Requires literal loopback IP addresses (`127.0.0.1` or `::1`); hostnames (including `localhost`) are rejected to prevent DNS lookups.
- Does not automatically install, start, or pull models into Ollama.

## 13. Frequently Asked Questions (FAQ)

**Q: Can this skill tell if my GPU is being used or how fast inference will run?**
A: No. This diagnostic checks HTTP daemon reachability, Ollama version, and installed model metadata only. It does not run inference or inspect GPU/VRAM hardware.

**Q: Will it start Ollama or download missing models automatically?**
A: No. It reports the exact issue (`UNREACHABLE`, `WARNING_NO_MODELS`, or `WARNING_MODEL_NOT_FOUND`) and provides the safe manual command (such as `ollama serve` or `ollama pull <model>`) for you to run yourself.

**Q: Why does it reject hostnames?**
A: Rejecting all hostnames eliminates DNS lookups completely, ensuring zero external network traffic can occur during validation.

**Q: Does it read my configuration files or send data anywhere?**
A: No. It reads zero local files, reads zero environment variables, disables proxy discovery, blocks redirects, and makes zero external network calls.

## 14. Demonstration Request & Output
*(Output captured from an actual local run of `check_ollama.py --model qwen2.5-coder:7b` against a local Ollama 0.15.4 instance.)*

### Demonstration Request:
> "Check whether my local Ollama service is reachable and verify if the `qwen2.5-coder:7b` model is installed."

### Demonstration Output:
```text
============================================================
        OLLAMA LOCAL READINESS DIAGNOSTIC REPORT
============================================================
Target Service : http://127.0.0.1:11434/
Reachable      : YES
Ollama Version : 0.15.4
Overall Status : READY
------------------------------------------------------------
Installed Models (3):
  • qwen2.5-coder:7b
  • mxbai-embed-large:latest
  • llama3.2:1b
------------------------------------------------------------
Requested Model : qwen2.5-coder:7b [FOUND]
------------------------------------------------------------
Diagnostic Findings:
  - Requested model 'qwen2.5-coder:7b' is installed and available.
------------------------------------------------------------
Recommended Next Safe Actions:
  > Ollama is ready. You can configure your client to use 'qwen2.5-coder:7b'.
------------------------------------------------------------
Explicit Diagnostic Limitations:
  * This diagnostic checks local loopback HTTP connectivity, version endpoint, and installed model metadata only.
  * It does not evaluate GPU acceleration, VRAM allocation, context limits, inference latency, or model accuracy.
  * No models are executed, downloaded, or modified.
============================================================
```
