import childProcess from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { LlmAdapter, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import puppeteer, { launch } from 'puppeteer-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderBrowserPath } from '../support/browser.ts'
import { startGateway, type GatewayHarness } from '../support/gateway.ts'

const SLIDE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><rect width="960" height="540" fill="#f7f8fb"/><text x="80" y="160" font-family="Arial" font-size="54" fill="#182230">Bundled SVG</text></svg>'

// A screenshot needs only image-capable model metadata; no model call is made in this test.
class ImageCapableAdapter extends LlmAdapter {
  override async resolveModel(provider: string, model: string) {
    return { provider, id: model, name: model, inputModalities: ['image' as const] }
  }

  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    throw new Error('no model call in this test')
  }
}

describe('rendering through the bundled render machine', () => {
  let gateway: GatewayHarness
  let worktreeId: string
  let slide: string
  let base: string

  beforeAll(async () => {
    gateway = await startGateway()
    worktreeId = await gateway.createWorktree('render')
    slide = await gateway.createUnit(worktreeId, 'slide', 'Rendered')
    base = await gateway.createUnit(worktreeId, 'base', 'Tasks')
    const source = join(gateway.workspace, 'slide.svg')
    await writeFile(source, SLIDE_SVG)
    const compiled = await gateway.service.compileSvg({
      ...gateway.scoped,
      source,
      sourceWorkspace: gateway.workspace,
      worktreeId,
      unitId: slide,
      page: 1
    })
    expect(compiled.result?.execution?.committed).toBe(true)
  })

  afterAll(async () => {
    await gateway?.dispose()
  })

  it('captures Slide pages and a contact sheet as non-empty PNG files', async () => {
    const screenshot = await gateway.service.screenshotUnit({
      ...gateway.scoped,
      worktreeId,
      unitId: slide,
      output: join(gateway.workspace, 'screenshots'),
      outputWorkspace: gateway.workspace,
      target: { kind: 'paged-unit', pages: [1], contactSheet: {}, scale: 1 }
    })
    expect(screenshot.operation).toBe('screenshot')
    expect(screenshot.result.images).toHaveLength(2)
    for (const image of screenshot.result.images) {
      expect(image.mediaType).toBe('image/png')
      expect(image.data.length).toBeGreaterThan(0)
      expect((await stat(image.path)).size).toBeGreaterThan(0)
    }
  })

  it('returns a screenshot and releases the render server when profile cleanup hangs (#150)', async () => {
    let profile: string | undefined
    let pageUrl: string | undefined
    let chrome: ChildProcess | null = null
    let cleaner: ChildProcess | undefined
    const launched = vi.spyOn(puppeteer, 'launch').mockImplementationOnce(async (options) => {
      const browser = await launch(options)
      profile = options?.userDataDir
      chrome = browser.process()
      browser.on('targetchanged', (target) => {
        if (target.type() === 'page') pageUrl = target.url()
      })
      return browser
    })
    const execFile = childProcess.execFile
    const subprocess = vi
      .spyOn(childProcess, 'execFile')
      .mockImplementation((file, args, options, callback) => {
        if (profile !== undefined && args?.at(-1) === profile) {
          // Keep a real cleanup child alive until the production deadline kills it.
          cleaner = execFile(file, ['-e', 'setInterval(() => {}, 60_000)'], options, callback)
          return cleaner
        }
        return execFile(file, args, options, callback)
      })
    const warning = vi.spyOn(process, 'emitWarning')
    try {
      const screenshot = await gateway.service.screenshotUnit({
        ...gateway.scoped,
        worktreeId,
        unitId: slide,
        output: join(gateway.workspace, 'stuck-cleanup'),
        outputWorkspace: gateway.workspace,
        target: { kind: 'paged-unit', pages: [1] }
      })
      expect((await readFile(screenshot.result.images[0]!.path)).subarray(1, 4).toString()).toBe(
        'PNG'
      )
      expect(chrome).not.toBeNull()
      expect(chrome!.exitCode ?? chrome!.signalCode).not.toBeNull()
      expect(cleaner?.killed).toBe(true)
      expect(cleaner!.exitCode ?? cleaner!.signalCode).not.toBeNull()
      expect(warning).toHaveBeenCalledWith(expect.any(String), {
        code: 'UNIVER_RENDER_PROFILE_CLEANUP_FAILED'
      })
      expect(pageUrl).toMatch(/^http:\/\/127\.0\.0\.1:/u)
      await expect(fetch(pageUrl!)).rejects.toThrow()
    } finally {
      warning.mockRestore()
      subprocess.mockRestore()
      launched.mockRestore()
      if (profile !== undefined) await rm(profile, { recursive: true, force: true })
    }
  })

  // An explicitly configured browser must reach the render runtime and capture exactly like
  // auto-detection (issue #64).
  it('passes browserExecutablePath through to the render runtime (#64)', async () => {
    const explicit = gateway.createService({ browserExecutablePath: await renderBrowserPath() })
    const scoped = {
      workspace: gateway.workspace,
      file: join(gateway.workspace, 'explicit.univer')
    }
    const created = await explicit.newFile(scoped)
    expect(created).toMatchObject({ ok: true, result: { created: true } })
    const worktree = await explicit.worktree({ ...scoped, action: 'create', name: 'explicit' })
    const explicitWorktreeId = worktree.result?.worktreeId
    const unit = await explicit.unit({
      ...scoped,
      action: 'create',
      worktreeId: explicitWorktreeId,
      kind: 'sheet',
      name: 'Explicit'
    })
    const screenshot = await explicit.screenshotUnit({
      ...scoped,
      worktreeId: explicitWorktreeId,
      unitId: unit.result?.unitId,
      output: join(gateway.workspace, 'explicit-screenshots'),
      outputWorkspace: gateway.workspace,
      target: { kind: 'unit-viewport', scale: 1 }
    })
    expect(screenshot.operation).toBe('screenshot')
    expect(screenshot.result.images.length).toBeGreaterThanOrEqual(1)
    for (const image of screenshot.result.images) {
      expect(image.mediaType).toBe('image/png')
      expect(image.data.length).toBeGreaterThan(0)
      expect((await stat(image.path)).size).toBeGreaterThan(0)
    }
  })

  // The durable attachment ref must describe the stored object. A normalizing attachment store
  // re-encodes the renderer's PNG, so every field of `image` must come from the store's
  // reference — a ref that claims the renderer's mediaType makes session replay fail
  // permanently with ATTACHMENT_CORRUPT (issue #67).
  it('persists the attachment store reference verbatim from the screenshot tool (#67)', async () => {
    const refs: any[] = []
    const context = new Context()
    try {
      await mountAgentLoopTestDependencies(context)
      context.provide('attachments', {
        imageLimits: {
          mediaTypes: ['image/png'],
          maxImageBytes: 64 * 1024 * 1024,
          maxMessageImageBytes: 128 * 1024 * 1024
        },
        // The durable object is re-encoded, so the reference describes a WebP object with
        // store-probed dimensions that differ from the renderer's declared PNG facts.
        async saveImages(inputs: Array<{ data: Uint8Array; name: string }>) {
          return inputs.map((input) => {
            const ref = {
              attachmentId: `sha256:${createHash('sha256').update(input.data).digest('hex')}`,
              mediaType: 'image/webp',
              bytes: input.data.byteLength,
              width: 1234,
              height: 567,
              name: input.name
            }
            refs.push(ref)
            return ref
          })
        }
      })
      context.llm.registerAdapter(['host'], new ImageCapableAdapter())
      await context.plugin(gateway.plugin, { gatewayPort: gateway.port, skills: false })
      const agentId = SessionId(randomUUID())
      const screenshotAgent: any = {
        id: agentId,
        ctx: context,
        options: { provider: 'host', model: 'vision' },
        session: {
          id: agentId,
          header: { cwd: gateway.workspace },
          requestHeader() {
            return { config: { provider: 'host', model: 'vision' } }
          }
        }
      }
      await context.agents.register(screenshotAgent)
      const batch = await context.tools.execute({
        signal: new AbortController().signal,
        calls: [
          {
            type: 'tool-call',
            id: ToolCallId('integration-screenshot'),
            name: 'univer_screenshot',
            arguments: JSON.stringify({
              file: gateway.file,
              unitId: slide,
              worktreeId,
              output: 'screenshots-tool',
              pages: [1]
            })
          }
        ],
        // A minimal registered agent owner: DSH 0.3 routes tools per Agent, so the owner
        // must have an identity in the Agent registry for the tool gate to add its tool set.
        agent: screenshotAgent
      })
      const result = batch.results[0]!.result
      expect(result.isError, JSON.stringify(result)).toBe(false)
      const payload = JSON.parse(
        result.content
          .filter((block: any) => block.type === 'text')
          .map((block: any) => block.text)
          .join('')
      )
      const [image] = payload.result.images
      const [ref] = refs
      expect(ref).toBeDefined()
      expect(image.image).toEqual(ref)
      // Outer screenshot facts stay the renderer's declaration.
      expect(image.mediaType).toBe('image/png')
      const blocks: any[] = result.content.filter((block: any) => block.type === 'image')
      expect(blocks).toHaveLength(payload.result.images.length)
      for (const block of blocks) expect(block.attachment).toEqual(ref)
    } finally {
      await context.fiber.dispose()
    }
  })

  it('prints a Slide Unit to a real PDF', async () => {
    const output = join(gateway.workspace, 'rendered.pdf')
    const printed = await gateway.service.printUnitPdf({
      ...gateway.scoped,
      worktreeId,
      unitId: slide,
      output,
      outputWorkspace: gateway.workspace
    })
    expect(printed.operation).toBe('print-pdf')
    expect(printed.result).toMatchObject({ unitId: slide, unitType: 'slide', pageCount: 1, output })
    const bytes = await readFile(output)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('rejects PDF printing for Base Units', async () => {
    await expect(
      gateway.service.printUnitPdf({
        ...gateway.scoped,
        worktreeId,
        unitId: base,
        output: join(gateway.workspace, 'base.pdf'),
        outputWorkspace: gateway.workspace
      })
    ).rejects.toMatchObject({ code: 'UNIT_PRINT_PDF_TYPE_UNSUPPORTED' })
  })
})
