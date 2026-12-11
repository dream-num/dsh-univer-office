# Sheet Data Validation

Build validation rules through `api.newDataValidation()` and attach them to a range with `range.setDataValidation(rule)`.

## Dropdown list recipe

```js
const rule = api.newDataValidation().requireValueInList(["Open", "Pending", "Closed"]).build();
sheet.getRange("C2:C6").setDataValidation(rule);
```

## Key conventions & API lookup

- Always construct rules with `api.newDataValidation()` (`FDataValidationBuilder`) rather than hand-crafting rule JSON.
- Look up builder methods for numeric ranges, dates, checkboxes, custom formulas, error styles, and dropdown display options via `univer_api` (`action: "show"`, `queries: ["FDataValidationBuilder"]`).
- **Exact `univer_api` (`action: "show"`) targets**:
  - `FUniver.newDataValidation`, `FDataValidationBuilder`, `FDataValidation`
  - `FRange.setDataValidation`, `FRange.getDataValidation`, `FWorksheet.getDataValidations`

## Readback & verification

- Inspect a single cell or range's active rule with `range.getDataValidation()`.
- List all validation rules on a worksheet with `sheet.getDataValidations()`.
