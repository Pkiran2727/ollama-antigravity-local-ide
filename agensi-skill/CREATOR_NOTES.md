# Agensi Internal Creator Notes & Submission Guide

*Internal creator documentation — do NOT copy into buyer-facing marketplace descriptions.*

---

## 1. Recommended Initial Pricing Strategy

- **Listing 1 — Ollama Local Readiness Checker**: **$5.00 USD (One-time purchase)**, no recurring subscription.
- **Listing 2 — MCP Config Static Validator**: **$5.00 USD (One-time purchase)**, no recurring subscription.

### Pricing & Payout Mechanics (Owner Review Required)
- **Platform Fee & Net Split**: Agensi retains **30%** of the net sale price; the creator receives **70%** of the net sale price (excluding VAT). At $5.00, creator net before VAT/payment fees is $3.50.
- **Buyer Payment Options**:
  - One-time skills priced at **$5.00 or higher** support both card checkout and buyer balance.
  - Listings priced below $5.00 require buyer balance.
- **Payout Methods**:
  - Paid listings require an enabled payout method.
  - Agensi documentation lists **Stripe Connect** for supported regions and **Zoneless** (USDC on Solana) for other regions.
  - **India is not in Agensi's listed Stripe Connect regions.**
- **Owner Action**: Personally verify payout onboarding, identity verification, currency/wallet setup, and local tax/compliance obligations before activating paid sales. Do not connect payout accounts until reviewed.

---

## 2. Packaging & Verification Checklist

The two products must remain **two independent listings** with **two independent ZIP files**:

1. `agensi-skill/dist/ollama-local-readiness-checker.zip`
   - Contains: `SKILL.md`, `README.md`, `scripts/check_ollama.py`
   - Script size limit: `< 20 KB`
   - Package size limit: `< 50 MB`
2. `agensi-skill/dist/mcp-config-static-validator.zip`
   - Contains: `SKILL.md`, `README.md`, `scripts/validate_mcp_config.py`
   - Script size limit: `< 20 KB`
   - Package size limit: `< 50 MB`

---

## 3. Manual Publishing Checklist (Agensi Creator Studio)

1. Sign in to Agensi in your browser.
2. Enable **Creator Mode** under **Dashboard -> Settings**.
3. Complete your creator profile details.
4. Open **Creator Studio**.
5. **Submit Product 1 (`Ollama Local Readiness Checker`)**:
   - Upload `agensi-skill/dist/ollama-local-readiness-checker.zip`.
   - Copy buyer-facing fields from `agensi-skill/listing/ollama-listing.md`.
   - Confirm detected permissions match **local loopback network only** (no file access, no shell commands).
   - Set recommended price (**$5.00 one-time**) once payout setup is complete.
   - Add optional 1:1 logo/icon and preview screenshots if desired.
   - Review desktop and mobile previews, then save and submit.
6. **Submit Product 2 (`MCP Config Static Validator`)**:
   - Upload `agensi-skill/dist/mcp-config-static-validator.zip`.
   - Copy buyer-facing fields from `agensi-skill/listing/mcp-validator-listing.md`.
   - Confirm detected permissions match **single-file read-only access** (no network access, no command execution).
   - Set recommended price (**$5.00 one-time**) once payout setup is complete.
   - Review desktop and mobile previews, then save and submit.
7. Monitor Agensi's automated security scan and human review queue in Creator Studio, and address any review feedback if requested.

*(Note: Neither product has been submitted or approved by Agensi yet.)*
