import { sessionFileScope, type SessionPolicy } from '../service/session-file-scope.ts'
import type { FileScope } from '../service/session-file-scope.ts'
import type { AuthorizedPath } from '../service/workspace.ts'
import { SessionId, type SessionStore } from '@deepseek-ai/dsh-session'
import { UniverError } from '../service/errors.ts'

/** Resolve a browser file only when it belongs to the addressed live session. */
export async function resolveAuthorizedFile<T extends AuthorizedPath>(
  value: unknown,
  sessionId: unknown,
  sessions: SessionStore,
  resolvePath: (scope: FileScope, value: string) => Promise<T>,
  sandbox?: () => SessionPolicy | undefined
): Promise<T> {
  if (typeof value !== 'string' || value.length === 0) {
    throw new UniverError('file is required', 'INVALID_REQUEST')
  }
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    throw new UniverError('sessionId is required', 'INVALID_REQUEST')
  }
  const scope = sessionFileScope(sessions.get(SessionId(sessionId)), sandbox?.())
  return resolvePath(scope, value)
}
