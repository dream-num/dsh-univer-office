import * as React from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { isOfficeImportablePath } from '../../shared/office-import.ts'
import { importAndOpenOfficeCopy, officeEditFailure } from '../office-edit-handoff.ts'

/** Props delivered by DSH's document-preview header action slot. */
export interface OfficeEditActionProps {
  readonly absolutePath: string
  readonly sessionId: string
  readonly ctx: ClientContext
  readonly t: TranslateNS<'univer'>
}

/**
 * Header action for DSH's built-in read-only Office preview. It keeps that
 * preview as the quick viewer and offers the complementary Univer workflow:
 * import the current file into a new sibling `.univer` copy, then open its
 * draft worktree in a Univer right-Sidebar tab. The original Office file is
 * never modified or overwritten.
 */
export function OfficeEditAction(props: OfficeEditActionProps): React.ReactElement | null {
  const { absolutePath, sessionId, ctx, t } = props
  const [importing, setImporting] = React.useState(false)
  const [notice, setNotice] = React.useState<string | undefined>(undefined)
  const [failure, setFailure] = React.useState<{ message: string; detail: string } | undefined>(
    undefined
  )
  const pending = React.useRef<AbortController | undefined>(undefined)

  React.useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = undefined
    },
    []
  )

  if (!isOfficeImportablePath(absolutePath)) return null

  const begin = async (): Promise<void> => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setImporting(true)
    setNotice(undefined)
    setFailure(undefined)
    try {
      await importAndOpenOfficeCopy(sessionId as SessionId, absolutePath, ctx, controller.signal)
      if (controller.signal.aborted) return
      setNotice(t('officeEdit.opened'))
    } catch (error) {
      if (controller.signal.aborted) return
      setFailure(officeEditFailure(error, t))
    } finally {
      if (pending.current === controller) pending.current = undefined
      if (!controller.signal.aborted) setImporting(false)
    }
  }

  const label = importing
    ? t('officeEdit.importing')
    : failure !== undefined
      ? t('officeEdit.retry')
      : t('officeEdit.label')

  return (
    <span className="uvf_officeEdit" data-phase={importing ? 'importing' : 'idle'}>
      <button
        type="button"
        className="uvf_officeEditBtn"
        data-office-edit-action=""
        disabled={importing}
        title={t('officeEdit.hint')}
        onClick={() => void begin()}
      >
        <EditGlyph />
        <span>{label}</span>
      </button>
      {notice !== undefined && <output className="uvf_officeEditNotice">{notice}</output>}
      {failure !== undefined && (
        <span className="uvf_officeEditError" role="alert" title={failure.detail}>
          {failure.message}
        </span>
      )}
    </span>
  )
}

function EditGlyph(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M9.5 3.5 12.5 6.5M3 13l.8-3.2 7-7a1.4 1.4 0 0 1 2 0l.4.4a1.4 1.4 0 0 1 0 2l-7 7L3 13Z" />
    </svg>
  )
}
