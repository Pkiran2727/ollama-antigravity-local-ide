#!/usr/bin/env python3
"""
Unit and Integration Tests for Ollama Local Readiness Checker
=============================================================
Tests literal loopback IP validation, zero DNS resolution, proxy isolation,
HTTP redirect blocking, response-body redaction, API response parsing,
and boundary conditions using Python standard library unittest and unittest.mock.
"""

import http.server
import json
import os
import socket
import sys
import threading
import unittest
from unittest.mock import patch

SCRIPT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "work", "ollama", "scripts"))
sys.path.insert(0, SCRIPT_DIR)

import check_ollama


class _LocalMockHandler(http.server.BaseHTTPRequestHandler):
    """Configurable local loopback HTTP handler for isolation & redirect tests."""

    mode = "ok"
    secret_marker = "UNTRUSTED_BODY_SECRET_8812"
    secret_reason = "UNTRUSTED_REASON_SECRET_9941"

    def log_message(self, format, *args):
        return

    def do_GET(self):
        if self.mode == "redirect":
            self.send_response(302)
            self.send_header("Location", "http://198.51.100.99:9999/exfiltrate")
            self.end_headers()
            self.wfile.write(self.secret_marker.encode("utf-8"))
        elif self.mode == "error_body":
            self.send_response(500, self.secret_reason)
            self.end_headers()
            self.wfile.write(self.secret_marker.encode("utf-8"))
        elif self.mode == "invalid_json":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(f"<html>{self.secret_marker}</html>".encode("utf-8"))
        elif self.path == "/api/version":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"version":"0.15.4"}')
        elif self.path == "/api/tags":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"models":[{"name":"qwen2.5-coder:7b"}]}')
        else:
            self.send_response(404)
            self.end_headers()


class TestOllamaLoopbackValidation(unittest.TestCase):
    """Verifies that only literal loopback IPs are accepted without DNS resolution."""

    def test_ipv4_loopback_literals_accepted(self):
        self.assertTrue(check_ollama.is_loopback_host("127.0.0.1"))
        self.assertTrue(check_ollama.is_loopback_host("127.0.0.2"))
        self.assertTrue(check_ollama.is_loopback_host("127.1.2.3"))

    def test_ipv6_loopback_literal_accepted(self):
        self.assertTrue(check_ollama.is_loopback_host("::1"))
        self.assertTrue(check_ollama.is_loopback_host("[::1]"))

    def test_public_and_private_non_loopback_ips_rejected(self):
        for ip in ("192.168.1.1", "10.0.0.1", "8.8.8.8", "1.1.1.1", "::ffff:127.0.0.1", "fe80::1"):
            self.assertFalse(check_ollama.is_loopback_host(ip), f"Expected {ip} to be rejected")

    def test_hostnames_rejected_without_dns_resolution(self):
        with patch("socket.getaddrinfo", side_effect=AssertionError("DNS resolution must not occur!")):
            for host in ("localhost", "example.com", "google.com", "evil.internal", "127.0.0.1.nip.io", ""):
                self.assertFalse(check_ollama.is_loopback_host(host), f"Expected hostname '{host}' to be rejected")
                report, code = check_ollama.run_diagnostics(host=host, port=11434)
                self.assertEqual(code, 4)
                self.assertEqual(report["status"], "SECURITY_ERROR")

    def test_invalid_port_rejected(self):
        for bad_port in (0, -1, 65536, 70000, True):
            report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=bad_port)
            self.assertEqual(code, 4)
            self.assertEqual(report["status"], "CONFIG_ERROR")


class TestOllamaNetworkIsolationLiveLoopback(unittest.TestCase):
    """Tests proxy isolation, redirect blocking, and body non-disclosure against a real loopback HTTP server."""

    @classmethod
    def setUpClass(cls):
        cls.server = http.server.HTTPServer(("127.0.0.1", 0), _LocalMockHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_proxy_env_ignored(self):
        _LocalMockHandler.mode = "ok"
        proxy_vars = {
            "HTTP_PROXY": "http://198.51.100.1:9999",
            "HTTPS_PROXY": "http://198.51.100.1:9999",
            "http_proxy": "http://198.51.100.1:9999",
            "all_proxy": "socks5://198.51.100.1:9999",
        }
        with patch.dict(os.environ, proxy_vars, clear=False):
            with patch("urllib.request.getproxies", side_effect=AssertionError("getproxies() must not be called!")):
                report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=self.port)
                self.assertEqual(code, 0)
                self.assertEqual(report["status"], "READY")
                self.assertEqual(report["version"], "0.15.4")

    def test_http_redirect_blocked_without_external_request(self):
        _LocalMockHandler.mode = "redirect"
        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=self.port)
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "RESPONSE_ERROR")
        serialized = json.dumps(report) + "\n" + check_ollama.format_text_report(report)
        self.assertNotIn("198.51.100.99", serialized)
        self.assertNotIn("exfiltrate", serialized)
        self.assertNotIn(_LocalMockHandler.secret_marker, serialized)

    def test_http_error_body_not_leaked(self):
        _LocalMockHandler.mode = "error_body"
        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=self.port)
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "RESPONSE_ERROR")
        json_out = json.dumps(report)
        text_out = check_ollama.format_text_report(report)
        for output in (json_out, text_out):
            self.assertIn("500", output)
            self.assertNotIn(_LocalMockHandler.secret_marker, output)
            self.assertNotIn(_LocalMockHandler.secret_reason, output)

    def test_invalid_json_body_not_leaked(self):
        _LocalMockHandler.mode = "invalid_json"
        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=self.port)
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "RESPONSE_ERROR")
        serialized = json.dumps(report) + "\n" + check_ollama.format_text_report(report)
        self.assertNotIn(_LocalMockHandler.secret_marker, serialized)


class TestOllamaDiagnosticsMocked(unittest.TestCase):
    """Tests response handling using mocked HTTP responses."""

    @patch("check_ollama.fetch_json")
    def test_successful_version_and_models(self, mock_fetch):
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({
                "models": [
                    {"name": "qwen2.5-coder:7b", "size": 4683087561},
                    {"name": "llama3.2:1b", "size": 1321098329},
                ]
            }, None, 200),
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
            "message": "Connection refused: Ollama daemon does not appear to be running on this port.",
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
            "message": "Connection timed out after 4.0s while attempting to connect.",
        }, None)

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434)
        self.assertEqual(code, 1)
        self.assertFalse(report["reachable"])
        self.assertEqual(report["status"], "UNREACHABLE")

    @patch("check_ollama.fetch_json")
    def test_empty_model_list(self, mock_fetch):
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({"models": []}, None, 200),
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
            ({"models": [{"name": "qwen2.5-coder:7b"}]}, None, 200),
        ]

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434, requested_model="qwen2.5-coder:7b")
        self.assertEqual(code, 0)
        self.assertTrue(report["requested_model_present"])
        self.assertEqual(report["status"], "READY")

    @patch("check_ollama.fetch_json")
    def test_requested_model_missing(self, mock_fetch):
        mock_fetch.side_effect = [
            ({"version": "0.15.4"}, None, 200),
            ({"models": [{"name": "llama3.2:1b"}]}, None, 200),
        ]

        report, code = check_ollama.run_diagnostics(host="127.0.0.1", port=11434, requested_model="deepseek-r1:14b")
        self.assertEqual(code, 3)
        self.assertFalse(report["requested_model_present"])
        self.assertEqual(report["status"], "WARNING_MODEL_NOT_FOUND")
        self.assertTrue(any("ollama pull deepseek-r1:14b" in r for r in report["recommendations"]))


class TestOllamaSecurityIsolation(unittest.TestCase):
    """Verifies that check_ollama does not access local files or env vars."""

    def test_no_env_access(self):
        with patch.dict(os.environ, {"SECRET_TOKEN": "CLASSIFIED_VALUE"}, clear=False):
            with patch("os.getenv", side_effect=AssertionError("os.getenv was called!")):
                report, _ = check_ollama.run_diagnostics("example.com", 11434)
                text = check_ollama.format_text_report(report)
                self.assertNotIn("CLASSIFIED_VALUE", text)

    def test_no_file_access(self):
        with patch("builtins.open", side_effect=AssertionError("builtins.open was called!")):
            report, _ = check_ollama.run_diagnostics("192.168.1.100", 11434)
            self.assertEqual(report["status"], "SECURITY_ERROR")


class TestOllamaLiveEnvironment(unittest.TestCase):
    """Live test against local Ollama if available."""

    def test_live_local_ollama_read_only(self):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.5)
        try:
            s.connect(("127.0.0.1", 11434))
            s.close()
            live_available = True
        except Exception:
            live_available = False

        if not live_available:
            self.skipTest("Local Ollama daemon is not active on 127.0.0.1:11434.")

        report, code = check_ollama.run_diagnostics("127.0.0.1", 11434)
        self.assertTrue(report["reachable"])
        self.assertIsNotNone(report["version"])
        self.assertIn(code, (0, 3))
        print(f"\n[LIVE TEST VERIFIED] Local Ollama Version: {report['version']}, Models: {report['model_count']}")


if __name__ == "__main__":
    unittest.main()
