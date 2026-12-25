import { access, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SessionStore } from '@deepseek-ai/dsh-session'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { UniverError } from '../../../src/host/service/errors.ts'
import {
  importForEditRoute,
  nextUniverSibling
} from '../../../src/host/webServer/routes/import-for-edit.ts'

const SESSION = 'office-preview-session'

let workspace: string
let source: string
let existing: string
let existingEdit: string

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'univer-office-edit-'))
  source = join(workspace, '月度报告.docx')
  existing = join(workspace, '月度报告.univer')
  existingEdit = join(workspace, '月度报告-univer.univer')
  await writeFile(source, 'source-docx-bytes')
  await writeFile(existing, 'do-not-touch')
  await writeFile(existingEdit, 'do-not-touch')
})

afterAll(async () => {
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true })
})

describe('nextUniverSibling', () => {
  it('never picks an existing .univer path', async () => {
    expect(await nextUniverSibling(source)).toBe(join(workspace, '月度报告-univer-2.univer'))
  })

  it('uses the plain sibling name when it is free', async () => {
    const free = join(workspace, '预算.xlsx')
    await writeFile(free, 'xlsx')
    expect(await nextUniverSibling(free)).toBe(join(workspace, '预算.univer'))
  })
})

describe('importForEditRoute', () => {
  it('imports the previewed file into a new draft copy without overwriting existing files', async () => {
    const calls: Array<[string, unknown]> = []
    const target = join(await realpath(workspace), '月度报告-univer-2.univer')
    const service = {
      async newFile(request: unknown) {
        calls.push(['newFile', request])
        return { ok: true, operation: 'new', file: target, result: { created: true } }
      },
      async worktree(request: unknown) {
        calls.push(['worktree', request])
        return {
          ok: true,
          operation: 'worktree',
          file: target,
          result: { action: 'create', worktreeId: 'wt-edit' }
        }
      },
      async importUnitContent(request: unknown) {
        calls.push(['importUnitContent', request])
        return { ok: true, operation: 'import', file: target, result: { unitId: 'u-edit' } }
      }
    }
    const sessions = {
      get: (id: string) => (id === SESSION ? { header: { cwd: workspace } } : undefined)
    } as unknown as SessionStore

    const result = await importForEditRoute(service as never, sessions, {
      sessionId: SESSION,
      source
    })

    expect(result).toEqual({ ok: true, file: target, worktreeId: 'wt-edit' })
    expect(calls.map(([name]) => name)).toEqual(['newFile', 'worktree', 'importUnitContent'])
    expect(calls[0]![1]).toMatchObject({ file: target })
    expect(calls[1]![1]).toMatchObject({
      action: 'create',
      file: target,
      name: 'Imported from 月度报告.docx'
    })
    expect(calls[2]![1]).toMatchObject({
      file: target,
      source: await realpath(source),
      worktreeId: 'wt-edit',
      name: '月度报告'
    })
    expect((calls[2]![1] as { sourceWorkspace: unknown }).sourceWorkspace).toBeDefined()
  })

  it('rejects formats Univer cannot import before touching the service', async () => {
    const text = join(workspace, 'notes.txt')
    await writeFile(text, 'plain text')
    let called = false
    const service = new Proxy(
      {},
      {
        get: () => () => {
          called = true
        }
      }
    )
    const sessions = {
      get: (id: string) => (id === SESSION ? { header: { cwd: workspace } } : undefined)
    } as unknown as SessionStore
    await expect(
      importForEditRoute(service as never, sessions, { sessionId: SESSION, source: text })
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
    expect(called).toBe(false)
  })

  it('requires an object body with a source string', async () => {
    const sessions = { get: () => undefined } as unknown as SessionStore
    await expect(importForEditRoute({} as never, sessions, null)).rejects.toBeInstanceOf(
      UniverError
    )
    await expect(
      importForEditRoute({} as never, sessions, { sessionId: SESSION })
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  })

  it('rejects an unknown session before touching the service', async () => {
    const sessions = { get: () => undefined } as unknown as SessionStore
    await expect(
      importForEditRoute({} as never, sessions, { sessionId: 'missing', source })
    ).rejects.toMatchObject({ code: 'SESSION_SCOPE_UNAVAILABLE' })
  })

  it('surfaces a Gateway import failure', async () => {
    const target = join(await realpath(workspace), '月度报告-univer-2.univer')
    const service = {
      async newFile() {
        await writeFile(target, '')
        return { ok: true, operation: 'new', file: target, result: {} }
      },
      async worktree() {
        return { ok: true, operation: 'worktree', file: target, result: { worktreeId: 'wt-x' } }
      },
      async importUnitContent() {
        throw new UniverError('corrupt Office file', 'GATEWAY_INVALID_RESPONSE')
      }
    }
    const sessions = {
      get: (id: string) => (id === SESSION ? { header: { cwd: workspace } } : undefined)
    } as unknown as SessionStore
    await expect(
      importForEditRoute(service as never, sessions, { sessionId: SESSION, source })
    ).rejects.toMatchObject({ code: 'GATEWAY_INVALID_RESPONSE' })
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
