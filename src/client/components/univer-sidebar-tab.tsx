import * as React from 'react'
import { fileAddressBasename, parseFileAddress } from '../resource-address.ts'
import type { SidebarRightTabBodyInjected } from '../sidebar-right.ts'
import { UniverPreviewBody } from './univer-preview-body.tsx'

export { UNIVER_SIDEBAR_TAB_ID, UNIVER_SIDEBAR_TAB_KIND } from '../sidebar-right.ts'

/**
 * The native right-Sidebar body for one `.univer` tab: what a click on the file
 * in DSH's own file tree opens, with no agent write involved.
 *
 * The address is the only handle the seat gives a body, and it carries both the
 * session and the path, so it is also the whole resolution this surface needs.
 */
export function UniverSidebarTabBody(
  props: SidebarRightTabBodyInjected
): React.ReactElement | null {
  const { tab } = props.useTabInfo()
  const address = parseFileAddress(tab.contentId)
  // Only a session-scoped address can be authorized by the Host state route;
  // the type's `canOpen` refuses the others, so this is a guard, not a branch.
  if (address === undefined || address.scope !== 'session') return null
  const worktree = props.useTabInfo().tab.navigation?.params?.worktree
  return (
    <UniverPreviewBody
      ctx={props.ctx}
      path={address.path}
      sessionId={address.sessionId}
      title={fileAddressBasename(tab.contentId)}
      surface="sidebar-right"
      worktreeId={typeof worktree === 'string' && worktree.length > 0 ? worktree : undefined}
    />
  )
}
