# Sheet Charts

Build detached chart info with `sheet.newChart(api.Enum.ChartTypeString.<Type>)`, configure it via the fluent builder, then insert it with `await sheet.insertChart(info)`.

## Standard chart recipe

```js
const info = sheet
  .newChart(api.Enum.ChartTypeString.Column)
  .setSource({ range: "A1:C5", orientation: api.Enum.ChartSourceOrientation.Columns })
  .setPosition("E2") // A1 anchor or { row, column, rowOffset?, columnOffset? }; or .setAbsolutePosition(x, y)
  .setSize(560, 340)
  .setTitle("Quarterly Sales") // string or { text, visible?, position?, alignment? }
  .setLegend({ position: "bottom" })
  .build();
const chart = await sheet.insertChart(info);
```

## Dual-axis combination chart recipe

Use `ChartTypeString.Combination` to mix series types and bind individual series to the left or right Y axis:

```js
const combo = sheet
  .newChart(api.Enum.ChartTypeString.Combination)
  .setSource({ range: "A1:C5" })
  .setCategoryField(0)
  .setValueFields([1, 2])
  .setSeriesType({ name: "Revenue" }, api.Enum.ChartSeriesTypeString.Column)
  .setSeriesAxis({ name: "Revenue" }, api.Enum.ChartSeriesAxis.Left)
  .setSeriesType({ name: "Margin" }, api.Enum.ChartSeriesTypeString.Line)
  .setSeriesAxis({ name: "Margin" }, api.Enum.ChartSeriesAxis.Right)
  .setYAxisTitle("Revenue ($k)")
  .setRightYAxisTitle("Margin (%)")
  .setPosition("E18")
  .setSize(560, 340)
  .setTitle("Revenue vs Margin")
  .build();
const comboChart = await sheet.insertChart(combo);
```

## Key conventions & API lookup

- **Chart types & builders**: Call `univer_api` (`action: "show"`, `queries: ["ChartTypeString"]`) for all supported types, and `show` the matching `<Builder>` for type-specific methods:
  - `FChartBuilderBase` (shared source, title, legend, theme, placement)
  - `FAxisChartBuilder` (Cartesian axes, gridlines, mark lines)
  - `FCombinationChartBuilder` (mixed series types and dual axes)
  - `FPieChartBuilder`, `FGaugeChartBuilder`, `FHistogramChartBuilder`, `FSunburstChartBuilder`, `FTreemapChartBuilder`, `FChordChartBuilder`
- **Series selectors**: Prefer header-name selectors `{ name: "Revenue" }` in `setSeriesType` / `setSeriesAxis` (numeric indices map to physical source columns, including the category column).
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FWorksheet.newChart`, `FWorksheet.insertChart`, `FWorksheet.getCharts`, `FChart`
  - `ChartTypeString`, `ChartSourceOrientation`, `ChartSeriesTypeString`, `ChartSeriesAxis`

## Readback, editing & verification

- List live charts with `sheet.getCharts()`.
- Inspect persisted configuration, data source, and placement with `chart.getInfo()` (`info.config`, `info.dataSource`, `info.anchor`, `info.size`).
- Edit an existing chart via `chart.toBuilder()`, and delete it with `await chart.remove()`.
- When layout or visual polish matters, render the chart range with `univer_screenshot` to confirm titles, legends, axes, and placement do not overlap data.
