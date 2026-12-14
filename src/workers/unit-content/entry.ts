import type { ContentInspectionQuery } from '@univer-cli/content-inspection'
import {
  executeUnitContent,
  inspectUnitContent,
  pullUnitContent,
  unitContentError as codedError,
  unitContentKind as unitKind
} from '../../shared/unit-content-session.ts'
import {
  invalidRequest,
  isRecord,
  loadUnitContentRuntime,
  parseUnitContentRuntimeInit,
  requiredString,
  type UnitContentRuntimeInit
} from './runtime/content-runtime.ts'

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
interface BaseRequest extends UnitContentRuntimeInit {
  readonly filePath: string
}

interface InspectRequest extends BaseRequest {
  readonly operation: 'inspect'
  readonly query: ContentInspectionQuery
}

interface ExecuteRequest extends BaseRequest {
  readonly operation: 'execute'
  readonly code: string
  readonly worktreeId: string
}

interface RenderSourceRequest extends BaseRequest {
  readonly operation: 'render-source'
}

type WorkerRequest = InspectRequest | ExecuteRequest | RenderSourceRequest

interface WorkerEnvelope {
  readonly ok: boolean
  readonly result?: JsonValue
  readonly error?: { readonly code: string; readonly message: string }
}

const envelope = await main().then<WorkerEnvelope, WorkerEnvelope>(
  (result) => ({ ok: true, result }),
  (error: unknown) => ({
    ok: false,
    error: {
      code: errorCode(error),
      message: error instanceof Error ? error.message : String(error)
    }
  })
)
process.stdout.write(`${JSON.stringify(envelope)}\n`)
if (!envelope.ok) process.exitCode = 1

async function main(): Promise<JsonValue> {
  const request = parseRequest(JSON.parse(await readStdin()) as unknown)
  const collaboration = await loadUnitContentRuntime(request)
  try {
    await pullUnitContent(collaboration)
    switch (request.operation) {
      case 'inspect':
        return await inspectUnitContent(collaboration, request.query)
      case 'execute': {
        const execution = await executeUnitContent(collaboration, request.code)
        return {
          committed: execution.committed,
          filePath: request.filePath,
          ...(execution.revision === undefined ? {} : { revision: execution.revision }),
          unitId: request.unitId,
          value: execution.value,
          worktreeId: request.worktreeId
        }
      }
      case 'render-source':
        return {
          unitType: unitKind(request.unitType),
          unitData: (await collaboration.exportUnitData()) as unknown as JsonValue
        }
    }
  } finally {
    await collaboration.close()
  }
}

function parseRequest(value: unknown): WorkerRequest {
  if (!isRecord(value)) {
    throw codedError(
      'UNIT_CONTENT_WORKER_REQUEST_INVALID',
      'Unit content worker request must be an object'
    )
  }
  const request = value
  const base = {
    ...parseUnitContentRuntimeInit(request),
    filePath: requiredString(request.filePath, 'filePath')
  }
  if (request.operation === 'inspect') {
    return { ...base, operation: 'inspect', query: requiredInspectionQuery(request.query) }
  }
  if (request.operation === 'execute') {
    return {
      ...base,
      operation: 'execute',
      code: requiredString(request.code, 'code', true),
      worktreeId: requiredString(request.worktreeId, 'worktreeId')
    }
  }
  if (request.operation === 'render-source') {
    return { ...base, operation: 'render-source' }
  }
  throw codedError('UNIT_CONTENT_WORKER_REQUEST_INVALID', 'Unknown Unit content worker operation')
}

function requiredInspectionQuery(value: unknown): ContentInspectionQuery {
  if (!isRecord(value)) invalidRequest('query must be an object')
  if (
    value.kind === 'workbook' ||
    value.kind === 'presentation' ||
    value.kind === 'document' ||
    value.kind === 'base' ||
    value.kind === 'board'
  ) {
    return { kind: value.kind }
  }
  if (value.kind === 'board-element') {
    if (!Array.isArray(value.elements) || value.elements.length === 0) {
      invalidRequest('board-element query must contain at least one element')
    }
    const elements = value.elements.map((element, index) => {
      if (!isRecord(element)) invalidRequest(`query.elements[${index}] must be an object`)
      return { id: requiredString(element.id, `query.elements[${index}].id`) }
    })
    return { kind: 'board-element', elements: [elements[0]!, ...elements.slice(1)] }
  }
  if (
    value.kind !== 'worksheet-range' ||
    !Array.isArray(value.ranges) ||
    value.ranges.length !== 1
  ) {
    invalidRequest('worksheet-range query must contain exactly one range')
  }
  const entry = value.ranges[0]
  if (!isRecord(entry) || !isRecord(entry.worksheet)) invalidRequest('worksheet range is invalid')
  const range = requiredString(entry.range, 'query.ranges[0].range')
  if (typeof entry.worksheet.name === 'string' && entry.worksheet.name.length > 0) {
    return {
      kind: 'worksheet-range',
      ranges: [{ range, worksheet: { name: entry.worksheet.name } }]
    }
  }
  if (Number.isSafeInteger(entry.worksheet.index) && Number(entry.worksheet.index) >= 0) {
    return {
      kind: 'worksheet-range',
      ranges: [{ range, worksheet: { index: Number(entry.worksheet.index) } }]
    }
  }
  return invalidRequest('worksheet selector must have a non-empty name or non-negative index')
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  const value = Buffer.concat(chunks).toString('utf8')
  if (value.trim().length === 0) {
    throw codedError('UNIT_CONTENT_WORKER_REQUEST_INVALID', 'Unit content worker request is empty')
  }
  return value
}

function errorCode(error: unknown): string {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : 'UNIT_CONTENT_WORKER_FAILED'
}
