# Agensi Marketplace Listing: Ollama Local Readiness Checker

## Product Name
**Ollama Local Readiness Checker**

## Summary (Max 300 Characters)
Instant diagnostics for locally running Ollama services. Safely inspects local loopback connectivity, daemon version, and installed model inventory without file reads, configuration edits, or external network requests.

*(Character count: 247 characters)*

---

## Full Description

The **Ollama Local Readiness Checker** is a lightweight, non-intrusive diagnostic skill designed for developers, autonomous coding agents, and local AI workflows. Before initiating LLM inference or agent tasks, this skill verifies that your local Ollama daemon is active, responding properly on local loopback, and equipped with the models your workflow expects.

By conducting automated read-only health checks directly over local loopback (`http://127.0.0.1:11434`), this skill provides immediate visibility into local LLM readiness while strictly respecting privacy and system isolation boundaries.

---

## What It Does
- **Loopback Reachability Check**: Confirms the local Ollama HTTP service is listening and responding.
- **Version Discovery**: Retrieves and reports the exact installed Ollama daemon version via `/api/version`.
- **Model Inventory Inspection**: Inspects `/api/tags` to list all installed model tags and parameter sizes.
- **Specific Model Verification**: Checks whether a specific target model (e.g. `qwen2.5-coder:7b`) is present.
- **Actionable Failure Diagnostics**: Provides specific, safe remediation commands when the daemon is offline, timed out, or missing models.

## How It Works
1. When invoked, the agent runs the bundled standalone Python diagnostic script `check_ollama.py`.
2. The script validates that the target endpoint is strictly a local loopback address (`127.0.0.1`, `::1`, or `localhost`).
3. It performs two lightweight HTTP GET requests to `/api/version` and `/api/tags` with a short 4-second timeout.
4. It parses the JSON response, evaluates model readiness, and formats an informative terminal or JSON report.

## What It Does NOT Do
- **No Software Installation**: Does not install Ollama, create background services, or modify system settings.
- **No Model Pulling or Execution**: Never initiates gigabyte model downloads (`ollama pull`) or executes prompts.
- **No File Access**: Does not open, read, or write any files on your machine.
- **No Environment Harvesting**: Does not read environment variables, API tokens, or user credentials.
- **No External Network Calls**: Never contacts the public internet or transmits telemetry.
- **No GPU Benchmarking**: Does not measure VRAM, GPU acceleration, or inference throughput.

---

## Compatibility Requirements
- **Python**: Python 3.8 or later (Standard library only; zero pip dependencies).
- **Operating Systems**: Linux, macOS, Windows (any platform capable of running Python 3).
- **Service Dependency**: An Ollama instance installed and running locally on the target machine.

---

## Permissions & Safety Disclosure
- **Local Loopback Network Access**: Required exclusively to contact `127.0.0.1` or `::1` port `11434`. Non-loopback destinations are rejected by code design.
- **Local Filesystem Access**: **NONE**. The script reads zero files.
- **Shell Execution**: **NONE**. The script does not launch child processes.

---

## Categories & Tags
- **Categories**:
  1. Developer Tools
  2. AI Diagnostics
  3. Local LLM & Infrastructure
- **Tags**: `ollama`, `local-llm`, `readiness-check`, `deepseek`, `diagnostics`, `agent-tools`

---

## Limitations & FAQ

**Q: Can this skill tell if my GPU is being used?**
A: No. This diagnostic inspects HTTP daemon availability and installed models. It does not measure GPU utilization, CUDA drivers, or VRAM overhead.

**Q: Will it start Ollama if it is stopped?**
A: No. The skill will report `UNREACHABLE` and provide the exact command to start it yourself (e.g. `ollama serve`).

**Q: Does it send my prompts or data to Agensi?**
A: No. Zero external network calls are made. All communication is strictly local loopback.

---

## Realistic Sample Request & Response

### User Request:
> "Hey agent, can you check if my local Ollama setup is ready? I need to use the `qwen2.5-coder:7b` model for coding."

### Diagnostic Result (> 700 Characters):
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
  - Ollama service is reachable with 3 model(s) installed.
  - Requested model 'qwen2.5-coder:7b' is installed and available.
------------------------------------------------------------
Recommended Next Safe Actions:
  > Ollama is ready. You can configure your client to use 'qwen2.5-coder:7b'.
  > If starting a coding agent, set model to 'qwen2.5-coder:7b'.
------------------------------------------------------------
Explicit Diagnostic Limitations:
  * This diagnostic checks local HTTP connectivity, version endpoint, and installed model metadata only.
  * It does not evaluate GPU acceleration, VRAM allocation, context limits, inference latency, or model accuracy.
  * No models are executed, downloaded, or modified.
============================================================
```

---

## Pricing
`PRICE DECISION REQUIRED`
*(Agensi minimum one-time price: $1.00; minimum subscription price: $5.00/month. Final pricing and payout configuration subject to repository owner decision.)*
