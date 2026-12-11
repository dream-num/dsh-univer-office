# Sheet Over-grid Images

Create an image through `sheet.newOverGridImage()`, set an explicit size and position, await `buildAsync()`, then pass the built data to `sheet.insertImages()`. For a local image, pass the original image data URI with `api.Enum.ImageSourceType.BASE64`:

```js
const sheet = workbook.getActiveSheet();
const image = await sheet
  .newOverGridImage()
  .setSource(imageDataUri, api.Enum.ImageSourceType.BASE64)
  .setColumn(1)
  .setRow(1)
  .setWidth(640)
  .setHeight(360)
  .buildAsync();
sheet.insertImages([image]);
```

Verify later with `sheet.getImages()[0].toBuilder().getSource()` and `getSourceType()`.
