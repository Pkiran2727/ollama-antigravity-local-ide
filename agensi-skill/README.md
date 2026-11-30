# Agensi Skill Development Workspace

This directory contains the independent marketplace skills, test suites, audit reports, marketplace listings, and distribution packages developed from the capabilities of `ollama-antigravity-local-ide`.

---

## 1. Distribution Packages & Checksums

| Package Name | Path | Size | SHA256 Checksum |
|---|---|---|---|
| **Ollama Local Readiness Checker** | `agensi-skill/dist/ollama-local-readiness-checker.zip` | 8.8 KB | `da76d56d9bb4c2734796efe2e7451c9697139b6588e8347fdc3b2ffd7f94b2e9` |
| **MCP Config Static Validator** | `agensi-skill/dist/mcp-config-static-validator.zip` | 8.8 KB | `8a36dd5bd9c5276e657f80371c21a732580e80dca409bc30dca1c98f6384853f` |

*(Checksum verification manifest: `agensi-skill/dist/SHA256SUMS.txt`)*

### Package File Trees

#### ZIP 1: `ollama-local-readiness-checker.zip`
```text
SKILL.md                 (6,453 bytes)
README.md                (1,449 bytes)
scripts/
└── check_ollama.py     (15,304 bytes — under 20 KB limit)
```

#### ZIP 2: `mcp-config-static-validator.zip`
```text
SKILL.md                 (6,486 bytes)
README.md                (1,438 bytes)
scripts/
└── validate_mcp_config.py (18,738 bytes — under 20 KB limit)
```

---

## 2. Directory Structure

```text
agensi-skill/
├── README.md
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

To re-package the independent ZIP distributions from source:

```bash
mkdir -p agensi-skill/dist

# Build Ollama Checker ZIP
cd agensi-skill/work/ollama
zip -X -r ../../dist/ollama-local-readiness-checker.zip SKILL.md README.md scripts/ -x "*/__pycache__/*"

# Build MCP Validator ZIP
cd ../mcp-validator
zip -X -r ../../dist/mcp-config-static-validator.zip SKILL.md README.md scripts/ -x "*/__pycache__/*"

# Regenerate Checksums
cd ../../dist
sha256sum *.zip > SHA256SUMS.txt
```

---

## 4. Test Execution Commands

```bash
# Run Ollama checker unit & live tests
python3 agensi-skill/tests/test_ollama_checker.py -v

# Run MCP validator unit & security tests
python3 agensi-skill/tests/test_mcp_validator.py -v

# Verify syntax compilation
python3 -m py_compile agensi-skill/work/ollama/scripts/check_ollama.py
python3 -m py_compile agensi-skill/work/mcp-validator/scripts/validate_mcp_config.py
```

---

## 5. Agensi Manual Publishing Checklist (Owner Guide)

1. **Sign in to Agensi**: Access the Agensi creator portal using your authenticated account.
2. **Enable Creator Mode**: Go to **Dashboard → Settings** and toggle **Creator Mode** ON.
3. **Complete Creator Profile**: Fill in display name, bio, and creator details.
4. **Open Creator Studio**: Navigate to the publishing interface.
5. **Upload Package A**:
   - Upload `agensi-skill/dist/ollama-local-readiness-checker.zip`.
   - Copy fields from `agensi-skill/listing/ollama-listing.md`.
   - Verify detected permissions (Local Loopback Network only).
   - Set creator price recommendation: **$5.00 (One-time)**.
   - Review desktop/mobile preview and submit.
6. **Upload Package B**:
   - Upload `agensi-skill/dist/mcp-config-static-validator.zip`.
   - Copy fields from `agensi-skill/listing/mcp-validator-listing.md`.
   - Verify detected permissions (Local File Read only).
   - Set creator price recommendation: **$5.00 (One-time)**.
   - Review desktop/mobile preview and submit.
7. **Monitor Review**: Track the automated security scan and Agensi human review status in Creator Studio.

---

## 6. Pricing & Payout Information for the Repository Owner

- **Revenue Split**: Agensi retains a **30% platform fee**; the creator receives **70% of the net sale price** (excluding VAT and transaction fees).
- **Payment Tiers**: One-time skills priced at **$5.00 or higher** allow buyers to pay directly via credit card or account balance. Listings under $5.00 require buyer balance.
- **Payout Providers**:
  - Agensi documentation specifies **Stripe Connect** for supported regions and **Zoneless** (with USDC on Solana payouts) for other regions.
  - **India is currently not in the listed Stripe Connect regions** for direct bank transfers on Agensi.
- **Owner Due Diligence**: The repository owner must personally configure their payout method, complete identity verification, and evaluate local tax/compliance rules before enabling paid sales.
