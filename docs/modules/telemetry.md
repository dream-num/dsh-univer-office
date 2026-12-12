# 产品遥测

产品遥测用于收集匿名活跃与卸载趋势，不用于精确计量。插件遵循严格的非侵入约束：

- 发布包不声明 `postinstall` 脚本，兼容 DSH profile 的依赖构建脚本审批策略。
- 遥测绝不影响安装、激活、工具执行或卸载流程：全部异常静默吞掉，请求硬超时 `5000` ms（`TELEMETRY_TIMEOUT_MS`），无重试、无持久化队列、无文件锁。
- 客户端不持有任何分析平台凭证；事件统一发往 Univer 托管的代理接口，由代理持有分析凭证并做服务端白名单校验。

## 事件白名单与触发边界

| 事件名 | `event_source` | 触发入口 | 去重策略 |
| --- | --- | --- | --- |
| `dsh_plugin_activated` | `host-activate` | Host 根插件激活（fire-and-forget） | 每个匿名安装 ID 仅尝试发送一次 |
| `dsh_plugin_daily_active` | `host-activate` | Host 根插件激活（fire-and-forget） | 每个匿名安装 ID 每个本地自然日（`YYYY-MM-DD`）至多一次 |
| `dsh_plugin_uninstall_hook` | `uninstall-hook` | `package.json#scripts.uninstall` 经 [telemetry-entry.mjs](../../scripts/telemetry-entry.mjs) 启动 detached 子进程 | 不去重（状态文件跨重装存活，一次性去重会掩盖后续卸载） |

发送边界严格限定在 Host 进程与卸载钩子子进程中；DSH Client、Viewer、Gateway 与 Worker 均不发送遥测。开发 checkout 在未构建生成 `lib/build-info.json` 时 endpoint 为空，不会触发任何网络请求。

## Payload 字段白名单

每条请求仅发送 JSON 对象 `{ distinctId, event, properties }`，服务端代理对任何未知键或非标量值整包拒绝：

| 字段 | 类型 | 来源与说明 |
| --- | --- | --- |
| `distinctId` | `string` | 本地状态文件中随机生成的 UUID（`anonymousInstallId`） |
| `event` | `string` | 上表三个允许事件名之一 |
| `properties.package_name` | `string` | 固定为 `"dsh-univer-office"` |
| `properties.package_version` | `string` | 来自 `lib/build-info.json`（缺失时为空字符串） |
| `properties.build_commit` | `string` | 来自 `lib/build-info.json`（非 Git 环境构建时为空字符串） |
| `properties.platform` | `string` | `process.platform` |
| `properties.arch` | `string` | `process.arch` |
| `properties.node_major_version` | `number` | `process.versions.node` 主版本号（无法解析时省略该键） |
| `properties.event_source` | `string` | `"host-activate"` 或 `"uninstall-hook"` |
| `properties.telemetry_state_version` | `number` | 当前状态 schema 版本号（`1`） |

严禁在 payload 中出现任何文件路径、工作区、会话 ID、文档内容或环境变量。

## Endpoint 解析与禁用优先级

判断顺序从高到低：

1. **环境变量 `DO_NOT_TRACK`**：只要值经 `trim()` 后非空，所有入口直接短路，不读写状态文件、不发起网络请求。
2. **插件配置 `telemetry: false`**：Host 激活时调用 `syncTelemetryDisabled` 将 `disabled: true` 同步写入本地状态文件，使无法读取 Cordis 配置的卸载钩子也保持静默；若后续恢复 `telemetry: true`，Host 会清除该标记。这是空 endpoint 场景下唯一会创建状态文件的路径。
3. **环境变量 `UNIVER_TELEMETRY_ENDPOINT`**：显式设置时优先于构建期地址（设为空字符串同样禁用遥测），用于测试重定向或应急熔断。
4. **构建期地址**：读取 `lib/build-info.json` 中的 `telemetryEndpoint`（`scripts/build.mjs` 写入 `https://univer.ai/api/telemetry/cli`）。新增事件前必须先部署服务端代理白名单，否则事件会被整包拒绝且因 at-most-once 语义无法补发。

## 本地去重状态与 At-Most-Once 语义

- **状态文件位置**：`$DSH_HOME/telemetry/dsh-univer-office/state.json`（与 [config.ts](../../src/host/config.ts) 共享 `resolveDshHome` 规则；目录权限 `0700`，文件权限 `0600`，通过同目录临时文件原子 rename 写入）。
- **先落盘后发送**：发送前先将去重标记写入磁盘，再调用 `fetch`。若落盘失败，直接放弃发送（fail-closed：宁可丢失单次事件也不重复计数）。并发启动时的毫秒级竞态可能偶发双发，按趋势统计定位可接受。
- **状态损坏恢复**：状态文件缺失或 JSON / schema 版本无效时，自动生成新的 `anonymousInstallId`。

## 源码与测试入口

- 核心实现与独立入口：[product-telemetry.ts](../../src/host/telemetry/product-telemetry.ts)、[telemetry/entry.ts](../../src/host/telemetry/entry.ts)、[scripts/telemetry-entry.mjs](../../scripts/telemetry-entry.mjs)
- 集成测试：[遥测集成测试](../../test/integration/telemetry.test.ts)（包含对构建产物 `telemetryEndpoint` 与白名单行为的回归断言）
