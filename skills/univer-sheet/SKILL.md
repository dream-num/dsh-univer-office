---
name: univer-sheet
description: Read, write, format, calculate, and verify Univer Sheet Units through DSH tools and the Lite Interface. Use proactively for spreadsheet values, formulas, ranges, tables, charts, images, formatting, validation, filters, pivots, rich text, xlsx/csv/tsv import or export, and any Sheet Unit task.
---

# Univer Sheet Units

Load `univer` first. `univer_execute` provides `univerAPI`, `api` (the same object), and `workbook` (the `FWorkbook` selected by `unitId`). Examples from `univer_api` (`action: "show"`) use `univerAPI`. Never redeclare these injected variables. Execution is ESM and has no `require`.

When a task involves a specialized module (charts, pivot tables, conditional formatting, rich text, etc.), check **Module references** at the bottom and load the matching guide before writing code or calling `univer_api` (`action: "find"`).

## Facade model

Four-level hierarchy (most reads and edits happen on `FRange`):

`api` (`FUniver`) → `workbook` (`FWorkbook`) → `sheet` (`FWorksheet`) → `range` (`FRange`)

- **Sheets**: `getActiveSheet()`, `getSheetByName("Sheet1")`, `getSheets()`, `getSheetName()` (`FWorksheet` has no `getName()`), `insertSheet(name)`, and `deleteSheet(sheetOrId)` (pass an `FWorksheet` instance or `sheetId`, never a sheet name).
- **Indexing & bounds (1-based A1 vs 0-based numeric)**:
  - **Prefer 1-based A1 strings** (`` sheet.getRange(`A1:E${lastRow + 1}`) ``) to avoid off-by-one shifts.
  - **Every numeric worksheet API is 0-based**: `getRange(row, col, numRows, numCols)` (`"B3:D9"` = `getRange(2, 1, 7, 3)`), `getLastRow()` / `getLastColumn()` (0-based last stored index, so row count = `getLastRow() + 1`), and row/column mutations (`deleteRows`, `insertRowsBefore`, `hideRows`).
  - **Grid capacity**: read bounds with `getMaxRows()` / `getMaxColumns()` (`FWorksheet` has no `getRowCount()`). `getRange(...)` throws `Range is out of bounds` past capacity—clamp reads to capacity, and call `setRowCount(n)` / `setColumnCount(n)` before writing beyond it.
- **Merges & structural batching**:
  - Merge / unmerge with `range.merge()` and `range.breakApart()` (no `unmerge()`). `sheet.getMergedRanges()` returns `FRange[]` directly (`r.getA1Notation()`).
  - Merge contiguous row deletions into bottom-up `deleteRows(start, count)` calls instead of deleting one row per loop iteration; for many scattered deletions or shifting a subset of columns, rewrite via `getCellDataGrid()` + `clear().setValues(kept)` (see [Rows and outline](references/rows-and-outline.md)).

## Reading evidence

- Sheet name, Unit name, and file name are distinct. Call `univer_inspect` without `range` for the workbook overview: sheet names, `usedRange`, `data.regions`, `mergedRanges`, `notes`, `comments`, `filter`, `freeze`, `tables`, `pivotTables`, `conditionalFormatting`, `dataValidation`, and `drawings`.
- Call `univer_inspect` with `range` (for example, `Sheet1!A1:D20`) to read display values across a bounded region. `univer_inspect` renders compact text for display values and omits stored `v`/`t`/`f`, `s` (style and number format), and `p` (rich text); read authoritative cell data, styles, and rich text through a fresh read-only `univer_execute` call using `getCellDataGrid()`, `getFormulas()`, `getCellStyles()`, or `getCellStyleData()`.

## Values

Cells are structured `ICellData`: `{ v, t, f?, si?, s?, p? }` — raw stored `v` (also cached formula result), type `t` (`1` text, `2` number, `3` boolean `1`/`0`, `4` forced text), formula `f` / shared-formula `si`, style `s` (workbook style ID when read; inline `IStyleData` when writing; `s.n.pattern` formats display without changing `v`), and rich text `p` (overrides displayed `v`).

- **Read**: use `getCellData()` / `getCellDataGrid()` for authoritative `{ v, t, f, s }`, `getRawValues()` for computation/matching, and `getDisplayValues()` for formatted visible text. Avoid `getValue()` / `getValues()` for authoritative reads (formatted dates/currencies coerce to display strings and booleans to `1`/`0`), and never write display text back as `v`.
- **Imported types**:
  - Imported numeric cells (`t: 2`) may store numeric strings such as `{ v: "42", t: 2 }`; `setValues()` normalizes them to numbers (`42`). Coerce with `Number(v)` when computing or comparing across snapshots.
  - After importing `.csv` / `.tsv`, inspect each column's stored `t` and formulas before computing: a single `N/A`, `-`, or `1,234` imports the whole column as text, and leading `=` imports as forced text.
- **Write**: pass explicit `ICellData` in a **non-empty 2D array matching exact range dimensions—even for a single column (`[[cell], ...]`)**; passing a 1D array to `setValues()` silently clears the range to `null`:

```js
{ v: "text", t: 1 }    { v: 42, t: 2 }    { v: 1, t: 3 }   // boolean: 1 true, 0 false
{ v: "00123", t: 4 }   { v: "=A1+B1", t: 4 }               // forced text (IDs, literal formula text)
{ v: 44900, t: 2, s: { n: { pattern: "yyyy-MM-DD" } } }    // date serial + number format
{ v: 0.25,  t: 2, s: { n: { pattern: "0%" } } }            // percent = number + format
```

- **Merge vs replace**: `setValues()` merges into existing cells (`{}` or `{ s }` preserves `v/f/p`, and a new `s` merges into existing styles). Leave a cell blank with `null` or `clearContent()` (never `""`, which writes empty text `t: 1`), or clear one cell explicitly with `{ v: null, f: null, p: null, si: null, custom: null, s: null }`. To replace a whole region cleanly, call `clearContent()` (content only) or `clear()` (content + styles) before `setValues()`.

## Styles

- **Read**: `cell.s` in `getCellDataGrid()` is a workbook style ID string. Read resolved styles on `FRange` with:
  - `getCellStyles(type?)`: 2D array `st[r][c]` of `TextStyleValue | null` (empty cells return `null` even under row/col defaults); read via `st[r][c]?.getValue()` (`IStyleData`) or wrapper getters (`.background?.rgb`, `.color?.rgb`, `.bold`, `.italic`, `.fontSize`, `.numberFormat?.pattern`, `.border`).
  - `getCellStyleData(type?)`: resolved `IStyleData` for the **top-left cell only** (resolves row/col defaults on empty cells).
  - `getBackgrounds()` returns `"#fff"` when unstyled—check `st[r][c]?.background?.rgb` or `getCellStyleData()?.bg?.rgb` for explicit fills.
- **Write**: apply styles via `FRange` setters (`setBackgroundColor`, `setFontColor`, `setFontWeight`, `setFontStyle`, `setFontSize`, `setNumberFormat`, `setBorder`, `setWrap`, `clearFormat`). Non-obvious conventions:
  - `setHorizontalAlignment("left" | "center" | "normal")` (**`"normal"` = right**; `"right"` throws); `setVerticalAlignment("top" | "middle" | "bottom")`.
  - `setTextRotation(deg)` (`-90..90`: **negative = counterclockwise/tilt up**, positive = clockwise/tilt down).
  - Use xlsx-safe colors only (`"#RRGGBB"` or `"rgb(r,g,b)"`—invalid colors can corrupt exported `.xlsx` files permanently).
- **Default layers**: styles inherit `sheet → col → row → theme → cell`. `getCellStyles()` / `getCellStyleData()` return the composed style by default (pass `'cell'` for cell-only style without inheritance). Read or set layer defaults directly on `sheet` with `getDefaultStyle` / `setDefaultStyle`, `getRowDefaultStyle` / `setRowDefaultStyle`, and `getColumnDefaultStyle` / `setColumnDefaultStyle`.

## Formulas

- **Read / write**: `getFormulas()` expands shared formulas (`si`), whereas `getCellDataGrid()` only carries `f` on the anchor cell. Write with `setFormula("=…")` or `{ f: "=…", v: null, p: null }` via `setValues()`. Preserve `si` only when deep-copying an existing shared formula.
- **Recalculate (`FFormula`)**: loading a worktree or trunk snapshot does not recalculate existing formulas, and **structural edits (`deleteRows`, `insertRowsBefore`) clear cached `v` on affected formula cells**. On `const formula = api.getFormula()`, register `onCalculationResultApplied()` **before** `setFormula()` or `executeCalculation()`, then await it inside the **same `univer_execute`** so cached `v` is persisted before readback or export:

```js
const formula = api.getFormula();
const applied = formula.onCalculationResultApplied(10_000);
formula.executeCalculation();
await applied;
```

- **Audit & `FFormula` helpers**: locate formula errors and cycles with `workbook.getAllFormulaError()`, `range.getFormulaError()`, and `workbook.getCircularReferences()`. `FFormula` (`api.getFormula()`) also provides dependency queries (`getRangeDependents`, `getInRangeFormulas`, `getCellDependencyTree`), scratch evaluation (`executeFormulas`), and reference helpers (`moveFormulaRefOffset`, `buildReference`)—inspect signatures with `univer_api` (`action: "show"`, `queries: ["FFormula.<member>"]`).
- If only a final value is required and cache freshness cannot be guaranteed, writing the stored value directly is the stronger contract.

## Copy and move

- **Copy values & styles**: use `dst.clear().setValues(src.getCellDataGrid())` (`clear()` prevents merging with existing target styles). **`clearContent()` mutates previously read `getCellDataGrid()` objects in place**—clone with `structuredClone(grid)` whenever reading a range before clearing it. Reuse a template style via `s: srcCell.s` (same-workbook style ID) or `s: srcRange.getCellStyleData()`.
- **Copy/fill formulas**: for adjacent fills, use `await srcRange.autoFill(targetRange, applyType?)` (`targetRange` includes `srcRange`; `applyType`: `"COPY" | "SERIES" | "ONLY_FORMAT" | "NO_FORMAT"`). For non-adjacent formula copies, shift references with `api.getFormula().moveFormulaRefOffset(formula, colOffset, rowOffset, ignoreAbsolute?)` (keeps `$` locked unless `ignoreAbsolute` is `true`).
- **Move a cell block (with formula reference updates)**: execute `await api.executeCommand("sheet.command.move-range", { fromUnitId, toUnitId, fromSubUnitId, toSubUnitId, fromRange: src.getRange(), toRange: dst.getRange() })` (always pass explicit `fromSubUnitId` / `toSubUnitId`—otherwise it targets the active sheet; returns `false` if an overlapping move crosses merged cells), then recalculate formulas.
- **Shift whole rows/columns**: use `moveRows`, `moveColumns`, `insertRowsBefore`, `deleteRows`, or `deleteCells` (see [Rows and outline](references/rows-and-outline.md)).

## Module references

Before calling `univer_api` (`action: "find"`) for any module below, read only the relevant reference file, relative to the skill directory supplied by DSH when it loads `univer-sheet`. Use the available file-reading tool for selected files; do not load every reference for ordinary tasks.

| Task                                                        | Read when needed                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| Rows, columns, bulk delete, resize, hide, freeze, outline   | [Rows and outline](references/rows-and-outline.md)               |
| AutoFilters and multi-key sorting                           | [Filter and sort](references/filter-and-sort.md)                 |
| Conditional formatting rules, priority, and deletion        | [Conditional formatting](references/conditional-formatting.md)   |
| Data validation rules and dropdown lists                    | [Data validation](references/data-validation.md)                 |
| Structured tables (create, theme, filter, table formulas)   | [Tables](references/tables.md)                                   |
| Pivot tables (fields, subtotals, readback)                  | [Pivot tables](references/pivot-tables.md)                       |
| Table slicers and Pivot timelines                           | [Slicers and timelines](references/slicers-and-timelines.md)     |
| Charts (column, line, pie, dual-axis combination, readback) | [Charts](references/charts.md)                                   |
| Sparklines and floating shapes                              | [Sparklines and shapes](references/sparklines-and-shapes.md)     |
| Cell comments, Excel classic notes, and hyperlinks          | [Comments, notes, and links](references/comments-notes-links.md) |
| Workbook defined names and named formulas                   | [Defined names](references/defined-names.md)                     |
| Mixed styling inside one cell (`cell.p`)                    | [Rich text](references/rich-text.md)                             |
| Floating over-grid images                                   | [Over-grid images](references/images.md)                         |

## Verification

After every mutation:

1. Call `univer_inspect` with the exact `unitId`, worktree, and a range such as `Sheet1!A1:D20` (or without `range` for the workbook overview).
2. Read stored values, types, formulas, styles, number formats, rich text, images, charts, tables, or other fields through a fresh read-only `univer_execute` call (`getCellDataGrid()`, `getFormulas()`, `getCellStyles()`, etc.).
3. For visually relevant formatting, charts, images, or layout, call `univer_screenshot` with the exact `unitId`, worktree or trunk, a workspace `output` directory, and a narrow `range` plus optional `sheetName`. Inspect the returned PNG; use an unscoped full-workbook capture only when the task requires the complete workbook view.
4. Recalculate and re-read formula results before `univer_export`.
5. Follow the `univer` ready/status handoff workflow.
