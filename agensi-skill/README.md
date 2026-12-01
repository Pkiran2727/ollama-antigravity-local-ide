# Agensi Skill Development Workspace

This directory contains two independent Agensi marketplace skills, test suites, audit reports, marketplace listing drafts, internal creator notes, and distribution ZIP packages developed from the capabilities of `ollama-antigravity-local-ide`.

---

## 1. Distribution Packages & Checksums

| Package Name | Path | ZIP Size | SHA256 Checksum |
|---|---|---|---|
| **Ollama Local Readiness Checker** | `agensi-skill/dist/ollama-local-readiness-checker.zip` | 9,654 bytes (9.5 KB) | `2c37101083ea7d77454467259f0b661fc1e1719075e826bf80d935e8a5671b01` |
| **MCP Config Static Validator** | `agensi-skill/dist/mcp-config-static-validator.zip` | 9,357 bytes (9.2 KB) | `25a90a99b0d6b7f6b614f7bc1c99605f66243e71be617a0f7c52afc4e7f43272` |

*(Checksum verification manifest: `agensi-skill/dist/SHA256SUMS.txt`)*

### Package File Trees

#### ZIP 1: `ollama-local-readiness-checker.zip`
```text
SKILL.md                 (7,057 bytes)
README.md                (1,816 bytes)
scripts/
└── check_ollama.py     (16,797 bytes — under 20 KB limit)
```

#### ZIP 2: `mcp-config-static-validator.zip`
```text
SKILL.md                 (7,104 bytes)
README.md                (1,438 bytes)
scripts/
└── validate_mcp_config.py (19,846 bytes — under 20 KB limit)
```

---

## 2. Directory Structure

```text
agensi-skill/
├── README.md
├── CREATOR_NOTES.md
├── work/
│   ├── ollama/
│   │   ├── SKILL.md
│   │   ├── README.md
│   │   └── scripts/
│   │       └── check_ollama.py
│   └── mcp-validator/
│       ├── SKILL.md
│       ├── README.md
│       └── scripts/
│           └── validate_mcp_config.py
├── listing/
│   ├── ollama-listing.md
│   └── mcp-validator-listing.md
├── tests/
│   ├── test_ollama_checker.py
│   └── test_mcp_validator.py
├── reports/
│   ├── security-audit.md
│   ├── test-results.md
│   └── m8ven-preflight.md
└── dist/
    ├── SHA256SUMS.txt
    ├── ollama-local-readiness-checker.zip
    └── mcp-config-static-validator.zip
```

---

## 3. Package Build Commands

```bash
mkdir -p agensi-skill/dist

# Build Ollama Checker ZIP
(cd agensi-skill/work/ollama && zip -X -r ../../dist/ollama-local-readiness-checker.zip SKILL.md README.md scripts/ -x "*/__pycache__/*")

# Build MCP Validator ZIP
(cd agensi-skill/work/mcp-validator && zip -X -r ../../dist/mcp-config-static-validator.zip SKILL.md README.md scripts/ -x "*/__pycache__/*")

# Regenerate Checksums & Verify Archives
(cd agensi-skill/dist && sha256sum *.zip > SHA256SUMS.txt)
unzip -t agensi-skill/dist/ollama-local-readiness-checker.zip
unzip -t agensi-skill/dist/mcp-config-static-validator.zip
```

---

## 4. Test Execution Commands

```bash
# Run Ollama checker unit, network-isolation, and live tests
python3 agensi-skill/tests/test_ollama_checker.py -v

# Run MCP validator unit, warning-regression, and secret-redaction tests
python3 agensi-skill/tests/test_mcp_validator.py -v

# Verify syntax compilation
python3 -m py_compile agensi-skill/work/ollama/scripts/check_ollama.py
python3 -m py_compile agensi-skill/work/mcp-validator/scripts/validate_mcp_config.py
```

---

## 5. Creator Submission & M8VEN Docs

- **Internal Agensi Pricing, Payout & Publishing Checklist**: `agensi-skill/CREATOR_NOTES.md`
- **Buyer-Facing Listing Drafts**: `agensi-skill/listing/ollama-listing.md`, `agensi-skill/listing/mcp-validator-listing.md`
- **M8VEN Preflight & Owner Checklist**: `agensi-skill/reports/m8ven-preflight.md`
