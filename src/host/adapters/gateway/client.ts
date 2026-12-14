import { UniverError } from '../../service/errors.ts'
import type { JsonValue } from '../../service/types.ts'

export interface GatewayBinaryResponse {
  readonly bytes: Uint8Array
  readonly headers: Headers
}

/** Small typed transport over the bundled Gateway HTTP API. */
export class GatewayClient {
  constructor(
    readonly origin: string,
    private readonly timeoutMs: number
  ) {}

  /** Execute a JSON GET request. */
  async get(path: string, signal?: AbortSignal): Promise<JsonValue> {
    return this.request(path, 'GET', undefined, signal)
  }

  /** Execute a JSON POST request. */
  async post(path: string, body: JsonValue = {}, signal?: AbortSignal): Promise<JsonValue> {
    return this.request(path, 'POST', body, signal)
  }

  /** Execute a multipart POST request and parse its JSON response. */
  async postMultipart(path: string, form: FormData, signal?: AbortSignal): Promise<JsonValue> {
    const response = await this.fetchWithSignal(path, { method: 'POST', body: form }, signal)
    return this.readJsonResponse(response, 'POST', path, signal)
  }

  /** Execute a GET request that returns raw binary bytes (or a JSON error envelope). */
  async getBinary(path: string, signal?: AbortSignal): Promise<GatewayBinaryResponse> {
    const response = await this.fetchWithSignal(path, { method: 'GET' }, signal)
    if (!response.ok) {
      const value = await this.readErrorBody(response)
      const message = gatewayErrorMessage(value) ?? `Gateway HTTP ${String(response.status)}`
      const code = gatewayErrorCode(value) ?? 'GATEWAY_REQUEST_FAILED'
      throw new UniverError(message, code)
    }
    try {
      const bytes = new Uint8Array(await response.arrayBuffer())
      return { bytes, headers: response.headers }
    } catch (error) {
      signal?.throwIfAborted()
      throw gatewayTransportError(error)
    }
  }

  private async request(
    path: string,
    method: 'GET' | 'POST',
    body?: JsonValue,
    signal?: AbortSignal
  ): Promise<JsonValue> {
    const response = await this.fetchWithSignal(
      path,
      {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      },
      signal
    )
    return this.readJsonResponse(response, method, path, signal)
  }

  private async fetchWithSignal(
    path: string,
    init: RequestInit,
    signal?: AbortSignal
  ): Promise<Response> {
    signal?.throwIfAborted()
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs)
    const combinedSignal =
      signal === undefined ? timeoutSignal : AbortSignal.any([signal, timeoutSignal])
    try {
      return await fetch(`${this.origin}${path}`, {
        ...init,
        signal: combinedSignal
      })
    } catch (error) {
      signal?.throwIfAborted()
      throw gatewayTransportError(error)
    }
  }

  private async readJsonResponse(
    response: Response,
    method: string,
    path: string,
    signal?: AbortSignal
  ): Promise<JsonValue> {
    let value: JsonValue
    try {
      value = (await response.json()) as JsonValue
    } catch (error) {
      signal?.throwIfAborted()
      if (isGatewayTimeout(error)) throw gatewayTransportError(error)
      throw new UniverError(
        `Gateway returned invalid JSON for ${method} ${path}`,
        'GATEWAY_INVALID_RESPONSE',
        { cause: error }
      )
    }
    if (!response.ok) {
      const message = gatewayErrorMessage(value) ?? `Gateway HTTP ${String(response.status)}`
      const code = gatewayErrorCode(value) ?? 'GATEWAY_REQUEST_FAILED'
      throw new UniverError(message, code)
    }
    return value
  }

  private async readErrorBody(response: Response): Promise<JsonValue> {
    try {
      return (await response.json()) as JsonValue
    } catch {
      return null
    }
  }
}

/** Extract a stable user-facing message from a Gateway error envelope. */
export function gatewayErrorMessage(value: JsonValue): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const error = value.error
  if (typeof error !== 'object' || error === null || Array.isArray(error)) return null
  return typeof error.message === 'string' && error.message.length > 0 ? error.message : null
}

/** Extract an explicit application error code from a Gateway error envelope when present. */
export function gatewayErrorCode(value: JsonValue): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const error = value.error
  if (typeof error !== 'object' || error === null || Array.isArray(error)) return null
  return typeof error.errorCode === 'string' && error.errorCode.length > 0 ? error.errorCode : null
}

function gatewayTransportError(error: unknown): UniverError {
  return isGatewayTimeout(error)
    ? new UniverError('Gateway request timed out.', 'GATEWAY_REQUEST_TIMEOUT', { cause: error })
    : new UniverError('Gateway request failed.', 'GATEWAY_UNAVAILABLE', { cause: error })
}

function isGatewayTimeout(error: unknown): boolean {
  let current: unknown = error
  const seen = new Set<object>()
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current)
    const name = 'name' in current && typeof current.name === 'string' ? current.name : undefined
    const code = 'code' in current && typeof current.code === 'string' ? current.code : undefined
    if (
      name === 'TimeoutError' ||
      name === 'AbortError' ||
      code === 'ETIMEDOUT' ||
      code?.includes('TIMEOUT') === true
    )
      return true
    current = 'cause' in current ? current.cause : undefined
  }
  return false
}
