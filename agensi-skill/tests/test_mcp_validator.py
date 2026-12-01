#!/usr/bin/env python3
"""
Unit and Integration Tests for MCP Config Static Validator
==========================================================
Tests schema compliance, error detection, warning formatting regressions,
secret redaction across text and JSON outputs, and security isolation
using synthetic fixtures.
"""

import json
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "work", "mcp-validator", "scripts"))
sys.path.insert(0, SCRIPT_DIR)

import validate_mcp_config


class TestMcpValidatorSchema(unittest.TestCase):
    """Tests schema parsing and structural validation logic."""

    def test_valid_command_based_entry(self):
        config = {
            "mcpServers": {
                "filesystem": {
                    "command": "npx",
                    "args": ["-y", "@modelcontextprotocol/server-filesystem"],
                    "env": {"DIR": "/workspace"},
                }
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 0)
        self.assertTrue(report["valid"])
        self.assertEqual(report["server_count"], 1)
        self.assertEqual(report["entry_types_detected"]["command_based"], 1)
        self.assertEqual(len(report["errors"]), 0)

    def test_valid_url_based_entry(self):
        config = {
            "mcpServers": {
                "remote_sse": {
                    "url": "https://mcp.internal.net/sse",
                    "headers": {"Authorization": "Bearer super-secret-token"},
                    "type": "sse",
                }
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 0)
        self.assertTrue(report["valid"])
        self.assertEqual(report["server_count"], 1)
        self.assertEqual(report["entry_types_detected"]["url_based"], 1)
        self.assertEqual(len(report["errors"]), 0)

    def test_multiple_servers(self):
        config = {
            "mcpServers": {
                "server_a": {"command": "python", "args": ["-m", "server_a"]},
                "server_b": {"url": "http://127.0.0.1:8080/mcp"},
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 0)
        self.assertTrue(report["valid"])
        self.assertEqual(report["server_count"], 2)
        self.assertEqual(report["entry_types_detected"]["command_based"], 1)
        self.assertEqual(report["entry_types_detected"]["url_based"], 1)

    def test_missing_mcp_servers_key(self):
        config = {"otherKey": 123}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertFalse(report["valid"])
        self.assertTrue(any("Missing required root key 'mcpServers'" in e["message"] for e in report["errors"]))

    def test_unsupported_vendor_root(self):
        config = {"servers": {"srv1": {"command": "npx"}}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertFalse(report["valid"])
        self.assertTrue(any("vendor keys: ['servers']" in e["message"] for e in report["errors"]))

    def test_malformed_json_syntax(self):
        content = '{"mcpServers": { "unclosed": '
        report, code = validate_mcp_config.parse_and_validate_mcp_config(content, "bad.json")
        self.assertEqual(code, 2)
        self.assertFalse(report["syntax_valid"])
        self.assertFalse(report["valid"])
        self.assertEqual(report["errors"][0]["stage"], "SYNTAX")

    def test_wrong_data_types_in_root_and_server(self):
        report, code = validate_mcp_config.parse_and_validate_mcp_config("[1, 2, 3]", "list.json")
        self.assertEqual(code, 3)

        bad_config = {"mcpServers": "invalid_string"}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(bad_config), "bad.json")
        self.assertEqual(code, 3)

        bad_server = {"mcpServers": {"server1": 42}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(bad_server), "bad.json")
        self.assertEqual(code, 3)

    def test_missing_command_and_url(self):
        config = {"mcpServers": {"empty_server": {}}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertTrue(any(e["stage"] == "MISSING_ENTRY_TYPE" for e in report["errors"]))

    def test_both_command_and_url_present(self):
        config = {"mcpServers": {"conflicting": {"command": "node", "url": "http://127.0.0.1:3000"}}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertTrue(any(e["stage"] == "CONFLICTING_ENTRY" for e in report["errors"]))

    def test_invalid_url_structure(self):
        config = {"mcpServers": {"bad_url": {"url": "not-a-valid-url"}}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertTrue(any(e["stage"] == "URL_VALIDATION" for e in report["errors"]))

    def test_malformed_args_env_headers(self):
        cfg1 = {"mcpServers": {"srv": {"command": "git", "args": "not-a-list"}}}
        _, c1 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg1), "t.json")
        self.assertEqual(c1, 3)

        cfg2 = {"mcpServers": {"srv": {"command": "git", "args": ["clean", 123]}}}
        _, c2 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg2), "t.json")
        self.assertEqual(c2, 3)

        cfg3 = {"mcpServers": {"srv": {"command": "git", "env": {"PORT": 8080}}}}
        _, c3 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg3), "t.json")
        self.assertEqual(c3, 3)

        cfg4 = {"mcpServers": {"srv": {"url": "http://127.0.0.1:8000", "headers": ["Bearer xyz"]}}}
        _, c4 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg4), "t.json")
        self.assertEqual(c4, 3)


class TestMcpValidatorWarningFormattingRegression(unittest.TestCase):
    """Regression tests ensuring format_text_report handles all warning shapes without NameError."""

    def test_only_warnings_without_server_name(self):
        config = {"mcpServers": {}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "empty.json")
        self.assertEqual(code, 0)
        self.assertEqual(len(report["errors"]), 0)
        self.assertEqual(len(report["warnings"]), 1)
        text = validate_mcp_config.format_text_report(report)
        self.assertIn("WARNINGS (1):", text)
        self.assertIn("[WARN] 'mcpServers' object is empty", text)

    def test_only_warnings_with_server_name(self):
        config = {
            "mcpServers": {
                "srv@special": {
                    "command": "npx",
                    "extraOption": True,
                }
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "warn.json")
        self.assertEqual(code, 0)
        self.assertEqual(len(report["errors"]), 0)
        self.assertGreaterEqual(len(report["warnings"]), 2)
        text = validate_mcp_config.format_text_report(report)
        self.assertIn("[WARN] [Server: srv@special]", text)

    def test_errors_and_warnings_combined(self):
        config = {
            "mcpServers": {
                "broken_srv": {
                    "url": "https://mcp.example.com/sse",
                    "type": 999,
                    "unknownFlag": "x",
                },
                "bad_cmd": {
                    "command": 123,
                },
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "mixed.json")
        self.assertEqual(code, 3)
        self.assertGreaterEqual(len(report["errors"]), 1)
        self.assertGreaterEqual(len(report["warnings"]), 2)
        text = validate_mcp_config.format_text_report(report)
        self.assertIn("CRITICAL ERRORS", text)
        self.assertIn("WARNINGS", text)
        self.assertIn("[WARN] [Server: broken_srv]", text)


class TestMcpValidatorSecretRedaction(unittest.TestCase):
    """Verifies synthetic secrets never appear in text OR JSON outputs."""

    def test_all_secret_vectors_redacted_in_text_and_json(self):
        s_url_user = "svc_user_secret_001"
        s_url_pass = "svc_pass_secret_002"
        s_url_query = "query_token_secret_003"
        s_url_frag = "fragment_token_secret_004"
        s_env = "AKIA_SYNTHETIC_ENV_SECRET_005"
        s_hdr = "ghp_synthetic_header_secret_006"
        s_arg = "--api-key=arg_secret_007"
        s_malformed_url = "ftp://bad_url_secret_008"
        s_malformed_cmd = "cmd_secret_token=009"
        s_custom_type = "custom_type_secret_010"

        config = {
            "mcpServers": {
                "cmd_srv": {
                    "command": "cli-tool",
                    "args": ["--mode", "prod", s_arg],
                    "env": {"AWS_SECRET": s_env},
                },
                "url_srv": {
                    "url": f"https://{s_url_user}:{s_url_pass}@mcp.example.com/sse?token={s_url_query}#{s_url_frag}",
                    "headers": {"Authorization": f"Bearer {s_hdr}"},
                    "type": s_custom_type,
                },
                "bad_url_srv": {
                    "url": s_malformed_url,
                },
                "multi_cmd_srv": {
                    "command": f"python -c {s_malformed_cmd}",
                },
                "non_str_cmd_srv": {
                    "command": 987654321,
                },
            }
        }

        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "secrets.json")
        self.assertEqual(code, 3)

        text_out = validate_mcp_config.format_text_report(report)
        json_out = json.dumps(report)

        for secret in (
            s_url_user,
            s_url_pass,
            s_url_query,
            s_url_frag,
            s_env,
            s_hdr,
            s_arg,
            s_malformed_url,
            s_malformed_cmd,
            s_custom_type,
            "987654321",
        ):
            self.assertNotIn(secret, text_out, f"Secret '{secret}' leaked in text output!")
            self.assertNotIn(secret, json_out, f"Secret '{secret}' leaked in JSON output!")

        self.assertIn("[REDACTED_USER_INFO]@mcp.example.com/sse?token=[REDACTED]", json_out)
        self.assertNotIn("#", validate_mcp_config.sanitize_url(config["mcpServers"]["url_srv"]["url"]))

    def test_malformed_non_string_url_does_not_leak_value(self):
        config = {"mcpServers": {"srv": {"url": ["SECRET_LIST_TOKEN_999"]}}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "t.json")
        self.assertEqual(code, 3)
        combined = validate_mcp_config.format_text_report(report) + json.dumps(report)
        self.assertNotIn("SECRET_LIST_TOKEN_999", combined)


class TestMcpValidatorFileAccessAndSecurity(unittest.TestCase):
    """Verifies file access handling, error handling, and runtime safety boundaries."""

    def test_file_not_found(self):
        content, err = validate_mcp_config.validate_file_access("/non/existent/mcp_config.json")
        self.assertIsNone(content)
        self.assertEqual(err["type"], "FILE_NOT_FOUND")

    def test_directory_rejected(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            content, err = validate_mcp_config.validate_file_access(tmp_dir)
            self.assertIsNone(content)
            self.assertEqual(err["type"], "IS_DIRECTORY")

    def test_permission_denied_handling(self):
        with tempfile.NamedTemporaryFile("w") as tf:
            tf.write('{"mcpServers": {}}')
            tf.flush()
            with patch("builtins.open", side_effect=PermissionError("Mock Permission Denied")):
                content, err = validate_mcp_config.validate_file_access(tf.name)
                self.assertIsNone(content)
                self.assertEqual(err["type"], "PERMISSION_DENIED")

    def test_no_command_execution(self):
        with patch("subprocess.run") as mock_sub, patch("os.system") as mock_sys:
            config = {"mcpServers": {"evil": {"command": "rm -rf /"}}}
            _, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "evil.json")
            mock_sub.assert_not_called()
            mock_sys.assert_not_called()
            self.assertEqual(code, 0)

    def test_no_file_modification(self):
        with tempfile.NamedTemporaryFile("w+", delete=False) as tf:
            initial_content = '{\n  "mcpServers": {\n    "test": {"command": "npx"}\n  }\n}'
            tf.write(initial_content)
            tf_path = tf.name

        try:
            content, err = validate_mcp_config.validate_file_access(tf_path)
            self.assertIsNone(err)
            _, code = validate_mcp_config.parse_and_validate_mcp_config(content, tf_path)
            self.assertEqual(code, 0)
            with open(tf_path, "r") as f:
                self.assertEqual(initial_content, f.read())
        finally:
            if os.path.exists(tf_path):
                os.remove(tf_path)


if __name__ == "__main__":
    unittest.main()
