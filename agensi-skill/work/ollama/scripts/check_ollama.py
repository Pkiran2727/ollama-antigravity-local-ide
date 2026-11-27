#!/usr/bin/env python3
"""
Ollama Local Readiness Checker
==============================
Standalone diagnostic script that verifies whether a local Ollama instance
is running, reachable via loopback HTTP, reports its version, and lists
installed models.

Safety & Constraints:
- Network access: Local loopback only (IPv4: 127.0.0.0/8, localhost; IPv6: ::1).
- Non-loopback hosts and external destinations are strictly rejected.
- Read-only queries to /api/version and /api/tags.
- Zero local file access or filesystem operations.
- Zero environment variable access (no os.environ or os.getenv).
- Zero process execution or model execution/pulling.
- Standard library only (Python 3.8+).

Exit Codes:
  0: Success (Ollama service reachable, responsive, and model present if specified)
  1: Unreachable (Connection refused, timeout, or network error)
  2: Malformed / Unexpected HTTP response or invalid JSON
  3: Service online, but requested model missing or zero models installed
  4: Invalid CLI arguments (e.g. non-loopback host, invalid port)
"""

import argparse
import ipaddress
import json
import socket
import sys
import urllib.error
import urllib.request

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 11434
DEFAULT_TIMEOUT = 4.0


def is_loopback_host(host: str) -> bool:
    """
    Validates whether the provided host string resolves strictly to a loopback address.
    Supports 'localhost', IPv4 loopback (127.0.0.0/8), and IPv6 loopback (::1).
    Rejects any remote host, external IP, or public domain.
    """
    clean_host = host.strip().lower()
    if clean_host.startswith("[") and clean_host.endswith("]"):
        clean_host = clean_host[1:-1]

    if clean_host == "localhost":
        return True

    try:
        ip = ipaddress.ip_address(clean_host)
        return ip.is_loopback
    except ValueError:
        pass

    # Resolve hostname to verify all resolved IPs are strictly loopback
    try:
        addrinfo = socket.getaddrinfo(clean_host, None)
        for entry in addrinfo:
            sockaddr = entry[4]
            ip_str = sockaddr[0]
            ip = ipaddress.ip_address(ip_str)
            if not ip.is_loopback:
                return False
        return len(addrinfo) > 0
    except Exception:
        return False


def build_loopback_url(host: str, port: int, endpoint: str) -> str:
    """Constructs a loopback HTTP URL ensuring IPv6 bracket syntax."""
    clean_host = host.strip()
    if ":" in clean_host and not clean_host.startswith("["):
        clean_host = f"[{clean_host}]"
    endpoint_path = endpoint if endpoint.startswith("/") else f"/{endpoint}"
    return f"http://{clean_host}:{port}{endpoint_path}"


def fetch_json(url: str, timeout: float):
    """
    Performs a GET request to the specified local loopback URL.
    Returns: (data_dict, None, status_code) on success.
    Returns: (None, error_dict, status_code) on failure.
    """
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Agensi-Ollama-Checker/1.0", "Accept": "application/json"},
        method="GET"
    )

    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            status = response.status
            raw_bytes = response.read()
            try:
                text = raw_bytes.decode("utf-8")
                data = json.loads(text)
                return data, None, status
            except (UnicodeDecodeError, json.JSONDecodeError) as e:
                return None, {
                    "type": "INVALID_JSON",
                    "message": f"Malformed or non-JSON response from {url}: {e}",
                    "details": raw_bytes[:200].decode("utf-8", errors="replace")
                }, status
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")[:200]
        except Exception:
            pass
        return None, {
            "type": "HTTP_ERROR",
            "message": f"HTTP {e.code} ({e.reason})",
            "details": body
        }, e.code
    except urllib.error.URLError as e:
        reason = str(e.reason)
        if "Connection refused" in reason or "Errno 111" in reason or "WinError 10061" in reason:
            error_type = "CONNECTION_REFUSED"
            msg = "Connection refused: Ollama daemon does not appear to be running on this port."
        elif "timed out" in reason or isinstance(e.reason, socket.timeout):
            error_type = "TIMEOUT"
            msg = f"Connection timed out after {timeout:.1f}s while attempting to connect."
        else:
            error_type = "NETWORK_ERROR"
            msg = f"Network connection failed: {reason}"
        return None, {"type": error_type, "message": msg, "details": reason}, None
    except socket.timeout:
        return None, {
            "type": "TIMEOUT",
            "message": f"Socket timed out after {timeout:.1f}s.",
            "details": ""
        }, None
    except Exception as e:
        return None, {
            "type": "UNKNOWN_ERROR",
            "message": f"Unexpected error during request: {type(e).__name__}: {e}",
            "details": str(e)
        }, None


def run_diagnostics(host: str, port: int, requested_model: str = None, timeout: float = DEFAULT_TIMEOUT):
    """
    Executes the Ollama local readiness diagnosis sequence.
    Returns: (report_dict, exit_code)
    """
    if not (1 <= port <= 65535):
        return {
            "status": "CONFIG_ERROR",
            "error": f"Invalid port: {port}. Port must be an integer between 1 and 65535.",
            "recommendation": "Specify a valid TCP port number between 1 and 65535."
        }, 4

    if not is_loopback_host(host):
        return {
            "status": "SECURITY_ERROR",
            "error": f"Host '{host}' is not a local loopback address. For safety, this tool only contacts local loopback interfaces (127.0.0.1, ::1, localhost).",
            "recommendation": "Run the checker against a local instance (e.g. 127.0.0.1, localhost, or ::1)."
        }, 4

    report = {
        "service": "Ollama",
        "target": {
            "host": host,
            "port": port,
            "endpoint": build_loopback_url(host, port, "")
        },
        "reachable": False,
        "version": None,
        "models": [],
        "model_count": 0,
        "requested_model": requested_model,
        "requested_model_present": None,
        "status": "UNKNOWN",
        "findings": [],
        "recommendations": [],
        "limitations": [
            "This diagnostic checks local HTTP connectivity, version endpoint, and installed model metadata only.",
            "It does not evaluate GPU acceleration, VRAM allocation, context limits, inference latency, or model accuracy.",
            "No models are executed, downloaded, or modified."
        ]
    }

    # 1. Query /api/version
    version_url = build_loopback_url(host, port, "/api/version")
    ver_data, ver_err, ver_code = fetch_json(version_url, timeout=timeout)

    if ver_err:
        report["status"] = "UNREACHABLE" if ver_err["type"] in ("CONNECTION_REFUSED", "TIMEOUT", "NETWORK_ERROR") else "RESPONSE_ERROR"
        report["findings"].append(f"Version check failed: {ver_err['message']}")

        if ver_err["type"] == "CONNECTION_REFUSED":
            report["recommendations"].extend([
                "Verify Ollama is installed on your machine.",
                "Start the Ollama service: run 'ollama serve' in your terminal or start the Ollama desktop app.",
                f"Confirm whether your Ollama service is configured on a custom port instead of {port}."
            ])
            return report, 1
        elif ver_err["type"] == "TIMEOUT":
            report["recommendations"].extend([
                f"Connection to {host}:{port} timed out after {timeout:.1f}s.",
                "Check if the Ollama process is unresponsive, heavily loaded, or blocked by a local firewall."
            ])
            return report, 1
        elif ver_err["type"] == "INVALID_JSON":
            report["recommendations"].append("An HTTP service responded on this port, but its /api/version output was not valid JSON.")
            return report, 2
        else:
            report["recommendations"].append(f"Investigate HTTP response error: {ver_err.get('details', '')}")
            return report, 2

    # Successful version response
    report["reachable"] = True
    if isinstance(ver_data, dict) and "version" in ver_data:
        report["version"] = str(ver_data["version"])
    else:
        report["version"] = "unknown (version field missing)"
        report["findings"].append("Version response did not contain expected 'version' field.")

    # 2. Query /api/tags
    tags_url = build_loopback_url(host, port, "/api/tags")
    tags_data, tags_err, tags_code = fetch_json(tags_url, timeout=timeout)

    if tags_err:
        report["status"] = "PARTIAL_RESPONSE"
        report["findings"].append(f"Model list check (/api/tags) failed: {tags_err['message']}")
        report["recommendations"].append("Check if your Ollama version supports the /api/tags endpoint or if the service restarted.")
        return report, 2

    # Parse installed models
    models_list = []
    if isinstance(tags_data, dict) and "models" in tags_data and isinstance(tags_data["models"], list):
        for item in tags_data["models"]:
            if isinstance(item, dict) and "name" in item:
                models_list.append(str(item["name"]))
    report["models"] = models_list
    report["model_count"] = len(models_list)

    # 3. Evaluate Readiness & Requested Model
    exit_code = 0
    if len(models_list) == 0:
        report["status"] = "WARNING_NO_MODELS"
        report["findings"].append("Ollama service is reachable and responsive, but NO models are currently installed.")
        report["recommendations"].append("Install a model using the manual command: 'ollama pull <model_name>' (e.g. 'ollama pull llama3.2:1b').")
        exit_code = 3
    elif requested_model:
        # Check if requested model matches exact name or prefix (e.g. 'llama3' vs 'llama3:latest')
        req_norm = requested_model.strip().lower()
        matched = False
        for m in models_list:
            m_norm = m.lower()
            if m_norm == req_norm or m_norm == f"{req_norm}:latest" or req_norm == m_norm.split(":")[0]:
                matched = True
                break
        report["requested_model_present"] = matched
        if matched:
            report["status"] = "READY"
            report["findings"].append(f"Requested model '{requested_model}' is installed and available.")
            report["recommendations"].append(f"Ollama is ready. You can configure your client to use '{requested_model}'.")
            exit_code = 0
        else:
            report["status"] = "WARNING_MODEL_NOT_FOUND"
            report["findings"].append(f"Requested model '{requested_model}' is NOT among the installed models.")
            report["recommendations"].append(f"Pull the desired model manually using: 'ollama pull {requested_model}'.")
            exit_code = 3
    else:
        report["status"] = "READY"
        report["findings"].append(f"Ollama service is reachable with {len(models_list)} model(s) installed.")
        report["recommendations"].append("Local Ollama service is ready for agent and IDE connections.")
        exit_code = 0

    return report, exit_code


def format_text_report(report: dict) -> str:
    """Formats the diagnostic dictionary into a clean, human-readable terminal report."""
    lines = []
    lines.append("=" * 60)
    lines.append("        OLLAMA LOCAL READINESS DIAGNOSTIC REPORT")
    lines.append("=" * 60)
    lines.append(f"Target Service : {report.get('target', {}).get('endpoint', 'N/A')}")
    lines.append(f"Reachable      : {'YES' if report.get('reachable') else 'NO'}")
    lines.append(f"Ollama Version : {report.get('version') or 'N/A'}")
    lines.append(f"Overall Status : {report.get('status', 'UNKNOWN')}")
    lines.append("-" * 60)

    # Installed models
    models = report.get("models", [])
    lines.append(f"Installed Models ({report.get('model_count', 0)}):")
    if models:
        for m in models:
            lines.append(f"  • {m}")
    else:
        lines.append("  (No models installed)")

    # Requested model status
    if report.get("requested_model"):
        req_found = report.get("requested_model_present")
        status_str = "FOUND" if req_found else "NOT FOUND"
        lines.append("-" * 60)
        lines.append(f"Requested Model : {report['requested_model']} [{status_str}]")

    # Error if present
    if report.get("error"):
        lines.append("-" * 60)
        lines.append(f"Error Details: {report['error']}")

    # Findings
    findings = report.get("findings", [])
    if findings:
        lines.append("-" * 60)
        lines.append("Diagnostic Findings:")
        for f in findings:
            lines.append(f"  - {f}")

    # Recommendations
    recommendations = report.get("recommendations", [])
    if recommendations:
        lines.append("-" * 60)
        lines.append("Recommended Next Safe Actions:")
        for r in recommendations:
            lines.append(f"  > {r}")

    # Limitations
    limitations = report.get("limitations", [])
    if limitations:
        lines.append("-" * 60)
        lines.append("Explicit Diagnostic Limitations:")
        for l in limitations:
            lines.append(f"  * {l}")

    lines.append("=" * 60)
    return "\n".join(lines)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Diagnose local Ollama service readiness (connectivity, version, models) via loopback HTTP.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Safety Notice:
  This tool communicates ONLY with local loopback addresses (127.0.0.1, ::1, localhost).
  It does not make external network requests, access local files, read environment variables,
  or perform model downloads or executions.
"""
    )
    parser.add_argument(
        "--host",
        default=DEFAULT_HOST,
        help=f"Local loopback host (default: {DEFAULT_HOST}). External hosts are rejected."
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"TCP port of Ollama service (default: {DEFAULT_PORT}). Must be 1-65535."
    )
    parser.add_argument(
        "--model",
        default=None,
        help="Optional model name to check for presence among installed models."
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=DEFAULT_TIMEOUT,
        help=f"Request timeout in seconds (default: {DEFAULT_TIMEOUT}s)."
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Output raw JSON diagnostic report instead of text report."
    )
    return parser.parse_args(argv)


def main():
    args = parse_args()
    report, exit_code = run_diagnostics(
        host=args.host,
        port=args.port,
        requested_model=args.model,
        timeout=args.timeout
    )

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_text_report(report))

    sys.exit(exit_code)


if __name__ == "__main__":
    main()
