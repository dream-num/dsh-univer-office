# Sheet Filter and Sort

Create AutoFilters on a header-included range and manage column criteria through `FFilter`. Sort data ranges (excluding header and total rows) with `FRange.sort` or a full sheet with `FWorksheet.sort`.

## Sort and filter recipe

```js
// Sort data rows by column index 2 descending, then column 0 ascending (0-based worksheet columns)
sheet.getRange("A2:C6").sort([
  { column: 2, ascending: false },
  { column: 0, ascending: true },
]);

// Create an AutoFilter on A1:C6 and keep only "North" in column index 1 (column B)
const filter = sheet.getRange("A1:C6").createFilter();
filter.setColumnFilterCriteria(1, { colId: 1, filters: { filters: ["North"] } });
```

## Key conventions & API lookup

- Column indices in `sort` and `setColumnFilterCriteria` are 0-based worksheet column indices.
- Remove one column's filter criteria with `filter.removeFilterCriteria(col)`, or remove the entire AutoFilter with `filter.remove()`.
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FRange.createFilter`, `FWorksheet.getFilter`, `FFilter`
  - `FRange.sort`, `FWorksheet.sort`

## Readback & verification

- Obtain an existing filter with `const filter = sheet.getFilter()`.
- Inspect active column criteria with `filter.getColumnFilterCriteria(col)`.
- Read back sorted rows with `getCellDataGrid()` or `getDisplayValues()` to confirm header and summary rows remained in place.
