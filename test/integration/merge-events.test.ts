import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startGateway, type GatewayHarness } from '../support/gateway.ts'

describe('merge lifecycle events', () => {
  let gateway: GatewayHarness

  beforeAll(async () => {
    gateway = await startGateway()
  })

  afterAll(async () => {
    await gateway?.dispose()
  })

  it('announces newly merged Units as unit_added on the trunk channel', async () => {
    const socket = new WebSocket(
      `${gateway.origin.replace(/^http/u, 'ws')}/uf/${gateway.fileKey}/events`
    )
    const events: Array<Record<string, unknown>> = []
    socket.addEventListener('message', (message) => {
      events.push(JSON.parse(String(message.data)) as Record<string, unknown>)
    })
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error('events socket failed')), {
        once: true
      })
    })
    try {
      const worktreeId = await gateway.createWorktree('announce merged units')
      const sheet = await gateway.createUnit(worktreeId, 'sheet', 'Merged Sheet')
      await gateway.transition(worktreeId, 'ready', 'ready')
      await gateway.transition(worktreeId, 'merge', 'merged')
      await expect
        .poll(() => events.filter((event) => event.type === 'worktree').length)
        .toBeGreaterThan(0)
      expect(events.filter((event) => event.type === 'unit_added')).toEqual([
        { type: 'unit_added', unitId: sheet, unitType: expect.any(Number), name: 'Merged Sheet' }
      ])
    } finally {
      socket.close()
    }
  })
})
