import type { AddressInfo } from 'node:net'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import { resolve } from 'node:path'
import process from 'node:process'
import { configureExchange } from '@univerjs-pro/exchange-node'
import sirv from 'sirv'
import { bindAvailablePort } from '../shared/gateway-process-protocol.js'
import { univerServerCredentials } from '../shared/univer-license.js'
import { VIEWER_BASE } from '../shared/wire/viewer.js'
import { createRequestListener } from './transport/http.js'
import { attachGatewayWebSockets } from './transport/ws.js'
import type { UniverfileManagerOptions } from './univerfile-manager.js'
import { UniverfileManager } from './univerfile-manager.js'

const LOOPBACK_HOST = '127.0.0.1'

export interface StartServerOptions {
  /** TCP port; 0 lets the OS pick. Default 8000. */
  readonly port?: number
  /** Highest TCP port to try when `port` is occupied or OS-reserved. Defaults to `port`. */
  readonly maxPort?: number
  /** Confine every addressed `univerfile` under this directory. */
  readonly allowedRoot?: string
  /** Evict univerfiles idle (and with no live connections) after this many ms. */
  readonly idleTtlMs?: number
  /** Static browser assets served from the same HTTP listener as the Gateway API. */
  readonly viewAssetsRoot?: string
}

export interface StartedServer {
  readonly manager: UniverfileManager
  readonly httpServer: http.Server
  readonly port: number
  close(): Promise<void>
}

export async function startServer(options: StartServerOptions = {}): Promise<StartedServer> {
  if (options.viewAssetsRoot !== undefined) {
    await assertViewAssetsRoot(options.viewAssetsRoot)
  }
  const managerOptions: UniverfileManagerOptions = {
    ...(options.allowedRoot === undefined ? {} : { allowedRoot: options.allowedRoot }),
    ...(options.idleTtlMs === undefined ? {} : { idleTtlMs: options.idleTtlMs })
  }
  // Exchange keeps one credential default per process; set it before any export can run.
  await configureExchange(univerServerCredentials(process.env))
  const manager = new UniverfileManager(managerOptions)
  const apiRequestListener = createRequestListener(manager)
  const httpServer = http.createServer(
    createGatewayRequestListener(apiRequestListener, options.viewAssetsRoot)
  )
  const wss = attachGatewayWebSockets(httpServer, manager)

  const startPort = options.port ?? 8000
  const maxPort = options.maxPort ?? startPort
  let port: number
  try {
    port = await bindAvailablePort(startPort, maxPort, (candidate) => listen(httpServer, candidate))
  } catch (error) {
    wss.close()
    await manager.dispose()
    throw error
  }

  return {
    manager,
    httpServer,
    port,
    // Force-close: viewer pages hold long-lived event/comb sockets that never end on their
    // own; shutdown must not wait for clients to disconnect.
    close: async () => {
      wss.close()
      for (const client of wss.clients) {
        client.terminate()
      }
      // Runtime disposal closes SDK-owned upgraded sockets before waiting for the HTTP server.
      await manager.dispose()
      await new Promise<void>((resolveClose) => {
        httpServer.close(() => resolveClose())
        httpServer.closeAllConnections()
      })
    }
  }
}

async function assertViewAssetsRoot(viewAssetsRoot: string): Promise<void> {
  const root = resolve(viewAssetsRoot)
  const indexStat = await stat(resolve(root, 'index.html'))
  if (!indexStat.isFile()) {
    throw new Error(`Gateway view assets root is missing index.html: ${viewAssetsRoot}`)
  }
  const assetsStat = await stat(resolve(root, 'assets'))
  if (!assetsStat.isDirectory()) {
    throw new Error(`Gateway view assets root is missing assets directory: ${viewAssetsRoot}`)
  }
}

function createGatewayRequestListener(
  apiRequestListener: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  viewAssetsRoot: string | undefined
): (req: http.IncomingMessage, res: http.ServerResponse) => void {
  const serveViewAsset =
    viewAssetsRoot === undefined ? undefined : createViewAssetHandler(viewAssetsRoot)
  return (req, res): void => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    let pathname = url.pathname
    // The Viewer is mounted under one base on every origin (direct Gateway access and the
    // same-origin DSH proxy alike), so one build serves both without path rewriting.
    if (pathname === VIEWER_BASE || pathname.startsWith(`${VIEWER_BASE}/`)) {
      pathname = pathname.slice(VIEWER_BASE.length) || '/'
      req.url = `${pathname}${url.search}`
    }
    if (isGatewayApiPath(pathname) || (req.method ?? 'GET') === 'OPTIONS') {
      apiRequestListener(req, res)
      return
    }

    const method = req.method ?? 'GET'
    if (serveViewAsset === undefined || (method !== 'GET' && method !== 'HEAD')) {
      sendStaticNotFound(res)
      return
    }
    serveViewAsset(req, res, () => sendStaticNotFound(res))
  }
}

function createViewAssetHandler(
  viewAssetsRoot: string
): (req: http.IncomingMessage, res: http.ServerResponse, next: () => void) => void {
  return sirv(viewAssetsRoot, {
    etag: true,
    // Bundled assets carry a content hash in their filename, so they never change in place.
    immutable: true,
    maxAge: 31536000,
    setHeaders: (res, pathname) => {
      // index.html must revalidate to pick up new asset hashes after a redeploy.
      if (!pathname.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'no-cache')
      }
    }
  })
}

function isGatewayApiPath(pathname: string): boolean {
  return pathname === '/uf' || pathname.startsWith('/uf/')
}

function sendStaticNotFound(res: http.ServerResponse): void {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('Not found')
}

function listen(server: http.Server, port: number): Promise<number> {
  return new Promise<number>((resolvePort, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.off('error', onError)
      const address = server.address() as AddressInfo | null
      resolvePort(address?.port ?? port)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, LOOPBACK_HOST)
  })
}
