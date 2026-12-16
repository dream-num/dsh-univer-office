import process from 'node:process'

/** Sent over the owning Host's IPC channel after a loopback listener is bound. */
export const GATEWAY_LISTENING = 'gateway-listening'

/** Highest TCP port candidate the Gateway may try during port fallback. */
export const GATEWAY_MAX_PORT = 65_535

const POSIX_PRIVILEGED_PORT_LIMIT = 1024

export interface PortUnavailableOptions {
  readonly port?: number
  readonly platform?: NodeJS.Platform
}

/**
 * Whether a TCP listen failure means the requested port cannot be used and the
 * next port should be tried: `EADDRINUSE` when another process holds it, and
 * `EACCES` when the OS reserves it (Windows TCP excluded port ranges report
 * reserved ports as `EACCES`, not `EADDRINUSE`).
 *
 * Non-listen `EACCES` errors (such as filesystem permission failures) and
 * privileged ports (`< 1024`) on non-Windows platforms return `false` so real
 * permission errors fail immediately instead of scanning ports.
 */
export function isGatewayPortUnavailableError(
  error: unknown,
  options: PortUnavailableOptions = {}
): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false
  if (
    'syscall' in error &&
    error.syscall !== undefined &&
    error.syscall !== 'listen' &&
    error.syscall !== 'bind'
  ) {
    return false
  }
  if (error.code === 'EADDRINUSE') return true
  if (error.code !== 'EACCES') return false
  const platform = options.platform ?? process.platform
  const port =
    options.port ?? ('port' in error && typeof error.port === 'number' ? error.port : undefined)
  if (
    platform !== 'win32' &&
    port !== undefined &&
    port > 0 &&
    port < POSIX_PRIVILEGED_PORT_LIMIT
  ) {
    return false
  }
  return true
}

/**
 * Try binding sequentially from `startPort` through `maxPort` inside one process.
 * Port `0` delegates port selection to the OS without retrying.
 */
export async function bindAvailablePort(
  startPort: number,
  maxPort: number,
  bind: (port: number) => Promise<number>,
  options: { readonly platform?: NodeJS.Platform } = {}
): Promise<number> {
  if (startPort === 0) return bind(0)
  const upper = Math.max(startPort, Math.min(maxPort, GATEWAY_MAX_PORT))
  for (let port = startPort; port <= upper; port += 1) {
    try {
      return await bind(port)
    } catch (error) {
      const checkOptions: PortUnavailableOptions = {
        port,
        ...(options.platform === undefined ? {} : { platform: options.platform })
      }
      if (!isGatewayPortUnavailableError(error, checkOptions)) throw error
      if (port === upper) {
        const message =
          startPort === upper
            ? `Gateway port ${String(startPort)} is unavailable`
            : `No available Gateway port between ${String(startPort)} and ${String(upper)}`
        throw new Error(message, { cause: error })
      }
    }
  }
  throw new Error(`No available Gateway port between ${String(startPort)} and ${String(upper)}`)
}
