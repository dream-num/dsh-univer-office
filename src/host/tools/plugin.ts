import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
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
 * Create the per-Agent tool registry that owns every `univer_*` definition and include it once
 * in `ctx.tools`. DSH 0.3 removed the step-time `register(tool, { when })` hook: a provider that
 * withholds tools per Agent now registers them on an `AgentToolRegistry` and calls `set()` when
 * the Agent's disclosure state changes. Including the registry keeps the tools in the shared
 * catalog (so restrictions and ordering can name them) while each Agent sees only the names
 * explicitly added for it.
 *
 * @param ctx - registration scope; the inclusion belongs to the current fiber.
 * @returns the registry the plugin registers its tool definitions on.
 */
function createToolRegistry(ctx: Context): AgentToolRegistry {
  const registry = new AgentToolRegistry()
  ctx.tools.include(registry)
  return registry
}

/**
 * Drive per-Agent disclosure on the registry created by {@link createToolRegistry}. The tools
 * stay registered but are added to an Agent only after this session loads one of the configured
 * skills or an earlier step already declared them, so a deployment whose task never touches
 * Univer pays no schema tokens for them.
 *
 * Successful `skill` results and committed user skill invocations mark the owning agent. The mark
 * takes effect on the next step because the current step's admission is already sealed.
 * Loads that predate this process (resume, fork) are recovered from the request header, which
 * carries the declarations for native executors. A PTC request header carries only `run_code`, so
 * a PTC agent that lost the in-memory mark loads a listed skill again.
 *
 * @param ctx - registration scope; all listeners belong to the current fiber.
 * @param config - validated activation skills and the bundled-skill switch.
 * @param registry - the registry whose per-Agent sets this function maintains.
 */
function activationGate(ctx: Context, config: ResolvedConfig, registry: AgentToolRegistry): void {
  const skills = new Set(config.activationSkills)
  // A disabled skill bundle can never load a listed skill, and an empty list means always on.
  const alwaysOn = !config.skills || skills.size === 0
  const marked = new WeakSet<Agent>()

  const isActive = (agent: Agent): boolean =>
    alwaysOn ||
    marked.has(agent) ||
    agent.session
      .requestHeader?.()
      ?.tools?.some((tool) => UNIVER_TOOL_NAMES.includes(tool.name)) === true

  const sync = (agent: Agent): void => {
    // An empty name list hides every tool for that Agent; `set` validates names against the
    // registry, whose definitions are all registered before this gate is wired in apply().
    registry.set(agent, isActive(agent) ? UNIVER_TOOL_NAMES : [])
  }

  ctx.on('agent/created', ({ agent }) => {
    sync(agent)
  })

  if (!alwaysOn) {
    ctx.on('tools/result', (exec, result) => {
      if (exec.agent === undefined || exec.name !== 'skill' || result.isError) return
      const args: unknown = exec.arguments
      if (typeof args !== 'object' || args === null || !('name' in args)) return
      const skill: unknown = args.name
      if (typeof skill === 'string' && skills.has(skill)) {
        marked.add(exec.agent)
        sync(exec.agent)
      }
    })
  }

  ctx.inject(['agents'], (agentCtx) => {
    if (!alwaysOn) {
      agentCtx.on('session/event', (session, event) => {
        if (
          event.type !== 'user/message' ||
          event.data.source.kind !== 'skill-invocation' ||
          !skills.has(event.data.source.name)
        )
          return
        const agent = agentCtx.agents.get(session.id)
        // An event from a replaced Session must not activate its current Agent.
        if (agent?.session === session) {
          marked.add(agent)
          sync(agent)
        }
      })
      agentCtx.on('agent/disposed', ({ agent }) => {
        marked.delete(agent)
      })
    }
    // Agents that predate this plugin (resume, fork) still need their per-Agent set.
    for (const agent of agentCtx.agents.list()) sync(agent)
  })
}

/** Register model-facing domain tools over `ctx.univer`. */
export function apply(ctx: Context, config: ResolvedConfig): void {
  const registry = createToolRegistry(ctx)
  const gatewayReadTimeoutMs = config.gatewayStartupTimeoutMs + config.gatewayRequestTimeoutMs
  const gatewayWriteTimeoutMs = config.gatewayStartupTimeoutMs + config.gatewayMutationTimeoutMs
  const unitContentTimeoutMs = config.gatewayStartupTimeoutMs + config.unitContentOperationTimeoutMs
  const screenshotTimeoutMs = config.gatewayStartupTimeoutMs + config.screenshotOperationTimeoutMs
  const printPdfTimeoutMs = config.gatewayStartupTimeoutMs + config.printPdfOperationTimeoutMs
  registry.register(withUniverErrorContent(newTool(ctx, gatewayWriteTimeoutMs)))
  registry.register(withUniverErrorContent(statusTool(ctx, gatewayReadTimeoutMs)))
  registry.register(withUniverErrorContent(worktreeTool(ctx, gatewayWriteTimeoutMs)))
  registry.register(withUniverErrorContent(unitTool(ctx, gatewayWriteTimeoutMs)))
  registry.register(withUniverErrorContent(importTool(ctx, unitContentTimeoutMs)))
  registry.register(withUniverErrorContent(inspectTool(ctx, unitContentTimeoutMs)))
  registry.register(withUniverErrorContent(executeTool(ctx, unitContentTimeoutMs)))
  registry.register(withUniverErrorContent(exportTool(ctx, unitContentTimeoutMs)))
  registry.register(withUniverErrorContent(lintTool(ctx, unitContentTimeoutMs)))
  registry.register(withUniverErrorContent(printPdfTool(ctx, printPdfTimeoutMs)))
  registry.register(withUniverErrorContent(compileSvgTool(ctx, unitContentTimeoutMs)))
  // The tool executes only through an attachment service, but its schema must remain registered
  // in every deployment so per-Agent tool sets can name it unconditionally. The execution path
  // re-checks the service and returns a structured error when a deployment has no image store.
  registry.register(withUniverErrorContent(screenshotTool(ctx, screenshotTimeoutMs)))
  registry.register(withUniverErrorContent(apiTool(ctx)))
  registry.register(withUniverErrorContent(resourcesTool(ctx, config.resourceOperationTimeoutMs)))
  // All definitions are registered before the gate starts maintaining per-Agent sets, so the
  // very first `set()` can safely name every tool.
  activationGate(ctx, config, registry)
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
