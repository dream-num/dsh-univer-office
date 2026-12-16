import { describe, expect, it } from 'vitest'
import {
  GATEWAY_LISTENING,
  parseGatewayListeningPort
} from '../../src/shared/gateway-process-protocol.ts'

describe('parseGatewayListeningPort', () => {
  it('accepts any valid TCP port when requestedPort is 0', () => {
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 1 }, 0)).toBe(1)
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 49_152 }, 0)).toBe(49_152)
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 65_535 }, 0)).toBe(65_535)
  })

  it('requires an exact match when requestedPort is positive', () => {
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 9080 }, 9080)).toBe(9080)
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 9081 }, 9080)).toBeNull()
  })

  it('rejects malformed messages and out-of-range ports', () => {
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 0 }, 0)).toBeNull()
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 65_536 }, 0)).toBeNull()
    expect(parseGatewayListeningPort({ type: GATEWAY_LISTENING, port: 9080.5 }, 0)).toBeNull()
    expect(parseGatewayListeningPort({ type: 'other', port: 9080 }, 0)).toBeNull()
    expect(parseGatewayListeningPort(null, 0)).toBeNull()
  })
})
