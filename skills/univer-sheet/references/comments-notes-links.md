# Sheet Comments, Notes, and Hyperlinks

Excel distinguishes two annotation types: **classic cell comments (sticky notes)** import as **Notes** (`sheet.getNotes()` / `range.getNote()`), whereas modern **threaded comments** live in `sheet.getComments()` / `range.getComment()`. Check both when a workbook mentions "comments".

## Notes (Excel classic comments / sticky notes)

Inspect all notes on a sheet with `sheet.getNotes()` (returns `{ id, row, col, note, ... }[]` with 0-based `row`/`col`), or one cell with `range.getNote()`. Create or update with `range.createOrUpdateNote(options)` and delete with `range.deleteNote()`:

```js
const notes = sheet.getNotes(); // all notes on the sheet (0-based row, col)
sheet.getRange("B2").createOrUpdateNote({
  note: "Assumes 10% tax rate",
  width: 160,
  height: 60,
  show: true,
});
```

## Comments (threaded)

Add threaded comments asynchronously with `await range.addCommentAsync(...)`. Pass either a plain string or a builder created via `api.newTheadComment()` (note SDK spelling: `Thead`, without `r`):

```js
await sheet.getRange("A2").addCommentAsync("Verify Q4 figure");
```

## Hyperlinks

Add hyperlinks asynchronously with `await range.setHyperLink(url, label?)`, inspect with `range.getHyperLinks()`, and remove with `range.cancelHyperLink(link?)`:

```js
await sheet.getRange("C6").setHyperLink("https://univer.ai", "Univer Docs");

// Cancel a specific hyperlink (or call cancelHyperLink() with no args to clear all in the range)
const links = sheet.getRange("C6").getHyperLinks();
if (links[0]) sheet.getRange("C6").cancelHyperLink(links[0]);
```

## Exact `univer_api` (`action: "show"`) targets

- `FWorksheet.getNotes`, `FRange.createOrUpdateNote`, `FRange.getNote`, `FRange.deleteNote`
- `FRange.addCommentAsync`, `FRange.getComment`, `FWorksheet.getComments`, `FUniver.newTheadComment`, `FThreadComment`
- `FRange.setHyperLink`, `FRange.getHyperLinks`, `FRange.cancelHyperLink`

## Readback & verification

- Notes (classic Excel comments): `sheet.getNotes()` / `range.getNote()`.
- Comments (threaded): `sheet.getComments()` / `range.getComment()`.
- Hyperlinks: `range.getHyperLinks()`.
