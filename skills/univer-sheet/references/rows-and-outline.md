# Sheet Rows, Columns, Freeze, and Outline

Manage worksheet structure with 0-based row and column indices.

## Structure, freeze & outline recipe

```js
// Insert / delete / resize rows and columns (0-based indices; size explicitly with setRowHeights / setColumnWidths)
sheet.insertRowsBefore(1, 1);
sheet.deleteRows(9, 1);
sheet.setRowHeights(0, 1, 36);
sheet.setColumnWidths(0, 3, 140);

// Freeze header row and hide row index 5 (row 6 in A1)
sheet.setFrozenRows(1);
sheet.hideRows(5, 1);

// Group rows 1..3 (0-based) into an outline and toggle collapse state
await sheet.addRowOutline(1, 3);
await sheet.setDimensionOutlineCollapsed(0, 1, true);
await sheet.setDimensionOutlineCollapsed(0, 1, false);
```

## Bulk row deletion & partial-column shifts

Avoid calling `deleteRows(r, 1)` inside a large loop (each call triggers a full sheet shift). Choose one of two patterns:

```js
// Pattern 1: merge contiguous 0-based row indices into runs and delete bottom-up
// (e.g. rowsToDelete = [1, 2, 3, 7, 8] -> deleteRows(7, 2), then deleteRows(1, 3))
const runs = [];
for (const r of [...rowsToDelete].sort((a, b) => a - b)) {
  const prev = runs[runs.length - 1];
  if (prev && r === prev.start + prev.count) prev.count += 1;
  else runs.push({ start: r, count: 1 });
}
for (let i = runs.length - 1; i >= 0; i--) {
  sheet.deleteRows(runs[i].start, runs[i].count);
}

// Pattern 2: for many scattered deletions or shifting only a column block (e.g. A:E without moving I),
// clone and filter getCellDataGrid() in JS (structuredClone avoids in-place mutation if using clearContent()),
// clear the block, and write kept rows in one setValues() call
const block = sheet.getRange("A1:E1102");
const kept = structuredClone(block.getCellDataGrid()).filter((row) => keepRow(row));
block.clear();
if (kept.length > 0) sheet.getRange(`A1:E${kept.length}`).setValues(kept);
```

## Exact `univer_api` (`action: "show"`) targets

- `FWorksheet.insertRowsBefore`, `FWorksheet.deleteRows`, `FWorksheet.deleteColumns`, `FRange.deleteCells`
- `FWorksheet.setRowHeights`, `FWorksheet.setColumnWidths`, `FWorksheet.getRowHeight`, `FWorksheet.getColumnWidth`
- `FWorksheet.hideRows`, `FWorksheet.showRows`, `FWorksheet.setFrozenRows`, `FWorksheet.getFreeze`, `FWorksheet.getFrozenRows`, `FWorksheet.getFrozenColumns`
- `FWorksheet.addRowOutline`, `FWorksheet.setDimensionOutlineCollapsed`, `FWorksheet.getDimensionOutlines`

## Readback & verification

- Read freeze state with `sheet.getFreeze()`, `sheet.getFrozenRows()`, and `sheet.getFrozenColumns()`, and sizes with `sheet.getRowHeight(r)` and `sheet.getColumnWidth(c)`.
- Read row/column visibility (including manual hide and filter/slicer) via `sheet.getSheet().getRowVisible(r)`, `sheet.getSheet().getColVisible(c)`, `sheet.getSheet().getHiddenRows(start?, end?)`, or `sheet.getSheet().getHiddenCols(start?, end?)` (for AutoFilter rows only, `sheet.getFilter()?.getFilteredOutRows()` also works).
- Inspect row or column outlines with `sheet.getDimensionOutlines(axis)` (`0` for rows, `1` for columns).
