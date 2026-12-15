# Incomplete: Power BI export

## Goal

Generate a preloaded PBIX that users can download and open with their data and dashboard ready, including for large, multi-format enterprise datasets.

## Current status

The export currently creates a PBIP project ZIP with staged CSV files, not a preloaded PBIX. It includes a Windows launcher to configure the data folder and may require a refresh or manual trust/custom visual prompts. The generated project has not been validated end to end in Power BI Desktop.

Streaming ingestion, background export jobs, and support for CSV, Excel, JSON/NDJSON and MCP sources have been added. Backend tests and the frontend build passed, and a synthetic 250,000-row staging test ran; these do not establish production readiness.

## Remaining work

- [ ] Establish a supported, reliable engine-backed way to produce a preloaded PBIX, including licensing and deployment requirements. Do not assume Power BI Desktop installation or pbi-tools alone provides this.
- [ ] Validate the complete download-and-open experience in Power BI Desktop: data, row counts, dates, relationships, visuals, and any refresh or trust prompts.
- [ ] Support genuinely large uploads. The current application limits uploads to five files of 20 MB each, and the API JSON body limit is 2 MB. Define and test practical file, row, memory, and concurrency limits.
- [ ] Replace in-memory jobs and local dataset storage with durable, owner-isolated infrastructure suitable for restarts and multiple instances. Include recovery, cleanup, and artifact retention.
- [ ] Review and test data integrity: sampled schema/type inference and coercion, fields appearing after the JSON sample, deduplication limits, long calendar ranges, and skipped or failed sources. Surface failures instead of silently producing incomplete exports.
- [ ] Harden MCP access against SSRF, including DNS rebinding: checking resolved addresses without pinning the connection may not be sufficient. Review redirects and network restrictions.
- [ ] Benchmark realistic enterprise datasets and concurrent exports across supported formats, and document validated limits and operational requirements.

Do not describe the export as a preloaded PBIX or production-ready until these requirements have been implemented and verified.
