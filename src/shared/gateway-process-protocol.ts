/** Sent over the owning Host's IPC channel after the requested loopback listener is bound. */
export const GATEWAY_LISTENING = 'gateway-listening'

/**
 * Gateway child exit code indicating that its requested loopback port is
 * unavailable, so the Supervisor should retry on the next port.
 */
export const GATEWAY_PORT_UNAVAILABLE_EXIT_CODE = 98

/**
 * Whether a listen failure means the requested port cannot be used and the
 * next port should be tried: `EADDRINUSE` when another process holds it, and
 * `EACCES` when the OS reserves it (Windows TCP excluded port ranges report
 * reserved ports as `EACCES`, not `EADDRINUSE`).
 */
export function isGatewayPortUnavailableError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'EADDRINUSE' || error.code === 'EACCES')
  )
}
