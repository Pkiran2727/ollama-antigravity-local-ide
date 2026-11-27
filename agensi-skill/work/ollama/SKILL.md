---
name: Ollama Local Readiness Checker
description: Diagnostics for locally running Ollama service. Verifies loopback connectivity, version endpoint, and installed models safely without configuration changes or external network calls.
---

# Ollama Local Readiness Checker

## 1. Overview & When to Use
Use this skill when a user or developer wants to verify whether their local Ollama instance is active and ready for local LLM workflows (such as local AI IDEs, coding assistants, or local agent execution).

This skill performs a fast, non-intrusive diagnostic by executing the standalone script `scripts/check_ollama.py`. It inspects local HTTP endpoints, verifies installed models, and provides clear, actionable manual instructions if the service is unreachable or unconfigured.

## 2. Information Collected
This diagnostic collects only minimal local runtime metadata via standard HTTP GET calls to local loopback:
- Service reachability on local loopback (`http://127.0.0.1:11434` or user-specified loopback port).
- Ollama software version (`GET /api/version`).
- List of installed model tags and parameter sizes (`GET /api/tags`).
- Match status for a requested model (if specified).

**Zero Sensitive Data Collected:**
- No prompts, completions, or conversation history are sent or retrieved.
- No files, folders, or local disk contents are read.
- No environment variables or user credentials are accessed.
- No external internet requests are made.

## 3. How to Run the Script
The agent MUST run the shipped script unchanged from its package directory:

```bash
# Basic readiness check against default loopback (127.0.0.1:11434)
python3 scripts/check_ollama.py

# Check a specific port
python3 scripts/check_ollama.py --port 11434

# Check whether a specific model is installed
python3 scripts/check_ollama.py --model qwen2.5-coder:7b

# Output structured JSON for automated pipelines
python3 scripts/check_ollama.py --json
```

Do not rewrite, recreate, or copy the script into the user's workspace. Execute the shipped script directly.

## 4. How to Interpret Results

### Exit Codes:
- **0 (SUCCESS / READY)**: Ollama service is running, responsive, and contains installed models (or the requested model was confirmed present).
- **1 (UNREACHABLE)**: Connection refused or timed out. Ollama daemon is not running or listening on the target port.
- **2 (RESPONSE_ERROR)**: Service responded with an unexpected HTTP status code or malformed/non-JSON data.
- **3 (WARNING / MISSING MODEL)**: Ollama service is healthy and online, but zero models are installed or the requested model is missing.
- **4 (CONFIG / SECURITY ERROR)**: Invalid CLI arguments, such as an invalid port number or an attempt to query an external/non-loopback host.

### Status Values:
- `READY`: Local service is online and ready for model inference requests.
- `UNREACHABLE`: The daemon is stopped or listening on another interface/port.
- `WARNING_NO_MODELS`: Daemon is running, but no models have been pulled.
- `WARNING_MODEL_NOT_FOUND`: Daemon is running, but the specified model is not downloaded.
- `RESPONSE_ERROR`: Unexpected response received from the port.
- `SECURITY_ERROR`: Target host was rejected because it is not a loopback address.

## 5. Safe Manual Troubleshooting Guidance
If issues are encountered, advise the user to perform the corresponding safe manual step:
- **If Connection Refused / Unreachable:**
  - Linux / macOS: Run `ollama serve` in a terminal or check `systemctl status ollama`.
  - Windows: Launch the Ollama tray application from the Start Menu.
  - Verify port: If Ollama runs on a non-default port, pass `--port <PORT>`.
- **If No Models Installed:**
  - Suggest pulling a recommended model manually: `ollama pull llama3.2:1b` or `ollama pull qwen2.5-coder:7b`.
- **If Requested Model Not Found:**
  - Provide the exact pull command: `ollama pull <model-name>`.

## 6. Strict Scope & Operational Boundaries
- **No Automatic Installation:** The skill does NOT install Ollama, create systemd services, or install package dependencies.
- **No Automatic Downloads:** The skill NEVER executes `ollama pull` or downloads gigabytes of model weights automatically.
- **No Model Inference / GPU Benchmarks:** The skill does NOT run prompts, evaluate GPU/VRAM suitability, benchmark token throughput, or measure model quality.
- **Strict Network Isolation:** Only loopback addresses (`127.0.0.1`, `::1`, `localhost`) are permitted. External URLs and remote IPs are blocked by code design.

## 7. Recommended Response Format for Buyers
When presenting findings to a buyer, provide a structured readiness report:
- **Service Status:** [READY / UNREACHABLE / WARNING]
- **Target Endpoint:** [e.g. `http://127.0.0.1:11434`]
- **Ollama Version:** [e.g. `0.15.4` or `N/A`]
- **Installed Models:** [List of model tags, or `None`]
- **Requested Model Status:** [Found / Not Found / N/A]
- **Recommended Next Step:** [Safe actionable advice]
- **Explicit Limitations:** [Reminder that GPU/VRAM and inference speed are not tested]
