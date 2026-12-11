# Sheet Rich Text

Use rich text when mixed styling inside one cell is required.

Rich text stores styled runs in `cell.p`, not `cell.v`. Build it with `api.newRichText()`; never construct `cell.p.body.textRuns` by hand.

```js
const rich = api.newRichText();
rich.insertText("Hello World");
rich.setStyle(0, 5, { bl: 1, cl: { rgb: "#FF0000" } });
workbook.getActiveSheet().getRange("A1").setRichTextValueForCell(rich);
```

- `setStyle(start, end, style)` uses a half-open character range `[start, end)`. The builder has no `getLength`/`getText` helper, so derive offsets from the JavaScript strings you insert.
- Common style fields: `bl` bold, `it` italic, `cl` text color, `bg` background color. Colors must be xlsx-safe `#RRGGBB` or `rgb(r,g,b)`.
- For ranges, call `setRichTextValues` with one builder or `RichTextValue` per cell.
- When highlighting repeated terms, find each substring and apply one style per matched range; do not style one character at a time.
- Verify by reading back `getCellData().p` and checking `body.textRuns` ranges and `ts` styles.
