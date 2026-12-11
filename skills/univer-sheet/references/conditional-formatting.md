# Sheet Conditional Formatting

Build rules with `sheet.newConditionalFormattingRule()`, register them with `sheet.addConditionalFormattingRule(rule)`, and manage priority or deletion by `cfId`.

## Add, prioritize & delete recipe

```js
const ranges = [sheet.getRange("B2:B6").getRange()];

const highRule = sheet
  .newConditionalFormattingRule()
  .whenNumberGreaterThan(90)
  .setBackground("#D4EFDF")
  .setRanges(ranges)
  .build();
const midRule = sheet
  .newConditionalFormattingRule()
  .whenNumberGreaterThan(70)
  .setBackground("#FFF2CC")
  .setRanges(ranges)
  .build();

sheet.addConditionalFormattingRule(highRule);
sheet.addConditionalFormattingRule(midRule);

// Inspect, reorder priority (index 0 = highest priority), or delete by cfId
const rules = sheet.getConditionalFormattingRules();
sheet.moveConditionalFormattingRule(rules[1].cfId, rules[0].cfId, "before");
// sheet.deleteConditionalFormattingRule(rule.cfId);
```

## Key conventions & API lookup

- Rule priority is ordered from index `0` (highest) downward.
- Pass `IRange[]` (`[range.getRange()]`), not `FRange[]`, to `.setRanges(...)`.
- Colors in `.setBackground(...)` and `.setFontColor(...)` must be xlsx-safe (`"#RRGGBB"` or `"rgb(r,g,b)"`).
- For color scales, data bars, icon sets, rank/average/duplicate/unique rules, or custom formulas, inspect the matching builder and config interfaces via `univer_api` (`action: "show"`):
  - `FConditionalFormattingBuilder` (`setColorScale`, `setDataBar`, `setIconSet`, `setAverage`, `setRank`, `setDuplicateValues`, `setUniqueValues`, `whenFormulaSatisfied`)
  - `ConditionalFormatHighlightRuleBuilder`, `ConditionalFormatColorScaleRuleBuilder`, `ConditionalFormatDataBarRuleBuilder`, `ConditionalFormatIconSetRuleBuilder`
- **Icon sets (`setIconSet`)**: pass `{ isShowValue: true, iconConfigs }` with entries `{ operator, value: { type, value }, iconType, iconId }` ordered highest threshold first (`iconId: "0"`, `"1"`, `"2"`, …); call `builder.getIconMap()` for valid `iconType` keys and icon counts.
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FWorksheet.newConditionalFormattingRule`, `FWorksheet.addConditionalFormattingRule`, `FWorksheet.getConditionalFormattingRules`
  - `FWorksheet.moveConditionalFormattingRule`, `FWorksheet.deleteConditionalFormattingRule`, `FConditionalFormattingBuilder`
  - `ConditionalFormatHighlightRuleBuilder`, `ConditionalFormatColorScaleRuleBuilder`, `ConditionalFormatDataBarRuleBuilder`, `ConditionalFormatIconSetRuleBuilder`
  - `IIconSet`, `CFNumberOperator`, `CFValueType`

## Readback & verification

- Read back all rules in priority order with `sheet.getConditionalFormattingRules()`.
- When appearance matters, render the target range with `univer_screenshot` to confirm colors, data bars, or icon sets evaluate as expected.
