# Agensi Marketplace Listing: Ollama Local Readiness Checker

## 1. Product Name (Max 60 Characters)
`Ollama Local Readiness Checker`
*(30 characters)*

## 2. Summary (Max 300 Characters)
Instant diagnostics for locally running Ollama services. Safely inspects local loopback connectivity, daemon version, and installed model inventory without file reads, configuration edits, or external network requests.
*(247 characters)*

---

## 3. Full Markdown Description
The **Ollama Local Readiness Checker** is a lightweight, non-intrusive diagnostic skill designed for developers, autonomous coding agents, and local AI workflows. Before initiating LLM inference or agent tasks, this skill verifies that your local Ollama daemon is active, responding properly on local loopback, and equipped with the models your workflow expects.

By conducting automated read-only health checks directly over local loopback (`http://127.0.0.1:11434`), this skill provides immediate visibility into local LLM readiness while strictly respecting privacy and system isolation boundaries.

---

## 4. What It Does
- **Loopback Reachability Check**: Confirms the local Ollama HTTP service is listening and responsive.
- **Version Discovery**: Retrieves and reports the exact installed Ollama daemon version via `/api/version`.
- **Model Inventory Inspection**: Inspects `/api/tags` to list all installed model tags and parameter sizes.
- **Specific Model Verification**: Checks whether a specific target model (e.g. `qwen2.5-coder:7b`) is present.
- **Actionable Failure Diagnostics**: Provides specific, safe remediation commands when the daemon is offline, timed out, or missing models.

---

## 5. How It Works
1. When invoked, the agent retrieves the bundled standalone script `scripts/check_ollama.py` and writes it to a temporary file.
2. The script validates that the target host strictly resolves to a local loopback address (`127.0.0.1`, `::1`, or `localhost`).
3. It performs lightweight HTTP GET requests to `/api/version` and `/api/tags` with a short 4-second timeout.
4. It parses the JSON response, evaluates model readiness, and formats an informative terminal or JSON report.
5. The temporary script is deleted immediately after execution completes.

---

## 6. What It Does NOT Do
- **No Software Installation**: Does not install Ollama, create background services, or modify system settings.
- **No Model Pulling or Execution**: Never initiates gigabyte model downloads (`ollama pull`) or executes prompts.
- **No File Access**: Does not open, read, or write any files on your machine.
- **No Environment Harvesting**: Does not read environment variables, API tokens, or user credentials.
- **No External Network Calls**: Never contacts the public internet or transmits telemetry.
- **No GPU Benchmarking**: Does not measure VRAM, GPU acceleration, or inference throughput.

---

## 7. Compatibility Requirements
- **Python**: Python 3.8 or later (Standard library only; zero pip dependencies).
- **Operating Systems**: Linux, macOS, Windows (cross-platform).
- **Service Dependency**: An Ollama instance installed and running locally on the target machine.

---

## 8. Permissions & Safety Disclosures
- **Local Loopback Network Access**: Required exclusively to contact `127.0.0.1` or `::1` port `11434`. Non-loopback destinations are rejected by code design.
- **Local Filesystem Access**: **NONE**. The script reads zero files.
- **Shell Execution**: **NONE**. The script does not launch child processes.

---

## 9. Use Cases
- Pre-flight diagnostic check before launching local coding assistants or AI IDEs.
- Verifying if a required local model is downloaded and accessible.
- Safe troubleshooting when local LLM endpoints are unresponsive.

---

## 10. Categories (Max 3)
1. Developer Tools
2. AI Diagnostics
3. Local LLM & Infrastructure

---

## 11. Search Tags & Keywords
- **Tags**: `ollama`, `local-llm`, `readiness-check`, `deepseek`, `diagnostics`, `agent-tools`
- **Keywords**: `ollama health`, `local ai`, `model tags`, `loopback check`, `llm diagnostics`

---

## 12. Limitations
- Does not measure GPU utilization, CUDA/ROCm drivers, VRAM allocation, context window limits, token throughput, or model output accuracy.
- Requires Ollama to be started manually by the user if it is currently offline.

---

## 13. Frequently Asked Questions (FAQ)

**Q: Can this skill tell if my GPU is being used?**
A: No. This diagnostic inspects HTTP daemon availability and installed models. It does not measure GPU utilization, CUDA drivers, or VRAM overhead.

**Q: Will it start Ollama if it is stopped?**
A: No. The skill will report `UNREACHABLE` and provide the exact command to start it yourself (e.g. `ollama serve`).

**Q: Does it send my prompts or data to external servers?**
A: No. Zero external network calls are made. All communication is strictly local loopback.

---

## 14. Demonstration Request & Output
*(Data source: Actual live local Ollama service test run, 1,230 characters)*

### User Request:
> "Check if my local Ollama setup is ready. I need to know if the `qwen2.5-coder:7b` model is installed."

### Diagnostic Result:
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

## Internal Creator Notes (Not for Marketplace Description)
- **Recommended Listing Price**: **$5.00 (One-time payment)**. No recurring subscription.
- **Packaging**: Single ZIP package `ollama-local-readiness-checker.zip` containing `SKILL.md`, `README.md`, and `scripts/check_ollama.py`.
- **Payment Method Requirement**: $5.00 qualifies for buyer card or account balance payment. Net payout is 70% ($3.50 net before VAT/processing).
