# DocDash SaaS — UI/UX Design Specification

Defines the information architecture, app shell, design system, and the key
screens of the multi-product SaaS (web first; desktop reuses the same shell
with local-specific differences noted). Wireframes are ASCII so they are
versionable; high-fidelity designs are produced in Figma per epic and linked
from `docs/design/`.

---

## 1. Design principles

1. **One workspace, many products.** Studio, Analyst, Power BI, Datahouse,
   Reports, Tasks, Integrations feel like rooms in one building: same shell,
   nav, tokens, components, keyboard shortcuts, task progress, and sharing.
2. **Data is the spine.** Every product starts from a dataset/project;
   lineage is visible everywhere ("built from sales_2025 v3").
3. **Show the work.** Numbers show their query; AI steps are visible,
   editable, and re-runnable; nothing is a black box.
4. **Long work never blocks.** Everything > 2 s is a task with progress in a
   persistent Task Center; the user can keep working.
5. **Progressive power.** Instant results in one click; depth (editors,
   SQL, code) one layer below; admin/governance in Settings.
6. **Accessible and fast by default.** WCAG 2.1 AA, keyboard-first, p75 LCP
   < 2 s, skeletons not spinners.

---

## 2. Information architecture

```text
Global shell
├── Product switcher (⌘K): Home · Datahouse · Studio · Analyst · Power BI · Reports · Workflows · Tasks · Integrations
├── Workspace switcher (org › workspace) · Search (⌘/) · Notifications · Help · User menu
└── Context rail (left): current Project → its datasets, dashboards, analyses, reports, models

Routes
/                               Home (recent, continue working, quick actions, usage)
/projects, /projects/:id        Project overview (datasets, dashboards, analyses, reports, PBI, workflows, members)
/datahouse                      All datasets across projects; sources; connectors
/datasets/:id                   Dataset: Overview · Schema · Profile · Preview · Versions · Transforms · Lineage · Relationships · Metrics
/studio, /dashboards/:id        Dashboards list; editor (view/edit modes)
/analyst, /analyst/:sessionId   Sessions list; session (chat timeline + data drawer)
/powerbi, /powerbi/:modelId     Models list; builder (datasets → model → report → export)
/reports, /reports/:id          Reports list; report editor (outline + preview + render)
/workflows, /workflows/:id      Workflows + schedules + monitors
/tasks                          Task Center
/integrations                   Email · WhatsApp · Connectors · MCP server · API keys · Webhooks
/settings/*                     Profile · Workspace · Members & roles · Billing · AI & privacy · Security · Audit
/share/:token                   Public/guest views (dashboards, data stories)
```

Desktop adds: local projects root, "Open in Power BI Desktop", storage &
privacy settings, update channel; removes org/billing (unless cloud-linked).

---

## 3. App shell

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◧ DocDash  [Org › Workspace ▾]      ⌘K Search / Command…       🔔 3  ?  (VG) │
├───────────┬──────────────────────────────────────────────────────────────────┤
│ Home      │  Breadcrumb: Projects › Q3 Sales › Dashboards › Regional Perf     │
│ Datahouse │ ──────────────────────────────────────────────────────────────── │
│ Studio    │                                                                  │
│ Analyst   │                 Page content (product area)                      │
│ Power BI  │                                                                  │
│ Reports   │                                                                  │
│ Workflows │                                                                  │
│ Tasks  ●2 │                                                                  │
│ Integr.   │                                                                  │
│ ───────── │                                                                  │
│ PROJECT   │                                                                  │
│ Q3 Sales ▾│                                                                  │
│  Datasets │                                                                  │
│  Dashbds  │                                                                  │
│  Analyses │                                                                  │
│  Reports  │                                                                  │
│  Models   │                                                                  │
├───────────┴──────────────────────────────────────────────────────────────────┤
│ ▸ Task: Exporting Power BI model (3/5 tables) 62 %   ·  2 queued   ·  View  │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Left nav collapses to icons (≤ 1280 px) and to a bottom bar on mobile.
- Command palette (⌘K): navigate, create (dashboard/analysis/report), run
  actions ("send this dashboard to…"), switch project, NL commands routed to
  the IntentRouterGraph.
- Global task bar shows the most recent active task; Task Center lists all.
- Notifications: task completion, deliveries, monitor alerts, shares,
  mentions; grouped; mark-as-read synced.

---

## 4. Design system (`packages/ui`)

- **Tokens**: color (semantic: `bg/surface/elevated/overlay`,
  `text/primary/secondary/muted`, `accent`, `success/warning/danger/info`,
  `chart-1..12` + categorical/sequential/diverging palettes with color-blind
  safe defaults), spacing 4-pt scale, radius (sm 6 / md 10 / lg 14), shadows
  (3 levels), typography (Inter/system; 12–32 px scale; tabular numerals for
  data), motion (120/200/320 ms; reduced-motion respected), z-index scale.
- **Themes**: dark (default, current "obsidian"), light; high-contrast
  variant; org brand accent + logo (P6 white-label light).
- **Components** (headless primitives + styled): Button, IconButton, Input,
  Textarea, Select/Combobox, DatePicker/RangePicker, Checkbox/Radio/Switch,
  Tabs, Dialog/Drawer/Sheet, Popover/Tooltip/Menu, Toast, Banner, Badge/Tag,
  Avatar, Breadcrumb, Pagination, Skeleton, EmptyState, ErrorState,
  Progress (bar/ring), Stepper, DataGrid (virtualized, column types, sort/
  filter/resize/pin, cell renderers), SchemaTable, ProfileCard, KPI tile,
  ChartFrame (toolbar: sort/zoom/scale/fullscreen/export/add-to), FieldWell,
  FilterChip, QueryViewer (SQL/DAX/Python with copy/run), CodeCell,
  Timeline/StepCard, ChatComposer (attachments, model selector, slash
  commands), ClarifyChips, ConfirmCard, TaskRow, LineageGraph, VersionDiff,
  ShareDialog, UploadDropzone (multi-file, resumable), FileCard, Kbd,
  CommandPalette.
- **Patterns**: list → detail → editor; split panes with resizable gutters;
  inspector panels on the right; sticky action bars; optimistic updates with
  rollback; keyboard shortcuts documented in `?`.
- **Content**: plain language, no jargon in primary UI; numbers formatted by
  locale with units; timestamps relative + absolute on hover.

---

## 5. Key screens

### 5.1 Home

```text
Good afternoon, Vinay                                   [+ New ▾] [Upload]
┌ Continue ─────────────────────────────┐ ┌ Quick actions ──────────────────┐
│ ▣ Regional Performance (dashboard)    │ │ ▶ Instant dashboard from a file │
│ ✎ Why did margin drop? (analysis)     │ │ ✎ Ask the Analyst               │
│ ⬇ Q3 Board Deck.pptx (report)         │ │ ⧉ Build a Power BI model        │
└───────────────────────────────────────┘ │ ✉ Schedule a weekly report      │
┌ Recent datasets ──────────────────────┐ └─────────────────────────────────┘
│ sales_2025.xlsx v3 · 2.1M rows · 2h   │ ┌ Tasks ───────┐ ┌ Usage ─────────┐
│ customers.csv v1 · 48k rows · 1d      │ │ 2 running    │ │ AI 42 % · 3.1GB │
└───────────────────────────────────────┘ └──────────────┘ └────────────────┘
```

### 5.2 Datahouse — dataset page

The guided data workbench, source preview, stage prompts, proposal review
and approval states are specified in
[USER-DIRECTED-BUILD-WORKFLOW.md](./USER-DIRECTED-BUILD-WORKFLOW.md).
Users can inspect source sheets/pages, choose data, review cleaning and
relationships, then build either a native dashboard or Power BI project.
Samples and full-data results must be clearly distinguished.

```text
sales_2025  v3 (latest) ▾   2,104,338 rows · 27 cols · Parquet 86 MB      [Query] [Transform] [Build ▾] [Share]
Tabs: Overview | Schema | Profile | Preview | Versions | Transforms | Lineage | Relationships | Metrics
┌ Overview ───────────────────────────────────────────────────────────────────┐
│ Source: sales_2025.xlsx (sheet "Orders") · uploaded by VG · 14 Nov          │
│ Quality: 2 columns with nulls > 5 % · 1 mixed-type column · 0 duplicates    │
│ Used by: 3 dashboards · 1 Power BI model · 2 reports        [Impact view]   │
│ Suggested: ⟡ Instant dashboard   ⟡ Clean dates in order_date   ⟡ Ask: trend │
└─────────────────────────────────────────────────────────────────────────────┘
Schema tab: name · type (editable) · nulls % · distinct · sample · semantic role (date/measure/dim/id)
Profile tab: column cards with mini histograms; date coverage; candidate keys
Versions tab: v1 → v2 (dedupe) → v3 (cast order_date); diff; restore as new version
Lineage tab: graph: file → v1 → v2 → v3 → {Dashboard A, PBI Model X, Report Y}
```

### 5.3 Studio — editor

```text
[≡ Pages ▾] Regional Performance  · saved 12s ago  [View|Edit] [Filters] [NL ✎] [Export ▾] [Share]
┌ Visuals ──┐┌ Canvas (12-col grid) ───────────────────────────┐┌ Inspector ───────┐
│ 42 icons  ││ ┌KPI┐┌KPI┐┌KPI┐┌KPI┐                              ││ Fields           │
│ search…   ││ ┌Revenue by Region (bar) ─┐┌Trend (line) ───────┐ ││  X: region       │
│ Templates ││ │ ▇▇▇▇▇▇ ▇▇▇▇ ▇▇▇         ││      ╱╲  ╱╲        │ ││  Y: sum(revenue) │
│           ││ └─────────────────────────┘└────────────────────┘ ││  Legend: product │
│ Data      ││ ┌Top products (table) ────────────────────────────┐ ││ Format · Sort     │
│ sales v3  ││ │ … virtualized …                                 │ ││ Interactions      │
│  fields…  ││ └─────────────────────────────────────────────────┘ ││ Show SQL  ▸       │
└───────────┘└──────────────────────────────────────────────────┘└──────────────────┘
NL bar: "add a margin % KPI and make the trend quarterly"  → diff preview → Apply
```

States: empty canvas with suggestions; stale (new dataset version
available → re-point); cross-filter highlight; drill breadcrumb inside charts.

### 5.4 Analyst — session

```text
Why did margin drop in Q3?                      Model: Standard ▾  Mode: Deep ▾  Data: sales v3, costs v1 ▾
┌ Timeline ────────────────────────────────────────────────┐┌ Data drawer ───────────┐
│ ◇ Plan: 1) margin by quarter 2) decompose Q3 vs Q2 …     ││ sales_2025 v3  27 cols  │
│ ▣ SQL · 0.8s · 4 rows                [Show SQL] [Add ▸]  ││ costs v1       9 cols   │
│   quarter | revenue | cost | margin%                     ││ Metrics: Gross margin ✓ │
│ ▣ Recipe: mix-vs-rate decomposition · 1.2s   [Chart ▸]   ││ Prior findings (2)      │
│   ▇ rate effect −3.1pt  ▇ mix effect −0.6pt              │└────────────────────────┘
│ ◆ Clarify: include returns in cost? [Yes] [No] [Explain] │
│ ✎ Answer: Margin fell 3.7 pts, mostly a cost-rate effect…│
│   (every number linked ↗ to its step)                    │
│ Suggested: "Which SKUs drove the cost increase?" …       │
└──────────────────────────────────────────────────────────┘
Composer: [📎] Ask a follow-up…  /sql /python /chart /report   [Send]
```

Code steps render as editable cells with Run/Export; Python figures inline;
"Save as workflow" and "Draft report" in the session menu.

### 5.5 Power BI — builder

```text
Steps: ① Datasets ② Model ③ Report ④ Export
② Model: tables (6) · relationships (5 detected, 1 suggested) · calendar ✓ · measures (14)
┌ Relationship canvas ───────────────┐┌ Measures ───────────────────────────┐
│ [Sales]──*──1──[Customers]         ││ Total Revenue = SUM(Sales[Revenue])  │
│   └──*──1──[Date]  [Products]──1─* ││ Margin % = DIVIDE(...)   [validate ✓]│
└────────────────────────────────────┘└─────────────────────────────────────┘
④ Export: (•) PBIP project (requirements shown)   ( ) PBIX with data (only if supported and validated)
   Partitions: Sales 12 Parquet files (date) · incremental refresh ✓ · size est. 1.4 GB
   [Start export]  → task progress → artifact card: Download · Open instructions · QA checklist
```

### 5.6 Reports — editor

```text
Q3 Performance Report  · template: Executive  · from: analysis "Why did margin drop?"  [Render ▾ PDF|PPTX|XLSX] [Send ▾]
┌ Outline ────────────┐┌ Preview (page/slide) ───────────────────────┐┌ Block ───────────┐
│ 1 Summary (AI ✎)    ││  ┌────────────────────────────────────────┐ ││ Type: Chart       │
│ 2 KPIs              ││  │  Q3 Performance            [logo]      │ ││ Source: step #2   │
│ 3 Margin bridge ▣   ││  │  Margin fell 3.7 pts …                 │ ││ Caption …         │
│ 4 Top SKUs (table)  ││  │  ▇▇▇ bridge chart                      │ ││ Theme: Brand      │
│ 5 Appendix          ││  └────────────────────────────────────────┘ │└──────────────────┘
└─────────────────────┘└─────────────────────────────────────────────┘
```

### 5.7 Task Center

```text
Filters: All · Running · Needs confirmation · Failed · Scheduled     Origin: Web/Email/WhatsApp/API
┌──────────────────────────────────────────────────────────────────────────────┐
│ ⏳ Export Power BI model "Q3"       62 %  ETA 4m   web      [Cancel] [Details]│
│ ⚠ Send report to cfo@ext.com     needs confirmation  whatsapp [Approve][Deny] │
│ ✓ Weekly sales report               done 08:00  schedule → email (3) ✓        │
│ ✗ Connector sync: Postgres prod     failed · auth expired  [Fix] [Retry]       │
└──────────────────────────────────────────────────────────────────────────────┘
Details: timeline (events), inputs, artifacts, deliveries with status, logs link, cost
```

### 5.8 Integrations

Cards: Email (connect Gmail/Outlook, default sender, templates, history),
WhatsApp (link number, test message, templates status), Connectors (list +
add: Postgres/MySQL/BigQuery/Snowflake/Sheets/S3/SharePoint; sync schedule;
health), MCP server (enable, credentials, scopes, usage), API keys & webhooks.

### 5.9 Settings & admin (P6 expands)

Profile · Workspace (name, defaults, retention) · Members & roles (invite,
groups, SSO/SCIM) · Billing (plan, usage meters, invoices) · AI & privacy
(providers allowed, redaction, data-sharing, budgets) · Security (MFA,
sessions, API keys, IP allowlist) · Audit log (filter/export).

### 5.10 Onboarding & empty states

First-run: pick a goal (dashboard / analysis / Power BI / report) → upload or
sample project → guided instant result → "what next" cards. Every empty state
offers a primary action and a sample.

---

## 6. Channel UX (email/WhatsApp)

- Replies are short, structured: what was done, key numbers, attachment or
  link, next options. Confirmations use interactive buttons on WhatsApp and
  signed one-click links in email.
- Progress updates are rate-limited (start, 50 %, done/failed).
- Every channel message links back to the web Task for details.

---

## 7. Responsive and desktop differences

- Breakpoints: ≥ 1440 full; 1024–1439 collapsed nav; 768–1023 single pane
  with drawers; < 768 view-only dashboards, Analyst chat, Task Center,
  approvals (editors are desktop-class).
- Desktop app: native title bar/menus, local file pickers, "Open in Power BI
  Desktop", offline indicators, privacy panel ("what will be sent"), local
  storage usage.

---

## 8. Accessibility & quality gates

- Axe CI on all primary routes; keyboard traversal tests; focus management
  in dialogs/drawers; charts expose data tables and summaries; color never the
  only signal; reduced motion.
- Performance budgets per route (JS ≤ 250 KB gz initial; charts lazy);
  Lighthouse CI ≥ 90 perf/a11y on key pages.
- Visual regression (Playwright screenshots) for shell, editor, session,
  builder; design review checklist per epic.

---

## 9. Delivery by phase

| Phase | UI deliverables |
|-------|-----------------|
| 1 | Shell, nav, tokens, core components, Home, Datahouse v1 pages, Power BI page, Task bar, resumable uploads |
| 2 | Studio editor, NL bar, Analyst session UI, Power BI builder, transforms/lineage/versions, model selector |
| 3 | Reports editor, notebook cells, Integrations → Email, schedules UI, delivery history |
| 4 | Task Center, Integrations hub (WhatsApp/Connectors/MCP), Metrics catalog, Workflows/Monitors, Analyst v2 (branching, memory, recipes gallery) |
| 5 | Desktop shell variants, privacy panel, onboarding/tours, docs site, WCAG/perf pass |
| 6 | Admin console, billing, audit, white-label accents, templates marketplace, data stories, localization |
