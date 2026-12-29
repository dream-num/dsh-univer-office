import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  importAndOpenOfficeCopy,
  officeEditFailure
} from '../../../src/client/office-edit-handoff.ts'
import { UniverApiError } from '../../../src/client/api/univer-api.ts'
import { sessionFileAddress } from '../../../src/client/resource-address.ts'
import type {} from '../../../src/client/locales/index.ts'

const SESSION = 'session-office-preview'
const SOURCE = 'C:\\Users\\me\\月报\\2026 预算.xlsx'
const COPY = 'C:\\Users\\me\\月报\\2026 预算.univer'
const t = ((key: string) => key) as TranslateNS<'univer'>
const ORIGIN = 'http://127.0.0.1:51855'

let originalWindow: unknown
let originalFetch: typeof fetch

beforeAll(() => {
  originalWindow = (globalThis as Record<string, unknown>).window
  originalFetch = globalThis.fetch
  vi.stubGlobal('document', { baseURI: ORIGIN + '/' })
  ;(globalThis as Record<string, unknown>).window = { location: { origin: ORIGIN } }
})

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

afterAll(() => {
  vi.unstubAllGlobals()
  ;(globalThis as Record<string, unknown>).window = originalWindow
})

describe('importAndOpenOfficeCopy', () => {
  it('posts the previewed path, then opens the returned copy on its draft worktree', async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = []
    globalThis.fetch = async (input, init) => {
      requests.push({ url: String(input), init })
      return new Response(JSON.stringify({ ok: true, file: COPY, worktreeId: 'wt-edit' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }
    const openResource = vi.fn()
    const ctx = {
      get: (name: string) => (name === 'sidebarRight' ? { openResource } : undefined)
    }
    const signal = new AbortController().signal

    const result = await importAndOpenOfficeCopy(SESSION, SOURCE, ctx as never, signal)

    expect(result).toEqual({ ok: true, file: COPY, worktreeId: 'wt-edit' })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe(`${ORIGIN}/univer-api/import-for-edit`)
    expect(requests[0]!.init?.method).toBe('POST')
    expect(requests[0]!.init?.headers).toEqual({ 'content-type': 'application/json' })
    expect(requests[0]!.init?.signal).toBe(signal)
    expect(JSON.parse(String(requests[0]!.init?.body))).toEqual({
      sessionId: SESSION,
      source: SOURCE
    })
    expect(openResource).toHaveBeenCalledWith(sessionFileAddress(SESSION, COPY), {
      kind: 'univer',
      params: { worktree: 'wt-edit' }
    })
  })

  it('refuses to drop the import when DSH has no right Sidebar to open it in', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true, file: COPY, worktreeId: 'wt-edit' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    const ctx = { get: () => undefined }
    await expect(
      importAndOpenOfficeCopy(SESSION, SOURCE, ctx as never, new AbortController().signal)
    ).rejects.toThrow('DSH right Sidebar is unavailable')
  })

  it('propagates a structured Host rejection to the caller', async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ message: 'session cannot write here', code: 'FILE_PERMISSION_DENIED' }),
        {
          status: 403,
          headers: { 'content-type': 'application/json' }
        }
      )
    const ctx = { get: () => ({ openResource: vi.fn() }) }
    await expect(
      importAndOpenOfficeCopy(SESSION, SOURCE, ctx as never, new AbortController().signal)
    ).rejects.toMatchObject({ code: 'FILE_PERMISSION_DENIED', status: 403 })
  })
})

describe('officeEditFailure', () => {
  it.each([
    ['FILE_PERMISSION_DENIED', 403, 'officeEdit.denied'],
    ['SESSION_SCOPE_DENIED', 403, 'officeEdit.denied'],
    ['SESSION_SCOPE_UNAVAILABLE', 400, 'officeEdit.noSession'],
    ['INVALID_REQUEST', 400, 'officeEdit.unsupported'],
    ['GATEWAY_UNAVAILABLE', 500, 'officeEdit.failed']
  ])('maps %s to %s', (code, status, message) => {
    const error = new UniverApiError('raw detail', code, status)
    expect(officeEditFailure(error, t)).toEqual({ message, detail: 'raw detail' })
  })

  it('maps an unexpected error to the generic message and keeps its detail', () => {
    expect(officeEditFailure(new Error('boom'), t)).toEqual({
      message: 'officeEdit.failed',
      detail: 'boom'
    })
  })
})
