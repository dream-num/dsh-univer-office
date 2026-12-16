/** Sent over the owning Host's IPC channel after a loopback listener is bound. */
export const GATEWAY_LISTENING = 'gateway-listening'

/** Highest valid TCP port number. */
export const GATEWAY_MAX_PORT = 65_535

/**
 * Validate a Gateway `gateway-listening` IPC message and return its bound port.
 * When `requestedPort` is `0`, any valid port `1..65535` is accepted; otherwise
 * the reported port must match `requestedPort` exactly.
 */
export function parseGatewayListeningPort(message: unknown, requestedPort: number): number | null {
  if (
    typeof message !== 'object' ||
    message === null ||
    !('type' in message) ||
    message.type !== GATEWAY_LISTENING ||
    !('port' in message) ||
    typeof message.port !== 'number' ||
    !Number.isInteger(message.port) ||
    message.port < 1 ||
    message.port > GATEWAY_MAX_PORT
  ) {
    return null
  }
  if (requestedPort !== 0 && message.port !== requestedPort) return null
  return message.port
}
