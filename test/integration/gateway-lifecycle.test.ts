import { fork } from 'node:child_process'
import { once } from 'node:events'
import { chmod, readFile, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http'
import { createServer as createNetServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeServer, freePort, listen, occupyPortWithFreeSuccessor } from '../support/net.ts'
import { importHostBundle, pluginRoot, REPO_ROOT } from '../support/paths.ts'

const BINDINGS = [
  '@univerjs-pro/engine-formula-rust-binding',
  '@univerjs-pro/exchange-node-binding'
] as const

describe('packaged runtime', () => {
  it('bundles the exchange client instead of requiring it at runtime', async () => {
    const gateway = await readFile(join(pluginRoot(), 'artifacts', 'gateway.cjs'), 'utf8')
    expect(gateway).not.toContain('require("@univerjs-pro/exchange-node")')
  })

  // The repository manifests never declare the native bindings (their wrappers own the
  // versions); the published manifest receives them at packaging time, because pnpm consumers
  // cannot resolve transitive dependencies from the plugin bundles.
  it('declares native bindings only in the published manifest', async () => {
    const manifestPath = join(pluginRoot(), 'package.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    const declared = BINDINGS.filter(
      (binding) =>
        manifest.dependencies?.[binding] !== undefined ||
        manifest.devDependencies?.[binding] !== undefined ||
        manifest.peerDependencies?.[binding] !== undefined
    )
    expect(declared).toEqual(pluginRoot() === REPO_ROOT ? [] : [...BINDINGS])

    const resolve = createRequire(manifestPath)
    for (const binding of BINDINGS) {
      const installed = await readNearestManifest(dirname(resolve.resolve(binding)))
      expect(installed.name).toBe(binding)
      expect(installed.version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/)
    }
  })
})

describe('Gateway ownership', () => {
  let plugin: any
  let service: any
  let foreign: Server
  let occupiedPort: number
  let availablePort: number
  let workspace: string

  beforeAll(async () => {
    plugin = await importHostBundle(pluginRoot())
    ;({ foreign, occupiedPort, availablePort } = await occupyPortWithFreeSuccessor())
    workspace = await realpath(await mkdtemp(join(tmpdir(), 'dsh-univer-lifecycle-')))
    service = new plugin.GatewayUniverService(
      new Context(),
      plugin.resolveConfig({ gatewayPort: occupiedPort, tools: false })
    )
  })

  afterAll(async () => {
    await service?.dispose()
    await closeServer(foreign)
    await rm(workspace, { recursive: true, force: true })
  })

  it('joins concurrent starts and skips a port owned by another service', async () => {
    const origin = `http://127.0.0.1:${availablePort}`
    const [started, joined] = await Promise.all([service.ensureGateway(), service.ensureGateway()])
    expect(started).toMatchObject({ ok: true, gateway: origin, reused: false })
    expect(joined).toMatchObject({ ok: true, gateway: origin, reused: false })
    const untouched = await fetch(`http://127.0.0.1:${occupiedPort}`)
    expect(await untouched.text()).toBe('not a Univer Gateway')
  })

  it('reuses its own running Gateway', async () => {
    const reused = await service.ensureGateway()
    expect(reused).toMatchObject({
      ok: true,
      gateway: `http://127.0.0.1:${availablePort}`,
      reused: true
    })
  })

  it('serves the bundled Viewer', async () => {
    const viewer = await fetch(`http://127.0.0.1:${availablePort}/`)
    expect(viewer.ok).toBe(true)
    expect(await viewer.text()).toContain('<html')
  })

  it('creates an empty .univer file', async () => {
    const scoped = { workspace, file: join(workspace, 'lifecycle.univer') }
    const created = await service.newFile(scoped)
    expect(created).toMatchObject({ ok: true, operation: 'new', result: { created: true } })
    const status = await service.status(scoped)
    expect(status.result?.trunk?.units).toEqual([])
  })

  it('releases its port on dispose', async () => {
    await service.dispose()
    const released: Server = createNetServer()
    await listen(released, availablePort)
    await closeServer(released)
  })
})

it.each(['together', 'in sequence'] as const)(
  'keeps independent Gateways when two Hosts start %s on the same port (#153)',
  async (order) => {
    const plugin = await importHostBundle(pluginRoot())
    const port = await freePort()
    const config = plugin.resolveConfig({ gatewayPort: port, tools: false, telemetry: false })
    const first = new plugin.GatewayUniverService(new Context(), config)
    const second = new plugin.GatewayUniverService(new Context(), config)
    try {
      const firstStart = first.ensureGateway()
      if (order === 'in sequence') await firstStart
      const [a, b] = await Promise.all([firstStart, second.ensureGateway()])
      expect(a.ok).toBe(true)
      expect(b.ok).toBe(true)
      expect([a.gateway, b.gateway]).toContain(`http://127.0.0.1:${port}`)
      expect(a.gateway).not.toBe(b.gateway)
      for (const [host, origin] of [
        [first, a.gateway],
        [second, b.gateway]
      ]) {
        expect(await host.gatewayStatus()).toMatchObject({
          phase: 'running',
          owned: true,
          gateway: origin
        })
      }
      await first.dispose()
      await expect(fetch(a.gateway)).rejects.toThrow()
      expect(await (await fetch(b.gateway)).text()).toContain('<title>Univer</title>')
      expect(await second.ensureGateway()).toMatchObject({ gateway: b.gateway, reused: true })
      await second.dispose()
      await expect(fetch(b.gateway)).rejects.toThrow()
    } finally {
      await Promise.all([first.dispose(), second.dispose()])
    }
  }
)

it('closes the bound Gateway when its Host IPC channel disconnects (#153)', async () => {
  const root = pluginRoot()
  const child = fork(join(root, 'artifacts/gateway.cjs'), {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      ...process.env,
      UNIVER_COLLAB_GATEWAY_PORT: '0',
      UNIVER_VIEW_ASSETS_ROOT: join(root, 'artifacts/viewer')
    }
  })
  const exited = once(child, 'exit')
  try {
    const [message] = await once(child, 'message', { signal: AbortSignal.timeout(10_000) })
    expect(message).toMatchObject({ type: 'gateway-listening', port: expect.any(Number) })
    const origin = `http://127.0.0.1:${message.port}`
    expect((await fetch(origin)).ok).toBe(true)
    child.disconnect()
    await once(child, 'exit', { signal: AbortSignal.timeout(5_000) })
    expect(child.exitCode).toBe(0)
    await expect(fetch(origin)).rejects.toThrow()
  } finally {
    child.kill()
    await exited
  }
})

it('skips a contiguous block of occupied ports inside one Gateway process', async () => {
  const plugin = await importHostBundle(pluginRoot())
  const { blockers, startPort, availablePort } = await occupyPortBlockWithFreeSuccessor(5)
  const service = new plugin.GatewayUniverService(
    new Context(),
    plugin.resolveConfig({ gatewayPort: startPort, tools: false, telemetry: false })
  )
  try {
    const started = await service.ensureGateway()
    expect(started).toMatchObject({
      ok: true,
      gateway: `http://127.0.0.1:${availablePort}`,
      reused: false
    })
    for (let offset = 0; offset < blockers.length; offset += 1) {
      const response = await fetch(`http://127.0.0.1:${startPort + offset}`)
      expect(await response.text()).toBe(`blocker-${offset}`)
    }
  } finally {
    await service.dispose()
    await Promise.all(blockers.map((blocker) => closeServer(blocker)))
  }
})

it('fails fast with exit code 1 when view assets raise a non-listen EACCES', async () => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return
  const root = pluginRoot()
  const lockedRoot = await realpath(await mkdtemp(join(tmpdir(), 'dsh-univer-locked-view-')))
  await writeFile(join(lockedRoot, 'index.html'), '<html></html>')
  await chmod(lockedRoot, 0o000)
  let stderr = ''
  const child = fork(join(root, 'artifacts/gateway.cjs'), {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: {
      ...process.env,
      UNIVER_COLLAB_GATEWAY_PORT: String(await freePort()),
      UNIVER_VIEW_ASSETS_ROOT: lockedRoot
    }
  })
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += String(chunk)
  })
  try {
    const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(10_000) })
    expect(code).toBe(1)
    expect(stderr).toContain('EACCES')
  } finally {
    child.kill()
    await chmod(lockedRoot, 0o700)
    await rm(lockedRoot, { recursive: true, force: true })
  }
})

async function occupyPortBlockWithFreeSuccessor(count: number): Promise<{
  blockers: HttpServer[]
  startPort: number
  availablePort: number
}> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const probe = createNetServer()
    const startPort = await listen(probe)
    await closeServer(probe)
    if (startPort + count > 65_535) continue

    const blockers: HttpServer[] = []
    let failed = false
    for (let offset = 0; offset < count; offset += 1) {
      const blocker = createHttpServer((_req, res) => res.end(`blocker-${offset}`))
      try {
        await listen(blocker, startPort + offset)
        blockers.push(blocker)
      } catch {
        failed = true
        break
      }
    }
    if (!failed) {
      const successor = createNetServer()
      try {
        await listen(successor, startPort + count)
        await closeServer(successor)
        return { blockers, startPort, availablePort: startPort + count }
      } catch {
        // Successor is busy; retry with a fresh range.
      }
    }
    await Promise.all(blockers.map((blocker) => closeServer(blocker)))
  }
  throw new Error(`failed to reserve ${count} contiguous ports with a free successor`)
}

async function readNearestManifest(start: string): Promise<{ name?: string; version?: string }> {
  for (let cursor = start; ; cursor = dirname(cursor)) {
    try {
      return JSON.parse(await readFile(join(cursor, 'package.json'), 'utf8'))
    } catch {
      // Not a package root yet; keep walking up.
      if (dirname(cursor) === cursor) throw new Error(`package manifest not found above ${start}`)
    }
  }
}
