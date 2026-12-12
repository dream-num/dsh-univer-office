import type { IncomingMessage, ServerResponse } from 'node:http'
import process from 'node:process'
import type { Duplex } from 'node:stream'
import {
  MemorySessionTicketStore,
  UniverCollabEndpoint
} from '@univerjs-pro/collaboration-endpoint'
import { UniverCollabService } from '@univerjs-pro/collaboration-service'
import { UniverHistoryEndpoint } from '@univerjs-pro/collaboration-history-endpoint'
import { UniverHistoryService } from '@univerjs-pro/collaboration-history-service'
import {
  createNodeTransport,
  type INodeTransport,
  type NodeTransportEndpoint,
  type NodeWebSocketEndpointContext,
  type NodeWebSocketHandler
} from '@univerjs-pro/collaboration-transport-node'
import { UniverCollabWorktreeEndpoint } from '@univerjs-pro/collaboration-worktree-endpoint'
import { UniverCollabWorktreeService } from '@univerjs-pro/collaboration-worktree-service'
import {
  openUniverfile,
  type Univerfile,
  type UniverfileAssetStore,
  type UniverfileHistoryStore,
  type UniverfileTrunkStore,
  type UniverfileUpgradeOutcome,
  type UniverfileWorktreeStore
} from '@univer/univerfile-sqlite'
import { univerServerCredentials } from '../shared/univer-license.js'
import { GatewayExchangeService, exchangeViewer } from './exchange/gateway-exchange-service.ts'
import { createSdkCollabLogger } from './sdk-logger.js'
import { GATEWAY_UNIT_RUNTIME } from './sdk-runtime.js'
export interface GatewayFileRuntimeOptions {
  /** `.univer` SQLite filename, or `:memory:` for tests. */
  readonly dbPath?: string
  readonly create?: boolean
}

/**
 * One file's complete Collaboration SDK stack.
 *
 * The gateway owns the adapters, while the SDK owns OT, snapshots, Worktree state transitions,
 * protocol endpoints and Comb connections.
 */
export class GatewayFileRuntime {
  public readonly trunkAdapter: UniverfileTrunkStore
  public readonly worktreeAdapter: UniverfileWorktreeStore
  public readonly historyAdapter: UniverfileHistoryStore
  public readonly assetStore: UniverfileAssetStore
  public readonly upgrade: UniverfileUpgradeOutcome
  public readonly trunkService: UniverCollabService
  public readonly worktreeService: UniverCollabWorktreeService
  public readonly exchange: GatewayExchangeService
  public readonly historyService: UniverHistoryService

  private readonly _univerfile: Univerfile
  private readonly _ticketStore: MemorySessionTicketStore
  private readonly _trunkEndpoint: UniverCollabEndpoint
  private readonly _worktreeEndpoint: UniverCollabWorktreeEndpoint
  private readonly _historyEndpoint: UniverHistoryEndpoint
  private readonly _transport: INodeTransport
  private readonly _connectionIds = new Set<string>()
  private _disposed = false

  public constructor(options: GatewayFileRuntimeOptions = {}) {
    const filename = options.dbPath ?? ':memory:'
    this._univerfile = openUniverfile(filename, { create: options.create === true })
    try {
      this.upgrade = this._univerfile.upgrade
      this.trunkAdapter = this._univerfile.trunk
      this.worktreeAdapter = this._univerfile.worktree
      this.historyAdapter = this._univerfile.history
      this.assetStore = this._univerfile.assets

      this.trunkService = new UniverCollabService({
        dbAdapter: this.trunkAdapter,
        runtime: GATEWAY_UNIT_RUNTIME,
        logger: createSdkCollabLogger(),
        ...univerServerCredentials(process.env)
      })
      this.worktreeService = new UniverCollabWorktreeService({
        trunk: {
          service: this.trunkService,
          dbAdapter: this.trunkAdapter
        },
        dbAdapter: this.worktreeAdapter,
        runtime: GATEWAY_UNIT_RUNTIME,
        logger: createSdkCollabLogger()
      })
      this.historyService = new UniverHistoryService({
        collabService: this.trunkService,
        dbAdapter: this.historyAdapter,
        logger: createSdkCollabLogger()
      })
      // The SDK subscribes to collaboration events itself and owns derived-index maintenance,
      // including the lazy rebuild it performs when a Unit has no History records yet.
      this._ticketStore = new MemorySessionTicketStore()
      this._trunkEndpoint = new UniverCollabEndpoint(this.trunkService, {
        ticketStore: this._ticketStore
      })
      this._worktreeEndpoint = new UniverCollabWorktreeEndpoint(this.worktreeService, {
        ticketStore: this._ticketStore
      })
      this._historyEndpoint = new UniverHistoryEndpoint(this.historyService)
      this.exchange = new GatewayExchangeService(this)
      this._transport = createNodeTransport()

      this._transport.use(async (context, next) => {
        if (context.incomingMessage.url?.startsWith('/universer-api/exchange/')) {
          context.userID = exchangeViewer.userID
          context.response.setHeader('cache-control', 'private, no-store')
        } else {
          context.userID = headerValue(context.incomingMessage.headers['x-user-id'])
        }
        context.customData.gateway = { userId: context.userID }
        await next()
      })
      this._transport.register(this.exchange.endpoint)
      this._transport.register(this._historyEndpoint)
      this._transport.register(
        trackEndpointConnections(this._worktreeEndpoint, this._connectionIds)
      )
      this._transport.register(trackEndpointConnections(this._trunkEndpoint, this._connectionIds))
      this._transport.use(async (context) => {
        if (!context.response.writableEnded) {
          context.response.writeHead(404, {
            'content-type': 'application/json'
          })
          context.response.end(
            JSON.stringify({
              error: {
                code: 0,
                message: `no SDK route for ${context.incomingMessage.method ?? 'GET'} ${
                  context.incomingMessage.url ?? '/'
                }`
              }
            })
          )
        }
      })
      this._transport.useUpgrade(async (context) => {
        context.reject(404, 'Unknown collaboration endpoint')
      })
    } catch (error) {
      void this._univerfile.close()
      throw error
    }
  }

  /**
   * Dispatch an already-addressed gateway request into the SDK after replacing the `/uf/<key>`
   * compatibility path with the SDK-native protocol path.
   */
  public handleRequest(request: IncomingMessage, response: ServerResponse, sdkUrl: string): void {
    this._assertRunning()
    request.url = sdkUrl
    this._transport.handleRequest(request, response)
  }

  /** Dispatch a Comb/worktree WebSocket upgrade into the SDK Node Transport. */
  public handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    sdkUrl: string
  ): void {
    this._assertRunning()
    request.url = sdkUrl
    this._transport.handleUpgrade(request, socket, head)
  }

  public async dispose(): Promise<void> {
    if (this._disposed) return
    this._disposed = true
    await this._transport.dispose()
    await this.exchange.dispose()
    await this.historyService.dispose()
    await this.worktreeService.dispose()
    await this.trunkService.dispose()
    await this._ticketStore.dispose()
    await this._univerfile.close()
    this._connectionIds.clear()
  }

  public hasConnections(): boolean {
    return this._connectionIds.size > 0
  }

  private _assertRunning(): void {
    if (this._disposed) {
      throw new Error('GatewayFileRuntime is disposed')
    }
  }
}

function trackEndpointConnections(
  endpoint: NodeTransportEndpoint,
  connectionIds: Set<string>
): NodeTransportEndpoint {
  return {
    register(router): void {
      endpoint.register({
        get: router.get.bind(router),
        post: router.post.bind(router),
        delete: router.delete.bind(router),
        upgrade(path, handler): void {
          router.upgrade(path, (context) => handler(withTrackedConnection(context, connectionIds)))
        }
      })
    },
    ...(endpoint.dispose === undefined ? {} : { dispose: endpoint.dispose.bind(endpoint) })
  }
}

function withTrackedConnection(
  context: NodeWebSocketEndpointContext,
  connectionIds: Set<string>
): NodeWebSocketEndpointContext {
  return {
    incomingMessage: context.incomingMessage,
    customData: context.customData,
    params: context.params,
    ...(context.route === undefined ? {} : { route: context.route }),
    reject: context.reject.bind(context),
    accept(handler: NodeWebSocketHandler): void {
      context.accept({
        async open(openContext): Promise<void> {
          connectionIds.add(openContext.connection.id)
          try {
            await handler.open?.(openContext)
          } catch (error) {
            connectionIds.delete(openContext.connection.id)
            throw error
          }
        },
        async message(messageContext): Promise<void> {
          await handler.message?.(messageContext)
        },
        async close(closeContext): Promise<void> {
          try {
            await handler.close?.(closeContext)
          } finally {
            connectionIds.delete(closeContext.connection.id)
          }
        }
      })
    }
  }
}

function headerValue(value: string | readonly string[] | undefined): string {
  if (typeof value === 'string') {
    return value.trim() || 'local'
  }
  return value?.[0]?.trim() || 'local'
}
