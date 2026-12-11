# Sheet Slicers and Timelines

Slicers filter Tables or Pivot tables interactively; Timelines filter date fields on Pivot tables.

## Table slicer recipe

Obtain `col.id` from `workbook.getTableInfo(tableId).columns` and bind the slicer with `setTableReference`:

```js
const col = workbook.getTableInfo(tableId).columns[0];
const slicerInfo = sheet
  .newSlicer(col.id)
  .setTableReference({ subUnitId: sheet.getSheetId(), tableId })
  .setPosition("E2")
  .setSize(220, 180)
  .build();
const slicer = await sheet.insertSlicer(slicerInfo);
await slicer.setSelection({
  mode: api.Enum.FilterSelectionMode.Include,
  values: [{ type: api.Enum.RecordValueType.String, value: "North" }],
});
```

## Pivot slicer & timeline recipe

Obtain `field.id` from `pt.getSourceFieldsInfo()`, then build from `pt.newSlicer(field.id)` or `pt.newTimeline(dateField.id)`:

```js
const dateField = pt.getSourceFieldsInfo().find((f) => f.name === "Date");
const tlInfo = pt.newTimeline(dateField.id).setPosition("E13").setSize(320, 130).build();
const tl = await sheet.insertTimeline(tlInfo);
await tl.setLevel(api.Enum.TimelineLevel.Quarter);
await tl.setDateRange({ startDate: 45658, endDate: 45838, useWholeDay: true });
```

## Key conventions & API lookup

- Slicer and timeline builders are detached; setters and `build()` do not mutate the sheet until `await sheet.insertSlicer(info)` or `await sheet.insertTimeline(info)` runs.
- Date ranges on timelines use Excel date serial numbers (same numeric serial convention as Sheet date cells).
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FWorksheet.newSlicer`, `FPivotTable.newSlicer`, `FWorksheet.insertSlicer`, `FWorksheet.getSlicers`, `FSheetSlicerBuilder`, `FSheetSlicer`
  - `FPivotTable.newTimeline`, `FWorksheet.insertTimeline`, `FWorksheet.getTimelines`, `FSheetTimeline`
  - `FilterSelectionMode`, `RecordValueType`, `TimelineLevel`

## Readback & verification

- List live slicers with `sheet.getSlicers()` and read active selections with `slicer.getSelection()`.
- List live timelines with `sheet.getTimelines()` and read active ranges with `tl.getDateRange()`.
- Confirm the bound Table or Pivot table reflects the filtered state, and use `univer_screenshot` when verifying visual placement.
