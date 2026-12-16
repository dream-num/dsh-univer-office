import { readFile, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, posix } from 'node:path'
import { FileSource } from '@univerjs/protocol'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startGateway, type GatewayHarness } from '../support/gateway.ts'
import { closeServer, listen, postJson } from '../support/net.ts'
import {
  buildDocx,
  complexField,
  countMatches,
  parseXml,
  readOoxmlParts,
  readZip,
  run
} from '../support/ooxml.ts'
import { repoPath } from '../support/paths.ts'

/** A4 landscape one-paragraph document with the page setup imports must preserve. */
const LANDSCAPE_DOCX = buildDocx({
  body:
    `<w:p>${run('landscape probe')}</w:p>` +
    '<w:sectPr><w:pgSz w:w="16839" w:h="11907" w:orient="landscape"/>' +
    '<w:pgMar w:top="1800" w:right="1440" w:bottom="1800" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>'
})

/** Twip-derived geometry survives as floating-point pixels; compare with slack. */
const near = (expected: number) => expect.closeTo(expected, 1)

describe('import and export through the bundled exchange', () => {
  let gateway: GatewayHarness
  let worktreeId: string

  const importFile = async (name: string, bytes: Buffer | string, extra = {}) => {
    const source = join(gateway.workspace, name)
    await writeFile(source, bytes)
    const imported = await gateway.service.importUnitContent({
      ...gateway.scoped,
      source,
      sourceWorkspace: gateway.workspace,
      worktreeId,
      name,
      ...extra
    })
    return imported.result
  }
  const exportUnit = async (
    unitId: string,
    name: string,
    options: { worktreeId?: string; worksheetId?: string; tableId?: string } = {}
  ) => {
    const output = join(gateway.workspace, name)
    await gateway.service.exportUnitContent({
      ...gateway.scoped,
      worktreeId,
      ...options,
      unitId,
      output,
      outputWorkspace: gateway.workspace
    })
    return output
  }

  beforeAll(async () => {
    gateway = await startGateway()
    worktreeId = await gateway.createWorktree('exchange')
  })

  afterAll(async () => {
    await gateway?.dispose()
  })

  it.each([
    ['slide-picture', 'ppt/slides'],
    ['layout-picture', 'ppt/slideLayouts']
  ])('preserves the embedded image when exporting %s from a draft (#122)', async (name, folder) => {
    const source = await readFile(repoPath('test', 'fixtures', 'exchange', `${name}.pptx`))
    const imported = await importFile(`${name}.pptx`, source)
    const output = await readFile(await exportUnit(imported.unitId, `${name}-out.pptx`))
    expectPicture(output, folder, readZip(source).get('ppt/media/image1.png')!)
  })

  it('uses a transparent placeholder for an external image without fetching it on export (#122)', async () => {
    let requests = 0
    const server = createServer((_request, response) => {
      requests++
      response.writeHead(404).end()
    })
    const port = await listen(server)
    try {
      const unitId = await gateway.createUnit(worktreeId, 'doc', 'Linked image')
      const code = `return !!(await doc.insertImage({source: 'http://127.0.0.1:${port}/linked.png',
        imageSourceType: api.Enum.ImageSourceType.URL, width: 32, height: 32, textRange: {startOffset: 0}}));`
      expect(await gateway.execute(worktreeId, unitId, code)).toMatchObject({
        committed: true,
        value: true
      })
      const beforeExport = requests
      const output = await readFile(await exportUnit(unitId, 'external.docx'))
      expect(requests).toBe(beforeExport)
      expectPicture(
        output,
        'word',
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
          'base64'
        )
      )
    } finally {
      await closeServer(server)
    }
  })

  it('rejects an embedded picture owned by another Unit in the same draft (#122)', async () => {
    const source = await readFile(repoPath('test', 'fixtures', 'exchange', 'slide-picture.pptx'))
    const owner = await importFile('picture-owner.pptx', source)
    const snapshot = await gateway.execute(worktreeId, owner.unitId, 'return presentation.save()')
    const copy = await postJson(
      `${gateway.origin}/uf/${gateway.fileKey}/worktrees/${worktreeId}/units`,
      {
        type: 3,
        name: 'Copied image reference',
        snapshot: { ...snapshot.value, id: 'copied-slide' }
      }
    )
    expect(copy.unitId).toBe('copied-slide')
    await expect(exportUnit(copy.unitId, 'foreign-picture.pptx')).rejects.toThrow(
      'The embedded Office file was not found'
    )
  })

  describe('docx page setup', () => {
    let traditional: string

    it('imports docx as a Traditional Doc that keeps its section', async () => {
      const imported = await importFile('landscape-src.docx', LANDSCAPE_DOCX)
      expect(imported).toMatchObject({ unitId: expect.any(String), kind: 'doc' })
      traditional = imported.unitId
      const layout = await gateway.execute(
        worktreeId,
        traditional,
        'return { flavor: doc.getDocumentFlavor(), traditional: doc.isTraditional(), sections: doc.getSections().length };'
      )
      expect(layout.value).toEqual({ flavor: 1, traditional: true, sections: 1 })
    })

    it('round-trips the landscape page size, orientation, and margins', async () => {
      const output = await exportUnit(traditional, 'landscape-roundtrip.docx')
      expect((await stat(output)).size).toBeGreaterThan(0)
      const reimported = await gateway.service.importUnitContent({
        ...gateway.scoped,
        source: output,
        sourceWorkspace: gateway.workspace,
        worktreeId,
        name: 'Imported Roundtrip'
      })
      expect(reimported.result).toMatchObject({ unitId: expect.any(String), kind: 'doc' })
      const layout = await gateway.execute(
        worktreeId,
        reimported.result.unitId,
        'const section = doc.getSections()[0]; const page = section ? section.getEffectivePageSetup() : undefined; return { flavor: doc.getDocumentFlavor(), traditional: doc.isTraditional(), sections: doc.getSections().length, page: page === undefined ? null : page };'
      )
      expect(layout.value).toMatchObject({
        flavor: 1,
        traditional: true,
        sections: 1,
        page: {
          pageSize: { width: near(1122.6), height: near(793.8) },
          margins: { top: near(120), left: near(96) },
          pageOrient: 1
        }
      })
    })

    it('imports docx as a Modern Doc on request', async () => {
      const imported = await importFile('landscape-modern.docx', LANDSCAPE_DOCX, {
        docType: 'modern'
      })
      expect(imported).toMatchObject({ unitId: expect.any(String), kind: 'doc' })
      const layout = await gateway.execute(
        worktreeId,
        imported.unitId,
        'return { flavor: doc.getDocumentFlavor(), traditional: doc.isTraditional() };'
      )
      expect(layout.value).toEqual({ flavor: 2, traditional: false })
    })

    it('rejects docType on a non-docx import', async () => {
      await expect(
        importFile('misflagged.csv', 'name,value\nalpha,1\n', { docType: 'modern' })
      ).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
    })
  })

  describe('server exchange routes', () => {
    const exchangeBase = () => `${gateway.origin}/uf/${gateway.fileKey}/universer-api`
    const upload = async (bytes: Buffer, type: string, name: string) => {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(bytes)], { type }), name)
      const response = await fetch(
        `${exchangeBase()}/stream/file/upload?size=${bytes.byteLength}&source=${FileSource.HttpImport}&flate=false`,
        { method: 'POST', body: form }
      )
      expect(response.status, await response.clone().text()).toBe(201)
      return (await response.json()).FileId
    }
    const download = async (fileId: string) => {
      const signed = await (await fetch(`${exchangeBase()}/file/${fileId}/sign-url`)).json()
      return fetch(`${gateway.origin}${signed.url}`)
    }

    const exportFromRibbon = async (unitId: string, type: number, format: string) => {
      const exporting = await postJson(`${exchangeBase()}/exchange/${type}/export`, {
        unitID: unitId,
        format
      })
      const exported = await waitForExchangeTask(exchangeBase(), exporting.taskID)
      expect(exported.status, exported.error?.message).toBe('done')
      const response = await download(exported.export.fileID)
      expect(response.ok).toBe(true)
      return Buffer.from(await response.arrayBuffer())
    }

    async function createPictureDraft(kind: 'doc' | 'sheet') {
      const source = await readFile(repoPath('test', 'fixtures', 'exchange', 'slide-picture.pptx'))
      const png = readZip(source).get('ppt/media/image1.png')!
      const draft = await gateway.createWorktree(`embedded-${kind}`)
      const unitId = await gateway.createUnit(draft, kind, 'Picture')
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'picture.png')
      const uploaded = await fetch(
        `${gateway.origin}/uf/${gateway.fileKey}/worktrees/${draft}/universer-api/stream/file/upload?source=${FileSource.UnitEmbedded}&assign=${unitId}&size=${png.length}`,
        { method: 'POST', body: form }
      )
      expect(uploaded.status).toBe(201)
      const { FileId } = await uploaded.json()
      const image = JSON.stringify(FileId)
      const code =
        kind === 'doc'
          ? `const paragraph = doc.getParagraphs()[0];
           const offset = paragraph.getRange().startOffset;
           return !!(await doc.insertImage({source: ${image}, imageSourceType: api.Enum.ImageSourceType.UUID,
             width: 32, height: 32, textRange: {startOffset: offset, endOffset: offset, collapsed: true, segmentId: paragraph.getSegmentId()}}));`
          : `const sheet = workbook.getActiveSheet();
           const picture = await sheet.newOverGridImage().setSource(${image}, api.Enum.ImageSourceType.UUID)
             .setColumn(1).setRow(1).setWidth(32).setHeight(32).buildAsync();
           sheet.insertImages([picture]); return true;`
      expect(await gateway.execute(draft, unitId, code)).toMatchObject({
        committed: true,
        value: true
      })
      return { draft, unitId, png }
    }

    it('keeps floating images editable after tool and Viewer XLSX imports (univer-cli#96)', async () => {
      const source = await createPictureDraft('sheet')
      const bytes = await readFile(
        await exportUnit(source.unitId, 'picture.xlsx', { worktreeId: source.draft })
      )
      const tool = await importFile('tool.xlsx', bytes)
      const fileID = await upload(
        bytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'viewer.xlsx'
      )
      const task = await postJson(`${exchangeBase()}/exchange/2/import`, { fileID, outputType: 1 })
      const imported = await waitForExchangeTask(exchangeBase(), task.taskID)
      expect(imported.status, imported.error?.message).toBe('done')
      const viewerDraft = await gateway.createWorktree('edit-viewer-import')
      async function expectRemoval(draft: string, id: string, remove: string) {
        const edit = await gateway.execute(
          draft,
          id,
          `
          const sheet = workbook.getActiveSheet()
          const image = sheet.getImages()[0]
          const owner = image.getUnitId()
          await ${remove}
          return {owner, workbook: workbook.getId(), remaining: sheet.getImages().length}
        `
        )
        expect(edit).toMatchObject({
          committed: true,
          value: { owner: id, workbook: id, remaining: 0 }
        })
      }
      await expectRemoval(worktreeId, tool.unitId, 'image.remove()')
      await expectRemoval(viewerDraft, imported.import.unitID, 'sheet.deleteImages([image])')
    })

    it.each([
      { kind: 'doc', type: 1, format: 'docx', folder: 'word' },
      { kind: 'sheet', type: 2, format: 'xlsx', folder: 'xl/drawings' }
    ] as const)(
      'embeds the uploaded $kind image in both draft and trunk exports (#122)',
      async ({ kind, type, format, folder }) => {
        const { draft, unitId, png } = await createPictureDraft(kind)
        expectPicture(
          await readFile(await exportUnit(unitId, `draft.${format}`, { worktreeId: draft })),
          folder,
          png
        )
        await gateway.transition(draft, 'ready', 'ready')
        await gateway.transition(draft, 'merge', 'merged')
        expectPicture(await exportFromRibbon(unitId, type, format), folder, png)
      }
    )

    it('recalculates dynamic array formulas with spill metadata on direct Sheet export', async () => {
      const draft = await gateway.createWorktree('sheet-array-export')
      const unitId = await gateway.createUnit(draft, 'sheet', 'ArrayFormula')
      const code = `
        const sheet = workbook.getActiveSheet()
        sheet.getRange('A1').setValue(4)
        sheet.getRange('B1').setValue('=A1*10')
        sheet.getRange('C1').setValue('=SEQUENCE(A1)')
        return true
      `
      expect(await gateway.execute(draft, unitId, code)).toMatchObject({
        committed: true,
        value: true
      })

      const parts = await readOoxmlParts(
        await exportUnit(unitId, 'array.xlsx', { worktreeId: draft })
      )
      const sheetXml = parts.get('xl/worksheets/sheet1.xml')
      expect(sheetXml).toBeDefined()
      interface SheetCellXml {
        '@_r': string
        '@_cm'?: string
        f?: { '@_t'?: string; '@_ref'?: string; '#text'?: string }
        v?: { '#text'?: string }
      }
      const sheet = parseXml<{
        worksheet?: { sheetData?: { row?: Array<{ c?: SheetCellXml[] }> } }
      }>(sheetXml!)
      const cells = new Map(
        (sheet.worksheet?.sheetData?.row ?? [])
          .flatMap((row) => row.c ?? [])
          .map((cell) => [cell['@_r'], cell])
      )

      expect(Number(cells.get('B1')?.v?.['#text'])).toBe(40)
      expect(cells.get('C1')).toMatchObject({
        '@_r': 'C1',
        f: {
          '@_t': 'array',
          '@_ref': 'C1:C4',
          '#text': expect.stringContaining('SEQUENCE(A1)')
        }
      })
      expect(Number(cells.get('C1')?.v?.['#text'])).toBe(1)
      expect(Number(cells.get('C2')?.v?.['#text'])).toBe(2)
      expect(Number(cells.get('C3')?.v?.['#text'])).toBe(3)
      expect(Number(cells.get('C4')?.v?.['#text'])).toBe(4)

      const cmIndex = Number(cells.get('C1')?.['@_cm'])
      expect(cmIndex).toBeGreaterThan(0)
      const metadataXml = parts.get('xl/metadata.xml')
      expect(metadataXml).toBeDefined()
      const metadata = parseXml<{
        metadata?: {
          metadataTypes?: { metadataType?: Array<{ '@_name'?: string }> }
          cellMetadata?: { bk?: Array<{ rc?: Array<{ '@_t'?: string }> }> }
        }
      }>(metadataXml!).metadata
      const typeIndex = Number(metadata?.cellMetadata?.bk?.[cmIndex - 1]?.rc?.[0]?.['@_t'])
      expect(metadata?.metadataTypes?.metadataType?.[typeIndex - 1]?.['@_name']).toBe('XLDAPR')
    })

    it('exports a merged tool-imported Slide directly from trunk via the Gateway route', async () => {
      const source = await readFile(repoPath('test', 'fixtures', 'exchange', 'slide-picture.pptx'))
      const draft = await gateway.createWorktree('trunk-direct-export')
      const imported = await importFile('trunk-slide.pptx', source, { worktreeId: draft })
      await gateway.transition(draft, 'ready', 'ready')
      await gateway.transition(draft, 'merge', 'merged')

      const output = join(gateway.workspace, 'trunk-slide-out.pptx')
      const exported = await gateway.service.exportUnitContent({
        ...gateway.scoped,
        unitId: imported.unitId,
        output,
        outputWorkspace: gateway.workspace
      })
      expect(exported.result).toMatchObject({
        scope: 'trunk',
        kind: 'slide',
        unitId: imported.unitId,
        outputPath: output
      })
      expectPicture(
        await readFile(output),
        'ppt/slides',
        readZip(source).get('ppt/media/image1.png')!
      )
    })

    it('preserves the embedded picture when exporting a trunk Slide from the ribbon (#122)', async () => {
      const source = await readFile(repoPath('test', 'fixtures', 'exchange', 'slide-picture.pptx'))
      const fileID = await upload(
        source,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'slide-picture.pptx'
      )
      const importing = await postJson(`${exchangeBase()}/exchange/3/import`, {
        fileID,
        outputType: 1
      })
      const imported = await waitForExchangeTask(exchangeBase(), importing.taskID)
      expect(imported.status).toBe('done')
      expectPicture(
        await exportFromRibbon(imported.import.unitID, 3, 'pptx'),
        'ppt/slides',
        readZip(source).get('ppt/media/image1.png')!
      )
    })

    it('imports an uploaded CSV and exports it back to xlsx', async () => {
      const csv = Buffer.from('name,value\nserver,7\n', 'utf8')
      const fileID = await upload(csv, 'text/csv', '服务端.csv')
      const importTask = await postJson(`${exchangeBase()}/exchange/2/import`, {
        fileID,
        outputType: 1,
        options: {}
      })
      const imported = await waitForExchangeTask(exchangeBase(), importTask.taskID)
      expect(imported.status).toBe('done')
      expect(imported.import?.unitID).toEqual(expect.any(String))
      const exportTask = await postJson(`${exchangeBase()}/exchange/2/export`, {
        unitID: imported.import.unitID,
        format: 'xlsx',
        options: {}
      })
      const exported = await waitForExchangeTask(exchangeBase(), exportTask.taskID)
      expect(exported.export?.fileID).toEqual(expect.any(String))
      const downloaded = await download(exported.export.fileID)
      expect(downloaded.ok).toBe(true)
      expect((await downloaded.arrayBuffer()).byteLength).toBeGreaterThan(0)
    })

    it.each([
      { mode: 'default', options: {}, flavor: 1 },
      { mode: 'modern', options: { doc: { docType: 'modern' } }, flavor: 2 }
    ])('imports an uploaded DOCX in $mode mode', async ({ options, flavor }) => {
      const fileID = await upload(
        LANDSCAPE_DOCX,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'landscape-src.docx'
      )
      const task = await postJson(`${exchangeBase()}/exchange/1/import`, {
        fileID,
        outputType: 2,
        options
      })
      const imported = await waitForExchangeTask(exchangeBase(), task.taskID)
      expect(imported.status).toBe('done')
      expect(imported.import?.jsonID).toEqual(expect.any(String))
      const downloaded = await download(imported.import.jsonID)
      expect(downloaded.ok).toBe(true)
      const snapshot = (await downloaded.json()).snapshot?.doc
      const document = JSON.parse(
        Buffer.from(String(snapshot?.originalMeta ?? ''), 'base64').toString('utf8')
      )
      expect(document.documentStyle?.documentFlavor).toBe(flavor)
      if (flavor === 2) return
      expect(document.body?.sectionBreaks?.[0]).toMatchObject({
        pageSize: { width: near(1122.6), height: near(793.8) },
        marginTop: near(120),
        marginLeft: near(96)
      })
    })
  })

  describe('docx fidelity regressions', () => {
    // WPS and Word write explicit `w:val="0"`; a bare `<w:bidi/>` means RTL on (ST_OnOff).
    it('keeps explicit left-to-right bidi on docx round-trip (#91)', async () => {
      const paragraphs = [
        '（一）自选活动',
        '1.指导幼儿丢沙包时要保持距离。',
        '2.活动结束后整理器材。'
      ]
      const imported = await importFile(
        'bidi.docx',
        buildDocx({
          body: paragraphs
            .map((text) => `<w:p><w:pPr><w:bidi w:val="0"/></w:pPr>${run(text)}</w:p>`)
            .join('')
        })
      )
      const document = (
        await readOoxmlParts(await exportUnit(imported.unitId, 'bidi-out.docx'))
      ).get('word/document.xml')!
      expect(countMatches(document, /<w:bidi\/>/)).toBe(0)
      expect(countMatches(document, /<w:bidi w:val="0"\/>/)).toBe(paragraphs.length)
      expect(document).toContain('<w:pgSz w:w="11906" w:h="16838"/>')
    })

    it('keeps PAGE and NUMPAGES footer fields through import and export (#125)', async () => {
      const imported = await importFile(
        'fields.docx',
        buildDocx({
          body: `<w:p>${run('正文段落。')}</w:p>`,
          footer: `<w:p>${run('第 ')}${complexField('PAGE', '1')}${run(' 页 / 共 ')}${complexField('NUMPAGES', '1')}${run(' 页')}</w:p>`
        })
      )
      const model = await gateway.execute(
        worktreeId,
        imported.unitId,
        `const snapshot = doc.getDocumentDataModel().getSnapshot();
         return Object.values(snapshot.footers ?? {}).flatMap((footer) =>
           (footer.body?.customRanges ?? []).map((range) => range.properties?.fieldType));`
      )
      expect(model.value).toEqual(['PAGE', 'NUMPAGES'])

      const parts = await readOoxmlParts(await exportUnit(imported.unitId, 'fields-out.docx'))
      const footers = [...parts]
        .filter(([name]) => name.startsWith('word/footer'))
        .map(([, xml]) => xml)
      const footer = footers.join('')
      expect(countMatches(footer, /<w:fldChar /)).toBe(6)
      expect(footer).toMatch(/<w:instrText[^>]*>\s*PAGE\s*</)
      expect(footer).toMatch(/<w:instrText[^>]*>\s*NUMPAGES\s*</)
    })
  })

  describe('delimited exports (#103)', () => {
    it.each([
      ['csv', ','],
      ['tsv', '\t']
    ])(
      'exports one worksheet to %s and selects by ID in a multi-sheet Unit',
      async (ext, delimiter) => {
        const unit = await gateway.createUnit(worktreeId, 'sheet', 'Orders')
        const written = await gateway.execute(
          worktreeId,
          unit,
          `workbook.getActiveSheet().getRange('A1:C2').setValues([
             ['商品','数量','小计'], ['茶,包',3,{ f: '=B2*2' }]
           ]); return true;`
        )
        expect(written.committed).toBe(true)
        const output = await exportUnit(unit, `orders.${ext}`)
        const lines = async () => (await readFile(output, 'utf8')).trim().split(/\r?\n/u)
        const firstRows = [
          ['商品', '数量', '小计'].join(delimiter),
          // Rust snapshot materialization writes integer formula results as f64 (`6.0`),
          // which exchange-node CSV/TSV export prints verbatim via serde_json::Number.
          [ext === 'csv' ? '"茶,包"' : '茶,包', '3', '6.0'].join(delimiter)
        ]
        expect(await lines()).toEqual(firstRows)

        const second = await gateway.execute(
          worktreeId,
          unit,
          `const sheet = workbook.insertSheet('Returns'); sheet.getRange('A1:B1').setValues([['退货',2]]); return sheet.getSheetId();`
        )
        expect(second).toMatchObject({ committed: true, value: expect.any(String) })
        await expect(exportUnit(unit, `orders.${ext}`)).rejects.toThrow(/worksheetId/u)
        await expect(exportUnit(unit, `orders.${ext}`, { worksheetId: 'missing' })).rejects.toThrow(
          /worksheetId/u
        )
        expect(await lines()).toEqual(firstRows)
        await exportUnit(unit, `orders.${ext}`, { worksheetId: second.value })
        expect(await lines()).toEqual([`退货${delimiter}2`])
      }
    )

    it.each(['csv', 'tsv'])(
      'exports one Base table to %s and selects by ID in a multi-table Unit',
      async (ext) => {
        const unit = await gateway.createUnit(worktreeId, 'base', 'Stock')
        const written = await gateway.execute(
          worktreeId,
          unit,
          `const table = base.getTableById('table-1'); table.addRecords([{ values: { [table.getPrimaryFieldId()]: '铅笔' } }]); return true;`
        )
        expect(written.committed).toBe(true)
        const output = await exportUnit(unit, `stock.${ext}`)
        expect(await readFile(output, 'utf8')).toContain('铅笔')

        const second = await gateway.execute(
          worktreeId,
          unit,
          `const table = base.insertTable('Supplies'); table.addRecords([{ values: { [table.getPrimaryFieldId()]: '钢笔' } }]); return table.getId();`
        )
        expect(second).toMatchObject({ committed: true, value: expect.any(String) })
        await expect(exportUnit(unit, `stock.${ext}`)).rejects.toThrow(/tableId/u)
        await exportUnit(unit, `stock.${ext}`, { tableId: second.value })
        const text = await readFile(output, 'utf8')
        expect(text).toContain('钢笔')
        expect(text).not.toContain('铅笔')
      }
    )
  })

  // Known exchange defects. Each `it.fails` body holds only the defective step, and its setup
  // runs in hooks that must pass, so an unrelated breakage cannot satisfy it. When an SDK
  // upgrade fixes a defect, its test turns red: flip it to `it` and close the issue.
  describe('known exchange issues', () => {
    let headingDoc: string

    beforeAll(async () => {
      headingDoc = await gateway.createUnit(worktreeId, 'doc', 'Headings')
      // NamedStyleType.HEADING_1 is 4 in @univerjs/core.
      const headingWrite = await gateway.execute(
        worktreeId,
        headingDoc,
        `const heading = doc.appendParagraph('一级标题');
         const updated = heading.setStyle({ namedStyleType: 4 });
         doc.appendParagraph('正文');
         return updated;`
      )
      expect(headingWrite).toMatchObject({ committed: true, value: true })
    })

    it.fails('writes heading paragraph styles for API-authored headings (#105)', async () => {
      const parts = await readOoxmlParts(await exportUnit(headingDoc, 'headings.docx'))
      expect(parts.get('word/document.xml')).toMatch(/<w:pStyle w:val="Heading1"\/>/)
      expect(parts.get('word/styles.xml')).toMatch(/w:styleId="Heading1"/)
    })

    describe('Base to xlsx', () => {
      let workbook: Map<string, string>
      let progress: { value: number; numFmtId: string }
      let tableNames: Array<string | undefined>

      beforeAll(async () => {
        const base = await gateway.createUnit(worktreeId, 'base', 'Base')
        const written = await gateway.execute(
          worktreeId,
          base,
          `const table = base.getTableById('table-1');
           if (!table) throw new Error('missing table');
           table.setName('点位台账');
           const progress = table.addField('进度', univerAPI.Enum.BaseFieldType.Progress, { field: { config: { start: 0, end: 100 } } });
           table.addRecords([{ values: { [progress.getId()]: 88 } }]);
           return true;`
        )
        expect(written).toMatchObject({ committed: true, value: true })
        workbook = await readOoxmlParts(await exportUnit(base, 'base.xlsx'))

        const cell = workbook
          .get('xl/worksheets/sheet1.xml')
          ?.match(/<c r="[A-Z]+2" s="(\d+)"><v>(0\.88|88)<\/v><\/c>/)
        const cellXfs = workbook.get('xl/styles.xml')?.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0]
        const numFmtId = [...(cellXfs ?? '').matchAll(/<xf [^>]*?numFmtId="(\d+)"/g)][
          Number(cell?.[1])
        ]?.[1]
        expect(cell, 'exported Progress cell').toBeDefined()
        expect(numFmtId, 'Progress cell number format').toBeDefined()
        progress = { value: Number(cell![2]), numFmtId: numFmtId! }

        tableNames = [...workbook]
          .filter(([name]) => /^xl\/tables\/table\d+\.xml$/.test(name))
          .map(([, xml]) => xml.match(/<table [^>]*? name="([^"]*)"/)?.[1])
        expect(tableNames).toEqual([expect.any(String)])
      })

      it('keeps the Chinese table name on the worksheet', () => {
        expect(workbook.get('xl/workbook.xml')).toContain('<sheet name="点位台账"')
      })

      it('displays a Progress value of 88 as 88% in Excel (#105)', () => {
        // Built-in formats 9 and 10 are percentages: Excel multiplies the stored value by 100.
        const percent = progress.numFmtId === '9' || progress.numFmtId === '10'
        expect(percent ? progress.value * 100 : progress.value).toBe(88)
      })

      it('keeps a usable Excel table name for a Chinese Base table (#105)', () => {
        expect(tableNames[0]).not.toMatch(/^_+$/)
      })
    })

    describe('Slide table text color (#190)', () => {
      interface SlideSrgbClrXml {
        '@_val'?: string
        alpha?: { '@_val'?: string }
      }
      interface SlideCellXml {
        txBody?: {
          p?:
            | Array<{
                r?:
                  | Array<{
                      rPr?: { solidFill?: { srgbClr?: SlideSrgbClrXml } }
                      t?: { '#text'?: string }
                    }>
                  | {
                      rPr?: { solidFill?: { srgbClr?: SlideSrgbClrXml } }
                      t?: { '#text'?: string }
                    }
              }>
            | {
                r?:
                  | Array<{
                      rPr?: { solidFill?: { srgbClr?: SlideSrgbClrXml } }
                      t?: { '#text'?: string }
                    }>
                  | {
                      rPr?: { solidFill?: { srgbClr?: SlideSrgbClrXml } }
                      t?: { '#text'?: string }
                    }
              }
        }
        tcPr?: { solidFill?: { srgbClr?: SlideSrgbClrXml } }
      }
      interface SlideXml {
        sld?: {
          cSld?: {
            spTree?: {
              graphicFrame?:
                | Array<{
                    graphic?: {
                      graphicData?: {
                        tbl?: {
                          tr?:
                            | Array<{ tc?: SlideCellXml | SlideCellXml[] }>
                            | { tc?: SlideCellXml | SlideCellXml[] }
                        }
                      }
                    }
                  }>
                | {
                    graphic?: {
                      graphicData?: {
                        tbl?: {
                          tr?:
                            | Array<{ tc?: SlideCellXml | SlideCellXml[] }>
                            | { tc?: SlideCellXml | SlideCellXml[] }
                        }
                      }
                    }
                  }
            }
          }
        }
      }

      const asArray = <T>(value: T | T[] | undefined): T[] =>
        value === undefined ? [] : Array.isArray(value) ? value : [value]

      const cells = new Map<
        string,
        { textColor: SlideSrgbClrXml | undefined; cellFill: SlideSrgbClrXml | undefined }
      >()

      beforeAll(async () => {
        const slide = await gateway.createUnit(worktreeId, 'slide', 'TableColors')
        const written = await gateway.execute(
          worktreeId,
          slide,
          `const page = presentation.getSlideByIndex(0);
           const table = page.insertTable(
             page
               .newTable()
               .setValues([['hex'], ['rgb'], ['RGB'], ['rgba'], ['RGBA']])
               .setRows(5)
               .setColumns(1)
               .setAbsolutePosition(40, 40)
               .setSize(300, 220)
               .build()
           );
           if (!table) throw new Error('missing table');
           table.setCellBackground(table.getTableRange(), '#F4F5F7');
           const inputs = [
             [0, '#0F1115'],
             [1, 'rgb(15,17,21)'],
             [2, 'RGB(15,17,21)'],
             [3, 'rgba(15,17,21,0.55)'],
             [4, 'RGBA(15,17,21,0.55)']
           ];
           for (const [row, color] of inputs) {
             if (!table.setCellTextStyle(table.getCellRange(row, 0), { cl: { rgb: color } })) {
               throw new Error('failed to set text style for row ' + row);
             }
           }
           return true;`
        )
        expect(written).toMatchObject({ committed: true, value: true })

        const parts = await readOoxmlParts(await exportUnit(slide, 'slide-table-colors.pptx'))
        const slideXml = parts.get('ppt/slides/slide1.xml')
        expect(slideXml, 'exported slide1.xml').toBeDefined()

        const parsed = parseXml<SlideXml>(slideXml!)
        const tables = asArray(parsed.sld?.cSld?.spTree?.graphicFrame).flatMap((frame) => {
          const tbl = frame.graphic?.graphicData?.tbl
          return tbl === undefined ? [] : [tbl]
        })
        for (const tbl of tables) {
          for (const row of asArray(tbl.tr)) {
            for (const cell of asArray(row.tc)) {
              const runs = asArray(cell.txBody?.p).flatMap((paragraph) => asArray(paragraph.r))
              const label = runs.map((textRun) => textRun.t?.['#text'] ?? '').join('')
              if (label.length === 0) continue
              cells.set(label, {
                textColor: runs[0]?.rPr?.solidFill?.srgbClr,
                cellFill: cell.tcPr?.solidFill?.srgbClr
              })
            }
          }
        }

        expect([...cells.keys()]).toEqual(['hex', 'rgb', 'RGB', 'rgba', 'RGBA'])
        for (const entry of cells.values()) {
          expect(entry.cellFill?.['@_val']).toBe('F4F5F7')
        }
      })

      it('writes valid hex srgbClr for #0F1115 table cell text (#190)', () => {
        const textColor = cells.get('hex')?.textColor
        expect(textColor?.['@_val']).toMatch(/^[0-9A-Fa-f]{6}$/)
        expect(textColor?.['@_val']?.toUpperCase()).toBe('0F1115')
      })

      it.fails('converts rgb(15,17,21) table cell text color to 6-digit hex (#190)', () => {
        const textColor = cells.get('rgb')?.textColor
        expect(textColor?.['@_val']).toMatch(/^[0-9A-Fa-f]{6}$/)
        expect(textColor?.['@_val']?.toUpperCase()).toBe('0F1115')
      })

      it.fails('converts RGB(15,17,21) table cell text color to 6-digit hex (#190)', () => {
        const textColor = cells.get('RGB')?.textColor
        expect(textColor?.['@_val']).toMatch(/^[0-9A-Fa-f]{6}$/)
        expect(textColor?.['@_val']?.toUpperCase()).toBe('0F1115')
      })

      it.fails('converts rgba(15,17,21,0.55) table cell text color to hex with OOXML alpha (#190)', () => {
        const textColor = cells.get('rgba')?.textColor
        expect(textColor?.['@_val']).toMatch(/^[0-9A-Fa-f]{6}$/)
        expect(textColor?.['@_val']?.toUpperCase()).toBe('0F1115')
        expect(Number(textColor?.alpha?.['@_val'])).toBe(55000)
      })

      it.fails('converts RGBA(15,17,21,0.55) table cell text color to hex with OOXML alpha (#190)', () => {
        const textColor = cells.get('RGBA')?.textColor
        expect(textColor?.['@_val']).toMatch(/^[0-9A-Fa-f]{6}$/)
        expect(textColor?.['@_val']?.toUpperCase()).toBe('0F1115')
        expect(Number(textColor?.alpha?.['@_val'])).toBe(55000)
      })
    })
  })
})

// Follow the picture's relationship on its original kind of page so an orphaned media file
// or a layout picture flattened onto a slide cannot pass the round-trip check.
function expectPicture(output: Buffer, folder: string, expectedImage: Buffer): void {
  const parts = readZip(output)
  const pictures: Buffer[] = []
  for (const [path, xml] of parts) {
    if (posix.dirname(path) !== folder || !path.endsWith('.xml')) continue
    for (const [, id] of xml.toString('utf8').matchAll(/<a:blip\b[^>]*\br:embed="([^"]+)"/g)) {
      const rels = parts.get(`${folder}/_rels/${posix.basename(path)}.rels`)?.toString('utf8')
      const rel = rels?.match(/<Relationship\s[^>]+>/g)?.find((tag) => tag.includes(` Id="${id}"`))
      const target = rel?.match(/ Target="([^"]+)"/)?.[1]
      expect(target).toBeDefined()
      const image = parts.get(posix.join(folder, target!))
      expect(image).toBeDefined()
      pictures.push(image!)
    }
  }
  expect(pictures).toEqual([expectedImage])
}

async function waitForExchangeTask(exchangeBase: string, taskId: string): Promise<any> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await fetch(`${exchangeBase}/exchange/task/${encodeURIComponent(taskId)}`)
    if (!response.ok) throw new Error(`exchange task polling failed: ${await response.text()}`)
    const task = await response.json()
    if (task.status !== 'pending') return task
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`exchange task ${taskId} did not settle`)
}
