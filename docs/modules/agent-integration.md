# Agent 工具与技能

Host 通过 `univer-tools`（Tools Consumer）向 DSH 模型注册领域工具，并通过 `univer-skills`（Skill Provider）向 DSH Skill Registry 注册随包 Markdown 技能。端到端 Agent 操作指南维护在 `skills/` 目录，本文只描述工具披露机制、执行审批契约与技能路由规则。

## 工具集合与按需披露

插件提供全部 14 个 `univer_*` 工具：`univer_new`、`univer_status`、`univer_worktree`、`univer_unit`、`univer_import`、`univer_inspect`、`univer_execute`、`univer_export`、`univer_lint`、`univer_compile_svg`、`univer_print_pdf`、`univer_api`、`univer_resources`、`univer_screenshot`。

- 启用技能门控（默认）时，先将全部 14 个定义注册到同一个 `AgentToolRegistry`，再调用 `ctx.tools.include(registry)` 纳入共享目录（从而在加载期检查重名冲突，并让限制与顺序配置可以引用这些工具）；每个 Agent 实际可见的名称由下述门控通过 `registry.set(agent, names)` 维护。
- 关闭技能门控（`skills: false` 或 `activationSkills: []`）时，全部工具直接通过 `ctx.tools.register()` 常驻注册，所有 Agent 无条件可见，不经过 `AgentToolRegistry`。

### 延迟披露门控（`activationGate`）

为避免非 Office 任务支付 14 个工具的 schema token，所有工具共用同一个按 Agent 生效的门控：

| 条件 | 行为 |
| --- | --- |
| 默认（`skills: true` 且 `activationSkills` 非空） | 会话未激活时该 Agent 的工具集为空；激活后从**下一步**起为该 Agent 加入全部 14 个 `univer_*` 工具 |
| `skills: false` 或 `activationSkills: []` | 直接注册在 `ctx.tools`，所有 Agent 无条件可见全部工具 |

满足以下任一条件即视为当前 `Agent` 已激活：

1. **模型调用技能**：监听 `tools/result`，当 `skill` 工具调用成功且 `arguments.name` 命中 `activationSkills`（默认包含 `skills/` 下全部 12 个内置技能）时，为该 Agent 加入全部工具。
2. **用户显式调用技能**：通过可选 `agents` 服务监听 `session/event`，当收到 `user/message` 且 `source.kind === 'skill-invocation'`、名称命中 `activationSkills` 时，查找当前会话 Agent 并核对 `agent.session === session` 后加入全部工具。
3. **会话恢复 / 分叉兜底**：检查 `agent.session.requestHeader()?.tools` 是否已声明任一 `univer_*` 工具。

边界说明：

- 新 Agent 在 `agent/created` 时检查请求头恢复；插件加载时已存在的 Agent（恢复、分叉）通过 `agents.list()` 补恢复。`AgentToolRegistry` 内部按 `WeakMap<Agent, ...>` 持有状态，Agent 销毁后自动回收；注册与事件监听随所属 fiber 卸载。
- 当执行器为 PTC 时，请求头只携带 `run_code`，进程重启导致内存状态丢失后需要重新加载任一激活技能。

## 工具执行、错误与审批契约

每个工具定义在 `src/host/tools/definitions/` 中独立维护参数 schema、输出 schema、超时、取消信号与纯展示函数（presentation）：

- **结构化回放身份**：涉及文件操作的工具必须在结构化输出中返回恢复预览目标所需的 `file`、`worktreeId` 与 `unitId`；Client 仅依赖可回放的 `tool/call` / `tool/result` 事件，不解析自由文本或终端输出。
- **稳定错误码**：`withUniverErrorContent` 将领域失败映射为 DSH 可持久化的稳定错误码，并在模型可见文本中保留 `Error [CODE]` 前缀，使模型无需解析自然语言即可选择恢复路径。
- **超时预算**：工具超时由 `gatewayStartupTimeoutMs` 叠加对应操作超时构成（读状态、写操作、Unit 内容、截图、PDF 打印分别使用各自配置项；`univer_resources` 使用 `resourceOperationTimeoutMs`）。
- **`univer_execute` 输入互斥**：`code` 与 `codeFile` 必须恰有一项包含非空白字符；空字符串和纯空白字符串按省略处理，选中的代码或路径保留原文。
- **终态操作审批**：`univer_worktree` 的 `ready` 与 `reopen` 属于常规 Agent 操作；当 `action` 为 `merge` 或 `discard` 时，`tools/pre-execute` 拦截器返回 `{ kind: 'ask', reason }`，强制交由 DSH 用户审批。

## 技能路由与内置 Office 覆盖

`univer-skills` 以 provider 名称 `univer` 注册 12 个内置技能（均开启 `modelInvocable` 与 `userInvocable`，加载时自动剥离 YAML frontmatter）：

| 分组 | 技能名称 | 注册 Rank | 说明 |
| --- | --- | --- | --- |
| Univer 核心与 Unit 技能（8 个） | `univer`、`univer-sheet`、`univer-doc`、`univer-slide`、`univer-base`、`univer-board`、`univer-embed`、`univer-cross-unit-formula` | `BUNDLED_SKILL_RANK` | 维护核心工作流、各 Unit 创作规范、嵌入与跨 Unit 公式指引 |
| Office 路由技能（4 个） | `office`、`office-docx`、`office-xlsx`、`office-pptx` | `BUNDLED_SKILL_RANK - 1` | 将 Word/Excel/PowerPoint 任务路由至 `univer` 与对应 Unit 技能 |

DSH 内置的 `dsh-office` provider 以 `BUNDLED_SKILL_RANK` 注册同名 `office*` 技能（指向 python-docx、openpyxl、python-pptx）。DSH Skill Registry 在同层内按名字去重并取 rank 较小者，因此上述 4 个路由技能在插件启用期间覆盖 DSH 原生技能；DSH 的 LibreOffice Kit 技能（`office-render`、`office-recalculate`、`office-export-pdf`）保持可见。插件卸载或设置 `skills: false` 后，DSH 原生技能自动恢复。

## 源码与测试入口

- 工具插件与定义：[tools/plugin.ts](../../src/host/tools/plugin.ts)、[tools/definitions/](../../src/host/tools/definitions)、[tools/presentation.ts](../../src/host/tools/presentation.ts)
- 技能插件与内容：[skills/plugin.ts](../../src/host/skills/plugin.ts)、[skills/](../../skills)
- 集成测试：[工具激活测试](../../test/integration/skill-activation.test.ts)、[技能注册测试](../../test/integration/skills.test.ts)、[Host 集成测试](../../test/integration/host.test.ts)
