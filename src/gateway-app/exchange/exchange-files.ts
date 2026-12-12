import { buffer } from 'node:stream/consumers'
import {
  MemoryFileBlobStore,
  MemoryFileDatabaseAdapter
} from '@univerjs-pro/collaboration-file-memory'
import type {
  CreateFileInput,
  FileCallContext,
  FileRecord,
  OpenFileResult
} from '@univerjs-pro/collaboration-file-service'
import { UniverFileService } from '@univerjs-pro/collaboration-file-service'
import { FileSource } from '@univerjs/protocol'
import type { UniverfileAssetRecord, UniverfileAssetStore } from '@univer/univerfile-sqlite'

export const MAX_EXCHANGE_FILE_BYTES = 50 * 1024 * 1024

export async function* bytesToStream(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes
}

/** Only a stored trunk Unit can authorize reads of its own embedded resources. */
export class ExchangeFiles extends UniverFileService {
  public constructor(private readonly assets: UniverfileAssetStore) {
    super({
      database: new MemoryFileDatabaseAdapter(),
      blobStore: new MemoryFileBlobStore(),
      cleanup: { retentionMs: 10 * 60_000, intervalMs: 60_000 }
    })
  }

  public override async createFile(
    input: CreateFileInput,
    ctx: FileCallContext
  ): Promise<FileRecord> {
    if (input.source === FileSource.UnitEmbedded) {
      const asset = this.assets.store({
        unitId: input.assign,
        originalFilename: input.name,
        mediaType: input.contentType,
        bytes: await buffer(input.content),
        reuseInScope: true
      })
      return assetRecord(asset)
    }
    if (input.source === FileSource.HttpExport) {
      const bytes = await buffer(input.content)
      if (bytes.length > MAX_EXCHANGE_FILE_BYTES) throw new Error('Exchange result exceeds 50 MiB')
      return super.createFile({ ...input, content: bytesToStream(bytes) }, ctx)
    }
    return super.createFile(input, ctx)
  }

  public override async getFile(id: string, ctx: FileCallContext): Promise<FileRecord | null> {
    return this.embedded(id, ctx)?.record ?? super.getFile(id, ctx)
  }

  public override async openFile(id: string, ctx: FileCallContext): Promise<OpenFileResult> {
    return this.embedded(id, ctx) ?? super.openFile(id, ctx)
  }

  private embedded(id: string, ctx: FileCallContext): OpenFileResult | undefined {
    const owner = ctx.customData?.exchangeUnitId
    if (typeof owner !== 'string') return
    const asset = this.assets.open(id)
    if (!asset || asset.record.worktreeId !== null || asset.record.unitId !== owner) return
    return { record: assetRecord(asset.record), content: bytesToStream(asset.bytes) }
  }
}

function assetRecord(asset: UniverfileAssetRecord): FileRecord {
  return {
    source: FileSource.UnitEmbedded,
    assign: asset.unitId,
    fileID: asset.assetId,
    name: asset.originalFilename,
    contentType: asset.mediaType,
    size: asset.byteSize,
    blobKey: asset.digest,
    createdAt: asset.createdAtMs
  }
}
