#!/usr/bin/env python3
"""
Ollama Local Readiness Checker
==============================
Standalone diagnostic script that verifies whether a local Ollama instance
is running, reachable via literal loopback HTTP, reports its version, and
lists installed models.

Safety & Constraints:
- Network access: Literal loopback IP addresses ONLY (IPv4 127.0.0.0/8, IPv6 ::1).
- Zero DNS / hostname resolution (all hostnames, including external domains, rejected).
- Automatic proxy discovery disabled (explicit ProxyHandler({})).
- HTTP redirects disabled (redirects rejected, never followed).
- Error messages never include untrusted HTTP response bodies.
- Read-only GET queries to /api/version and /api/tags.
- Zero local file access, environment variable access, or shell execution.
- Standard library only (Python 3.8+).

Exit Codes:
  0: Success (Ollama service reachable, responsive, and model present if specified)
  1: Unreachable (Connection refused, timeout, or network error)
  2: Malformed / Unexpected HTTP response, blocked redirect, or invalid JSON
  3: Service online, but requested model missing or zero models installed
  4: Invalid CLI arguments (e.g. non-loopback host, hostname, invalid port)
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


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Prevents HTTP redirects from being followed automatically."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(
            req.full_url,
            code,
            "HTTP redirect blocked by local loopback isolation policy",
            headers,
            fp,
        )


def _build_isolated_opener() -> urllib.request.OpenerDirector:
    """Builds an HTTP-only opener with proxy discovery and redirects disabled."""
    opener = urllib.request.OpenerDirector()
    opener.add_handler(urllib.request.ProxyHandler({}))
    opener.add_handler(urllib.request.HTTPHandler())
    opener.add_handler(urllib.request.HTTPDefaultErrorHandler())
    opener.add_handler(urllib.request.HTTPErrorProcessor())
    opener.add_handler(NoRedirectHandler())
    return opener


def is_loopback_host(host: str) -> bool:
    """
    Validates that the host string is strictly a literal loopback IP address.
    Accepts IPv4 loopback literals (127.0.0.0/8) and IPv6 loopback literal (::1).
    Rejects all hostnames (without DNS resolution) and all non-loopback IPs.
    """
    if not isinstance(host, str):
        return False

    clean_host = host.strip()
    if clean_host.startswith("[") and clean_host.endswith("]"):
        clean_host = clean_host[1:-1]

    if not clean_host:
        return False

    try:
        ip = ipaddress.ip_address(clean_host)
    except ValueError:
        return False

    if isinstance(ip, ipaddress.IPv4Address):
        return ip.is_loopback
    if isinstance(ip, ipaddress.IPv6Address):
        return ip == ipaddress.IPv6Address("::1")
    return False


def build_loopback_url(host: str, port: int, endpoint: str) -> str:
    """Constructs a literal loopback HTTP URL ensuring IPv6 bracket syntax."""
    clean_host = host.strip()
    if clean_host.startswith("[") and clean_host.endswith("]"):
        clean_host = clean_host[1:-1]
    if ":" in clean_host:
        clean_host = f"[{clean_host}]"
    endpoint_path = endpoint if endpoint.startswith("/") else f"/{endpoint}"
    return f"http://{clean_host}:{port}{endpoint_path}"


def fetch_json(url: str, timeout: float):
    """
    Performs an isolated GET request to a verified literal loopback URL.
    Disables proxy environment lookup and HTTP redirects.
    Never returns raw untrusted response bodies in error objects.
    Returns: (data_dict, None, status_code) on success, or (None, error_dict, status_code).
    """
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Agensi-Ollama-Checker/1.0", "Accept": "application/json"},
        method="GET",
    )
    opener = _build_isolated_opener()

    try:
        with opener.open(req, timeout=timeout) as response:
            status = response.status
            raw_bytes = response.read()
            try:
                text = raw_bytes.decode("utf-8")
                data = json.loads(text)
                return data, None, status
            except (UnicodeDecodeError, json.JSONDecodeError) as e:
                return None, {
                    "type": "INVALID_JSON",
                    "message": f"Malformed or non-JSON response from {url} ({type(e).__name__}).",
                }, status
    except urllib.error.HTTPError as e:
        if 300 <= e.code < 400:
            return None, {
                "type": "REDIRECT_BLOCKED",
                "message": f"HTTP {e.code} redirect response was blocked by local loopback policy.",
            }, e.code
        return None, {
            "type": "HTTP_ERROR",
            "message": f"Unexpected HTTP status {e.code} from local endpoint.",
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
            msg = f"Network connection failed ({type(e.reason).__name__})."
        return None, {"type": error_type, "message": msg}, None
    except socket.timeout:
        return None, {
            "type": "TIMEOUT",
            "message": f"Socket timed out after {timeout:.1f}s.",
        }, None
    except Exception as e:
        return None, {
            "type": "UNKNOWN_ERROR",
            "message": f"Unexpected error during request ({type(e).__name__}).",
        }, None


def run_diagnostics(host: str, port: int, requested_model: str = None, timeout: float = DEFAULT_TIMEOUT):
    """
    Executes the Ollama local readiness diagnosis sequence.
    Returns: (report_dict, exit_code)
    """
    if isinstance(port, bool) or not isinstance(port, int) or not (1 <= port <= 65535):
        return {
            "status": "CONFIG_ERROR",
            "error": f"Invalid port: {port}. Port must be an integer between 1 and 65535.",
            "recommendation": "Specify a valid TCP port number between 1 and 65535.",
        }, 4

    if not is_loopback_host(host):
        return {
            "status": "SECURITY_ERROR",
            "error": (
                "Target host rejected. Only literal loopback IP addresses are permitted "
                "(IPv4 127.0.0.0/8 such as 127.0.0.1, or IPv6 ::1). Hostnames and external IPs are blocked."
            ),
            "recommendation": "Run the checker against a literal loopback IP (e.g. --host 127.0.0.1 or --host ::1).",
        }, 4

    report = {
        "service": "Ollama",
        "target": {
            "host": host.strip(),
            "port": port,
            "endpoint": build_loopback_url(host, port, ""),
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
            "This diagnostic checks local loopback HTTP connectivity, version endpoint, and installed model metadata only.",
            "It does not evaluate GPU acceleration, VRAM allocation, context limits, inference latency, or model accuracy.",
            "No models are executed, downloaded, or modified.",
        ],
    }

    # 1. Query /api/version
    version_url = build_loopback_url(host, port, "/api/version")
    ver_data, ver_err, _ = fetch_json(version_url, timeout=timeout)

    if ver_err:
        err_type = ver_err["type"]
        report["status"] = "UNREACHABLE" if err_type in ("CONNECTION_REFUSED", "TIMEOUT", "NETWORK_ERROR") else "RESPONSE_ERROR"
        report["findings"].append(f"Version check failed: {ver_err['message']}")

        if err_type == "CONNECTION_REFUSED":
            report["recommendations"].extend([
                "Verify Ollama is installed on your machine.",
                "Start the Ollama service: run 'ollama serve' in your terminal or start the Ollama desktop app.",
                f"Confirm whether your Ollama service is configured on a custom port instead of {port}.",
            ])
            return report, 1
        elif err_type == "TIMEOUT":
            report["recommendations"].extend([
                f"Connection to {host}:{port} timed out after {timeout:.1f}s.",
                "Check if the Ollama process is unresponsive, heavily loaded, or blocked by a local firewall.",
            ])
            return report, 1
        elif err_type == "REDIRECT_BLOCKED":
            report["recommendations"].append(
                "A local service returned an HTTP redirect, which is blocked. Ensure the target port hosts Ollama directly."
            )
            return report, 2
        elif err_type == "INVALID_JSON":
            report["recommendations"].append(
                "An HTTP service responded on this port, but its /api/version output was not valid JSON."
            )
            return report, 2
        else:
            report["recommendations"].append(
                "Verify that a standard Ollama daemon is listening on this local loopback port."
            )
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
    tags_data, tags_err, _ = fetch_json(tags_url, timeout=timeout)

    if tags_err:
        report["status"] = "PARTIAL_RESPONSE"
        report["findings"].append(f"Model list check (/api/tags) failed: {tags_err['message']}")
        report["recommendations"].append(
            "Check if your Ollama version supports the /api/tags endpoint or if the service restarted."
        )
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
    if len(models_list) == 0:
        report["status"] = "WARNING_NO_MODELS"
        report["findings"].append("Ollama service is reachable and responsive, but NO models are currently installed.")
        report["recommendations"].append(
            "Install a model using the manual command: 'ollama pull <model_name>' (e.g. 'ollama pull llama3.2:1b')."
        )
        return report, 3

    if requested_model:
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
            return report, 0
        else:
            report["status"] = "WARNING_MODEL_NOT_FOUND"
            report["findings"].append(f"Requested model '{requested_model}' is NOT among the installed models.")
            report["recommendations"].append(f"Pull the desired model manually using: 'ollama pull {requested_model}'.")
            return report, 3

    report["status"] = "READY"
    report["findings"].append(f"Ollama service is reachable with {len(models_list)} model(s) installed.")
    report["recommendations"].append("Local Ollama service is ready for agent and IDE connections.")
    return report, 0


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

    models = report.get("models", [])
    lines.append(f"Installed Models ({report.get('model_count', 0)}):")
    if models:
        for m in models:
            lines.append(f"  • {m}")
    else:
        lines.append("  (No models installed)")

    if report.get("requested_model"):
        req_found = report.get("requested_model_present")
        status_str = "FOUND" if req_found else "NOT FOUND"
        lines.append("-" * 60)
        lines.append(f"Requested Model : {report['requested_model']} [{status_str}]")

    if report.get("error"):
        lines.append("-" * 60)
        lines.append(f"Error Details: {report['error']}")

    findings = report.get("findings", [])
    if findings:
        lines.append("-" * 60)
        lines.append("Diagnostic Findings:")
        for f in findings:
            lines.append(f"  - {f}")

    recommendations = report.get("recommendations", [])
    if recommendations:
        lines.append("-" * 60)
        lines.append("Recommended Next Safe Actions:")
        for r in recommendations:
            lines.append(f"  > {r}")
    elif report.get("recommendation"):
        lines.append("-" * 60)
        lines.append("Recommended Next Safe Actions:")
        lines.append(f"  > {report['recommendation']}")

    limitations = report.get("limitations", [])
    if limitations:
        lines.append("-" * 60)
        lines.append("Explicit Diagnostic Limitations:")
        for lim in limitations:
            lines.append(f"  * {lim}")

    lines.append("=" * 60)
    return "\n".join(lines)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Diagnose local Ollama service readiness via literal loopback HTTP.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Safety Notice:
  This tool communicates ONLY with literal loopback IP addresses (127.0.0.0/8, ::1).
  It performs zero DNS lookups, disables proxy environment lookup and HTTP redirects,
  and does not access local files, environment variables, or run/pull models.
""",
    )
    parser.add_argument(
        "--host",
        default=DEFAULT_HOST,
        help=f"Literal loopback IP address (default: {DEFAULT_HOST}; e.g. 127.0.0.1 or ::1). Hostnames and external IPs are rejected.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"TCP port of Ollama service (default: {DEFAULT_PORT}). Must be 1-65535.",
    )
    parser.add_argument(
        "--model",
        default=None,
        help="Optional model name to check for presence among installed models.",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=DEFAULT_TIMEOUT,
        help=f"Request timeout in seconds (default: {DEFAULT_TIMEOUT}s).",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Output raw JSON diagnostic report instead of text report.",
    )
    return parser.parse_args(argv)


def main():
    args = parse_args()
    report, exit_code = run_diagnostics(
        host=args.host,
        port=args.port,
        requested_model=args.model,
        timeout=args.timeout,
    )

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_text_report(report))

    sys.exit(exit_code)


if __name__ == "__main__":
    main()
