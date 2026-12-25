/** Result of importing one Office file from DSH's built-in preview into a new .univer draft. */
export interface ImportForEditResult {
  readonly ok: true
  /** Absolute .univer copy created beside the source file. */
  readonly file: string
  /** Draft worktree holding the imported Unit. */
  readonly worktreeId: string
}
