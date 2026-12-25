# Host 服务

DSH 以裸包名 `dsh-univer-office` 挂载根 Cordis 插件，并通过 `package.json#dsh.client` 发现浏览器端入口。根插件校验并解析配置后，先以 fire-and-forget 触发[产品遥测](telemetry.md)，再依次挂载 Service Provider、`univer-web`，并按 `tools` 与 `skills` 开关条件挂载工具插件与技能插件。所有注册与监听绑定到所属 Cordis fiber，卸载时完整回收。

## `UniverService` 服务边界

`UniverService` 是 Host 内部唯一的领域服务契约（`ctx.univer`）。Tools Consumer 与 webServer Consumer 只调用该接口，不接触 Gateway HTTP/WS 协议、Worker 进程、文件系统或子进程对象。

| 能力分组 | 职责 |
| --- | --- |
| 文件与状态 | `newFile`、`fileState`、`status`、`gatewayStatus`、`ensureGateway`、`unitContentStatus` |
| Worktree 协作 | `worktree`、`worktreeAction`（创建、`ready`、`reopen`、`merge`、`discard`） |
| Unit 内容 | `unit`、`inspectUnitContent`、`executeUnitContent`、`importUnitContent`、`exportUnitContent` |
| 渲染与输出 | `lintUnitLayout`、`compileSvg`、`screenshotUnit`、`printUnitPdf` |
| API 参考 | `apiReference`（从随包精确版本 `@univer-cli/api-reference` 检索符号与文档） |
| SVG 资源库 | `resources`（列举 registry、检索、读取、导出与清理缓存） |

文件、worktree 与 Unit 标识在服务层均使用 branded 类型（[identifiers.ts](../../src/host/service/identifiers.ts)），避免无语义裸字符串跨层传递。配置在 [config.ts](../../src/host/config.ts) 统一校验与解析：端口、超时、缓存上限及绝对路径（`browserExecutablePath`、`resourceCacheRoot`）均在插件启动时完成检查。

## 会话文件授权

工具调用与 `/univer-api` 请求先按当前 DSH 会话构造 `FileScope`，再由 Provider 在操作边界以 `realpath` 复核输入与输出路径：

| 策略模式 | 读权限 | 写权限 |
| --- | --- | --- |
| 启用 `sandboxPolicy`（`read-only` / `workspace-write`） | Host 可读路径 | 仅限 `writableRoots(policy)` 内的路径 |
| 启用 `sandboxPolicy`（`danger-full-access`） | Host 可读路径 | Host 可写路径 |
| 未加载 `sandboxPolicy` 服务 | 仅限会话工作区 | 仅限会话工作区 |

关键授权约束：

- **二次路径复核**：Provider 在实际读写前后调用 `assertReadableFile`、`assertWritableFile` 或 `assertWritableOutput`，若二次解析结果与已授权路径不一致，返回 `SESSION_SCOPE_DENIED`。
- **目录别名识别**：判断路径包含关系时，若路径字符串前缀不匹配，会沿祖先目录比对设备号与 inode，兼容软链接或挂载别名。
- **旧版 `.univer` 原地升级**：读取获准访问的旧格式 `.univer` 文件会触发存储层原地升级，备份与替换使用 Host 进程的文件系统权限（即使在 `read-only` 会话中也会触发）。

## 状态缓存与 Gateway 进程管理

### `FileState` 缓存

Provider 维护两个短期 `StateCache`：

- `stateCache`（默认 `stateCacheTtlMs = 1000` ms）：按文件路径缓存可写会话的 `FileState` Promise，并发读取共享同一次请求。不可写会话的查询直接计算只读状态，不写入共享缓存。
- `unitCache`（默认 `unitCacheTtlMs = 5000` ms）：缓存 worktree 变更 Unit 列表。

读取失败时立即清除缓存条目；文件或 worktree 发生写入后，对应文件的缓存条目立即失效。

### Gateway Supervisor

每个插件实例通过 `GatewaySupervisor` 管理一个专属的随包 Gateway 子进程：

1. **并发启动合并**：多次并发 `ensureGateway()` 共享同一次启动 Promise；启动失败、子进程退出或卸载时释放所有权并允许重试。
2. **回环绑定与 IPC 确认**：每次启动拉起单个子进程并传入 `gatewayPort`（默认 `0`）。Gateway 仅在 `127.0.0.1` 监听，浏览器流量经 DSH 同源代理转发，因此默认由操作系统分配空闲回环端口，避免与已占用端口或 Windows TCP 排除范围冲突：
   - `gatewayPort === 0`：子进程绑定 `127.0.0.1:0`，Host 通过 `gateway-listening` IPC 接收实际端口并校验其位于 `1..65535`。
   - `gatewayPort > 0`：子进程精确绑定指定端口，Host 校验 IPC 上报端口与 `gatewayPort` 一致。
   Host 在端口校验通过且 Viewer 健康页探测成功后才对外返回 origin。
3. **失败与超时回收**：子进程异常退出、端口绑定失败、健康检查未通过，或整体启动超过 `gatewayStartupTimeoutMs` 时，Supervisor 立即中止并回收子进程，将错误返回调用方。
4. **复用与回收**：复用已有进程前重新检查 IPC 连接与健康状态；多个工作区可复用同一 Gateway 进程，但每次操作仍独立执行会话文件授权。卸载时 Provider 先关闭 Unit Content Runtime Pool，再停止自己启动的 Gateway；Host 异常退出时，Gateway 在 IPC 断开后自动关闭。

## 浏览器会话 API（`/univer-api`）

`univer-web` 在 DSH WebServer 注册前缀路由 `/univer-api`（`auth: 'required'`），单请求 JSON body 上限 `64 KiB`，响应统一带 `cache-control: no-store`：

| 路由 | 鉴权与范围 | 职责 |
| --- | --- | --- |
| `GET /univer-api/status` | DSH 连接鉴权 | 返回 Gateway 运行阶段与 Unit 内容能力状态 |
| `POST /univer-api/gateway/start` | DSH 连接鉴权 | 按需启动插件持有的 Gateway |
| `GET /univer-api/state?file=...&sessionId=...` | DSH 连接鉴权 + 会话读权限 | 返回 `FileState`，并在路由层为投影 Viewer URL 追加 `&sessionId=<sid>` |
| `POST /univer-api/worktree-action` | DSH 连接鉴权 + 会话写权限 | 按请求体中的 `sessionId` 执行用户发起的 `ready`、`reopen`、`discard` 或 `merge` |
| `POST /univer-api/import-for-edit` | DSH 连接鉴权 + 会话读/写权限 | 将 DSH 自带预览中的受支持 Office 或分隔文本文件导入为同目录下的新 `.univer` 副本，并在独立草稿 worktree 中返回 `{ ok, file, worktreeId }`；不覆盖已有文件，也不修改原文件 |

`import-for-edit` 的请求体是 `{ sessionId, source }`：`source` 来自 DSH 自带文档预览标题栏提供的 Host 绝对路径。路由先用 `resolveReadableFile` 确认当前会话可读该源文件，再以 `resolveNewUniverPath` 授权同目录的新 `.univer` 目标；目标名依次尝试 `<stem>.univer`、`<stem>-univer.univer`、`<stem>-univer-<n>.univer`，已存在的文件一律跳过。随后依次调用 `newFile`、`worktree`（`create`）与 `importUnitContent`，Unit 名称取源文件名去掉扩展名，草稿 worktree 命名为 `Imported from <源文件名>`。草稿创建或导入失败时，路由删除刚创建的空 `.univer` 文件（不影响任何已有文件与原文件），再原样返回领域错误。导入的 Unit 只存在于新副本的草稿 worktree 中，合并、丢弃或导出仍通过正常审阅流程完成。

Router 负责校验 HTTP method、请求体大小、JSON 语法与必填字段，错误映射为稳定 JSON `{ ok: false, code, message }`，不向浏览器暴露堆栈、内部绝对路径或原始子进程输出：

| HTTP 状态码 | 对应错误码 |
| --- | --- |
| `401` / `403`（连接鉴权） | `UNAUTHORIZED` / `FORBIDDEN` |
| `403`（文件策略） | `FILE_PERMISSION_DENIED`、`SESSION_SCOPE_DENIED` |
| `400` | `INVALID_REQUEST`、`INVALID_FILE_PATH`、`SESSION_SCOPE_UNAVAILABLE` |
| `500` | 其余 `UniverError` 或 `INTERNAL_ERROR` |

Viewer 文档打开、`/uf` 代理与 WebSocket 隧道的同源鉴权规则见 [Viewer 同源部署](../operations/viewer-same-origin.md)。

## 源码与测试入口

- 根插件与配置：[index.ts](../../src/host/index.ts)、[config.ts](../../src/host/config.ts)
- 服务定义与授权：[univer-service.ts](../../src/host/service/univer-service.ts)、[workspace.ts](../../src/host/service/workspace.ts)
- Provider 与缓存：[gateway-univer-service.ts](../../src/host/provider/gateway-univer-service.ts)、[state-cache.ts](../../src/host/provider/state-cache.ts)
- Gateway 进程管理：[supervisor.ts](../../src/host/processes/gateway/supervisor.ts)、[gateway-process-protocol.ts](../../src/shared/gateway-process-protocol.ts)
- 会话 API：[webServer 插件](../../src/host/webServer/plugin.ts)、[router.ts](../../src/host/webServer/router.ts)
- 集成测试：[Host 集成测试](../../test/integration/host.test.ts)、[会话文件策略测试](../../test/integration/session-file-policy.test.ts)、[Gateway 生命周期测试](../../test/integration/gateway-lifecycle.test.ts)
