import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import type { EnsureGatewayResult } from '../../../shared/wire/status.ts'
import { GATEWAY_LISTENING, GATEWAY_MAX_PORT } from '../../../shared/gateway-process-protocol.ts'
import { gatewayLaunch } from './launcher.ts'
import { gatewayIsHealthy } from './protocol.ts'

const failure = (reason: string): EnsureGatewayResult => ({ ok: false, reason })

/** One launch attempt. Its IPC channel and lifetime identify the owner of the listener. */
export class GatewayProcess {
  private readonly child: ChildProcess
  private readonly closed: Promise<void>
  private boundOrigin: string | null = null
  private detail = ''

  constructor(private readonly startPort: number) {
    const launch = gatewayLaunch(startPort)
    this.child = spawn(launch.command, [...launch.args], launch.options)
    this.child.stderr?.on('data', (chunk: Buffer | string) => {
      this.detail = `${this.detail}${String(chunk)}`.slice(-4_000)
      if (process.env.UNIVER_DSH_GATEWAY_DEBUG === '1') process.stderr.write(chunk)
    })
    this.child.once('error', (error) => {
      this.detail = error.message
    })
    this.closed = new Promise((resolve) => this.child.once('close', () => resolve()))
  }

  /** Bound loopback origin confirmed over IPC, or `null` before the listener is ready. */
  get origin(): string | null {
    return this.boundOrigin
  }

  async healthy(timeoutMs: number): Promise<boolean> {
    return this.boundOrigin !== null && this.probe(this.boundOrigin, timeoutMs)
  }

  private async probe(origin: string, timeoutMs: number): Promise<boolean> {
    return (
      this.child.connected && (await gatewayIsHealthy(origin, timeoutMs)) && this.child.connected
    )
  }

  waitForStartup(startupTimeoutMs: number, probeTimeoutMs: number): Promise<EnsureGatewayResult> {
    return new Promise((resolve) => {
      let settled = false
      const finish = (result: EnsureGatewayResult): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.child.off('message', onListening)
        resolve(result)
      }
      const onListening = async (message: unknown): Promise<void> => {
        if (
          typeof message !== 'object' ||
          message === null ||
          !('type' in message) ||
          message.type !== GATEWAY_LISTENING ||
          !('port' in message) ||
          typeof message.port !== 'number' ||
          !Number.isInteger(message.port) ||
          message.port < this.startPort ||
          message.port > GATEWAY_MAX_PORT
        ) {
          finish(failure('bundled Gateway sent an invalid listening message'))
          return
        }
        const origin = `http://127.0.0.1:${String(message.port)}`
        if (await this.probe(origin, probeTimeoutMs)) {
          this.boundOrigin = origin
          finish({ ok: true, gateway: origin, reused: false })
        } else {
          finish(failure('bundled Gateway failed the Viewer health check'))
        }
      }
      this.child.once('message', onListening)
      const timer = setTimeout(
        () =>
          finish(
            failure(`bundled Gateway did not become ready within ${String(startupTimeoutMs)}ms`)
          ),
        startupTimeoutMs
      )
      void this.closed.then(() => {
        finish(
          failure(
            this.detail.trim() ||
              `bundled Gateway exited (${String(this.child.signalCode ?? this.child.exitCode)})`
          )
        )
      })
    })
  }

  async stop(): Promise<void> {
    if (this.child.exitCode === null && this.child.signalCode === null) this.child.kill('SIGTERM')
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 3_000)
    try {
      await this.closed
    } finally {
      clearTimeout(timer)
    }
  }
}
