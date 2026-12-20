import { describe, expect, it } from 'vitest'
import {
  isOfficeImportablePath,
  officeImportExtension,
  officeImportUnitName
} from '../../src/shared/office-import.ts'

describe('Office preview import formats', () => {
  it.each([
    ['report.docx', '.docx'],
    ['C:\\Users\\me\\预算.XLSX', '.xlsx'],
    ['/tmp/slides.pptx', '.pptx'],
    ['/tmp/legacy.xls', '.xls'],
    ['/tmp/data.CSV', '.csv'],
    ['/tmp/data.tsv', '.tsv']
  ])('recognizes %s', (path, extension) => {
    expect(officeImportExtension(path)).toBe(extension)
    expect(isOfficeImportablePath(path)).toBe(true)
  })

  it.each([
    'report.univer',
    'report.txt',
    'report.docx.bak',
    'report',
    '.docx',
    'C:\\Users\\me\\report.docx/'
  ])('rejects %s', (path) => {
    expect(officeImportExtension(path)).toBeUndefined()
    expect(isOfficeImportablePath(path)).toBe(false)
  })

  it.each([
    ['report.docx', 'report'],
    ['C:\\Users\\me\\月度预算.XLSX', '月度预算'],
    ['/tmp/季度汇报.pptx', '季度汇报'],
    ['/tmp/ .docx', 'Imported']
  ])('derives the Unit name of %s', (path, name) => {
    expect(officeImportUnitName(path)).toBe(name)
  })
})
