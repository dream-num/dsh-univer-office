// Host browser protocol and tools over the built Host bundle: a real node:http server around the
// generated router, with a deterministic service double. No global CLI or existing demo file.
import { createServer, type Server } from 'node:http'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { LlmAdapter, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { closeServer, listen, listenOrAcceptOccupied } from '../support/net.ts'
import { importHostBundle, repoPath } from '../support/paths.ts'

let plugin: any

// Model capabilities are resolved through an adapter on the `llm` service. The upload and
// screen-share plumbing is never exercised in this test; only image capability resolution is.
class ImageCapableAdapter extends LlmAdapter {
  override async resolveModel(provider: string, model: string) {
    return { provider, id: model, name: model, inputModalities: ['image' as const] }
  }

  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    throw new Error('no model call in this test')
  }
}

beforeAll(async () => {
  plugin = await importHostBundle()
})

describe('resolved configuration', () => {
  it('uses the documented defaults', () => {
    const config = plugin.resolveConfig()
    expect(config).toMatchObject({
      gatewayPort: 0,
      screenshotMaxPages: 30,
      screenshotMaxPixels: 16_777_216,
      printPdfOperationTimeoutMs: 120_000,
      unitContentRuntimeMaxEntries: 50,
      unitContentRuntimeIdleTtlMs: 300_000
    })
    expect(config.resourceCacheRoot.endsWith(join('cache', 'dsh-univer-office', 'resources'))).toBe(
      true
    )
    // The Viewer is served on the DSH origin through the same-origin proxy.
    expect(config).not.toHaveProperty('viewerBaseUrl')
    // Unset so the render runtime auto-detects a browser.
    expect(config).not.toHaveProperty('browserExecutablePath')
  })

  it('keeps unitContentRuntimeMaxEntries 0 available to disable pooling', () => {
    expect(
      plugin.resolveConfig({ unitContentRuntimeMaxEntries: 0 }).unitContentRuntimeMaxEntries
    ).toBe(0)
  })

  it('accepts explicit gatewayPort 0 and positive port overrides', () => {
    expect(plugin.resolveConfig({ gatewayPort: 0 }).gatewayPort).toBe(0)
    expect(plugin.resolveConfig({ gatewayPort: 9080 }).gatewayPort).toBe(9080)
  })

  it.each([
    { gatewayPort: -1 },
    { gatewayPort: 65_536 },
    { screenshotMaxPages: 0 },
    { printPdfOperationTimeoutMs: 0 },
    { unitContentRuntimeMaxEntries: -1 },
    { unitContentRuntimeIdleTtlMs: 0 },
    { resourceCacheRoot: 'relative/cache' },
    { browserExecutablePath: 'msedge.exe' },
    { browserExecutablePath: '  ' }
  ])('rejects %o naming the invalid key', (invalid) => {
    expect(() => plugin.resolveConfig(invalid)).toThrow(Object.keys(invalid)[0])
  })

  it('passes an absolute browserExecutablePath through', () => {
    const path = join(tmpdir(), 'msedge.exe')
    expect(plugin.resolveConfig({ browserExecutablePath: path }).browserExecutablePath).toBe(path)
  })
})

// The Windows Edge fallback is unreachable on other platforms, so its candidate list is asserted
// directly: per-machine installs first, a per-user install only when the profile is known.
describe('Edge browser candidates', () => {
  const edge = (root: string) => join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')

  it('lists per-machine installs by default', () => {
    expect(plugin.edgeBrowserCandidatePaths({})).toEqual([
      edge('C:\\Program Files (x86)'),
      edge('C:\\Program Files')
    ])
  })

  it('adds a per-user install after the per-machine ones', () => {
    const localAppData = 'C:\\Users\\tester\\AppData\\Local'
    expect(
      plugin.edgeBrowserCandidatePaths({
        ProgramFiles: 'D:\\Program Files',
        'ProgramFiles(x86)': 'D:\\Program Files (x86)',
        LOCALAPPDATA: localAppData
      })
    ).toEqual([edge('D:\\Program Files (x86)'), edge('D:\\Program Files'), edge(localAppData)])
  })

  it('ignores a blank LOCALAPPDATA', () => {
    expect(plugin.edgeBrowserCandidatePaths({ LOCALAPPDATA: '  ' })).toHaveLength(2)
  })
})

describe('built Host bundle', () => {
  it('runs bundled Gateway and Worker entries as plain Node inside an Electron host', async () => {
    expect(await readFile(repoPath('lib', 'index.js'), 'utf8')).toContain('ELECTRON_RUN_AS_NODE')
  })

  it('ships the runtime pool bootstrap beside the Host bundle', async () => {
    await expect(readFile(repoPath('lib', 'worker-child.mjs'), 'utf8')).resolves.toBeTruthy()
    await expect(
      readFile(repoPath('artifacts', 'collaboration-runtime-worker.mjs'), 'utf8')
    ).resolves.toBeTruthy()
  })
})

describe('browser routes and tools', () => {
  const SESSION = 'host-session'
  const WORKTREE = 'wt-host'
  // Root bypasses DAC checks, so a chmod(0) directory cannot deny anything.
  const canEnforcePermissionDenied = process.platform !== 'win32' && (process.getuid?.() ?? 0) !== 0
  let workspace: string
  let file: string
  let realFile: string
  let codeFile: string
  let lockedDirectory: string
  let lockedFile: string
  let server: Server
  let origin: string
  let gatewayBlocker: Server
  let ownsGatewayBlocker: boolean
  let gateRejection: number | undefined
  let toolContext: Context
  let owner: any
  const calls: Array<[string, Record<string, unknown>?]> = []

  let state: any

  const json = async (path: string, init?: RequestInit) => {
    const response = await fetch(`${origin}${path}`, init)
    return { status: response.status, body: await response.json() }
  }
  const execute = async (name: string, args: Record<string, unknown>) => {
    const batch = await toolContext.tools.execute({
      signal: new AbortController().signal,
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId(`host-${name}-${calls.length}-${Math.random()}`),
          name,
          arguments: JSON.stringify(args)
        }
      ],
      agent: owner
    })
    return batch.results[0]!.result
  }

  beforeAll(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'dsh-univer-host-'))
    file = join(workspace, 'smoke.univer')
    codeFile = join(workspace, 'facade-program.js')
    await writeFile(file, '')
    await writeFile(codeFile, 'return { ok: true }\n')
    realFile = await realpath(file)
    lockedDirectory = join(workspace, 'locked')
    lockedFile = join(lockedDirectory, 'locked.univer')
    await mkdir(lockedDirectory)
    await writeFile(lockedFile, '')
    if (canEnforcePermissionDenied) await chmod(lockedDirectory, 0)

    state = {
      ok: true,
      file,
      gateway: 'http://127.0.0.1:9123',
      gatewayRunning: true,
      viewerUrl: '/univer-viewer/?file=KEY',
      worktrees: [
        {
          worktreeId: WORKTREE,
          name: 'host smoke',
          status: 'ready',
          units: [{ unitId: 'unit-1', name: 'Sheet 1', type: 'sheet', kind: 'modified' }],
          openUrl: `/univer-viewer/?file=KEY&worktree=${WORKTREE}`,
          worktreeUrl: `/univer-viewer/?file=KEY&worktree=${WORKTREE}&mode=embedded&scope=worktree`,
          mergeUrl: `/univer-viewer/?file=KEY&worktree=${WORKTREE}&mode=embedded&scope=mergePreview`
        }
      ]
    }
    const service = {
      async gatewayStatus() {
        return { phase: 'stopped', gateway: null, owned: false }
      },
      async unitContentStatus() {
        return 'bundled'
      },
      async ensureGateway() {
        calls.push(['ensureGateway'])
        return { ok: true, gateway: 'http://127.0.0.1:9123', reused: false }
      },
      async fileState(request: Record<string, unknown>) {
        calls.push(['fileState', request])
        return state
      },
      async worktreeAction(request: Record<string, unknown>) {
        calls.push(['worktreeAction', request])
        return { ok: true, action: request.action, worktreeId: request.worktreeId, state }
      },
      async newFile(request: Record<string, unknown>) {
        calls.push(['newFile', request])
        return { ok: true, operation: 'new', file: request.file, result: { created: true } }
      },
      async worktree(request: Record<string, unknown>) {
        calls.push(['worktree', request])
        return {
          ok: true,
          operation: 'worktree',
          file: request.file,
          result: { action: request.action, worktreeId: 'wt-import' }
        }
      },
      async importUnitContent(request: Record<string, unknown>) {
        calls.push(['importUnitContent', request])
        return { ok: true, operation: 'import', file: request.file, result: { unitId: 'u-import' } }
      }
    }
    const sessions = {
      get: (id: string) => (id === SESSION ? { header: { cwd: workspace } } : undefined)
    }
    const connection = { requestRejection: () => gateRejection }
    server = createServer(plugin.createUniverRouter(service, sessions, connection))
    origin = `http://127.0.0.1:${await listen(server)}`
    // Tools point at port 65535; keep it closed so every Gateway call fails fast.
    gatewayBlocker = createServer((_request, response) => {
      response.writeHead(404)
      response.end()
    })
    ownsGatewayBlocker = await listenOrAcceptOccupied(gatewayBlocker, 65_535)

    toolContext = new Context()
    await mountAgentLoopTestDependencies(toolContext)
    toolContext.provide('attachments', {
      imageLimits: {
        mediaTypes: ['image/png'],
        maxImageBytes: 10_000_000,
        maxMessageImageBytes: 20_000_000
      },
      async saveImage() {
        throw new Error('screenshot must not reach attachment persistence in this test')
      }
    })
    toolContext.llm.registerAdapter(['host'], new ImageCapableAdapter())
    await toolContext.plugin(plugin, {
      gatewayPort: 65_535,
      gatewayStartupTimeoutMs: 50,
      gatewayRequestTimeoutMs: 50,
      skills: false
    })
    owner = {
      ctx: toolContext,
      options: { provider: 'host', model: 'vision' },
      session: {
        header: { cwd: workspace },
        requestHeader() {
          return { config: { provider: 'host', model: 'vision' } }
        }
      }
    }
  })

  afterAll(async () => {
    await toolContext?.fiber.dispose()
    if (ownsGatewayBlocker) await closeServer(gatewayBlocker)
    if (server !== undefined) await closeServer(server)
    if (canEnforcePermissionDenied) await chmod(lockedDirectory, 0o700)
    await rm(workspace, { recursive: true, force: true })
  })

  describe('/univer-api', () => {
    it('reports Gateway and Unit Content status', async () => {
      expect(await json('/univer-api/status')).toMatchObject({
        status: 200,
        body: { gateway: { phase: 'stopped' }, unitContent: 'bundled' }
      })
    })

    it('starts the Gateway', async () => {
      expect(await json('/univer-api/gateway/start', { method: 'POST' })).toMatchObject({
        status: 200,
        body: { ok: true }
      })
      expect(calls.at(-1)?.[0]).toBe('ensureGateway')
    })

    it('scopes projected Viewer URLs to the session and validates the file', async () => {
      const response = await json(
        `/univer-api/state?file=${encodeURIComponent(file)}&sessionId=${SESSION}`
      )
      expect(response.status).toBe(200)
      expect(response.body.viewerUrl).toBe(`${state.viewerUrl}&sessionId=${SESSION}`)
      expect(response.body.worktrees?.[0]?.openUrl).toBe(
        `${state.worktrees[0].openUrl}&sessionId=${SESSION}`
      )
      expect(calls.at(-1)?.[1]?.file).toBe(realFile)
    })

    it.each([
      [401, 'UNAUTHORIZED'],
      [403, 'FORBIDDEN']
    ])('gates every route behind the connection fence (%i)', async (rejection, code) => {
      gateRejection = rejection
      try {
        expect(await json('/univer-api/status')).toMatchObject({
          status: rejection,
          body: { code }
        })
      } finally {
        gateRejection = undefined
      }
    })

    it('runs a user review action', async () => {
      const response = await json('/univer-api/worktree-action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'merge', file, sessionId: SESSION, worktreeId: WORKTREE })
      })
      expect(response).toMatchObject({ status: 200, body: { ok: true } })
      expect(calls.at(-1)?.[1]?.worktreeId).toBe(WORKTREE)
    })

    it('imports a previewed Office file into a new sibling .univer draft copy', async () => {
      const office = join(workspace, 'preview-report.docx')
      await writeFile(office, 'docx-bytes')
      const copy = join(dirname(await realpath(office)), 'preview-report.univer')
      const response = await json('/univer-api/import-for-edit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: SESSION, source: office })
      })
      expect(response).toEqual({
        status: 200,
        body: { ok: true, file: copy, worktreeId: 'wt-import' }
      })
      expect(calls.slice(-3).map(([name]) => name)).toEqual([
        'newFile',
        'worktree',
        'importUnitContent'
      ])
      expect(calls.at(-3)?.[1]).toMatchObject({ file: copy })
      expect(calls.at(-2)?.[1]).toMatchObject({
        action: 'create',
        file: copy,
        name: 'Imported from preview-report.docx'
      })
      expect(calls.at(-1)?.[1]).toMatchObject({
        file: copy,
        source: await realpath(office),
        worktreeId: 'wt-import',
        name: 'preview-report'
      })
    })

    it('rejects a preview source format Univer cannot import', async () => {
      const text = join(workspace, 'preview-notes.txt')
      await writeFile(text, 'plain text')
      expect(
        await json('/univer-api/import-for-edit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId: SESSION, source: text })
        })
      ).toMatchObject({ status: 400, body: { code: 'INVALID_REQUEST' } })
    })

    it('rejects missing, unscoped, and outside-workspace files', async () => {
      expect(await json('/univer-api/state')).toMatchObject({
        status: 400,
        body: { code: 'INVALID_REQUEST' }
      })
      expect(await json(`/univer-api/state?file=${encodeURIComponent(file)}`)).toMatchObject({
        status: 400,
        body: { code: 'INVALID_REQUEST' }
      })
      expect(
        await json(
          `/univer-api/state?file=${encodeURIComponent(import.meta.filename)}&sessionId=${SESSION}`
        )
      ).toMatchObject({ status: 403, body: { code: 'SESSION_SCOPE_DENIED' } })
    })

    it('reports a previously previewed file as missing after deletion (#153)', async () => {
      const temporary = join(workspace, 'temporary.univer')
      const url = `/univer-api/state?file=temporary.univer&sessionId=${SESSION}`
      await writeFile(temporary, '')
      expect((await json(url)).status).toBe(200)
      await rm(temporary)
      expect(await json(url)).toMatchObject({ status: 400, body: { code: 'INVALID_FILE_PATH' } })
    })

    it('resolves a relative file inside the session workspace', async () => {
      const response = await json(`/univer-api/state?file=smoke.univer&sessionId=${SESSION}`)
      expect(response.status).toBe(200)
      expect(calls.at(-1)?.[1]?.file).toBe(realFile)
    })

    it.runIf(canEnforcePermissionDenied)(
      'keeps a permission failure distinct from a missing path',
      async () => {
        expect(
          await json(
            `/univer-api/state?file=${encodeURIComponent(lockedFile)}&sessionId=${SESSION}`
          )
        ).toMatchObject({ status: 403, body: { code: 'FILE_PERMISSION_DENIED' } })
      }
    )

    it('rejects an unknown action and an unknown route', async () => {
      const invalid = await fetch(`${origin}/univer-api/worktree-action`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'destroy', file, sessionId: SESSION, worktreeId: WORKTREE })
      })
      expect(invalid.status).toBe(400)
      expect((await fetch(`${origin}/univer-api/unknown`)).status).toBe(404)
    })
  })

  describe('tool definitions', () => {
    it('distinguishes unknown-name find from known-name show in univer_api', () => {
      const description = toolContext.tools.get('univer_api')?.description
      expect(description).toContain('Use find when no relevant class or API label is known')
      expect(description).toContain('show the class itself')
      expect(description).toContain('Each query runs independently')
      expect(description).toContain('find does not interpret intent')
    })

    it('exposes Base and Board inspection in univer_inspect', () => {
      const description = toolContext.tools.get('univer_inspect')?.description
      expect(description).toContain('Base and Board default to selector-free overviews')
      expect(description).toContain('elementIds reads one or more Board elements')
    })

    it('documents returned values in univer_execute', () => {
      const description = toolContext.tools.get('univer_execute')?.description
      expect(description).toContain('Explicitly return readback values')
      expect(description).toContain('bare expressions and console.log do not populate value')
    })
  })

  describe('tools without a Gateway', () => {
    it.each([
      [{ action: 'find', queries: ['insertImage'], unit: 'board', limit: 3 }, 'FBoard.insertImage'],
      [{ action: 'find', queries: ['getSchema'], unit: 'base', limit: 3 }, 'FBase.getSchema']
    ])('answers univer_api %o with compact text', async (args, symbol) => {
      const result = await execute('univer_api', args)
      expect(result.isError).toBe(false)
      const text = toolText(result)
      expect(text).toContain(`[method] ${symbol}`)
      expect(text.trimStart().startsWith('{')).toBe(false)
    })

    it('filters univer_api find by kinds and renders show with DSH hints', async () => {
      const found = await execute('univer_api', {
        action: 'find',
        queries: ['Range'],
        unit: 'sheet',
        kinds: ['class'],
        limit: 5
      })
      expect(found.isError).toBe(false)
      const foundText = toolText(found)
      expect(foundText).toContain('[class] class FRange')
      expect(foundText).not.toContain('[method]')

      const shown = await execute('univer_api', {
        action: 'show',
        queries: ['FRange.setValue']
      })
      expect(shown.isError).toBe(false)
      const shownText = toolText(shown)
      expect(shownText).toContain('declare class FRange')
      expect(shownText).toContain('setValue(')
      expect(shownText).toContain('// Referenced types')

      const missing = await execute('univer_api', {
        action: 'show',
        queries: ['FRange.noSuchMethod']
      })
      expect(missing.isError).toBe(false)
      expect(toolText(missing)).toContain('call univer_api with action: "show" on FRange')
    })

    it('lists resource registries', async () => {
      const result = await execute('univer_resources', { action: 'registries' })
      expect(result.isError).toBe(false)
      expect(toolText(result)).toContain('"operation":"resources"')
    })
  })

  describe('structured tool failures', () => {
    it.each([
      [{ code: 'return 1', codeFile: '' }, 'GATEWAY_UNAVAILABLE'],
      [{ code: 'return 1', codeFile: '  ' }, 'GATEWAY_UNAVAILABLE'],
      [{ code: '', codeFile: 'facade-program.js' }, 'GATEWAY_UNAVAILABLE'],
      [{ code: '\t', codeFile: 'facade-program.js' }, 'GATEWAY_UNAVAILABLE'],
      [{ code: '', codeFile: ' facade-program.js' }, 'INVALID_FILE_PATH'],
      [{ code: '', codeFile: '' }, 'INVALID_EXECUTION_SOURCE'],
      [{ code: '', codeFile: '  ' }, 'INVALID_EXECUTION_SOURCE'],
      [{ code: '  ' }, 'INVALID_EXECUTION_SOURCE'],
      [{ codeFile: '  ' }, 'INVALID_EXECUTION_SOURCE'],
      [{}, 'INVALID_EXECUTION_SOURCE']
    ] as const)('treats blank execution sources as omitted (#183): %o', async (source, error) => {
      expectToolError(
        await execute('univer_execute', {
          file,
          unitId: 'unit-1',
          worktreeId: WORKTREE,
          ...source
        }),
        error
      )
    })

    it('forwards the selected execution source verbatim when the sibling is blank (#183)', async () => {
      const realCodeFile = await realpath(codeFile)
      const spy = vi.spyOn(toolContext.univer, 'executeUnitContent')
      try {
        expectToolError(
          await execute('univer_execute', {
            file,
            unitId: 'unit-1',
            worktreeId: WORKTREE,
            code: '  return 1  ',
            codeFile: ''
          }),
          'GATEWAY_UNAVAILABLE'
        )
        expectToolError(
          await execute('univer_execute', {
            file,
            unitId: 'unit-1',
            worktreeId: WORKTREE,
            code: '\t',
            codeFile: 'facade-program.js'
          }),
          'GATEWAY_UNAVAILABLE'
        )

        expect(spy).toHaveBeenCalledTimes(2)
        const firstRequest = spy.mock.calls[0]?.[0]
        expect(firstRequest).toMatchObject({ code: '  return 1  ' })
        expect(firstRequest).not.toHaveProperty('codeFile')

        const secondRequest = spy.mock.calls[1]?.[0]
        expect(secondRequest).toMatchObject({ codeFile: realCodeFile })
        expect(secondRequest).not.toHaveProperty('code')
      } finally {
        spy.mockRestore()
      }
    })

    it.each([
      [
        'univer_execute',
        () => ({ file, codeFile, unitId: 'unit-1', worktreeId: WORKTREE }),
        'GATEWAY_UNAVAILABLE'
      ],
      [
        'univer_execute',
        () => ({ file, code: 'return true', codeFile, unitId: 'unit-1', worktreeId: WORKTREE }),
        'INVALID_EXECUTION_SOURCE'
      ],
      [
        'univer_inspect',
        () => ({ file, unitId: 'unit-1', range: 'A1:B2', elementIds: ['shape-1'] }),
        'INSPECTION_INPUT_INVALID'
      ],
      [
        'univer_inspect',
        () => ({ file, unitId: 'unit-1', elementIds: [] }),
        'INSPECTION_INPUT_INVALID'
      ],
      [
        'univer_screenshot',
        () => ({ file, unitId: 'unit-1', output: 'screenshots', pages: [1] }),
        'GATEWAY_UNAVAILABLE'
      ],
      [
        'univer_print_pdf',
        () => ({ file, unitId: 'unit-1', output: 'report.pdf' }),
        'GATEWAY_UNAVAILABLE'
      ],
      ['univer_status', () => ({ file: 'missing.univer' }), 'INVALID_FILE_PATH'],
      ['univer_status', () => ({ file }), 'GATEWAY_UNAVAILABLE']
    ] as const)('%s fails with %s', async (name, args, code) => {
      expectToolError(await execute(name, args()), code)
    })

    it.runIf(canEnforcePermissionDenied)(
      'univer_status reports FILE_PERMISSION_DENIED',
      async () => {
        expectToolError(
          await execute('univer_status', { file: lockedFile }),
          'FILE_PERMISSION_DENIED'
        )
      }
    )
  })
})

describe('skill activation (#159)', () => {
  let context: Context
  let agent: any

  // DSH 0.3 removed resolve()/ResolvedToolSet; getAll(agent) is the supported scoped read.
  const admitted = (): string[] => context.tools.getAll(agent).map((tool) => tool.name)

  const loadSkill = async (name: string) => {
    const batch = await context.tools.execute({
      signal: new AbortController().signal,
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId(`skill-${name}-${Math.random()}`),
          name: 'skill',
          arguments: JSON.stringify({ name })
        }
      ],
      agent
    })
    return batch.results[0]!.result
  }

  beforeAll(async () => {
    context = new Context()
    await mountAgentLoopTestDependencies(context)
    context.provide('attachments', {
      imageLimits: {
        mediaTypes: ['image/png'],
        maxImageBytes: 10_000_000,
        maxMessageImageBytes: 20_000_000
      },
      async saveImage() {
        throw new Error('activation is asserted before any tool runs')
      }
    })
    context.llm.registerAdapter(['host'], new ImageCapableAdapter())
    // Defaults keep the bundled skills on, so the tools stay withheld until one loads.
    await context.plugin(plugin)
    context.tools.register(
      defineTool({
        name: 'skill',
        description: 'Test double for the DSH skill tool: records a successful load.',
        parameters: { name: { type: 'string', required: true, description: 'Skill name.' } },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: { loaded: { type: 'string', required: true } }
          },
          render: () => [{ type: 'text', text: 'loaded' }]
        },
        async execute(args) {
          return { loaded: args.name }
        }
      })
    )
    agent = {
      ctx: context,
      options: { provider: 'host', model: 'vision' },
      session: {
        header: { cwd: tmpdir() },
        requestHeader() {
          return { config: { provider: 'host', model: 'vision' } }
        }
      }
    }
  })

  afterAll(async () => {
    await context?.fiber.dispose()
  })

  it('admits every univer_* tool only after a listed skill loads', async () => {
    expect(await admitted()).toContain('skill')
    expect(await admitted()).not.toContain('univer_inspect')

    // A skill outside the configured list leaves the tools withheld.
    await loadSkill('dsh-doc')
    expect(await admitted()).not.toContain('univer_inspect')

    await loadSkill('univer')
    expect((await admitted()).filter((name) => name.startsWith('univer_')).sort()).toEqual([
      'univer_api',
      'univer_compile_svg',
      'univer_execute',
      'univer_export',
      'univer_import',
      'univer_inspect',
      'univer_lint',
      'univer_new',
      'univer_print_pdf',
      'univer_resources',
      'univer_screenshot',
      'univer_status',
      'univer_unit',
      'univer_worktree'
    ])
  })
})

function toolText(result: any): string {
  return result.content.map((block: any) => (block.type === 'text' ? block.text : '')).join('')
}

// The structured error keeps its code for replay, and the model-facing text leads with it.
function expectToolError(result: any, code: string): void {
  expect(result.isError).toBe(true)
  expect(result.error.info).toMatchObject({ name: 'UniverError', code })
  expect(toolText(result).startsWith(`Error [${code}]: `)).toBe(true)
}
