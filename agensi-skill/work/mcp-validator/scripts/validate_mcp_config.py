#!/usr/bin/env python3
"""
MCP Config Static Validator
===========================
Standalone static analyzer that validates JSON syntax and structural schema
of a single Model Context Protocol (MCP) configuration file.

Safety & Constraints:
- File access: Reads ONLY the single file explicitly provided via CLI.
- Zero directory scanning, recursive searching, or file modifications.
- Zero network access (no HTTP calls, socket connections, or server pings).
- Zero command execution (does NOT run commands or launch servers).
- Zero environment variable access (no os.environ or os.getenv).
- Strict secret redaction: Sensitive values in env, headers, URLs, args are redacted.
- Standard library only (Python 3.8+).

Exit Codes:
  0: Valid (JSON syntax and schema valid, 0 errors)
  1: File access error (file not found, permission denied, is directory)
  2: JSON syntax error (malformed JSON, parse failure)
  3: Structural/Schema errors detected (invalid mcpServers, type mismatches)
  4: CLI argument error (missing file argument or invalid options)
"""

import argparse
import json
import os
import re
import sys
import urllib.parse

SUPPORTED_URL_SCHEMES = ("http", "https")
SERVER_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9_\-\.]+$")


def sanitize_url(raw_url: str) -> str:
    """Strips embedded user credentials and redacts query parameter values."""
    try:
        parsed = urllib.parse.urlsplit(raw_url)
        netloc = parsed.netloc
        if "@" in netloc:
            _, host_port = netloc.rsplit("@", 1)
            netloc = f"[REDACTED_USER_INFO]@{host_port}"
        query = parsed.query
        if query:
            params = urllib.parse.parse_qsl(query, keep_blank_values=True)
            sanitized_params = [f"{k}=[REDACTED]" for k, _ in params]
            query = "&".join(sanitized_params)
        return urllib.parse.urlunsplit((parsed.scheme, netloc, parsed.path, query, parsed.fragment))
    except Exception:
        return "[UNPARSEABLE_URL_REDACTED]"


def validate_file_access(file_path: str):
    """Validates that file exists, is regular, and readable. Returns (content, error_dict)."""
    if not os.path.exists(file_path):
        return None, {
            "type": "FILE_NOT_FOUND",
            "message": f"Target file does not exist: '{file_path}'",
            "recommendation": "Verify the exact file path and ensure the file exists."
        }
    if os.path.isdir(file_path):
        return None, {
            "type": "IS_DIRECTORY",
            "message": f"Specified path is a directory, not a file: '{file_path}'",
            "recommendation": "Provide the exact path to a single MCP JSON configuration file."
        }
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            return f.read(), None
    except PermissionError:
        return None, {
            "type": "PERMISSION_DENIED",
            "message": f"Permission denied when reading: '{file_path}'",
            "recommendation": "Check read permissions on the configuration file."
        }
    except UnicodeDecodeError as e:
        return None, {
            "type": "ENCODING_ERROR",
            "message": f"File is not valid UTF-8 text: {e}",
            "recommendation": "Ensure the file is saved using UTF-8 text encoding."
        }
    except Exception as e:
        return None, {
            "type": "IO_ERROR",
            "message": f"Failed to read file: {type(e).__name__}: {e}",
            "recommendation": "Verify file readability and filesystem status."
        }


def parse_and_validate_mcp_config(content: str, file_path: str):
    """Parses JSON content and performs static schema validation. Returns (report, exit_code)."""
    report = {
        "file": os.path.basename(file_path),
        "target_path": file_path,
        "valid": False,
        "syntax_valid": False,
        "server_count": 0,
        "entry_types_detected": {"command_based": 0, "url_based": 0},
        "servers": [],
        "errors": [],
        "warnings": [],
        "info": [],
        "recommendations": [],
        "limitations": [
            "Static analysis validates JSON syntax and schema compliance only.",
            "It does NOT execute configured commands, launch binaries, or verify server availability.",
            "It does NOT test remote network connectivity or audit tool security implementations."
        ]
    }

    try:
        data = json.loads(content)
        report["syntax_valid"] = True
    except json.JSONDecodeError as e:
        report["errors"].append({
            "stage": "SYNTAX",
            "message": f"JSON syntax error at line {e.lineno}, col {e.colno}: {e.msg}",
            "line": e.lineno,
            "column": e.colno
        })
        report["recommendations"].append(f"Fix JSON syntax error at line {e.lineno}, col {e.colno}.")
        return report, 2

    if not isinstance(data, dict):
        report["errors"].append({
            "stage": "ROOT_SCHEMA",
            "message": f"Configuration root must be a JSON object, found '{type(data).__name__}'."
        })
        report["recommendations"].append('Wrap configuration inside a root JSON object: { "mcpServers": { ... } }.')
        return report, 3

    if "mcpServers" not in data:
        alt_keys = [k for k in ("servers", "contextServers", "tools", "mcp") if k in data]
        msg = f"Missing root key 'mcpServers'. Detected vendor keys: {alt_keys}." if alt_keys else "Missing required root key 'mcpServers'."
        report["errors"].append({"stage": "ROOT_SCHEMA", "message": msg})
        report["recommendations"].append("Add or rename to standard 'mcpServers' root key.")
        return report, 3

    mcp_servers = data["mcpServers"]
    if not isinstance(mcp_servers, dict):
        report["errors"].append({
            "stage": "ROOT_SCHEMA",
            "message": f"'mcpServers' must be a JSON object, found '{type(mcp_servers).__name__}'."
        })
        report["recommendations"].append('Change "mcpServers" to an object: { "server_name": { ... } }.')
        return report, 3

    server_names = list(mcp_servers.keys())
    report["server_count"] = len(server_names)

    if len(server_names) == 0:
        report["warnings"].append({
            "stage": "EMPTY_SERVERS",
            "message": "'mcpServers' object is empty; no MCP servers are configured."
        })
        report["recommendations"].append("Define at least one server entry inside 'mcpServers'.")

    for s_name in server_names:
        server_info = {"name": s_name, "type": "UNKNOWN", "valid": True, "findings": []}

        if not isinstance(s_name, str) or not s_name.strip():
            report["errors"].append({
                "stage": "SERVER_NAME",
                "server": str(s_name),
                "message": "Server name must be a non-empty string."
            })
            server_info["valid"] = False
            report["servers"].append(server_info)
            continue

        if not SERVER_NAME_PATTERN.match(s_name):
            report["warnings"].append({
                "stage": "SERVER_NAME",
                "server": s_name,
                "message": f"Server name '{s_name}' contains special characters. Recommended: alphanumeric, _, -."
            })

        entry = mcp_servers[s_name]
        if not isinstance(entry, dict):
            report["errors"].append({
                "stage": "SERVER_ENTRY",
                "server": s_name,
                "message": f"Server entry must be a JSON object, found '{type(entry).__name__}'."
            })
            server_info["valid"] = False
            report["servers"].append(server_info)
            continue

        has_command = "command" in entry
        has_url = "url" in entry

        if has_command and has_url:
            report["errors"].append({
                "stage": "CONFLICTING_ENTRY",
                "server": s_name,
                "message": "Contains both 'command' and 'url'. Specify either command or url, not both."
            })
            server_info["valid"] = False
        elif not has_command and not has_url:
            report["errors"].append({
                "stage": "MISSING_ENTRY_TYPE",
                "server": s_name,
                "message": "Server entry must specify either 'command' (stdio) or 'url' (remote/SSE)."
            })
            server_info["valid"] = False
        elif has_command:
            server_info["type"] = "COMMAND_STDIO"
            report["entry_types_detected"]["command_based"] += 1
            cmd = entry.get("command")
            if not isinstance(cmd, str) or not cmd.strip():
                report["errors"].append({
                    "stage": "COMMAND_VALIDATION",
                    "server": s_name,
                    "message": f"'command' must be a non-empty string, found {json.dumps(cmd)}."
                })
                server_info["valid"] = False
            else:
                server_info["findings"].append(f"Command configured: '{cmd.strip()}'")

            if "args" in entry:
                args = entry["args"]
                if not isinstance(args, list):
                    report["errors"].append({
                        "stage": "ARGS_VALIDATION",
                        "server": s_name,
                        "message": f"'args' must be a JSON array of strings, found '{type(args).__name__}'."
                    })
                    server_info["valid"] = False
                else:
                    non_strings = [i for i, a in enumerate(args) if not isinstance(a, str)]
                    if non_strings:
                        report["errors"].append({
                            "stage": "ARGS_VALIDATION",
                            "server": s_name,
                            "message": f"'args' contains non-string items at indices: {non_strings}."
                        })
                        server_info["valid"] = False
                    else:
                        server_info["findings"].append(f"Arguments: {len(args)} configured (values redacted for safety)")

            if "env" in entry:
                env_obj = entry["env"]
                if not isinstance(env_obj, dict):
                    report["errors"].append({
                        "stage": "ENV_VALIDATION",
                        "server": s_name,
                        "message": f"'env' must be a JSON object, found '{type(env_obj).__name__}'."
                    })
                    server_info["valid"] = False
                else:
                    invalid_keys = [k for k, v in env_obj.items() if not isinstance(v, str)]
                    if invalid_keys:
                        report["errors"].append({
                            "stage": "ENV_VALIDATION",
                            "server": s_name,
                            "message": f"'env' keys {invalid_keys} have non-string values. All values must be strings."
                        })
                        server_info["valid"] = False
                    env_keys = list(env_obj.keys())
                    if env_keys:
                        server_info["findings"].append(f"Environment variables: {len(env_keys)} key(s): {env_keys} (values redacted)")
                    else:
                        server_info["findings"].append("Environment variables: empty object defined")

        elif has_url:
            server_info["type"] = "URL_REMOTE"
            report["entry_types_detected"]["url_based"] += 1
            raw_url = entry.get("url")
            if not isinstance(raw_url, str) or not raw_url.strip():
                report["errors"].append({
                    "stage": "URL_VALIDATION",
                    "server": s_name,
                    "message": f"'url' must be a non-empty string, found {json.dumps(raw_url)}."
                })
                server_info["valid"] = False
            else:
                try:
                    parsed = urllib.parse.urlsplit(raw_url)
                    if parsed.scheme.lower() not in SUPPORTED_URL_SCHEMES or not parsed.netloc:
                        report["errors"].append({
                            "stage": "URL_VALIDATION",
                            "server": s_name,
                            "message": f"'url' must be an absolute HTTP/HTTPS URL. Found: '{sanitize_url(raw_url)}'."
                        })
                        server_info["valid"] = False
                    else:
                        server_info["findings"].append(f"Target URL: {sanitize_url(raw_url)}")
                except Exception:
                    report["errors"].append({
                        "stage": "URL_VALIDATION",
                        "server": s_name,
                        "message": "Malformed URL format."
                    })
                    server_info["valid"] = False

            if "headers" in entry:
                hdrs = entry["headers"]
                if not isinstance(hdrs, dict):
                    report["errors"].append({
                        "stage": "HEADERS_VALIDATION",
                        "server": s_name,
                        "message": f"'headers' must be a JSON object, found '{type(hdrs).__name__}'."
                    })
                    server_info["valid"] = False
                else:
                    invalid_hdrs = [k for k, v in hdrs.items() if not isinstance(v, str)]
                    if invalid_hdrs:
                        report["errors"].append({
                            "stage": "HEADERS_VALIDATION",
                            "server": s_name,
                            "message": f"'headers' keys {invalid_hdrs} have non-string values."
                        })
                        server_info["valid"] = False
                    hdr_keys = list(hdrs.keys())
                    server_info["findings"].append(f"HTTP headers: {len(hdr_keys)} declared: {hdr_keys} (values redacted)")

            if "type" in entry:
                t_val = entry["type"]
                if not isinstance(t_val, str):
                    report["warnings"].append({
                        "stage": "TYPE_VALIDATION",
                        "server": s_name,
                        "message": f"'type' field should be a string, found '{type(t_val).__name__}'."
                    })
                else:
                    server_info["findings"].append(f"Remote transport type: '{t_val}'")

        known_keys = {"command", "args", "env", "url", "headers", "type", "description"}
        unrecognized = [k for k in entry.keys() if k not in known_keys]
        if unrecognized:
            report["warnings"].append({
                "stage": "UNKNOWN_FIELDS",
                "server": s_name,
                "message": f"Unrecognized field(s) in server entry: {unrecognized}."
            })

        report["servers"].append(server_info)

    error_count = len(report["errors"])
    if error_count == 0:
        report["valid"] = True
        report["info"].append("All configured MCP servers satisfy syntax and schema requirements.")
        report["recommendations"].append("Configuration is statically valid. Safe to use with MCP-compatible clients." if not report["warnings"] else "0 errors detected. Review reported warnings before deployment.")
        return report, 0
    else:
        report["valid"] = False
        report["recommendations"].append(f"Resolve the {error_count} identified error(s) before starting MCP servers.")
        return report, 3


def format_text_report(report: dict) -> str:
    """Formats validation report into a human-readable, sanitized terminal summary."""
    types = report.get("entry_types_detected", {})
    lines = [
        "=" * 65,
        "        MCP CONFIG STATIC VALIDATOR — AUDIT REPORT",
        "=" * 65,
        f"Configuration File : {report.get('target_path', 'N/A')}",
        f"JSON Syntax Valid  : {'YES' if report.get('syntax_valid') else 'NO'}",
        f"Overall Valid      : {'YES' if report.get('valid') else 'NO'}",
        f"Configured Servers : {report.get('server_count', 0)}",
        f"Entry Types        : {types.get('command_based', 0)} Command-based, {types.get('url_based', 0)} URL-based",
        "-" * 65
    ]

    for s in report.get("servers", []):
        lines.append(f"  • [{'VALID' if s.get('valid') else 'INVALID'}] {s.get('name')} (Type: {s.get('type')})")
        for f in s.get("findings", []):
            lines.append(f"      - {f}")
    if report.get("servers"):
        lines.append("-" * 65)

    if report.get("errors"):
        lines.append(f"CRITICAL ERRORS ({len(report['errors'])}):")
        for err in report["errors"]:
            ctx = f" [Server: {err['server']}]" if "server" in err else ""
            lines.append(f"  [ERROR]{ctx} {err.get('message')}")
        lines.append("-" * 65)

    if report.get("warnings"):
        lines.append(f"WARNINGS ({len(report['warnings'])}):")
        for w in report["warnings"]:
            ctx = f" [Server: {w['server']}]" if "server" in err else ""
            lines.append(f"  [WARN]{ctx} {w.get('message')}")
        lines.append("-" * 65)

    for r in report.get("recommendations", []):
        lines.append(f"  > {r}")

    lines.append("=" * 65)
    return "\n".join(lines)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Statically validate JSON syntax and structural schema of a single MCP configuration file.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Static structural analysis only. Reads only the explicitly specified file. Never executes commands or transmits data."
    )
    parser.add_argument("file", help="Path to single MCP JSON config file.")
    parser.add_argument("--json", action="store_true", help="Output raw JSON diagnostic report.")
    return parser.parse_args(argv)


def main():
    args = parse_args()
    file_path = os.path.abspath(args.file)
    content, err = validate_file_access(file_path)
    if err:
        report = {
            "file": os.path.basename(file_path),
            "target_path": file_path,
            "valid": False,
            "syntax_valid": False,
            "error": err["message"],
            "recommendation": err["recommendation"]
        }
        if args.json:
            print(json.dumps(report, indent=2))
        else:
            print(f"ERROR: {err['message']}\nAction: {err['recommendation']}")
        sys.exit(1)

    report, exit_code = parse_and_validate_mcp_config(content, file_path)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_text_report(report))
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
