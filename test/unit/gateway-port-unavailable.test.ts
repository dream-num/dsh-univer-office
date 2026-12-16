import { describe, expect, it } from 'vitest'
import { isGatewayPortUnavailableError } from '../../src/shared/gateway-process-protocol.ts'

describe('isGatewayPortUnavailableError', () => {
  it('treats a Windows reserved gateway port (EACCES) as retryable on the next port (#188)', () => {
    expect(isGatewayPortUnavailableError({ code: 'EACCES' })).toBe(true)
  })

  it('treats an occupied gateway port (EADDRINUSE) as retryable on the next port (#188)', () => {
    expect(isGatewayPortUnavailableError({ code: 'EADDRINUSE' })).toBe(true)
  })

  it('does not retry other listen failures (#188)', () => {
    expect(isGatewayPortUnavailableError({ code: 'EINVAL' })).toBe(false)
    expect(isGatewayPortUnavailableError(new Error('boom'))).toBe(false)
    expect(isGatewayPortUnavailableError('EACCES')).toBe(false)
    expect(isGatewayPortUnavailableError(null)).toBe(false)
    expect(isGatewayPortUnavailableError(undefined)).toBe(false)
  })
})
