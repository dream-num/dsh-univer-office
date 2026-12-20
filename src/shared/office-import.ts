/**
 * Office and delimited formats that Univer can import as a new Unit. The client
 * uses this list to offer editing from DSH's built-in preview, and the Host
 * route accepts exactly the same set, so the button never announces a format
 * the import would refuse.
 */
export const OFFICE_IMPORT_EXTENSIONS = [
  '.csv',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.pptm',
  '.ppsx',
  '.ppsm',
  '.potx',
  '.tsv',
  '.xls',
  '.xlsx',
  '.xlsm'
] as const

const IMPORTABLE = new Set<string>(OFFICE_IMPORT_EXTENSIONS)

/** Return the lower-case importable extension of a path, or undefined for other files. */
export function officeImportExtension(path: string): string | undefined {
  const name = path.split(/[\\/]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return undefined
  const extension = name.slice(dot).toLowerCase()
  return IMPORTABLE.has(extension) ? extension : undefined
}

/** Whether a path names an Office or delimited file that Univer can import. */
export function isOfficeImportablePath(path: string): boolean {
  return officeImportExtension(path) !== undefined
}

/**
 * Derive the new Unit name from the source file name: the basename without its
 * importable extension. An empty stem falls back to a stable, non-empty name.
 */
export function officeImportUnitName(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? ''
  const extension = officeImportExtension(path)
  const stem = extension === undefined ? name : name.slice(0, name.length - extension.length)
  const trimmed = stem.trim()
  return trimmed.length === 0 ? 'Imported' : trimmed
}
