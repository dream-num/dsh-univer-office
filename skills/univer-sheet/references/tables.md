# Sheet Tables

No `FTable` class exists. Manage structured tables on `sheet` and `workbook` by `tableId`.

## Create, style & filter recipe

```js
const tableId = "orders-1";
await sheet.addTable("Orders", sheet.getRange("A1:C6").getRange(), tableId, { showHeader: true });
await sheet.addTableTheme(tableId, {
  name: "OrdersTheme",
  headerRowStyle: { bg: { rgb: "#0F766E" }, cl: { rgb: "#FFFFFF" }, bl: 1 },
});
await sheet.setTableFilter(tableId, 1, {
  filterType: api.Enum.TableColumnFilterTypeEnum.manual,
  values: ["APAC"],
});
```

## Key conventions & API lookup

- Pass an `IRange` (`range.getRange()`), not an `FRange`, to `sheet.addTable(...)`.
- Remove a table with `await sheet.removeTable(tableId)`.
- Built-in `tableStyleId` values are `table-default-0`..`table-default-5` (banded: `0` blue, `1` cyan, `2` green, `3` purple, `4` pink, `5` red); define custom colors or striping with `addTableTheme(tableId, ...)`.
- Colors in custom table themes must be xlsx-safe (`"#RRGGBB"` or `"rgb(r,g,b)"`).
- **OOXML Sheet table formulas**: use explicit Excel structured-reference scopes with the exact table name from workbook table metadata (never a table ID, Sheet tab name, display label, guessed case, or `table` placeholder):
  - `Orders[[#This Row],[Amount]]` (or `Orders[@[Amount]]`) for the scalar value in the formula row.
  - `Orders[[#Data],[Amount]]` for the complete data column (`Orders[Amount]` is valid, but prefer explicit `#Data` for whole-column aggregates).
  - `[@[Amount]]` is valid only inside the Host table's calculated column.
  - Keep current-row and full-column references distinct when copying formulas; await calculation, then verify both formula text and computed values.
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FWorksheet.addTable`, `FWorksheet.removeTable`, `FWorksheet.addTableTheme`, `FWorksheet.setTableFilter`
  - `FWorkbook.getTableInfo`, `FWorkbook.getTableInfoByName`, `FWorksheet.getSubTableInfos`, `TableColumnFilterTypeEnum`

## Readback & verification

- Look up a table by name with `workbook.getTableInfoByName("Orders")` or by ID with `workbook.getTableInfo(tableId)`.
- List all tables on a worksheet with `sheet.getSubTableInfos()`.
- Inspect `info.columns` when you need stable column IDs (for example, to bind a Table Slicer).
