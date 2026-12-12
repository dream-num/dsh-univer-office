import { buffer } from 'node:stream/consumers'
import { inflateRawSync } from 'node:zlib'
import { UniverExchangeEndpoint } from '@univerjs-pro/collaboration-exchange-endpoint'
import {
  ExchangeServiceError,
  UniverExchangeService
} from '@univerjs-pro/collaboration-exchange-service'
import { ErrorCode, FileSource } from '@univerjs/protocol'
import { UNIVERFILE_UNIT_METADATA_KEY } from '@univer/univerfile-sqlite'
import type { UnitType } from '../contract/index.ts'
import type { GatewayFileRuntime } from '../gateway-file-runtime.ts'
import { GATEWAY_UNIT_RUNTIME } from '../sdk-runtime.ts'
import { bytesToStream, ExchangeFiles, MAX_EXCHANGE_FILE_BYTES } from './exchange-files.ts'

export { MAX_EXCHANGE_FILE_BYTES }
export const exchangeViewer = { userID: 'viewer' }
const OK = { code: ErrorCode.OK, message: '' } as const

export class GatewayExchangeService {
  public readonly endpoint: UniverExchangeEndpoint
  public onUnitCreated?: (id: string, type: UnitType, name: string) => void
  private readonly files: ExchangeFiles
  private readonly service: UniverExchangeService

  public constructor(runtime: Pick<GatewayFileRuntime, 'assetStore' | 'trunkService'>) {
    this.files = new ExchangeFiles(runtime.assetStore)
    const trunk = runtime.trunkService
    this.service = new UniverExchangeService({
      runtime: GATEWAY_UNIT_RUNTIME,
      fileService: this.files,
      collabService: {
        getUnitLoadDataWithBlocks: (input, ctx) => trunk.getUnitLoadDataWithBlocks(input, ctx),
        createUnitFromSnapshot: async (input, ctx) => {
          const { unitID, type, workbook, doc, slide } = input.snapshot
          const name = (workbook?.name || doc?.name || slide?.name || 'Imported file').slice(0, 255)
          const result = await trunk.createUnitFromSnapshot(input, {
            ...ctx,
            customData: { ...ctx.customData, [UNIVERFILE_UNIT_METADATA_KEY]: { name } }
          })
          if (result.status === 'created') this.onUnitCreated?.(unitID, type as UnitType, name)
          return result
        }
      }
    })
    this.service.use('export', async (ctx, next) => {
      if ('unitID' in ctx.request) {
        ctx.customData.exchangeUnitId = ctx.request.unitID
      } else if (ctx.request.options?.oleAttachmentSource === 'online') {
        throw new ExchangeServiceError(
          'INVALID_REQUEST',
          'Online attachments require a stored Unit'
        )
      }
      await next()
    })
    this.endpoint = new UniverExchangeEndpoint(this.service)
  }

  public async upload(input: {
    readonly size: unknown
    readonly flate: unknown
    readonly filename: string
    readonly mediaType: string
    readonly bytes: Uint8Array
  }): Promise<{ FileId: string; error: typeof OK }> {
    const expectedSize = validSize(input.size)
    const flate = validBooleanQuery(input.flate)
    if (!input.filename || input.filename.length > 1024) {
      throw new ExchangeHttpError(400, 'The uploaded filename is invalid.')
    }
    const bytes = flate
      ? inflateRawSync(input.bytes, { maxOutputLength: MAX_EXCHANGE_FILE_BYTES })
      : input.bytes
    if (bytes.byteLength !== expectedSize) {
      throw new ExchangeHttpError(400, 'Uploaded file size does not match size query parameter.')
    }
    const record = await this.files.createFile(
      {
        source: FileSource.HttpImport,
        assign: exchangeViewer.userID,
        name: input.filename,
        contentType: input.mediaType || 'application/octet-stream',
        content: bytesToStream(bytes)
      },
      exchangeViewer
    )
    return { FileId: record.fileID, error: OK }
  }

  public async signUrl(id: string, url: string) {
    const file = await this.files.getFile(id, exchangeViewer)
    return file?.assign === exchangeViewer.userID ? { error: OK, url, mode: 1 } : null
  }

  public async openFile(id: string) {
    const file = await this.files.getFile(id, exchangeViewer)
    if (file?.assign !== exchangeViewer.userID) return null
    const download = await this.files.openDownload({ fileID: id }, exchangeViewer)
    return {
      filename: file.name,
      mediaType: file.contentType,
      bytes: await buffer(download.content)
    }
  }

  public async dispose(): Promise<void> {
    await this.service.dispose()
    await this.files.dispose()
  }
}

export class ExchangeHttpError extends Error {
  public constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
  }
}

function validSize(value: unknown): number {
  const size = Number(value)
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new ExchangeHttpError(400, 'size must be a positive integer.')
  }
  if (size > MAX_EXCHANGE_FILE_BYTES) throw payloadTooLarge()
  return size
}

function validBooleanQuery(value: unknown): boolean {
  if (value === undefined || value === null || value === 'false' || value === false) return false
  if (value === 'true' || value === true) return true
  throw new ExchangeHttpError(400, 'flate must be true or false.')
}

function payloadTooLarge(): ExchangeHttpError {
  return new ExchangeHttpError(
    413,
    `The exchange file exceeds the ${MAX_EXCHANGE_FILE_BYTES} byte limit.`
  )
}
