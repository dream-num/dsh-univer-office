# Sheet Pivot Tables

Create pivot tables on `workbook` (passing `range.getRange()`), then configure fields, aggregations, filters, and sorting asynchronously on the returned `FPivotTable`.

## Create & configure recipe

```js
const unitId = workbook.getId();
const subUnitId = sheet.getSheetId();
const sheetName = sheet.getSheetName();

const pt = await workbook.addPivotTable(
  { unitId, subUnitId, sheetName, range: sheet.getRange("A1:C7").getRange() },
  api.Enum.PositionTypeEnum.Existing,
  { unitId, subUnitId, row: 0, col: 4 },
);

await pt.addField(0, api.Enum.PivotTableFiledAreaEnum.Row, 0);
await pt.addField(2, api.Enum.PivotTableFiledAreaEnum.Value, 0);

const valId = pt.getFieldIdsByArea(api.Enum.PivotTableFiledAreaEnum.Value)[0];
await pt.setSubtotalType(valId, api.Enum.PivotSubtotalTypeEnum.average);
```

## Key conventions & API lookup

- Note the SDK enum spelling: `PivotTableFiledAreaEnum` (spelled `Filed`, not `Field`).
- Every mutation on `FPivotTable` (`addField`, `setSubtotalType`, `setLabelSort`, filters, etc.) is asynchronous—`await` each step before dependent calls or readback.
- Use `pt.getSourceFieldsInfo()` to inspect source field names and stable `field.id` values (also required when creating Pivot Slicers or Timelines).
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FWorkbook.addPivotTable`, `FWorksheet.getPivotTableByCell`, `FPivotTable`
  - `PivotTableFiledAreaEnum`, `PivotSubtotalTypeEnum`

## Readback & verification

- Locate an existing pivot table on a worksheet with `sheet.getPivotTableByCell(row, col)` (0-based coordinates).
- Inspect field configuration and aggregation settings with `pt.getFieldIdsByArea(...)` and `pt.getFieldSetting(fieldId)`.
- Pivot output is rendered virtually rather than stored in snapshot `cellData` (so `getCellDataGrid()` returns empty cells). Verify structure via `pt.getFieldIdsByArea(...)` / `pt.getFieldSetting(fieldId)`, and read rendered values with `range.getDisplayValues()` after the pivot updates.
