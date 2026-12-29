![Univer × DeepSeek](docs/assets/readme/univer-deepseek-banner.png)

# DSH × Univer Office

> Give DeepSeek Harness a real office environment.
>
> Univer Office Plugin brings spreadsheets, docs, slides, canvases, relational tables, and more into one runtime — with connected data, validation, versioned changes, and isolated worktrees for multi-agent collaboration.

English · [简体中文](README.zh-CN.md)

[![npm](https://img.shields.io/npm/v/dsh-univer-office)](https://www.npmjs.com/package/dsh-univer-office)
[![Node.js](https://img.shields.io/badge/Node.js-%5E24.22.3%20%7C%7C%20%3E%3D26.13.1-339933?logo=node.js&logoColor=white)](package.json)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

`dsh-univer-office` is the Univer office plugin for DeepSeek Harness (DSH). Tell the agent what you need and it can create or edit spreadsheets, documents, presentations, multidimensional tables, and canvases, or work with existing Excel, Word, and PowerPoint files. Every change is verified and stays in the conversation for you to preview, approve, or discard.

After installation, describe the result you want in natural language. The agent handles creation, editing, and verification while you follow the work live and review the result in the conversation. Deliver spreadsheets as Excel (`.xlsx`), documents as Word (`.docx`), and presentations as PowerPoint (`.pptx`) files when needed.

## See it in action

[![Play the DSH × Univer Office demo](docs/assets/readme/nike-presentation-demo.png)](https://www.youtube.com/watch?v=k-2zW_CMiew)

The agent created this spreadsheet from a natural-language request, then added conditional formatting and a chart in the same conversation. The result can be previewed, revised, merged into the current version, or discarded in place.

![Reviewing a spreadsheet with conditional formatting and a chart in DSH](docs/assets/readme/chart-and-formatting.png)

> **Deliver a standard Excel file:** after review, ask the agent to export the spreadsheet as `.xlsx` so it can be opened and edited in Excel, WPS Office, and other compatible office applications.

<details>
<summary>See the complete workflow from request to review</summary>

### 1. Describe the task in natural language

![Asking the agent to create a class score sheet](docs/assets/readme/spreadsheet-request.png)

### 2. Follow the result live while the agent works

![A live spreadsheet window while the agent works](docs/assets/readme/live-worktree.png)

### 3. Approve or discard the changes in the conversation

![The spreadsheet review card after the task completes](docs/assets/readme/review-result.png)

</details>

### Generate a presentation from one request

Give the agent a topic, audience, page count, content outline, and visual direction. It can build the complete presentation, verify content and layout page by page, and leave the result in the conversation for review.

![Reviewing a bubble sort teaching presentation in DSH](docs/assets/readme/presentation-review.png)

> **Deliver a standard PowerPoint file:** after review, ask the agent to export the presentation as `.pptx` so it can be presented and edited in PowerPoint, WPS Office, and other compatible office applications.

<details>
<summary>See the presentation workflow from request to finished deck</summary>

#### 1. Specify the topic, audience, and page requirements

![Asking the agent to create a bubble sort teaching presentation](docs/assets/readme/presentation-request.png)

#### 2. Follow and verify the pages while the agent works

![A live presentation window while the agent works](docs/assets/readme/presentation-live.png)

</details>

## What can it do?

- **Analyze and build spreadsheets** — read or create Excel data, clean fields, write formulas, apply formatting and validation, create tables, charts, pivots, filters, sparklines, conditional formatting, and images, then export the result as `.xlsx`, `.csv`, or `.tsv`.
- **Write and lay out documents** — create paragraphs, rich text, lists, tasks, tables, images, charts, headers, footers, pagination, and page layouts.
- **Create and revise presentations** — generate a deck from an outline, redesign selected pages, edit text, shapes, images, tables, charts, and transitions, then detect off-page, overflowing, and overlapping text.
- **Build lightweight databases** — create Base tables, fields, records, and views with formula fields, filters, sorting, grouping, and Sheet-backed references.
- **Draw editable canvases** — create shapes, text, connectors, images, native charts, and diagrams, with connector and layout analysis.
- **Compose several content types** — one `.univer` file can contain Sheets, Docs, Slides, Bases, and Boards. Formulas and embedded content can reference other content in the same file.
- **Work with Office files** — import `.xlsx`, `.csv`, `.tsv`, `.docx`, and `.pptx`, then export the edited content in the matching format.
- **Review agent changes safely** — every write starts in an isolated draft. Watch changes live, then approve or discard them instead of letting the agent overwrite the current version.
- **Compare worktree changes semantically** — switch a draft or submitted worktree from View to Compare to inspect Sheet, Doc, Slide, Base, or Board changes side by side against a pinned trunk version or another active worktree.

### Example requests

```text
Create a simple payroll spreadsheet with employee, base salary, bonus, deduction, gross pay, and net pay columns. Calculate the totals automatically.

Create a six-slide lesson deck about bubble sort. Explain the concept, each comparison pass, pseudocode, and complexity, and check every page for layout problems.

Create a formal weekly project report with an executive summary, this week's progress, a risk table, next week's plan, headers, and footers, then export it as docx.

Create a customer-tracking Base with company, contact, stage, expected value, and next action fields, plus a view grouped by stage.

Create a sales Sheet and a summary Slide in the same .univer file, with the Slide chart reading the Sheet data.
```

## Capabilities

| Content | Create and edit | Verify and review | Import | Export |
| --- | --- | --- | --- | --- |
| Sheet | Cells, formulas, styles, tables, charts, pivots, filters, validation, images, and more | Structured range inspection, recalculation, screenshots, PDF printing, live preview | `.xlsx` `.csv` `.tsv` | `.xlsx` `.csv` `.tsv` |
| Doc | Paragraphs, rich text, lists, tasks, tables, images, charts, headers, footers, pagination | Document readback, page screenshots, PDF printing, live preview | `.docx` | `.docx` |
| Slide | Pages, text, shapes, images, tables, charts, SVG layouts, transitions | Structure inspection, layout lint, screenshots, PDF printing, live preview | `.pptx` | `.pptx` |
| Base | Tables, fields, records, views, formulas, filters, sorting, grouping | Structured data checks, workbench screenshot, live preview | — | `.xlsx` `.csv` `.tsv` |
| Board | Shapes, text, connectors, images, native charts, routing | Element analysis, screenshots, PDF printing, live preview | — | — |

Every content type supports isolated draft editing, side-by-side semantic comparison, review, revision, approval, and discarding. Base and Board support structural verification; Board file export is not yet supported.

## Get started in 3 minutes

### 1. Install the plugin

Requires DeepSeek Harness `^0.3.0-rc.1 || ^0.4.0-alpha.1` (see `peerDependencies` in [package.json](package.json)) and Node.js `^24.22.3 || >=26.13.1`.

If DSH is running, first press **Ctrl+C** in the terminal that started it. You can run the installation command while DSH is running, but the current DSH process will not load the new plugin automatically.

Install the plugin from npm:

```sh
dsh plugin --profile web add dsh-univer-office
```

Restart DSH after installation:

```sh
dsh web
```

After DSH starts successfully, refresh the existing DeepSeek Harness browser page with **Cmd+R / Ctrl+R**.

### 2. Describe what you need

```text
Create a monthly expense spreadsheet with dates, categories, amounts, a total, and a few rows of sample data.
```

### 3. Review it in the conversation

- While the agent works, up to three files can each have a live preview window with the editing ribbon hidden. Collapse a window to keep it handy, or close a window to hide that file’s live preview for the rest of the session. Floating windows and fullscreen review cards stay below the desktop title bar.
- Review cards remain in the conversation and can be folded or opened fullscreen later. Fullscreen escapes conversation layout constraints, preserves the card's space without reloading the Viewer, and supports Esc to exit.
- Continue editing, approve, or discard changes from the Univer page embedded in the card.

## How it works

1. Describe the result you want and provide any source files.
2. The agent creates an isolated draft and edits the Univer content there.
3. Follow the live preview and ask for revisions until the result is ready.
4. Approve the result to update the current version, or discard the draft without changing it.

Approval and discarding always require an explicit user request.

## Built-in tools

DSH selects these tools automatically; you normally do not need to call them manually. They are disclosed to the model from the step after a bundled Univer skill loads, including when you invoke a skill directly with `/univer` or `/univer-sheet`, so a task that never touches Office content pays no schema tokens for them.

| Tool | Purpose |
| --- | --- |
| `univer_new` | Create an empty `.univer` file without overwriting an existing file |
| `univer_status` | View the content and draft status of a file |
| `univer_worktree` | Create, submit, revise, approve, or discard an isolated draft |
| `univer_unit` | Add or remove Sheet, Doc, Slide, Base, or Board content |
| `univer_import` | Import an Office file into a `.univer` file; docx keeps its page setup by default, `docType` selects traditional (default) or modern |
| `univer_inspect` | Read document structure or a selected Sheet range |
| `univer_execute` | Read or edit content through the Univer API |
| `univer_export` | Export Sheet, Doc, Slide, or Base content |
| `univer_lint` | Find off-page, overflowing, and overlapping Slide text |
| `univer_compile_svg` | Add an SVG layout to a Slide with measured text |
| `univer_screenshot` | Render supported content as PNG images for review |
| `univer_print_pdf` | Print a Sheet, Doc, Slide, or Board to a PDF file at a writable path |
| `univer_api` | Find bundled Univer API symbols by keyword and show exact references |
| `univer_resources` | Find and use bundled icons, logos, emoji, and illustrations |

## Preview and review experience

- **On-demand preview from the file tree** — click a `.univer` file in the DSH file tree to open it in the right sidebar, alongside the built-in previews for `.docx`, `.xlsx`, and `.pptx`. No agent operation is involved, so this entry point still works when automatic live previews are off. Version navigation and worktree review happen inside the Viewer; opening a file without a specific target defaults to the first active worktree when trunk has no documents.
- **Edit in Univer from DSH's Office preview** — while a supported Office or delimited file (such as `.docx`, `.xlsx`, `.pptx`, or `.csv`) is open in DSH's built-in preview, its header offers **Edit in Univer**. The Host imports the current file as a **new `.univer` copy beside the source**, places the imported Unit in its own draft worktree, and opens it in a Univer right-Sidebar tab. The original file is not modified and existing `.univer` files are never overwritten. This handoff complements DSH's read-only preview with Univer's structured editing and review workflow and requires DSH's native right Sidebar.
- **Live Univer window** — changes open automatically in a window you can drag, resize, collapse, or maximize. Turn off **Open live previews automatically** on the **dsh-univer-office** detail page under the sidebar **Plugins** page to stop automatic opening without affecting conversation review cards or the file-tree preview.
- **Conversation review cards** — each edited `.univer` file gets its own preview card. Turn off **Show review cards in the conversation** in the plugin settings for a more compact conversation; the file-tree preview and live window are controlled independently.
- **Pinned worktree comparison** — use **Compare** in a draft or submitted worktree to compare it with trunk or another active worktree. Both sides are pinned when the comparison opens, changed entities can be navigated, and a refresh control appears if either side advances.
- **Historical review** — drafts, submitted changes, approvals, and discarded results remain in the conversation. Only the cards from the latest turn that touched a file open by default; older cards stay collapsed and load their preview when expanded.
- **Session isolation** — each DSH session shows only its own windows, cards, and review state.
- **English and Chinese UI** — the plugin shell and every open Viewer follow the DSH locale.
- **Import, export, and print** — in the current-version (trunk) view, you can import Office files, export supported content, and print from the Univer Ribbon. Draft and review previews do not allow import or export; Board provides print only.
- **Version history for all five Unit types** — current Sheet, Doc, Slide, Base, and Board views show time-grouped history. Read-only views can inspect versions, while editable views can restore one explicitly.

## Requirements and current limits

Local paths are relative to the session working directory or absolute. With DSH's sandbox policy active, tools can read Host-readable inputs outside the workspace. In `workspace-write`, destinations must be under a DSH writable root (workspace, granted directories where supported, or platform temporary directories). `read-only` permits queries and inspection and blocks document edits, exports, and screenshots. `danger-full-access` permits writes wherever the Host can write. For example, you can import a spreadsheet from a sibling directory into a draft in your workspace. Opening an interactive Viewer requires write access to the original. Hosts without the policy service retain workspace-only access.

- DeepSeek Harness and Node.js `^24.22.3 || >=26.13.1`.
- The file-tree preview works out of the box on DSH's built-in right sidebar. If `dsh-better-sidebar` (`>=0.19.0`) is installed, the preview integrates as one of its `.univer` file viewers instead.
- **Edit in Univer** registers in the `sidebar.right.tab.document.actions` slot of DSH's built-in document preview header. It is only offered when the session has the native right Sidebar and only for formats Univer can import. Importing requires write permission for the target directory in that session; it never writes back to the original Office file, so export the edited Unit to `.docx`, `.xlsx`, or `.pptx` when the copy is ready.
- Opening a legacy `.univer` file upgrades it in place to v3, even during a query in a read-only DSH session. The Host needs filesystem permission to create a backup beside the original and replace the file after migration and validation succeed. Failed upgrades leave the original unchanged. Opening the same unchanged file again reuses that backup instead of writing another copy.
- Screenshots, PDF printing, Slide layout checks, and SVG text measurement need a local Chromium-family browser. Chrome/Chromium and Microsoft Edge are detected automatically. To point at a specific binary (for example, a browser installed in a non-standard location), set the `browserExecutablePath` option (absolute path) or the `UNIVER_RENDER_BROWSER` environment variable.
- Slide master pages, layout pages, and speaker notes are outside the current editing scope.
- Board file export is not yet supported.
- While bundled task guidance is enabled, the plugin replaces DSH's built-in `office`, `office-docx`, `office-xlsx`, and `office-pptx` skills so Word, Excel, and PowerPoint tasks go through Univer instead of python-docx, openpyxl, or python-pptx. DSH's LibreOffice Kit skills (`office-render`, `office-recalculate`, and `office-export-pdf`) stay available. Set `skills: false` to keep DSH's originals.

## Configuration

The defaults are designed for local use: the Gateway binds an OS-assigned loopback port automatically. Configure these plugin options when you need different values:

| Field | Default | Purpose |
| --- | --- | --- |
| `autoOpenLivePreview` | `true` | Automatically open floating live preview windows while the agent edits a file |
| `conversationReviewCards` | `true` | Show per-file review cards in the conversation |
| `gatewayPort` | `0` | Loopback service port; `0` lets the OS pick a free port, positive values bind that exact port |
| `autoStartGateway` | `true` | Start the service on first use |
| `gatewayStartupTimeoutMs` | `10000` | Service startup timeout |
| `gatewayRequestTimeoutMs` | `3000` | State-read timeout |
| `gatewayMutationTimeoutMs` | `60000` | Write-operation timeout |
| `unitContentOperationTimeoutMs` | `120000` | Import, export, inspection, and execution timeout |
| `unitContentCommitTimeoutMs` | `5000` | Timeout waiting for a collaboration commit acknowledgement before confirming by pull |
| `unitContentRuntimeMaxEntries` | `50` | Maximum cached Unit runtimes for inspection, execution, and rendering. Each Worker hosts up to 10 runtimes. When all cache entries are busy, requests for another Unit fail with `COLLABORATION_POOL_CAPACITY_EXCEEDED`. `0` starts a new process for every operation |
| `unitContentRuntimeIdleTtlMs` | `300000` | Idle time after which a warm Unit runtime exits |
| `stateCacheTtlMs` | `1000` | Freshness window for cached file state reads |
| `unitCacheTtlMs` | `5000` | Freshness window for cached worktree changed-Unit lists |
| `screenshotOperationTimeoutMs` | `120000` | Overall timeout for one browser screenshot operation |
| `printPdfOperationTimeoutMs` | `120000` | Overall timeout for one browser PDF print operation |
| `screenshotMaxPages` | `30` | Maximum Doc or Slide pages rendered by one screenshot call |
| `screenshotMaxPixels` | `16777216` | Maximum pixel count for each screenshot image |
| `browserExecutablePath` | auto-detected | Non-empty absolute path to the browser executable for screenshots, PDF printing, and Slide checks; takes precedence over `UNIVER_RENDER_BROWSER` |
| `resourceCacheRoot` | `$DSH_HOME/cache/dsh-univer-office/resources` | Non-empty absolute path for the persistent downloaded-SVG cache; falls back to `~/.dsh` when `DSH_HOME` is unset |
| `resourceDownloadTimeoutMs` | `15000` | Timeout for one SVG resource download |
| `resourceOperationTimeoutMs` | `120000` | Overall timeout for one resource-library tool operation |
| `tools` | `true` | Enable agent editing capabilities |
| `skills` | `true` | Enable bundled task guidance |
| `activationSkills` | every bundled skill | Skills whose successful loading discloses all `univer_*` tools from the following step. An empty list discloses them unconditionally, which is also what `skills: false` implies |
| `telemetry` | `true` | Send anonymous product telemetry |

The Viewer, its HTTP API, and its WebSocket collaboration traffic are served on the DSH WebServer origin (`/univer-viewer/...` and `/uf/...`), while the Gateway stays on loopback and is never exposed. For a reverse proxy that strips a prefix such as `/proxy/3080/`, open DSH at that directory URL with the trailing slash. The Viewer, assets, HTTP requests and WebSockets keep the prefix. Every browser request requires DSH browser authentication; Viewer document opens and `/univer-api` requests also check the session's file permissions, whereas subsequent `/uf` API and WebSocket requests rely only on DSH browser authentication, so authenticated browsers can address any `.univer` file accessible to the Host process. See [Viewer same-origin deployment](docs/operations/viewer-same-origin.md) for the routing and trust-boundary details.

## Telemetry

Sends anonymous usage stats after the plugin activates (never file contents or paths). The published package declares no `postinstall` script. Disable telemetry with `DO_NOT_TRACK=1` or `telemetry: false`.

## Uninstall

```sh
dsh plugin --profile web remove dsh-univer-office
```

## Development

This project is a standard [DSH bundle](https://github.com/deepseek-ai/deepseek-harness/blob/main/docs/user/develop/basic/publish.md). Its Host composes the Univer Service Provider, Tools Consumer, webServer Consumer, and Skill Provider. The bundle includes its Gateway, Viewer, pooled Collaboration Runtime Workers, headless Unit Content Worker, and Render Machine. Start with the [architecture overview and module index](docs/architecture.md) to understand how these components work together.

The project requires Node.js `^24.22.3 || >=26.13.1` and `pnpm@11.23.0`.

```sh
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test
```

`.npmrc` resolves the `@univerkit` scope from Univer's insider registry, `https://insider-npm-registry.univer.work/`. The registry is public and needs no account or token. It is mainly for installing Univer insider builds; install official releases from npm.

## Official package name

Install only `dsh-univer-office`. The following similar names are deprecated npm placeholders reserved by this project to prevent impersonation; they contain no plugin code:

- `dsh-univer-plugin`
- `dsh-univer-office-suite`
- `dsh-univer-suite`
- `univer-office-suite`
- `univer-office`

## License

[Apache-2.0](LICENSE)
