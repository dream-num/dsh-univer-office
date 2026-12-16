import { describe, expect, it } from 'vitest'
import {
  bindAvailablePort,
  isGatewayPortUnavailableError
} from '../../src/shared/gateway-process-protocol.ts'

describe('isGatewayPortUnavailableError', () => {
  it('treats a Windows reserved gateway port (EACCES) as retryable on the next port (#188)', () => {
    expect(isGatewayPortUnavailableError({ code: 'EACCES' })).toBe(true)
    expect(
      isGatewayPortUnavailableError(
        { code: 'EACCES', syscall: 'listen', port: 9080 },
        { platform: 'win32' }
      )
    ).toBe(true)
    expect(
      isGatewayPortUnavailableError(
        { code: 'EACCES', syscall: 'bind', port: 80 },
        { platform: 'win32' }
      )
    ).toBe(true)
  })

  it('treats an occupied gateway port (EADDRINUSE) as retryable on the next port (#188)', () => {
    expect(isGatewayPortUnavailableError({ code: 'EADDRINUSE' })).toBe(true)
    expect(isGatewayPortUnavailableError({ code: 'EADDRINUSE', syscall: 'listen' })).toBe(true)
  })

  it('does not treat non-listen EACCES errors as unavailable ports', () => {
    expect(isGatewayPortUnavailableError({ code: 'EACCES', syscall: 'stat' })).toBe(false)
    expect(isGatewayPortUnavailableError({ code: 'EACCES', syscall: 'open' })).toBe(false)
  })

  it('does not retry privileged-port EACCES on non-Windows platforms', () => {
    expect(
      isGatewayPortUnavailableError(
        { code: 'EACCES', syscall: 'listen', port: 80 },
        { platform: 'linux' }
      )
    ).toBe(false)
    expect(
      isGatewayPortUnavailableError(
        { code: 'EACCES', syscall: 'listen' },
        { port: 443, platform: 'darwin' }
      )
    ).toBe(false)
    expect(
      isGatewayPortUnavailableError(
        { code: 'EACCES', syscall: 'listen', port: 9080 },
        { platform: 'linux' }
      )
    ).toBe(true)
  })

  it('does not retry other listen failures (#188)', () => {
    expect(isGatewayPortUnavailableError({ code: 'EINVAL' })).toBe(false)
    expect(isGatewayPortUnavailableError(new Error('boom'))).toBe(false)
    expect(isGatewayPortUnavailableError('EACCES')).toBe(false)
    expect(isGatewayPortUnavailableError(null)).toBe(false)
    expect(isGatewayPortUnavailableError(undefined)).toBe(false)
  })
})

describe('bindAvailablePort', () => {
  it('skips a 100-port Windows excluded range in one loop and binds the first free port (#188)', async () => {
    const tried: number[] = []
    const bound = await bindAvailablePort(
      9080,
      65_535,
      async (port) => {
        tried.push(port)
        if (port < 9180) {
          throw Object.assign(new Error(`listen EACCES 127.0.0.1:${String(port)}`), {
            code: 'EACCES',
            syscall: 'listen',
            port
          })
        }
        return port
      },
      { platform: 'win32' }
    )

    expect(bound).toBe(9180)
    expect(tried).toHaveLength(101)
    expect(tried[0]).toBe(9080)
    expect(tried.at(-1)).toBe(9180)
  })

  it('skips mixed EADDRINUSE and EACCES listen failures', async () => {
    const tried: number[] = []
    const bound = await bindAvailablePort(
      9080,
      9090,
      async (port) => {
        tried.push(port)
        if (port === 9080) throw Object.assign(new Error('in use'), { code: 'EADDRINUSE' })
        if (port === 9081)
          throw Object.assign(new Error('reserved'), { code: 'EACCES', syscall: 'listen' })
        return port
      },
      { platform: 'win32' }
    )

    expect(bound).toBe(9082)
    expect(tried).toEqual([9080, 9081, 9082])
  })

  it('fails immediately on non-listen EACCES or non-Windows privileged port EACCES', async () => {
    const fsTried: number[] = []
    const statError = Object.assign(new Error('EACCES: permission denied, stat'), {
      code: 'EACCES',
      syscall: 'stat'
    })
    await expect(
      bindAvailablePort(9080, 9100, async (port) => {
        fsTried.push(port)
        throw statError
      })
    ).rejects.toBe(statError)
    expect(fsTried).toEqual([9080])

    const privTried: number[] = []
    const privError = Object.assign(new Error('listen EACCES 127.0.0.1:80'), {
      code: 'EACCES',
      syscall: 'listen',
      port: 80
    })
    await expect(
      bindAvailablePort(
        80,
        9080,
        async (port) => {
          privTried.push(port)
          throw privError
        },
        { platform: 'linux' }
      )
    ).rejects.toBe(privError)
    expect(privTried).toEqual([80])
  })

  it('throws a clear error when every candidate port up to maxPort is unavailable', async () => {
    await expect(
      bindAvailablePort(65_535, 65_535, async () => {
        throw Object.assign(new Error('in use'), { code: 'EADDRINUSE', syscall: 'listen' })
      })
    ).rejects.toThrow('Gateway port 65535 is unavailable')

    await expect(
      bindAvailablePort(65_534, 65_535, async () => {
        throw Object.assign(new Error('in use'), { code: 'EADDRINUSE', syscall: 'listen' })
      })
    ).rejects.toThrow('No available Gateway port between 65534 and 65535')
  })

  it('delegates port 0 directly to the OS without retrying', async () => {
    const tried: number[] = []
    const bound = await bindAvailablePort(0, 65_535, async (port) => {
      tried.push(port)
      return 54_321
    })
    expect(bound).toBe(54_321)
    expect(tried).toEqual([0])
  })
})
