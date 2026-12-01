# Agensi Skills Comprehensive Test Execution Report

**Execution Date:** 2026-12-01
**Environment:** Linux (x86_64), Python 3.12.12
**Branch:** `feature/agensi-local-diagnostics`

---

## 1. Executive Test Summary

| Check / Suite | Command / Method | Run | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|---|
| **Ollama Checker Tests** | `python3 agensi-skill/tests/test_ollama_checker.py -v` | 18 | 18 | 0 | 0 | Includes 17 unit/mock/loopback-server isolation tests + 1 live local Ollama check (`v0.15.4`, 3 models) |
| **MCP Validator Tests** | `python3 agensi-skill/tests/test_mcp_validator.py -v` | 21 | 21 | 0 | 0 | Includes schema, warning formatting regression, secret redaction (text & JSON), and file safety |
| **Python Bytecode Compile** | `python3 -m py_compile ...` | 2 | 2 | 0 | 0 | Both standalone scripts compiled cleanly |
| **Tempfile ZIP Execution** | Extracted ZIP scripts into isolated `/tmp/...` | 4 | 4 | 0 | 0 | Verified `--help`, non-loopback rejection, proxy ignore, live Ollama JSON, single-file immutability, secret redaction |
| **ZIP Archive Integrity** | `unzip -t` on both `agensi-skill/dist/*.zip` | 2 | 2 | 0 | 0 | Zero compressed data errors |
| **Source & Package Secret Scan** | Regex scan across ZIP contents, listings, M8VEN report | 1 | 1 | 0 | 0 | Zero credentials, private LAN IPs, or personal identifiers |
| **Total Verified Checks** | | **48** | **48** | **0** | **0** | All executed after final code/doc edits |

*(Note: Original IDE tests in `antigravity-source/test-all.js` were not re-run in this pass because no IDE source files were modified.)*

---

## 2. Ollama Checker Test Scenarios (`test_ollama_checker.py` — 18/18 PASS)

1. `test_ipv4_loopback_literals_accepted`: Accepts `127.0.0.1`, `127.0.0.2`, `127.1.2.3`.
2. `test_ipv6_loopback_literal_accepted`: Accepts `::1` and `[::1]`.
3. `test_public_and_private_non_loopback_ips_rejected`: Rejects `192.168.1.1`, `10.0.0.1`, `8.8.8.8`, `1.1.1.1`, `::ffff:127.0.0.1`, `fe80::1`.
4. `test_hostnames_rejected_without_dns_resolution`: Rejects `localhost`, `example.com`, `google.com`, `evil.internal`, `127.0.0.1.nip.io`, `""` with `socket.getaddrinfo` patched to fail if called.
5. `test_invalid_port_rejected`: Rejects `0`, `-1`, `65536`, `70000`, `True` with exit code 4.
6. `test_proxy_env_ignored`: Runs against a live local `HTTPServer` on `127.0.0.1` while `HTTP_PROXY`/`HTTPS_PROXY`/`all_proxy` point to `198.51.100.1:9999` and `urllib.request.getproxies` is patched to fail if called.
7. `test_http_redirect_blocked_without_external_request`: Local server returns HTTP `302` redirecting to `http://198.51.100.99:9999/exfiltrate`; script blocks redirect with exit code 2 without contacting target or leaking redirect URL/body.
8. `test_http_error_body_not_leaked`: Local server returns HTTP `500` with marker body; marker does not appear in text or JSON output.
9. `test_invalid_json_body_not_leaked`: Local server returns invalid HTML body with marker; marker does not appear in text or JSON output.
10. `test_successful_version_and_models`: Mocked `/api/version` and `/api/tags` parsing.
11. `test_connection_refused`: Exit code 1 with `ollama serve` recommendation.
12. `test_connection_timeout`: Exit code 1 timeout handling.
13. `test_empty_model_list`: Exit code 3 `WARNING_NO_MODELS`.
14. `test_requested_model_present`: Exit code 0 match check.
15. `test_requested_model_missing`: Exit code 3 `WARNING_MODEL_NOT_FOUND`.
16. `test_no_env_access`: `os.getenv` patched to fail if called.
17. `test_no_file_access`: `builtins.open` patched to fail if called.
18. `test_live_local_ollama_read_only`: Verified live against local Ollama (`v0.15.4`, 3 installed models).

---

## 3. MCP Config Static Validator Test Scenarios (`test_mcp_validator.py` — 21/21 PASS)

1. `test_valid_command_based_entry`
2. `test_valid_url_based_entry`
3. `test_multiple_servers`
4. `test_missing_mcp_servers_key`
5. `test_unsupported_vendor_root`
6. `test_malformed_json_syntax`
7. `test_wrong_data_types_in_root_and_server`
8. `test_missing_command_and_url`
9. `test_both_command_and_url_present`
10. `test_invalid_url_structure`
11. `test_malformed_args_env_headers`
12. `test_only_warnings_without_server_name` (Regression: `EMPTY_SERVERS` warning without `server` key formats cleanly)
13. `test_only_warnings_with_server_name` (Regression: warnings with `server` key format cleanly without `NameError`)
14. `test_errors_and_warnings_combined` (Regression: mixed errors + warnings)
15. `test_all_secret_vectors_redacted_in_text_and_json` (Verifies URL userinfo, URL password, URL query tokens, URL fragments, env values, auth headers, CLI args, malformed `url`, multi-token/non-string `command`, and custom `type` values never appear in text OR JSON output)
16. `test_malformed_non_string_url_does_not_leak_value`
17. `test_file_not_found`
18. `test_directory_rejected`
19. `test_permission_denied_handling`
20. `test_no_command_execution`
21. `test_no_file_modification`

---

## 4. Temporary-File Execution & Package Integrity Results

- Extracted `scripts/check_ollama.py` and `scripts/validate_mcp_config.py` from the built ZIPs into an isolated `/tmp/` directory.
- Verified `--help` output, zero repository dependencies, hostname/proxy rejection, live local Ollama JSON diagnostics, single-file MCP validation, byte-for-byte file preservation, and complete redaction of all 9 synthetic secret vectors.
- Verified `unzip -t` passes cleanly for both `agensi-skill/dist/ollama-local-readiness-checker.zip` (9,649 bytes) and `agensi-skill/dist/mcp-config-static-validator.zip` (9,357 bytes).
