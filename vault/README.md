# FinVault Protected GitHub Sync Vault

## AI Assistant Guardrail Notice
`financial_vault.json` is a user-governed, **unencrypted** canonical index designed to be synced to GitHub so external applications can download and query archived SEC filings and investor presentations.

- **DO NOT** modify, overwrite, reformat, or prune `vault/financial_vault.json` automatically or proactively.
- Mutations to this file require explicit user action inside the FinVault Factory UI (or explicit user confirmation) to unlock and seal the SHA-256 checksum.

## External App Usage
1. Fetch `https://raw.githubusercontent.com/<user>/<repo>/<branch>/vault/financial_vault.json`
2. Parse `records[]` for `ticker`, `market`, `docType`, `fiscalYear`, `fiscalPeriod`, `archiveRelativePath`, `contentSha256`, and `searchableExcerpt`.
3. Download raw archived files via `archive/<archiveRelativePath>` or full extracted text via `archive/<textIndexRelativePath>`.
