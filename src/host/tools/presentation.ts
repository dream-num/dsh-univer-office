import {
  renderFindResults,
  renderShowResults,
  type ApiReferenceFindMatchKind,
  type ApiReferenceFindTermResult,
  type ApiReferenceHintFormatter,
  type ApiReferenceShowResult
} from '@univer-cli/api-reference'
import {
  renderContentInspection,
  type ContentInspectionResult
} from '@univer-cli/content-inspection'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { UniverApiResult, UniverOperationResult, UniverUnitKind } from '../service/types.ts'

const dshApiHints: ApiReferenceHintFormatter = (context) => {
  switch (context.kind) {
    case 'find-empty': {
      const filters: string[] = []
      if (context.unit !== undefined) filters.push('unit')
      if (context.kinds !== undefined && context.kinds.length > 0) filters.push('kinds')
      return `Try a shorter substring${filters.length === 0 ? '' : ` or drop the ${filters.join('/')} filter`}.`
    }
    case 'find-truncated':
      return 'Narrow with a longer substring, or call univer_api with action: "show" for details.'
    case 'show-class-footer':
      return `// full member docs: call univer_api with action: "show" on ${context.name}.<member>`
    case 'show-not-found': {
      const { result } = context
      if (result.reason === 'type-member-unsupported') {
        const alias = result.ownerTypeAlias
        return alias !== undefined &&
          (alias.doc !== undefined || (alias.references?.length ?? 0) > 0)
          ? `Call univer_api with action: "show" on ${alias.name}`
          : ''
      }
      return result.owner === undefined
        ? 'Try univer_api with action: "find" to search indexed symbols, or action: "show" on <Class> to browse a class outline.'
        : `List all: call univer_api with action: "show" on ${result.owner}`
    }
  }
}

/** Output schema shared by all Univer operation tools. */
export const operationOutput = {
  schema: {
    type: 'object' as const,
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean' as const, required: true, const: true },
      operation: {
        type: 'string' as const,
        required: true,
        enum: [
          'new',
          'status',
          'inspect',
          'execute',
          'import',
          'export',
          'lint',
          'screenshot',
          'print-pdf',
          'compile-svg',
          'unit',
          'worktree'
        ] as const
      },
      file: { type: 'string' as const, required: true },
      result: { type: 'json' as const, required: true }
    }
  },
  render: (_args: unknown, value: UniverOperationResult) => [
    { type: 'text' as const, text: renderOperationResult(value) }
  ]
} as const

/** Output schema for structured Unit content inspection with compact text rendering. */
export const inspectOutput = {
  schema: operationOutput.schema,
  render: (_args: unknown, value: UniverOperationResult) => [
    { type: 'text' as const, text: renderInspectResult(value) }
  ]
} as const

/** Arguments used to render version-matched Facade reference results. */
export interface ApiRenderArgs {
  readonly action: 'find' | 'show'
  readonly unit?: UniverUnitKind
  readonly kinds?: readonly ApiReferenceFindMatchKind[]
}

/** Output schema for version-matched Facade reference reads. */
export const apiOutput = {
  schema: {
    type: 'object' as const,
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean' as const, required: true, const: true },
      operation: { type: 'string' as const, required: true, const: 'api' },
      result: { type: 'json' as const, required: true }
    }
  },
  render: (args: ApiRenderArgs, value: UniverApiResult) => [
    { type: 'text' as const, text: renderApiResult(args, value) }
  ]
} as const

/** Compact text projection of a version-matched Facade reference result. */
export function renderApiResult(args: ApiRenderArgs, value: UniverApiResult): string {
  if (args.action === 'find') {
    return renderFindResults(value.result as unknown as readonly ApiReferenceFindTermResult[], {
      ...(args.unit === undefined ? {} : { unit: args.unit }),
      ...(args.kinds === undefined ? {} : { kinds: args.kinds }),
      hints: dshApiHints
    })
  }
  return renderShowResults(value.result as unknown as readonly ApiReferenceShowResult[], {
    hints: dshApiHints
  })
}

/** Compact text projection of a structured Unit content inspection result. */
export function renderInspectResult(value: UniverOperationResult): string {
  return renderContentInspection(value.result as unknown as ContentInspectionResult)
}

/** Pure text projection of a structured Univer operation result. */
export function renderOperationResult(value: UniverOperationResult): string {
  return JSON.stringify(value)
}

/** Pure generic-card title for one Univer operation. */
export function operationTitle(operation: string, file: string): string {
  return `Univer ${operation}: ${file}`
}

/** Keep stable Univer failure codes visible to the model while preserving DSH-owned result fields. */
export function withUniverErrorContent(definition: ToolDefinition): ToolDefinition {
  const finalizeContent = definition.finalizeContent?.bind(definition)
  return {
    ...definition,
    finalizeContent(exec, result) {
      if (result.isError && result.error.info?.name === 'UniverError') {
        return [
          { type: 'text', text: `Error [${result.error.info.code}]: ${result.error.message}` }
        ]
      }
      return finalizeContent?.(exec, result)
    }
  }
}
