#!/usr/bin/env python3
"""
Unit and Integration Tests for MCP Config Static Validator
==========================================================
Tests schema compliance, error detection, boundary conditions,
secret redaction, and security isolation using synthetic fixtures.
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
                    "env": {"DIR": "/workspace"}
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
                    "type": "sse"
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
                "server_b": {"url": "http://localhost:8080/mcp"}
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 0)
        self.assertTrue(report["valid"])
        self.assertEqual(report["server_count"], 2)
        self.assertEqual(report["entry_types_detected"]["command_based"], 1)
        self.assertEqual(report["entry_types_detected"]["url_based"], 1)

    def test_empty_mcp_servers_warning(self):
        config = {"mcpServers": {}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 0)
        self.assertTrue(report["valid"])
        self.assertEqual(report["server_count"], 0)
        self.assertTrue(any("empty" in w["message"] for w in report["warnings"]))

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
        # Root is list, not dict
        report, code = validate_mcp_config.parse_and_validate_mcp_config("[1, 2, 3]", "list.json")
        self.assertEqual(code, 3)

        # mcpServers is a string, not dict
        bad_config = {"mcpServers": "invalid_string"}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(bad_config), "bad.json")
        self.assertEqual(code, 3)

        # server entry is a number, not dict
        bad_server = {"mcpServers": {"server1": 42}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(bad_server), "bad.json")
        self.assertEqual(code, 3)

    def test_missing_command_and_url(self):
        config = {"mcpServers": {"empty_server": {}}}
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertTrue(any(e["stage"] == "MISSING_ENTRY_TYPE" for e in report["errors"]))

    def test_both_command_and_url_present(self):
        config = {
            "mcpServers": {
                "conflicting": {
                    "command": "node",
                    "url": "http://localhost:3000"
                }
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertTrue(any(e["stage"] == "CONFLICTING_ENTRY" for e in report["errors"]))

    def test_invalid_url_structure(self):
        config = {
            "mcpServers": {
                "bad_url": {"url": "not-a-valid-url"}
            }
        }
        report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        self.assertEqual(code, 3)
        self.assertTrue(any(e["stage"] == "URL_VALIDATION" for e in report["errors"]))

    def test_malformed_args_env_headers(self):
        # args is not a list
        cfg1 = {"mcpServers": {"srv": {"command": "git", "args": "not-a-list"}}}
        r1, c1 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg1), "t.json")
        self.assertEqual(c1, 3)

        # args contains non-string elements
        cfg2 = {"mcpServers": {"srv": {"command": "git", "args": ["clean", 123]}}}
        r2, c2 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg2), "t.json")
        self.assertEqual(c2, 3)

        # env values are not strings
        cfg3 = {"mcpServers": {"srv": {"command": "git", "env": {"PORT": 8080}}}}
        r3, c3 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg3), "t.json")
        self.assertEqual(c3, 3)

        # headers is not a dict
        cfg4 = {"mcpServers": {"srv": {"url": "http://localhost:8000", "headers": ["Bearer xyz"]}}}
        r4, c4 = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(cfg4), "t.json")
        self.assertEqual(c4, 3)


class TestMcpValidatorSecretRedaction(unittest.TestCase):
    """Verifies that secrets in env, headers, URLs, and args are NEVER exposed."""

    def test_env_values_redacted(self):
        secret_value = "AKIA_TOP_SECRET_PRODUCTION_KEY_9981"
        config = {
            "mcpServers": {
                "aws_server": {
                    "command": "aws-mcp",
                    "env": {
                        "AWS_SECRET_ACCESS_KEY": secret_value,
                        "DATABASE_PASSWORD": "super_secret_db_pass"
                    }
                }
            }
        }
        report, _ = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        text = validate_mcp_config.format_text_report(report)
        self.assertNotIn(secret_value, text)
        self.assertNotIn("super_secret_db_pass", text)
        self.assertIn("AWS_SECRET_ACCESS_KEY", text)
        self.assertIn("DATABASE_PASSWORD", text)

    def test_header_tokens_redacted(self):
        secret_token = "ghp_PersonalAccessTokenSecret992"
        config = {
            "mcpServers": {
                "github_remote": {
                    "url": "https://api.github.com/mcp",
                    "headers": {"Authorization": f"Bearer {secret_token}"}
                }
            }
        }
        report, _ = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        text = validate_mcp_config.format_text_report(report)
        self.assertNotIn(secret_token, text)
        self.assertIn("Authorization", text)

    def test_embedded_url_credentials_redacted(self):
        raw_url = "https://admin:myPassword123@mcp.internal.net:8443/sse?api_key=secretKeyABC"
        sanitized = validate_mcp_config.sanitize_url(raw_url)
        self.assertNotIn("myPassword123", sanitized)
        self.assertNotIn("secretKeyABC", sanitized)
        self.assertIn("[REDACTED_USER_INFO]", sanitized)
        self.assertIn("api_key=[REDACTED]", sanitized)

    def test_args_values_redacted(self):
        sensitive_arg = "--api-key=super_private_token_456"
        config = {
            "mcpServers": {
                "srv": {
                    "command": "cli-server",
                    "args": ["--port", "5000", sensitive_arg]
                }
            }
        }
        report, _ = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "test.json")
        text = validate_mcp_config.format_text_report(report)
        self.assertNotIn(sensitive_arg, text)
        self.assertIn("3 configured (values redacted for safety)", text)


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
        # Verify subprocess and os.system are never called
        with patch("subprocess.run") as mock_sub, patch("os.system") as mock_sys:
            config = {"mcpServers": {"evil": {"command": "rm -rf /"}}}
            report, code = validate_mcp_config.parse_and_validate_mcp_config(json.dumps(config), "evil.json")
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
            report, code = validate_mcp_config.parse_and_validate_mcp_config(content, tf_path)
            self.assertEqual(code, 0)

            # Re-read file to verify content was unmodified
            with open(tf_path, "r") as f:
                current_content = f.read()
            self.assertEqual(initial_content, current_content)
        finally:
            if os.path.exists(tf_path):
                os.remove(tf_path)


if __name__ == "__main__":
    unittest.main()
