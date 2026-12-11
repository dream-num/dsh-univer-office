# Sheet Defined Names

Register named ranges or formulas on `workbook` via `workbook.newDefinedNameBuilder()` + `workbook.insertDefinedNameBuilder(...)`, or directly with `workbook.insertDefinedName(name, ref)`.

## Create & use in formula recipe

```js
const built = workbook.newDefinedNameBuilder().setName("TaxRate").setRef("'Sheet1'!$D$2").build();
workbook.insertDefinedNameBuilder(built);

// Shorthand for simple range references:
// workbook.insertDefinedName("BonusRate", "'Sheet1'!$D$3");

const calculated = api.getFormula().onCalculationResultApplied();
sheet.getRange("E2").setFormula("=100*TaxRate");
await calculated;
```

## Exact `univer_api` (`action: "show"`) targets

- `FWorkbook.newDefinedNameBuilder`, `FWorkbook.insertDefinedNameBuilder`, `FWorkbook.insertDefinedName`
- `FWorkbook.getDefinedName`, `FWorkbook.getDefinedNames`, `FDefinedNameBuilder`, `FDefinedName`

## Readback & verification

- Look up a single defined name with `workbook.getDefinedName("TaxRate")` or list all with `workbook.getDefinedNames()`, and read its target via `dn.getFormulaOrRefString()`.
- Verify dependent formula cells by registering `onCalculationResultApplied()` before calculation and reading back `getCellDataGrid()`.
