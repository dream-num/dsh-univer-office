import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import type { ResolvedConfig } from '../config.ts'
import type {} from '../service/univer-service.ts'
import { apiTool } from './definitions/api.ts'
import { compileSvgTool } from './definitions/compile-svg.ts'
import { executeTool } from './definitions/execute.ts'
import { exportTool } from './definitions/export.ts'
import { importTool } from './definitions/import.ts'
import { inspectTool } from './definitions/inspect.ts'
import { lintTool } from './definitions/lint.ts'
import { printPdfTool } from './definitions/print-pdf.ts'
import { newTool } from './definitions/new.ts'
import { resourcesTool } from './definitions/resources.ts'
import { screenshotTool } from './definitions/screenshot.ts'
import { statusTool } from './definitions/status.ts'
import { unitTool } from './definitions/unit.ts'
import { worktreeTool } from './definitions/worktree.ts'
import { withUniverErrorContent } from './presentation.ts'

export const inject = ['univer', 'tools']
export const name = 'univer-tools'

/**
 * Every model-facing tool this plugin registers. A step admits the whole set together once a
 * listed skill has loaded, so this list is the disclosure unit rather than a per-tool switch.
 */
const UNIVER_TOOL_NAMES: readonly string[] = [
  'univer_new',
  'univer_status',
  'univer_worktree',
  'univer_unit',
  'univer_import',
  'univer_inspect',
  'univer_execute',
  'univer_export',
  'univer_lint',
  'univer_compile_svg',
  'univer_screenshot',
  'univer_print_pdf',
  'univer_api',
  'univer_resources'
]

/**
 * Drive per-Agent disclosure on an {@link AgentToolRegistry} that already holds every `univer_*`
 * definition. The tools stay hidden for an Agent until its session loads one of the configured
 * skills or an earlier step already declared them, so a deployment whose task never touches
 * Univer pays no schema tokens for them.
 *
 * Successful `skill` results and committed user skill invocations admit the owning Agent. The
 * change takes effect on the next step because the current step's admission is already sealed.
 * Loads that predate this process (resume, fork) are recovered from the request header, which
 * carries the declarations for native executors. A PTC request header carries only `run_code`, so
 * a PTC agent that lost the in-memory set loads a listed skill again.
 *
 * @param ctx - registration scope; all listeners belong to the current fiber.
 * @param activationSkills - non-empty validated list of skill names that unlock the tool set.
 * @param registry - the registry whose per-Agent sets this function maintains.
 */
function activationGate(
  ctx: Context,
  activationSkills: readonly string[],
  registry: AgentToolRegistry
): void {
  const skills = new Set(activationSkills)
  const admit = (agent: Agent): void => {
    registry.set(agent, UNIVER_TOOL_NAMES)
  }
  const restore = (agent: Agent): void => {
    if (
      agent.session
        .requestHeader?.()
        ?.tools?.some((tool) => UNIVER_TOOL_NAMES.includes(tool.name)) === true
    ) {
      admit(agent)
    }
  }

  ctx.on('agent/created', ({ agent }) => {
    restore(agent)
  })
  ctx.on('tools/result', (exec, result) => {
    if (exec.agent === undefined || exec.name !== 'skill' || result.isError) return
    const args: unknown = exec.arguments
    if (typeof args !== 'object' || args === null || !('name' in args)) return
    const skill: unknown = args.name
    if (typeof skill === 'string' && skills.has(skill)) admit(exec.agent)
  })
  ctx.inject(['agents'], (agentCtx) => {
    agentCtx.on('session/event', (session, event) => {
      if (
        event.type !== 'user/message' ||
        event.data.source.kind !== 'skill-invocation' ||
        !skills.has(event.data.source.name)
      )
        return
      const agent = agentCtx.agents.get(session.id)
      // An event from a replaced Session must not activate its current Agent.
      if (agent?.session === session) admit(agent)
    })
    // Agents that predate this plugin (resume, fork) still need recovery from request headers.
    for (const agent of agentCtx.agents.list()) restore(agent)
  })
}

/** Register model-facing domain tools over `ctx.univer`. */
export function apply(ctx: Context, config: ResolvedConfig): void {
  const gatewayReadTimeoutMs = config.gatewayStartupTimeoutMs + config.gatewayRequestTimeoutMs
  const gatewayWriteTimeoutMs = config.gatewayStartupTimeoutMs + config.gatewayMutationTimeoutMs
  const unitContentTimeoutMs = config.gatewayStartupTimeoutMs + config.unitContentOperationTimeoutMs
  const screenshotTimeoutMs = config.gatewayStartupTimeoutMs + config.screenshotOperationTimeoutMs
  const printPdfTimeoutMs = config.gatewayStartupTimeoutMs + config.printPdfOperationTimeoutMs
  const definitions: readonly ToolDefinition[] = [
    newTool(ctx, gatewayWriteTimeoutMs),
    statusTool(ctx, gatewayReadTimeoutMs),
    worktreeTool(ctx, gatewayWriteTimeoutMs),
    unitTool(ctx, gatewayWriteTimeoutMs),
    importTool(ctx, unitContentTimeoutMs),
    inspectTool(ctx, unitContentTimeoutMs),
    executeTool(ctx, unitContentTimeoutMs),
    exportTool(ctx, unitContentTimeoutMs),
    lintTool(ctx, unitContentTimeoutMs),
    printPdfTool(ctx, printPdfTimeoutMs),
    compileSvgTool(ctx, unitContentTimeoutMs),
    // The tool executes only through an attachment service, but its schema stays registered
    // unconditionally so the shared catalog and per-Agent sets match across deployments. The
    // execution path re-checks the service and returns a structured error when none is mounted.
    screenshotTool(ctx, screenshotTimeoutMs),
    apiTool(ctx),
    resourcesTool(ctx, config.resourceOperationTimeoutMs)
  ].map(withUniverErrorContent)

  // A disabled skill bundle can never load a listed skill, and an empty list means always on:
  // register directly on ctx.tools so every Agent sees the tools without per-Agent gating.
  if (!config.skills || config.activationSkills.length === 0) {
    for (const definition of definitions) ctx.tools.register(definition)
  } else {
    const registry = new AgentToolRegistry()
    for (const definition of definitions) {
      ctx.effect(() => registry.register(definition), `univer-tools.${definition.name}`)
    }
    // Include after every definition is registered so ctx.tools detects name conflicts at load.
    ctx.tools.include(registry)
    activationGate(ctx, config.activationSkills, registry)
  }
  ctx.on('tools/pre-execute', (exec, next) => {
    if (exec.name !== 'univer_worktree' || !isRecord(exec.arguments)) return next()
    const action = exec.arguments.action
    if (action !== 'merge' && action !== 'discard') return next()
    return Promise.resolve({
      kind: 'ask',
      reason:
        action === 'merge'
          ? 'Merging publishes the selected Univer worktree into trunk.'
          : 'Discarding permanently removes the selected Univer worktree changes.'
    })
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
