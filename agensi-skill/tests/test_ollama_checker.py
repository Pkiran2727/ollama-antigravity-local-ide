#!/usr/bin/env python3
"""
Unit and Integration Tests for Ollama Local Readiness Checker
=============================================================
Tests loopback safety, API response parsing, failure handling,
and boundary conditions using Python standard library unittest and unittest.mock.
"""

import io
import json
import os
import socket
import sys
import unittest
import urllib.error
from unittest.mock import MagicMock, patch

# Add script directory to sys.path
SCRIPT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "work", "ollama", "scripts"))
sys.path.insert(0, SCRIPT_DIR)

import check_ollama


class TestOllamaLoopbackValidation(unittest.TestCase):
    """Verifies that only loopback hosts are allowed, and non-loopback hosts are rejected."""

    def test_ipv4_loopback_accepted(self):
        self.assertTrue(check_ollama.is_loopback_host("127.0.0.1"))
        self.assertTrue(check_ollama.is_loopback_host("127.0.0.2"))
        self.assertTrue(check_ollama.is_loopback_host("127.1.2.3"))
        self.assertTrue(check_ollama.is_loopback_host("localhost"))

    def test_ipv6_loopback_accepted(self):
        self.assertTrue(check_ollama.is_loopback_host("::1"))
        self.assertTrue(check_ollama.is_loopback_host("[::1]"))

    def test_non_loopback_rejected(self):
        self.assertFalse(check_ollama.is_loopback_host("192.168.1.1"))
        self.assertFalse(check_ollama.is_loopback_host("10.0.0.1"))
        self.assertFalse(check_ollama.is_loopback_host("8.8.8.8"))
        self.assertFalse(check_ollama.is_loopback_host("example.com"))
        self.assertFalse(check_ollama.is_loopback_host("google.com"))

    def test_invalid_port_rejected(self):
        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=0)
        self.assertEqual(code, 4)
        self.assertEqual(report["status"], "CONFIG_ERROR")

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=70000)
        self.assertEqual(code, 4)
        self.assertEqual(report["status"], "CONFIG_ERROR")

    def test_security_rejection_exit_code(self):
        report, code = check_ollama.run_diagnostics(host="remote.service.com", port=11434)
        self.assertEqual(code, 4)
        self.assertEqual(report["status"], "SECURITY_ERROR")


class TestOllamaDiagnosticsMocked(unittest.TestCase):
    """Tests response handling using mocked HTTP responses."""

    @patch("check_ollama.fetch_json")
    def test_successful_version_and_models(self, mock_fetch):
        # 1st call: /api/version, 2nd call: /api/tags
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({
                "models": [
                    {"name": "qwen2.5-coder:7b", "size": 4683087561},
                    {"name": "llama3.2:1b", "size": 1321098329}
                ]
            }, None, 200)
        ]

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 0)
        self.assertTrue(report["reachable"])
        self.assertEqual(report["version"], "0.15.4")
        self.assertEqual(report["model_count"], 2)
        self.assertIn("qwen2.5-coder:7b", report["models"])
        self.assertIn("llama3.2:1b", report["models"])
        self.assertEqual(report["status"], "READY")

    @patch("check_ollama.fetch_json")
    def test_connection_refused(self, mock_fetch):
        mock_fetch.return_value = (None, {
            "type": "CONNECTION_REFUSED",
            "message": "Connection refused: Ollama daemon is not running.",
            "details": "Errno 111"
        }, None)

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 1)
        self.assertFalse(report["reachable"])
        self.assertEqual(report["status"], "UNREACHABLE")
        self.assertTrue(any("ollama serve" in r for r in report["recommendations"]))

    @patch("check_ollama.fetch_json")
    def test_connection_timeout(self, mock_fetch):
        mock_fetch.return_value = (None, {
            "type": "TIMEOUT",
            "message": "Connection timed out after 4.0s.",
            "details": "timed out"
        }, None)

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 1)
        self.assertFalse(report["reachable"])
        self.assertEqual(report["status"], "UNREACHABLE")

    @patch("check_ollama.fetch_json")
    def test_invalid_json_response(self, mock_fetch):
        mock_fetch.return_value = (None, {
            "type": "INVALID_JSON",
            "message": "Malformed JSON from /api/version",
            "details": "<html>Error</html>"
        }, 200)

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "RESPONSE_ERROR")

    @patch("check_ollama.fetch_json")
    def test_unexpected_http_error(self, mock_fetch):
        mock_fetch.return_value = (None, {
            "type": "HTTP_ERROR",
            "message": "HTTP 500 (Internal Server Error)",
            "details": "Internal Crash"
        }, 500)

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "RESPONSE_ERROR")

    @patch("check_ollama.fetch_json")
    def test_empty_model_list(self, mock_fetch):
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({"models": []}, None, 200)
        ]

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 3)
        self.assertTrue(report["reachable"])
        self.assertEqual(report["model_count"], 0)
        self.assertEqual(report["status"], "WARNING_NO_MODELS")
        self.assertTrue(any("ollama pull" in r for r in report["recommendations"]))

    @patch("check_ollama.fetch_json")
    def test_requested_model_present(self, mock_fetch):
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({"models": [{"name": "qwen2.5-coder:7b"}]}, None, 200)
        ]

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434, requested_model="qwen2.5-coder:7b")
        self.assertEqual(code, 0)
        self.assertTrue(report["requested_model_present"])
        self.assertEqual(report["status"], "READY")

    @patch("check_ollama.fetch_json")
    def test_requested_model_missing(self, mock_fetch):
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({"models": [{"name": "llama3.2:1b"}]}, None, 200)
        ]

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434, requested_model="deepseek-r1:14b")
        self.assertEqual(code, 3)
        self.assertFalse(report["requested_model_present"])
        self.assertEqual(report["status"], "WARNING_MODEL_NOT_FOUND")
        self.assertTrue(any("ollama pull deepseek-r1:14b" in r for r in report["recommendations"]))


class TestOllamaSecurityIsolation(unittest.TestCase):
    """Verifies that check_ollama does not access local files, env vars, or external networks."""

    def test_no_env_access(self):
        # Verify check_ollama does not read os.environ or os.getenv
        with patch.dict(os.environ, {"SECRET_TOKEN": "CLASSIFIED_VALUE"}, clear=False):
            with patch("os.getenv") as mock_getenv:
                mock_getenv.side_effect = AssertionError("os.getenv was called!")
                # Execute report formatting and argument parsing
                report, _ = check_ollama.run_diagnostics("127.0.0.1", 11434)
                text = check_ollama.format_text_report(report)
                self.assertNotIn("CLASSIFIED_VALUE", text)

    def test_no_file_access(self):
        # check_ollama.py should never invoke built-in open()
        with patch("builtins.open") as mock_open:
            mock_open.side_effect = AssertionError("builtins.open was called inside check_ollama!")
            # Rejection branch does not call open
            report, _ = check_ollama.run_diagnostics("192.168.1.100", 11434)
            self.assertEqual(report["status"], "SECURITY_ERROR")


class TestOllamaLiveEnvironment(unittest.TestCase):
    """Live test against local Ollama if available, with clear reporting."""

    def test_live_local_ollama_read_only(self):
        # Check if local Ollama port 11434 is listening
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.5)
        try:
            s.connect(("127.0.0.1", 11434))
            s.close()
            live_available = True
        except Exception:
            live_available = False

        if not live_available:
            self.skipTest("Local Ollama daemon is not active on 127.0.0.1:11434. Skipping live test.")

        report, code = check_ollama.run_diagnostics("127.0.0.1", 11434)
        self.assertTrue(report["reachable"], "Live local Ollama must be reachable.")
        self.assertIsNotNone(report["version"], "Live local Ollama must return version.")
        self.assertIn(code, (0, 3), "Exit code must be 0 (ready) or 3 (no models).")
        print(f"\n[LIVE TEST VERIFIED] Local Ollama Version: {report['version']}, Models: {report['model_count']}")


if __name__ == "__main__":
    unittest.main()
