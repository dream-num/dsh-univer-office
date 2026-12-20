import { access, rm } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { SessionPolicy } from '../../service/session-file-scope.ts'
import type { SessionStore } from '@deepseek-ai/dsh-session'
import { UniverError } from '../../service/errors.ts'
import { worktreeId } from '../../service/identifiers.ts'
import type { UniverService } from '../../service/univer-service.ts'
import { officeImportExtension, officeImportUnitName } from '../../../shared/office-import.ts'
import type { ImportForEditResult } from '../../../shared/wire/office-edit.ts'
import { resolveAuthorizedFile } from '../session-scope.ts'
import { resolveNewUniverPath, resolveReadableFile } from '../../service/workspace.ts'

/**
 * Take one Office file that DSH is previewing read-only and turn it into an
 * editable Univer copy. The source bytes are imported into a new .univer file
 * beside the source, then the new Unit lives in its own draft worktree so the
 * user can review, merge, discard, or export it without touching the original.
 */
export async function importForEditRoute(
  service: UniverService,
  sessions: SessionStore,
  body: unknown,
  sandbox?: () => SessionPolicy | undefined
): Promise<ImportForEditResult> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new UniverError('JSON object body is required', 'INVALID_REQUEST')
  }
  const sourceValue = (body as Record<string, unknown>).source
  const sessionId = (body as Record<string, unknown>).sessionId
  if (typeof sourceValue !== 'string' || sourceValue.length === 0) {
    throw new UniverError('source is required', 'INVALID_REQUEST')
  }
  const source = await resolveAuthorizedFile(
    sourceValue,
    sessionId,
    sessions,
    resolveReadableFile,
    sandbox
  )
  if (officeImportExtension(source.path) === undefined) {
    throw new UniverError('source must be a supported Office or delimited file', 'INVALID_REQUEST')
  }
  const target = await resolveNewUniverPath(source.workspace, await nextUniverSibling(source.path))
  await service.newFile({ workspace: target.workspace, file: target.path })
  try {
    const created = await service.worktree({
      workspace: target.workspace,
      file: target.path,
      action: 'create',
      name: `Imported from ${basename(source.path)}`
    })
    const draft = createdWorktreeId(created.result)
    await service.importUnitContent({
      workspace: target.workspace,
      file: target.path,
      source: source.path,
      sourceWorkspace: source.workspace,
      worktreeId: worktreeId(draft),
      name: officeImportUnitName(source.path)
    })
    return { ok: true, file: target.path, worktreeId: draft }
  } catch (error) {
    // Do not leave an empty sibling behind when the Gateway cannot create the
    // draft or import the source; the original file was never touched.
    await rm(target.path, { force: true }).catch(() => undefined)
    throw error
  }
}

/**
 * Never overwrite an existing .univer file: use `<stem>.univer` when free,
 * then `<stem>-univer.univer`, then `<stem>-univer-2.univer` and onward.
 */
export async function nextUniverSibling(source: string): Promise<string> {
  const directory = dirname(source)
  const stem = basename(source, extname(source))
  const preferred = [join(directory, `${stem}.univer`), join(directory, `${stem}-univer.univer`)]
  for (const candidate of preferred) {
    if (!(await pathExists(candidate))) return candidate
  }
  for (let index = 2; ; index += 1) {
    const candidate = join(directory, `${stem}-univer-${String(index)}.univer`)
    if (!(await pathExists(candidate))) return candidate
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

function createdWorktreeId(result: unknown): string {
  if (
    typeof result === 'object' &&
    result !== null &&
    'worktreeId' in result &&
    typeof (result as { worktreeId?: unknown }).worktreeId === 'string' &&
    (result as { worktreeId: string }).worktreeId.length > 0
  ) {
    return (result as { worktreeId: string }).worktreeId
  }
  throw new UniverError(
    'Gateway worktree result is missing worktreeId.',
    'GATEWAY_INVALID_RESPONSE'
  )
}
