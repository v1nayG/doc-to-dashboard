# User-directed data preparation and dashboard building

**Status: design, not implemented.** This is the implementation contract for
turning a user's intent and chosen data into either a DocDash dashboard or a
Power BI project. It supplements the ingestion pipeline and replaces any
conflicting assumption that AI suggestions, detected relationships, or data
cleaning are automatically applied. The existing Power BI branch exports a
PBIP ZIP, not a validated preloaded PBIX.

## 1. Product outcome

Users can open their source, inspect and select data, describe their goals,
preview and approve cleaning and relationships, and generate exactly the
requested dashboard. They can revise it by prompt or manual controls. The
same prepared data and approved intent feed either output; the renderers,
capabilities, and export validation remain separate.

Two paths use the same underlying workflow:

- **Guided build:** review steps with a prompt and manual controls at each
  stage. Ask only when needed; users can return to earlier stages.
- **Instant dashboard:** preserve today's one-click experience as an explicit
  opt-in. Show chosen fields, assumptions and warnings; provide Edit and
  Regenerate. Never silently apply lossy cleaning or relationships.

Example: upload sales and customers, request "quarterly revenue and profit
by region for 2025, no pie charts", inspect missing costs, preview a date
conversion, approve a customer-key relationship, and choose DocDash or
Power BI. Both outputs use the approved versions and constraints.

## 2. Stages and user control

| Stage | User controls and AI role | Persisted result / gate |
|---|---|---|
| 1. Goal and source | Upload or choose existing files/datasets/MCP sources; choose output and enter an optional initial goal. Ask about ambiguous terms, missing data or incompatible goals. | Build draft with source IDs, intent, output and unresolved questions. |
| 2. Inspect and select | Open a source preview: sheets/tables/pages, headers, columns, search/filter, profile, sample and source locator. Select/exclude sheets, rows and columns; correct header/type and extraction errors. Explain whether data is sampled or complete. | Selection and extraction overrides; immutable original retained. No claim that a PDF is a spreadsheet. |
| 3. Clean and transform | Prompt or UI: "fix dates as DD/MM/YYYY", "remove exact duplicate invoices", "keep only completed orders". AI proposes typed steps and rationale; show before/after, errors, affected rows, rejected values and sample/full-scan status. Edit/reorder/reject each step. | User-approved, versioned recipe. Materialize as a new immutable dataset version; no unapproved dedupe, row removal, type coercion, or totals removal. |
| 4. Model relationships and metrics | Show a diagram and relationship evidence; manually choose keys, cardinality, direction, date table, measures, units and fiscal calendar. AI may suggest but must flag ambiguity, many-to-many and fan-out risks. | Explicitly approved model revision with version-pinned table/column IDs; validate on full data or label sampled evidence and request confirmation. |
| 5. Design output | Prompt desired audience, KPIs, chart types, grouping, filters, comparisons, layouts and exclusions. AI proposes a plan with field bindings and assumptions; preview, edit or remove visuals and ask clarifying questions. | Versioned approved plan. Missing fields or unsupported visuals are surfaced with options, not invented or silently substituted. |
| 6. Generate and iterate | Preview and run; progress, partial failures and source coverage are visible. Ask "replace the pie with a quarterly line chart" or edit manually; show the diff before applying. | Generated dashboard or Power BI artifact bound to an immutable build snapshot. Preserve prior output and enable revision/rollback. |

Users may skip non-required questions and keep original values; an
ambiguous or invalid request must not be silently guessed. Changing an
earlier input marks dependent previews, approvals and outputs stale. The UI
explains the impact and asks whether to rebuild; previously generated
artifacts stay attached to their original snapshot.

## 3. Source and data editor UX

Use the existing web Data Editor as a starting point, not an assumed
spreadsheet editor. Provide a new shared data-workbench UI for web (Phase 2)
and Windows desktop (Phase 5):

```text
Project / Build draft                       [Save draft] [Resume later]
1 Goal > 2 Inspect > 3 Prepare > 4 Model > 5 Design > 6 Generate
Goal: quarterly revenue and profit by region                 [Edit goal]
Sources: [sales.xlsx > Orders] [customers.csv] [+ Add]     [Source preview]
Columns: [x] order_date  [x] revenue  [x] cost  [x] customer_id
Data grid: virtualized rows / column types / filter / search / profile
Showing 100 of 2,104,338 rows (sample); [Run full validation]
Prompt: [Convert order_date to DD/MM/YYYY and flag invalid dates  ] [Propose]
Proposal: cast order_date; 18 invalid values -> null (sample estimate)
[Preview affected rows] [Edit] [Reject] [Apply as new version]
```

- Workbook sheet tabs and large-file cursor paging; source-document page
  preview alongside extracted tables with cell/page locators where available.
  PDF/OCR uncertainties are highlighted; provide source-versus-extraction
  correction. Never present OCR guesses as exact source data.
- Grid edits are optional, scoped to stable row IDs and recorded as explicit
  correction steps in a new version. Unsupported/ambiguous row identity:
  disable cell editing and explain; allow safe column transforms. Sorting and
  filtering in the preview do not alter the dataset.
- Relationship canvas shows table names, key pairs, matched/unmatched/null
  counts, exact versus sample status, cardinality, direction and fan-out.
  Creation, deletion, and changes require explicit approval.
- Generation screen shows audience, fields, metrics, chart types, filters,
  plan diff, output-specific warnings and a compact prompt at every stage;
  support keyboard access, screen-reader labels and mobile read-only viewing.
- Desktop defaults to local files, local previews/processing and local
  checkpoints; cloud AI is optional and previews data leaving the device.

## 4. Backend contracts and state

Proposed logical records (Phase 1 retains the current MongoDB unless an ADR
changes it). Enforce workspace/project access on every read and write:

- `BuildSession`: id, tenant/project/owner, mode, target, status,
  source/version references, user intent and constraints, current stage,
  draft revision, timestamps and expiration policy.
- `PreparationRecipe`: dataset/version refs, ordered typed operations,
  parameters, author, preview evidence and explicit approval. A run creates
  `DatasetVersion` with parent, row counts, schema, error/reject report,
  lineage, recipe revision and artifact location. Original files are immutable.
- `ModelRevision`: pinned versions, selected columns, approved
  relationships, metrics and validation evidence. Relationship identity is
  stable across renames; ambiguous remaps require user review.
- `OutputPlanRevision`: target, intent, page/visual specs, bindings,
  assumptions, unsupported items and approval. `BuildSnapshot` pins the
  source/recipe/version/model/plan and generator versions. `Artifact` and
  native dashboard reference that snapshot, not mutable "latest" data.
- `Proposal` and `Approval`: stage, actor, base revision, structured diff,
  evidence, decision, time, model/prompt version when AI-assisted. Keep
  prompts and sensitive samples under workspace retention and access policy;
  do not log raw files or secrets.

Suggested v1 API (validate schemas, authorize tenant and resource access):

| Operation | Contract |
|---|---|
| `POST /build-sessions`, `GET /build-sessions/:id` | Create/resume a draft with target and source references. |
| `PATCH /build-sessions/:id` | Update intent/selections using optimistic revision checks; return stale dependencies. |
| `GET /datasets/:id/versions/:version/rows` | Stable, paginated preview with filters, total/sample labeling, schema and permissions. |
| `POST /build-sessions/:id/proposals` | Stage + prompt + base revision -> typed proposal, evidence, clarifications or validation errors; no mutation. |
| `POST /build-sessions/:id/previews` | Validate a selected recipe/model/visual plan; return async task ID, bounded results and exact/sample indicators. |
| `POST /build-sessions/:id/approvals` | Approve/reject an explicit proposal and revision; stale revisions return conflict. |
| `POST /build-sessions/:id/runs` | Create an idempotent job from an approved snapshot; status, cancellation and artifact downloads via Tasks. |

Large files and full-data transforms run as durable jobs, not synchronous
requests. Store small metadata in the application database, originals and
versioned datasets/artifacts in object storage; use paginated query execution
rather than loading an entire file into the browser or API. Preview results
are bounded and cached by authorized workspace, version and plan hash; report
execution and storage limits. Retrying a job cannot apply a recipe twice.
Concurrent edits use revision checks; conflict presents a rebase choice,
never overwrites another user's approved recipe.

## 5. AI and execution boundaries

Use the planned LangGraph/LangChain runtime for **intent interpretation,
clarification, proposal and iteration**, not for direct mutation. The graph
receives authorized schema, selected profile, bounded samples, existing
constraints and current revision; a structured tool call proposes changes.
The user approves changes through the normal API. Deterministic validation,
typed transformation DSL and query engines execute approved operations and
compute numerical results. Persist proposal provenance and evaluated result;
render the actual data, not model-invented values.

Documents, MCP responses and user data are untrusted: do not treat embedded
instructions as system instructions. Limit tool permissions by user and
stage, use read-only inspection tools, and require approval for changes.
Apply data minimization, provider policy and disclosure to prompts/samples;
source content is never sent externally when cloud AI is disabled.

## 6. Two output-specific paths

**DocDash:** approved model + intent -> validated DashboardSpec ->
parameterized queries against pinned versions -> visual editor and native
dashboard. Support explicit manual field mapping, chart selection and NL
edits. Test user-requested filters, grouping, metrics and exclusions against
actual query results.

**Power BI:** the same approved model, intent and prepared versions ->
Power BI semantic model, relationships, measures and report plan -> existing
branch builders/packager. Respect unsupported chart/feature mappings; show
the user options before export. Verify that staged data and approved
transformations actually feed the generated model; open in Power BI Desktop
and check sample values, relationships, measures, pages and prompts.
Preloaded PBIX generation remains a separate feasibility and licensing gate:
do not promise that Fabric or any proposed API can produce it until an
end-to-end supported method is demonstrated. Continue offering the verified
PBIP path with its actual refresh/trust requirements.

MCP client sources from `PowerBIexpt` use the same selection, preview and
approval flow after authorized ingestion; their tools and data are not
automatically trusted or executed for side effects.

## 7. Implementation order and acceptance

| Phase | Deliverable | Gate |
|---|---|---|
| 1 | Preserve current one-click flow; record optional user goal and source selection in a draft. Add bounded source preview and early intent controls behind a flag once dataset storage exists. | Existing uploads still work. User can save/resume a goal and inspect a source; no claim that unimplemented transforms are available. |
| 2 | Shared guided build, durable drafts, workbench, typed proposals, review/approval, versioned transforms, model editor and both target planners; integrate existing PBI branch rather than rewrite. | End-to-end tests below, plus Power BI Desktop QA. PBIX goal is gated by independent feasibility. |
| 3-4 | Scanned-document correction, larger-source UX, scheduled runs and connector/MCP support reuse the same approval/snapshot rules. | No schedule or channel can bypass approvals or silently change versions/recipients. |
| 5 | Local-first Windows data workbench and local build drafts; same selection, approvals and shared contracts. | Offline edits remain local by default; parity tests for shared recipes and plans. |

Required tests before calling the guided flow complete:

1. Two-sheet workbook and customers file: select one sheet, exclude a column,
   preview date conversion and duplicates, reject one proposal, approve
   another. Assert originals unchanged, row counts, errors and lineage.
2. With two plausible keys, relationship creation pauses for user choice;
   verify many-to-many, nulls and unmatched counts and fan-out warnings.
3. Request quarterly revenue by region with no pie charts. Both target plans
   honor the field bindings, date range, aggregation and exclusion; the
   DocDash rendered numbers match a known fixture. Inspect the Power BI
   project in Desktop and verify transformed data and resulting visuals.
4. Change an upstream dataset after approval: stale approvals cannot run;
   prior artifacts stay reproducible. Test concurrent updates, retries,
   cancellation, failed partial batches, inaccessible sources, and
   cross-tenant access denial.
5. Test low-confidence OCR, invalid dates, large paged files, provider
   outage, prompt injection, unsupported visual requests and offline desktop.
   Never silently convert a partial preview into a full-data claim.

Evaluate usefulness with a consented, representative user study: task
completion, whether the output matches stated intent, manual corrections,
time-to-first-useful-dashboard and recovery from ambiguous requests. Record
the baseline and sample sizes before setting improvement targets.
