# Sheet Sparklines and Shapes

## Sparklines

Add sparklines with `sheet.addSparkline(sourceRanges, targetRanges, type)` using `IRange[]` (`range.getRange()`) and an explicit `SparklineTypeEnum` member, then customize styling on the returned `FSparklineGroup`:

```js
const group = sheet.addSparkline(
  [
    sheet.getRange("B2:E2").getRange(),
    sheet.getRange("B3:E3").getRange(),
    sheet.getRange("B4:E4").getRange(),
  ],
  [
    sheet.getRange("F2").getRange(),
    sheet.getRange("F3").getRange(),
    sheet.getRange("F4").getRange(),
  ],
  api.Enum.SparklineTypeEnum.LINE_CHART,
);
group?.setConfig({ lineWidth: 2 });
```

## Shapes

Insert floating shapes with `sheet.insertShape(...)` (geometry in `transform`, styling in `shapeData`), then set text on the returned `FSheetShape`:

```js
const shape = sheet.insertShape({
  shapeType: api.Enum.ShapeTypeEnum.RoundRect,
  transform: { left: 620, top: 30, width: 240, height: 110 },
  shapeData: {
    fill: { fillType: api.Enum.ShapeFillEnum.SolidFill, color: "#dbeafe" },
    stroke: { lineStrokeType: api.Enum.ShapeLineTypeEnum.SolidLine, color: "#2563eb", width: 2 },
  },
});
shape?.getText().setText("Verified Sheet Shape");
```

## Exact `univer_api` (`action: "show"`) targets

- `FWorksheet.addSparkline`, `FWorksheet.getSparklineByCell`, `FWorksheet.getAllSubSparkline`, `FSparklineGroup`, `FSparkline`, `SparklineTypeEnum`
- `FWorksheet.insertShape`, `FWorksheet.getShapes`, `FSheetShape`, `FShapeText`, `ShapeTypeEnum`

## Readback & verification

- Sparklines: inspect with `sheet.getSparklineByCell(row, col)` (0-based) or `sheet.getAllSubSparkline()`.
- Shapes: list with `sheet.getShapes()`, inspect properties with `shape.getShapeData()`, and render with `univer_screenshot` to verify placement and overlap.
