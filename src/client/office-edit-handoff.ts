import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ImportForEditResult } from '../shared/wire/office-edit.ts'
import type {} from './locales/index.ts'
import { importOfficeForEdit, UniverApiError } from './api/univer-api.ts'
import { sessionFileAddress } from './resource-address.ts'
import { UNIVER_SIDEBAR_TAB_KIND } from './sidebar-right.ts'

/** The slice of DSH's right-Sidebar service this handoff opens Univer tabs with. */
interface SidebarRightOpener {
  openResource(
    address: string,
    options?: {
      readonly kind?: string
      readonly params?: Readonly<Record<string, unknown>>
    }
  ): void
}

/**
 * Import the Office file DSH is previewing into a new `.univer` copy, then ask
 * DSH's right Sidebar to open that copy directly on its draft worktree. The
 * Host owns authorization and collision-free naming; this only moves the
 * result into the native `.univer` tab type the plugin already registered.
 */
export async function importAndOpenOfficeCopy(
  sessionId: string,
  absolutePath: string,
  ctx: ClientContext,
  signal: AbortSignal
): Promise<ImportForEditResult> {
  const result = await importOfficeForEdit(sessionId as SessionId, absolutePath, signal)
  const sidebar = ctx.get('sidebarRight') as SidebarRightOpener | undefined
  if (sidebar === undefined || typeof sidebar.openResource !== 'function') {
    throw new Error('DSH right Sidebar is unavailable')
  }
  sidebar.openResource(sessionFileAddress(sessionId, result.file), {
    kind: UNIVER_SIDEBAR_TAB_KIND,
    params: { worktree: result.worktreeId }
  })
  return result
}

/** Translate one handoff failure into a short user-facing message plus raw detail. */
export function officeEditFailure(
  error: unknown,
  t: TranslateNS<'univer'>
): { readonly message: string; readonly detail: string } {
  const detail = error instanceof Error ? error.message : String(error)
  if (error instanceof UniverApiError) {
    if (error.code === 'SESSION_SCOPE_DENIED' || error.code === 'FILE_PERMISSION_DENIED') {
      return { message: t('officeEdit.denied'), detail }
    }
    if (error.code === 'SESSION_SCOPE_UNAVAILABLE') {
      return { message: t('officeEdit.noSession'), detail }
    }
    if (error.code === 'INVALID_REQUEST') {
      return { message: t('officeEdit.unsupported'), detail }
    }
  }
  return { message: t('officeEdit.failed'), detail }
}
