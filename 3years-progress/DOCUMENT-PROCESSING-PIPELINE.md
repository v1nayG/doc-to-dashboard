# DocDash — Document Processing Pipeline (Dashboard Studio ingestion)

Design for how **user documents become DocDash dashboards**. This is the
Dashboard Studio / Datahouse path, not the Power BI automation path; the two
share Datahouse, the extraction workers, and the AI platform, but produce
different outputs (a `DashboardSpec` here; a TMDL/PBIR project there).
For user intent, review and approval at every stage, follow
[USER-DIRECTED-BUILD-WORKFLOW.md](./USER-DIRECTED-BUILD-WORKFLOW.md).

---

## 1. Current state (verified on `main`)

```text
Multer disk upload (≤5 × 20 MB)
  → ocrService.extractText()           # PDF/DOCX/PPTX/TXT/JSON → text; XLSX → "Sheet: …\n<csv>"; CSV → JSON text; images → Tesseract
  → aiService.extractDashboardData()   # ≤8k chars: TF-IDF RAG context → one LLM call
                                        # >8k chars: split into ≤4 sections → parallel LLM calls → chunkMerger
  → LLM returns { kpis[], charts[], tables[] } with values that are not independently verified
  → chunker + embeddings → vector store (for chat)
  → Document.dashboardData saved as an untyped blob
```

Problems this design fixes:

| Issue | Consequence |
|-------|-------------|
| Spreadsheets are flattened to text and may be filtered by TF-IDF | Source rows may be omitted from model context; totals and trends can be wrong |
| The LLM extracts or computes KPI/chart values without independent verification | Numbers may be wrong or vary between runs |
| One prompt for all document kinds | Bank statements, invoices, decks, reports, and datasets get the same treatment |
| No intermediate structured artifact | Nothing can be reused by Analyst, Power BI, reports; no lineage |
| Main UI uses synchronous uploads; optional async queue is in-process | Long requests can time out; queued work is not durable across restarts |

Design rule going forward: **AI reads, classifies, plans, and narrates;
deterministic code extracts, computes, and renders.**

---

## 2. Target pipeline (stages, owners, outputs)

```mermaid
flowchart LR
    U[Upload / email / WhatsApp / connector] --> S0[0 Intake]
    S0 --> S1[1 Classify]
    S1 -->|tabular| S2a[2a Table extraction]
    S1 -->|document| S2b[2b Layout + text extraction]
    S1 -->|scanned/image| S2c[2c OCR + layout]
    S2b --> S3[3 Structure recovery: tables, key-values, sections]
    S2c --> S3
    S2a --> S4[4 Normalize → Datahouse DatasetVersion]
    S3 --> S4
    S3 --> S5t[5t Text index: chunks + embeddings]
    S4 --> S5[5 Profile + relationships + quality]
    S5 --> S6[6 Dashboard planning]
    S5t --> S6
    S6 --> S7[7 Deterministic computation]
    S7 --> S8[8 Narrative + naming]
    S8 --> S9[9 Validate, persist, notify]
```

Each stage is a BullMQ job step on the `ingest` queue (AI steps on `ai`),
persisted as `Task` progress, resumable from the last completed stage, with
per-stage timeouts and artifacts (intermediate JSON/Parquet in `scratch` or
`lake`).

### Stage 0 — Intake
- Source: presigned multipart upload (P1 E1.3), email/WhatsApp attachment
  (P3/P4), connector pull (P4). Creates `SourceFile` (immutable, S3,
  checksum, mime sniffed by magic bytes), AV scan (P1 E1.14), dedupe by
  checksum per workspace (re-use prior extraction if identical).
- Output: `SourceFile`, `Task(ingest)`.

### Stage 1 — Classify
- Deterministic first: extension + magic bytes + quick probes (sheet count,
  page count, text layer presence, table density from pdfjs text positions,
  image-only pages).
- `DocumentKind` ∈ { `dataset` (CSV/XLSX/Parquet/JSON/NDJSON),
  `tabular_document` (PDF/DOCX with dominant tables, e.g. statements,
  invoices, price lists), `narrative_document` (reports, contracts,
  memos), `presentation` (PPTX/slide PDFs), `scanned` (image-only PDF,
  photos), `form` (key-value heavy), `mixed` }.
- AI assist only when probes are ambiguous: a `fast` model call on the first
  2 pages' text + layout summary → kind + domain hint (finance/sales/HR/ops/
  bank statement/invoice/…) + language. Cached by checksum.
- Output: `kind`, `domain`, `language`, `pageCount`, `hasTextLayer`.

### Stage 2 — Extraction (by kind)
- **2a Datasets**: streaming parsers → DuckDB → Parquet (P1 E1.5). XLSX:
  one dataset per sheet; header-row detection (first row with ≥ 60 % string
  cells followed by typed rows), merged-cell unrolling, multi-row header
  flattening, hidden sheets skipped by default, formulas → cached values,
  date serials → ISO. CSV: delimiter/encoding sniff, quoting repair, ragged
  row handling with a reject table.
- **2b Documents (text layer)**: pdfjs text with positions → lines/blocks
  by y-clustering; DOCX via mammoth + raw OOXML table parsing (tables as
  cells, not text); PPTX per slide with title/body/table shapes and chart
  parts (`chart*.xml` → series data as tables).
- **2c Scanned/images**: Tesseract (P1) with page segmentation; evaluate
  Amazon Textract / Azure Document Intelligence for tables and key-values
  behind a provider interface (ADR-0040, P2); vision-model fallback for
  charts/tables in images (P3 `image_analyze`).
- Output: `PageModel[]` (blocks with bbox, text, type ∈ heading/paragraph/
  table/figure/kv), plus raw tables.

### Stage 3 — Structure recovery
- Table reconstruction from positioned text: column boundary detection
  (x-gap clustering), row grouping, header inference, spanning cells,
  continuation across pages (same header → one table), totals-row detection
  (keep but flag), units/currency detection per column.
- Key-value extraction for forms/invoices (label: value pairs by proximity;
  domain templates for common documents: invoice, bank statement, payslip,
  P&L, balance sheet).
- Sectioning: heading hierarchy → sections; captions attached to tables/
  figures; page/sheet/slide locators preserved.
- AI assist (bounded): a `standard` model call per ambiguous table (≤ 50
  rows sample) to label columns/semantic roles (date, amount, debit/credit,
  category, id) and to confirm header rows — **never to produce values**.
- Output: `ExtractedTable[]` (rows + typed columns + confidence + locator),
  `KeyValue[]`, `Section[]`.

### Stage 4 — Normalize → Datahouse
- Preserve an unchanged extracted version first. User-directed selection and
  proposed transformations require review and approval before any
  potentially lossy change; previews disclose sample versus full-data scope.
- Every `ExtractedTable` with confidence ≥ threshold becomes a
  `DatasetVersion` (Parquet) in the project; low-confidence tables are kept
  as "candidate tables" the user can promote; key-values become a one-row
  dataset or document metadata.
- Cleaning as recorded DSL steps (P2 E2.4): number parsing (locales,
  parentheses negatives, thousands separators, %), date parsing with format
  inference per column, currency symbols → amount + currency column, blank/
  "—" → null, trailing totals removed into a `totals` sidecar, deduplication
  with report.
- Output: `DatasetRef[]` with lineage to `SourceFile` + locators.

### Stage 5 — Profile, relationships, quality
- DuckDB profiling (exact counts, distincts, min/max, quantiles, date
  coverage, candidate keys), relationship detection across tables from the
  same batch and existing project datasets, quality expectations proposed
  (P3 E3.10). Semantic roles per column (measure / dimension / date / id /
  text) from profile + Stage 3 labels.
- Text index: sections/paragraphs chunked with locators → embeddings →
  vector store (for chat and for narrative grounding).
- Output: `Profile`, `Relationship[]`, column roles, chunks.
- Detected relationships are suggestions until approved; show validation
  evidence, ambiguity and fan-out risks before downstream use.

### Stage 6 — Dashboard planning
- Guided builds start with the user's goals and retain their requested
  metrics, fields, filters, exclusions and preferred visual types through
  subsequent steps. Clarify missing or ambiguous requirements and let the
  user review the plan before generation.
- **Instant Dashboard (deterministic planner, P2 E2.1)**: scoring rules over
  roles/profiles choose measures, dimensions, time grain, 4–6 KPIs
  (totals, averages, growth, counts, min/max where meaningful), 6–10 visuals
  (time series for date+measure, bar for low-cardinality dim+measure,
  distribution for skewed measures, table for id-heavy tables), filters
  (date, top dims). Domain templates (bank statement, invoice set, sales,
  HR, P&L) override defaults when Stage 1 domain is confident.
- **AI planning layer (`DashboardPlannerGraph`, P2 E2.7)** runs when the
  user gives intent ("custom dashboard") or when the deterministic plan has
  low coverage (e.g. narrative documents with few tables): it proposes
  KPIs/visuals as **field bindings and aggregations**, validated against the
  schema; invalid proposals are repaired or dropped.
- Narrative documents without usable tables → "document dashboard": key
  facts (extracted numbers with citations), entity/term summaries, section
  outline, and chat prompts; clearly labelled as text-derived with locators.
- Output: `DashboardPlan` (typed bindings, no values).

### Stage 7 — Deterministic computation
- Query compiler turns each KPI/visual binding into DuckDB SQL over the
  Parquet versions; results cached by `(versionId, sqlHash)`; large results
  pre-aggregated; number formatting by locale/units from column metadata.
- Values extracted from narrative text (Stage 3 key-values) carry
  `source: text` and a locator; they are never mixed silently with computed
  values.
- Output: `DashboardSpec v1` with data bindings + materialized results.

### Stage 8 — Narrative and naming
- One `standard` model call with the computed results table (not raw
  documents) produces titles, a 3–5 line summary, and insight callouts;
  `VerifySubgraph` grounds every number in the results; ungrounded sentences
  are removed.
- Output: titles, summary, callouts with grounding refs.

### Stage 9 — Validate, persist, notify
- Schema validation of `DashboardSpec`; render smoke test (headless) for
  visual count/empties; persist `Dashboard` with `datasetRefs[]`,
  `sourceFiles[]`, pipeline version, stage timings, confidence report;
  emit `dashboard.created`; notify via realtime/channels.
- Legacy adapter writes the old `dashboardData` shape for existing UI until
  Studio v2 lands.

---

## 3. Batch (multi-file) behaviour

- Files in one upload form one `IngestBatch`; stages 0–5 run per file in
  parallel (bounded), stage 5 relationship detection runs across the batch,
  stage 6 plans one unified dashboard with per-source pages plus a cross-
  source overview when relationships or shared dimensions exist (replaces
  `chunkMerger`'s text-level merging for tabular content; `chunkMerger`
  survives only for narrative sections).
- Partial failure: a failed file is reported with its stage and reason; the
  batch completes with the rest; the user can retry the file alone.

---

## 4. Quality gates and metrics

| Gate | Threshold | Action on fail |
|------|-----------|----------------|
| Table extraction confidence | ≥ 0.8 to auto-promote | keep as candidate; ask user |
| Header detection agreement (heuristic vs. AI label) | agree | prefer heuristic; flag |
| Numeric parse rate per measure column | ≥ 95 % | mark column text; exclude from KPIs; show reject sample |
| Date parse rate | ≥ 95 % | same as above |
| Instant plan coverage (≥ 1 KPI + ≥ 3 visuals) | met | fall back to AI planner / document dashboard |
| Number grounding in narrative | 100 % | drop sentence; log |
| Stage SLOs (proposed, unbenchmarked) | 5 MB PDF < 60 s; 50 MB XLSX < 120 s; 1 GB CSV < 10 min | alert and report delay; never silently skip required extraction |

Golden corpus (`apps/api/test/ingest/corpus/`): ≥ 100 documents across kinds
and domains with expected tables, KPIs, and visual types; nightly CI compares
extraction accuracy (cell F1 for tables), KPI exactness, and plan coverage;
regressions block merges.

---

## 5. Failure handling and observability

- Each stage is idempotent and checkpointed; retries with backoff; poison
  files go to DLQ with the stage artifact for debugging.
- Per-stage OTel spans with document kind, size, pages, model class, cost;
  pipeline dashboard (throughput, p95 per stage, failure reasons, AI cost per
  document).
- User-facing status: stage names in the task bar ("Reading pages 12/40",
  "Found 3 tables", "Computing 6 KPIs"), with a confidence report on the
  finished dashboard ("2 tables auto-promoted, 1 candidate").

---

## 6. Relationship to the Power BI pipeline and MCP

- **Shared**: Stages 0–5 (intake, classification, extraction, Datahouse
  normalization, profiling, relationships) are the same workers and the same
  `DatasetVersion`s. Power BI starts from those datasets and produces
  TMDL/PBIR/partitions; Studio produces `DashboardSpec`. Cleaning DSL steps
  recorded here flow into Power BI partitions (no duplicated cleaning code).
- **Separate**: dashboard planning/rendering (Stages 6–9) vs. semantic-model/
  report generation; export formats; QA (Desktop validation vs. render
  smoke tests).
- **MCP lineage**: the Power BI branch's `datasets/mcpSource.js` (an MCP
  *client*: JSON-RPC `2025-06-18`, `tools/list` → `tools/call`, SSE result
  parsing, `MCP_ALLOWED_HOSTS` allowlist, private-range/DNS checks, redirect
  refusal, paging to tabular records) is the seed of the platform
  `ConnectorService` MCP client (E4.4). In this pipeline it is one Stage 0
  source type ("connector pull") whose records enter Stage 2a as a dataset,
  so MCP-fed data gets the same profiling, relationships, dashboards, and
  Power BI exports as uploads. Its SSRF guard is generalized into the shared
  guard library (DNS pinning added) in P1 E1.7 / P3 E3.7. The MCP *server*
  (E4.4) is unrelated to this file: it exposes DocDash datasets/dashboards
  to external AI clients.

---

## 7. Phase mapping

| Phase | Pipeline deliverables |
|-------|-----------------------|
| 1 | Stages 0, 2a, 4, 5 for datasets (E1.5); deterministic KPI override for bound KPIs (E1.6); ingestion breadth + AV (E1.14); task-based async pipeline with stage progress (E1.4, E1.12); legacy adapter |
| 2 | Stage 1 classifier; Stage 2b/3 structure recovery for PDFs/DOCX/PPTX (tables, key-values, sections) with domain templates (bank statement, invoice, P&L); Stage 6 deterministic Instant planner + `DashboardPlannerGraph`; Stage 7 query compiler; Stage 8 grounded narrative; golden corpus v1; OCR/table provider ADR-0040 |
| 3 | Stage 2c upgrades (Textract/Document Intelligence provider, vision fallback), quality expectations (E3.10), email/WhatsApp intake, pipeline dashboards and SLO alerts |
| 4 | Connector/MCP intake at Stage 0, cross-project relationships, metrics-layer bindings in plans (E4.6), monitor hooks on new versions |
| 5 | Same stages running locally on desktop (Rust/DuckDB engine; OCR via local Tesseract; optional cloud models for Stage 1/3/8 assists with "what will be sent") |
| 6 | Org-level pipeline policies (AI assist on/off per stage, provider allowlists), per-org golden sets, localization of parsing (locales, fiscal calendars), pipeline cost attribution |
