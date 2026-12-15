import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { transformSnapshotToBaseData } from '@univerjs-pro/collaboration'
import {
  DocxCompatibilityMode,
  ExchangeError,
  ExchangeErrorCode,
  ExchangeFormat,
  FormulaCalculationMode,
  exportSnapshotToBuffer,
  importBufferToSnapshot,
  type ExportOptions,
  type IImportedFile,
  type ImportOptions
} from '@univerjs-pro/exchange-node'
import { UniverInstanceType } from '@univerjs/core'
import type { UniverType } from '@univerjs/protocol'
import type { CollabService } from '../collab-service.js'

export type DirectOfficeDocType = 'traditional' | 'modern'

export type DirectOfficeUnitKind = 'doc' | 'sheet' | 'slide' | 'base'

export type DirectOfficeImportType =
  | UniverInstanceType.UNIVER_SHEET
  | UniverInstanceType.UNIVER_DOC
  | UniverInstanceType.UNIVER_SLIDE

export type DirectOfficeExportType =
  | UniverInstanceType.UNIVER_SHEET
  | UniverInstanceType.UNIVER_BASE
  | UniverInstanceType.UNIVER_DOC
  | UniverInstanceType.UNIVER_SLIDE

// Match Exchange Service: use a transparent pixel for URL images instead of fetching remote content.
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
)

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu

export class DirectOfficeExchangeError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'DirectOfficeExchangeError'
  }
}

export interface DirectWorktreeImportInput {
  readonly worktreeId: string
  readonly name: string
  readonly filename: string
  readonly bytes: Uint8Array
  readonly docType?: DirectOfficeDocType
}

export interface DirectWorktreeImportResult {
  readonly unitId: string
  readonly type: DirectOfficeImportType
  readonly kind: 'sheet' | 'doc' | 'slide'
  readonly name: string
  readonly headRev: number
  readonly worktreeId: string
}

export interface DirectOfficeExportInput {
  readonly unitId: string
  readonly worktreeId?: string
  readonly format: string
  readonly worksheetId?: string
  readonly tableId?: string
}

export interface DirectOfficeExportResult {
  readonly bytes: Buffer
  readonly mediaType: string
  readonly unitId: string
  readonly type: DirectOfficeExportType
  readonly kind: DirectOfficeUnitKind
  readonly scope: 'trunk' | 'worktree'
  readonly worktreeId?: string
}

/**
 * Import an Office file buffer directly into a draft worktree inside the Gateway.
 *
 * The Gateway reserves the authoritative `unitId` before calling exchange-node,
 * stores every imported image and embedded attachment directly as a Worktree
 * Asset via `files.store`, and writes the resulting snapshot into the draft
 * worktree without round-tripping base64 JSON through a worker process.
 */
export async function importWorktreeOfficeBuffer(
  collab: CollabService,
  input: DirectWorktreeImportInput
): Promise<DirectWorktreeImportResult> {
  const name = input.name.trim()
  if (name.length === 0) {
    throw new DirectOfficeExchangeError(400, 'INVALID_REQUEST', 'name must be a non-empty string.')
  }
  const worktree = collab.worktrees.getWorktree(input.worktreeId)
  if (worktree === undefined) {
    throw new DirectOfficeExchangeError(
      404,
      'WORKTREE_NOT_FOUND',
      `Worktree ${input.worktreeId} was not found.`
    )
  }
  if (worktree.status !== 'draft') {
    throw new DirectOfficeExchangeError(
      400,
      'INVALID_REQUEST',
      `Worktree ${input.worktreeId} is not in draft status.`
    )
  }

  const filename = basename(input.filename || 'upload')
  const extension = extname(filename).toLowerCase()
  const unitType = inferImportUnitType(extension)
  if (input.docType !== undefined && unitType !== UniverInstanceType.UNIVER_DOC) {
    throw new DirectOfficeExchangeError(
      400,
      'INVALID_REQUEST',
      'docType only applies to .docx imports.'
    )
  }

  const unitId = randomUUID()
  const store = async (file: IImportedFile) => {
    const asset = collab.storeImportedWorktreeAsset({
      worktreeId: input.worktreeId,
      unitId,
      originalFilename: file.name,
      mediaType: file.mimeType || 'application/octet-stream',
      bytes: file.bytes
    })
    return { mode: 'reference' as const, source: asset.assetId }
  }

  const options = buildImportOptions({
    extension,
    filename,
    unitType,
    unitId,
    docType: input.docType,
    store
  })

  let imported: Awaited<ReturnType<typeof importBufferToSnapshot>>
  try {
    imported = await importBufferToSnapshot(Buffer.from(input.bytes), options as never)
  } catch (error) {
    throw mapExchangeError(error)
  }
  if (imported.snapshot.unitID !== unitId) {
    throw new DirectOfficeExchangeError(
      500,
      'OFFICE_EXCHANGE_FAILED',
      'Exchange returned an unexpected Unit ID.'
    )
  }

  await collab.createWorktreeUnitFromSnapshot(
    input.worktreeId,
    {
      snapshot: { ...imported.snapshot, rev: 1 },
      sheetBlocks: imported.sheetBlocks
    },
    name
  )

  const summary = collab
    .worktreeUnits(input.worktreeId)
    .find((candidate) => candidate.unitId === unitId)
  return {
    unitId,
    type: unitType,
    kind: importKindOf(unitType),
    name,
    headRev: summary?.headRev ?? 1,
    worktreeId: input.worktreeId
  }
}

/**
 * Materialize a Trunk or Worktree Unit directly in the Gateway and export it
 * to Office/delimited bytes without starting a headless collaboration runtime.
 */
export async function exportOfficeBuffer(
  collab: CollabService,
  input: DirectOfficeExportInput
): Promise<DirectOfficeExportResult> {
  const unit = resolveExportUnit(collab, input.unitId, input.worktreeId)
  const unitType = requireExportableUnitType(unit.type)
  const format = parseExportFormat(input.format, unitType)
  const delimited = format === ExchangeFormat.CSV || format === ExchangeFormat.TSV

  if (
    input.worksheetId !== undefined &&
    (!delimited || unitType !== UniverInstanceType.UNIVER_SHEET)
  ) {
    throw new DirectOfficeExchangeError(
      400,
      'INVALID_ARGUMENT',
      'worksheetId is only valid for Sheet CSV/TSV export.'
    )
  }
  if (input.tableId !== undefined && (!delimited || unitType !== UniverInstanceType.UNIVER_BASE)) {
    throw new DirectOfficeExchangeError(
      400,
      'INVALID_ARGUMENT',
      'tableId is only valid for Base CSV/TSV export.'
    )
  }

  const materialized =
    input.worktreeId === undefined
      ? await collab.materializeUnit(input.unitId, unitType as unknown as UniverType)
      : await collab.materializeWorktreeUnit(
          input.worktreeId,
          input.unitId,
          unitType as unknown as UniverType
        )

  const baseOptions = await buildExportOptions({
    unitType,
    format,
    materialized,
    worksheetId: input.worksheetId,
    tableId: input.tableId
  })
  const scopedOptions = attachExportFiles(baseOptions, collab, input.unitId, input.worktreeId)

  let bytes: Buffer
  try {
    bytes = await exportSnapshotToBuffer(materialized, scopedOptions as never)
  } catch (error) {
    throw mapExchangeError(error)
  }

  return {
    bytes,
    mediaType: mediaTypeFor(format),
    unitId: input.unitId,
    type: unitType,
    kind: exportKindOf(unitType),
    scope: input.worktreeId === undefined ? 'trunk' : 'worktree',
    ...(input.worktreeId === undefined ? {} : { worktreeId: input.worktreeId })
  }
}

function resolveExportUnit(
  collab: CollabService,
  unitId: string,
  worktreeId: string | undefined
): { readonly unitId: string; readonly type: number } {
  if (worktreeId !== undefined) {
    if (collab.worktrees.getWorktree(worktreeId) === undefined) {
      throw new DirectOfficeExchangeError(
        404,
        'WORKTREE_NOT_FOUND',
        `Worktree ${worktreeId} was not found.`
      )
    }
    const unit = collab.worktreeUnits(worktreeId).find((candidate) => candidate.unitId === unitId)
    if (unit === undefined) {
      throw new DirectOfficeExchangeError(
        404,
        'UNIT_NOT_FOUND',
        `Unit ${unitId} was not found in worktree ${worktreeId}.`
      )
    }
    return unit
  }
  const unit = collab.listUnits().find((candidate) => candidate.unitId === unitId)
  if (unit === undefined) {
    throw new DirectOfficeExchangeError(404, 'UNIT_NOT_FOUND', `Unit ${unitId} was not found.`)
  }
  return unit
}

function inferImportUnitType(extension: string): DirectOfficeImportType {
  switch (extension) {
    case '.xls':
    case '.xlsx':
    case '.xlsm':
    case '.csv':
    case '.tsv':
      return UniverInstanceType.UNIVER_SHEET
    case '.doc':
    case '.docx':
      return UniverInstanceType.UNIVER_DOC
    case '.ppt':
    case '.pptx':
    case '.pptm':
    case '.ppsx':
    case '.ppsm':
    case '.potx':
      return UniverInstanceType.UNIVER_SLIDE
    default:
      throw new DirectOfficeExchangeError(
        400,
        'IMPORT_FORMAT_UNSUPPORTED',
        'Import source must be a supported Office or delimited file (.xls, .xlsx, .xlsm, .csv, .tsv, .doc, .docx, .ppt, .pptx, .pptm, .ppsx, .ppsm, or .potx).'
      )
  }
}

function importFormatFor(extension: string): ExchangeFormat {
  switch (extension) {
    case '.xls':
      return ExchangeFormat.XLS
    case '.xlsx':
    case '.xlsm':
      return ExchangeFormat.XLSX
    case '.csv':
      return ExchangeFormat.CSV
    case '.tsv':
      return ExchangeFormat.TSV
    case '.doc':
      return ExchangeFormat.DOC
    case '.docx':
      return ExchangeFormat.DOCX
    case '.ppt':
      return ExchangeFormat.PPT
    case '.pptx':
    case '.pptm':
    case '.ppsx':
    case '.ppsm':
    case '.potx':
      return ExchangeFormat.PPTX
    default:
      throw new DirectOfficeExchangeError(
        400,
        'IMPORT_FORMAT_UNSUPPORTED',
        `Unsupported import extension ${extension || '(none)'}.`
      )
  }
}

function buildImportOptions(input: {
  readonly extension: string
  readonly filename: string
  readonly unitType: DirectOfficeImportType
  readonly unitId: string
  readonly docType?: DirectOfficeDocType
  readonly store: (
    file: IImportedFile
  ) => Promise<{ readonly mode: 'reference'; readonly source: string }>
}): ImportOptions & { readonly fileName: string; readonly unitId: string } {
  const format = importFormatFor(input.extension)
  const base = {
    type: input.unitType,
    format,
    fileName: input.filename,
    unitId: input.unitId,
    files: { store: input.store }
  }
  if (input.unitType === UniverInstanceType.UNIVER_DOC) {
    return {
      ...base,
      // Traditional mode keeps the source section geometry; modern mode rewrites
      // page setup to a canned pageless layout and loses it.
      compatibilityMode:
        input.docType === 'modern'
          ? DocxCompatibilityMode.MODERN
          : DocxCompatibilityMode.TRADITIONAL
    } as ImportOptions & { readonly fileName: string; readonly unitId: string }
  }
  if (input.unitType === UniverInstanceType.UNIVER_SHEET && format === ExchangeFormat.XLSX) {
    return {
      ...base,
      formulaCalculation: FormulaCalculationMode.FORCED
    } as ImportOptions & { readonly fileName: string; readonly unitId: string }
  }
  if (format === ExchangeFormat.CSV || format === ExchangeFormat.TSV) {
    return { ...base, csv: {} } as ImportOptions & {
      readonly fileName: string
      readonly unitId: string
    }
  }
  return base as ImportOptions & { readonly fileName: string; readonly unitId: string }
}

function requireExportableUnitType(type: number): DirectOfficeExportType {
  if (
    type === UniverInstanceType.UNIVER_SHEET ||
    type === UniverInstanceType.UNIVER_BASE ||
    type === UniverInstanceType.UNIVER_DOC ||
    type === UniverInstanceType.UNIVER_SLIDE
  ) {
    return type
  }
  if (type === UniverInstanceType.UNIVER_PDF) {
    throw new DirectOfficeExchangeError(
      400,
      'EXPORT_UNIT_TYPE_UNSUPPORTED',
      'Cannot export PDF as Office'
    )
  }
  throw new DirectOfficeExchangeError(
    400,
    'EXPORT_UNIT_TYPE_UNSUPPORTED',
    `Unit type ${String(type)} cannot be exported`
  )
}

function parseExportFormat(raw: string, unitType: DirectOfficeExportType): ExchangeFormat {
  const normalized = raw.trim().toLowerCase()
  switch (unitType) {
    case UniverInstanceType.UNIVER_SHEET:
    case UniverInstanceType.UNIVER_BASE: {
      const kind = unitType === UniverInstanceType.UNIVER_SHEET ? 'Sheet' : 'Base'
      if (normalized === 'xlsx') return ExchangeFormat.XLSX
      if (normalized === 'csv') return ExchangeFormat.CSV
      if (normalized === 'tsv') return ExchangeFormat.TSV
      throw new DirectOfficeExchangeError(
        400,
        'EXPORT_FORMAT_MISMATCH',
        `${kind} Units must be exported to .xlsx, .csv, or .tsv files`
      )
    }
    case UniverInstanceType.UNIVER_DOC:
      if (normalized === 'docx') return ExchangeFormat.DOCX
      throw new DirectOfficeExchangeError(
        400,
        'EXPORT_FORMAT_MISMATCH',
        'Doc Units must be exported to .docx'
      )
    case UniverInstanceType.UNIVER_SLIDE:
      if (normalized === 'pptx') return ExchangeFormat.PPTX
      throw new DirectOfficeExchangeError(
        400,
        'EXPORT_FORMAT_MISMATCH',
        'Slide Units must be exported to .pptx'
      )
  }
}

async function buildExportOptions(input: {
  readonly unitType: DirectOfficeExportType
  readonly format: ExchangeFormat
  readonly materialized: Awaited<ReturnType<CollabService['materializeUnit']>>
  readonly worksheetId?: string
  readonly tableId?: string
}): Promise<ExportOptions> {
  switch (input.unitType) {
    case UniverInstanceType.UNIVER_SHEET: {
      // Recalculate formulas on export so dynamic array metadata/spills and uncached formulas
      // are written completely, and stay aligned with upstream collaboration snapshot contracts.
      const formulaCalculation = FormulaCalculationMode.FORCED
      if (input.format === ExchangeFormat.XLSX) {
        return { type: input.unitType, format: input.format, formulaCalculation }
      }
      const order = input.materialized.snapshot.workbook?.sheetOrder ?? []
      return {
        type: input.unitType,
        format: input.format,
        formulaCalculation,
        csv: { worksheetId: selectCsvTarget(order, input.worksheetId, 'worksheetId') }
      }
    }
    case UniverInstanceType.UNIVER_BASE: {
      if (input.format === ExchangeFormat.XLSX) {
        return { type: input.unitType, format: input.format }
      }
      const baseData = await transformSnapshotToBaseData(
        input.materialized.snapshot,
        input.materialized.sheetBlocks
      )
      const order = baseData.tableOrder ?? []
      return {
        type: input.unitType,
        format: input.format,
        csv: { tableId: selectCsvTarget(order, input.tableId, 'tableId') }
      }
    }
    case UniverInstanceType.UNIVER_DOC:
      return { type: input.unitType, format: ExchangeFormat.DOCX }
    case UniverInstanceType.UNIVER_SLIDE:
      return { type: input.unitType, format: ExchangeFormat.PPTX }
  }
}

function selectCsvTarget(
  order: readonly string[],
  id: string | undefined,
  field: 'worksheetId' | 'tableId'
): string {
  if (id !== undefined) {
    if (order.includes(id)) return id
    throw new DirectOfficeExchangeError(400, 'INVALID_ARGUMENT', `Unknown ${field} for this Unit.`)
  }
  if (order.length === 1 && order[0] !== undefined) return order[0]
  if (order.length === 0) {
    throw new DirectOfficeExchangeError(
      400,
      'INVALID_ARGUMENT',
      'This Unit has no tables to export.'
    )
  }
  throw new DirectOfficeExchangeError(
    400,
    'INVALID_ARGUMENT',
    `CSV/TSV exports one table at a time. Specify ${field} for this Unit.`
  )
}

function attachExportFiles(
  options: ExportOptions,
  collab: CollabService,
  unitId: string,
  worktreeId: string | undefined
): ExportOptions {
  if (
    options.type === UniverInstanceType.UNIVER_BASE ||
    (options.type === UniverInstanceType.UNIVER_SHEET && options.format !== ExchangeFormat.XLSX)
  ) {
    return options
  }
  return {
    ...options,
    files: {
      load: (ref) => {
        if (ref.sourceType === 'URL') return { bytes: TRANSPARENT_PNG }
        if (ref.unitId !== unitId || !UUID_PATTERN.test(ref.source)) {
          throw new DirectOfficeExchangeError(
            400,
            'OFFICE_EXCHANGE_FAILED',
            'Office export requires an embedded file belonging to this Unit.'
          )
        }
        const opened = collab.openAsset(ref.source, worktreeId, unitId)
        if (opened === null) {
          throw new DirectOfficeExchangeError(
            404,
            'ASSET_NOT_FOUND',
            'The embedded Office file was not found.'
          )
        }
        return { bytes: opened.bytes }
      }
    }
  }
}

function mapExchangeError(error: unknown): DirectOfficeExchangeError {
  if (error instanceof DirectOfficeExchangeError) return error
  if (error instanceof ExchangeError) {
    if (error.cause instanceof DirectOfficeExchangeError) return error.cause
    if (error.code === ExchangeErrorCode.INVALID_ARGUMENT) {
      return new DirectOfficeExchangeError(400, 'INVALID_ARGUMENT', error.message, { cause: error })
    }
    if (error.code === ExchangeErrorCode.UNSUPPORTED_FORMAT) {
      return new DirectOfficeExchangeError(400, 'IMPORT_FORMAT_UNSUPPORTED', error.message, {
        cause: error
      })
    }
    return new DirectOfficeExchangeError(422, 'OFFICE_EXCHANGE_FAILED', error.message, {
      cause: error
    })
  }
  return new DirectOfficeExchangeError(
    422,
    'OFFICE_EXCHANGE_FAILED',
    error instanceof Error ? error.message : String(error),
    { cause: error }
  )
}

function importKindOf(type: DirectOfficeImportType): 'sheet' | 'doc' | 'slide' {
  if (type === UniverInstanceType.UNIVER_DOC) return 'doc'
  if (type === UniverInstanceType.UNIVER_SHEET) return 'sheet'
  return 'slide'
}

function exportKindOf(type: DirectOfficeExportType): DirectOfficeUnitKind {
  if (type === UniverInstanceType.UNIVER_DOC) return 'doc'
  if (type === UniverInstanceType.UNIVER_SHEET) return 'sheet'
  if (type === UniverInstanceType.UNIVER_SLIDE) return 'slide'
  return 'base'
}

function mediaTypeFor(format: ExchangeFormat): string {
  switch (format) {
    case ExchangeFormat.XLSX:
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case ExchangeFormat.CSV:
      return 'text/csv; charset=utf-8'
    case ExchangeFormat.TSV:
      return 'text/tab-separated-values; charset=utf-8'
    case ExchangeFormat.DOCX:
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    case ExchangeFormat.PPTX:
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    default:
      return 'application/octet-stream'
  }
}
