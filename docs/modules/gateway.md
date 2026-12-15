# Gateway 与文档状态

Gateway 在独立的 Node 进程中运行，持有 `.univer` 文件、worktree、Unit 协作与历史记录的唯一真相。进程启停由 [Host 服务](host-service.md)管理，浏览器通过[同源代理](../operations/viewer-same-origin.md)访问。

## 协作运行时与协议栈

每个打开的 `.univer` 文件由一个 `GatewayFileRuntime` 封装完整的 Collaboration SDK 栈：

- **SDK 服务组合**：在共享的 `@univer/univerfile-sqlite` 连接上实例化 `UniverCollabService`（trunk）、`UniverCollabWorktreeService`、`UniverHistoryService` 与 `GatewayExchangeService`，通过 `createNodeTransport()` 注册对应的 HTTP/WebSocket Endpoint，并跟踪活跃连接以在打开失败或关闭时清理记录。
- **Worktree 生命周期**：写入在 `draft` 中执行，`ready` 开放审阅并可 `reopen` 回到 `draft`，`merged` 与 `discarded` 为终态。Unit 创建与删除通过 worktree 控制端点处理，结构变化通过生命周期事件推送至订阅客户端。本地文件不支持 SDK 可撤销移除接口 `setUnitRemoved`，Adapter 明确返回 `INVALID_REQUEST`。
- **进程内运行模式**：Gateway 内所有 SDK runtime owner（trunk、worktree、Unit Snapshot Materializer 与 Exchange）统一配置 `GATEWAY_UNIT_RUNTIME = { execution: { mode: 'in-process' } }`。Gateway 以单文件 CJS 交付，打包产物旁不存在 SDK 默认 worker 线程所需的 `unit-runtime-worker.cjs`，且按请求创建的 materializer 在进程内运行可避免重复创建和销毁 worker 池。
- **结构化日志**：[sdk-logger.ts](../../src/gateway-app/sdk-logger.ts) 向 SDK 注入 `ILogger`，`warn`/`error` 始终写入 Gateway stderr，`debug`/`info` 仅在环境变量 `UNIVER_DSH_GATEWAY_DEBUG=1` 时输出，避免 SDK 内部异常退化为无诊断信息的通用 `500`。

## 持久化、格式升级与历史存储

Gateway 通过 `@univer/univerfile-sqlite` 的 `openUniverfile()` 打开或新建 `.univer` 文件，获得共享同一 SQLite 连接的 `trunk`、`worktree`、`history` 与 `assets` 四个 store。包的完整 API 与目录分层见 [SQLite 包文档](../../packages/univerfile-sqlite/README.zh-CN.md)。

### 存储与编解码约束

- **驱动与连接关闭**：使用 Node 内置 `node:sqlite`。关闭连接时先 finalize 全部预处理语句再释放文件句柄，使升级流程可在同一进程内关闭候选库并直接替换原文件（包括 Windows 平台）。Node 22/24 首次加载 `node:sqlite` 时向 stderr 输出的 `ExperimentalWarning` 不影响功能，保持默认不屏蔽。
- **二进制 JSON 编码**：所有 payload 列共用 `packages/univerfile-sqlite/src/codec/stored-json.ts`，将二进制字段编码为带标记的 base64，并在 JSON replacer 中读取 `toJSON()` 之前的原始值（防止 Node `Buffer#toJSON()` 将 Sheet block 的 `data` 提前转为普通对象）。
- **Changeset 读取契约**：Adapter 的 `getChangesets` / `getDraftChangesets` 返回裸 changeset 数组，Unit 不存在时返回 `null`。

### 格式识别与原地升级

`.univer` 格式由组件版本表与必要表结构共同判定，当前格式为 **v3**（`core=2`、`worktree=3`、`assets=1`、`history=2`）。未知组件版本或混合组合拒绝打开。打开旧格式文件时统一经过升级流程：

1. 在原文件旁加 `.upgrade.lock` 锁并写入字节一致的备份（同一未变更文件重复打开时复用已有备份）。
2. 在同目录候选文件中按 `Core → Worktree → History` 顺序转换、规范化时间并完成完整性校验；当前 schema 仅定义在 `schema/v3.ts`，由 `schema/install.ts` 建表，Adapter 假定 schema 已就绪。
3. 核对源文件哈希未变化后替换原文件；遇到 `EPERM`、`EBUSY`、`EACCES` 时短暂退避重试以应对索引或杀毒软件短暂占用。替换前任意失败都会清理候选文件，保留原文件与备份不变。

### 历史分段与时间语义

- **`history@2` 存储模型**：按 Unit 的分段起始记录存储（主键 `(unit_id, start_revision)`），`endRevision` 由下一段起点推导而不入库；分页按 `startRevision` 降序并以排他 `beforeRevision` 推进，`hasMore` 仅表示页后仍有匹配记录。
- **身份与时间单位**：Unit 与 Worktree Unit 继承 SDK 的 `creatorID`/`createdAt`（缺失创建者时记为 `anonymous`）。新提交 changeset 写入服务器时间：payload 内 `createTime` 使用 Unix 秒，数据库时间列使用 Unix 毫秒，升级时同步规范化旧数据。
- **历史迁移容错**：v2→v3 迁移保留旧分段边界，补齐缺失的 revision 2 起点并丢弃超过 Core head 的起点；若单个 Unit 的旧历史无法转换，仅清空该 Unit 历史，不阻断整体文件升级。

## 固定版本 Compare 与合入预览

### 固定版本 Compare

- **会话边界**：Compare 会话以路由指定的 `draft` 或 `ready` worktree 为右侧，左侧默认为主线（或同一文件内另一个活跃 worktree）。
- **快照锁定**：会话创建时固定两侧全部 Unit 的 head revision，并标记每个 Unit 为 `paired`、`left-only` 或 `right-only`；后续读取严格从固定 revision 物化 snapshot 与 changeset（新增或删除的整 Unit 与镜像空侧比较）。
- **语义差异与过期提示**：Gateway 使用同版本 Univer Pro History 计算产品语义差异，通过 `/diff` 返回带版本号、分页、筛选、稳定实体身份与定位信息的 JSON。任一侧 live head 变更仅将会话标记为 `stale`，由用户在 Viewer 中显式刷新创建新会话。

### 合入预览（Merge Preview）

- 仅对 `ready` worktree 开放。Gateway 调用 Collaboration SDK 的 `evaluateWorktreeUnitMerge`：主线已前进且 OT 成功时，返回将冻结草稿变更变换到当前 trunk head 后的静态 snapshot；主线未前进或 Unit 为 worktree 新建时，直接物化该 worktree head。
- 冲突、已合入或已删除的 Unit 返回错误，不以草稿替代合并结果。HTTP 响应返回完整 snapshot；Sheet 与 Base 随响应携带 Sheet blocks，Doc、Slide 与 Board 省略。

## Office 交换（Viewer 主线与 Agent 同步导入导出）

Gateway 是整个插件唯一持有 `@univerjs-pro/exchange-node` 的进程，同时承担两类 Office 转换入口：

### 1. Viewer 的主线 Office 交换

Viewer Ribbon 的交互式导入导出仅对主线开放：

- **Endpoint 与上传下载**：`GatewayExchangeService` 将 `UniverExchangeEndpoint` 挂载至文件 runtime 的 SDK Transport，并适配 `source=1`（`FileSource.HttpImport`）上传（支持 `flate` 原始流解压与字节数校验）、签名链接与下载。
- **导入与导出**：导入后直接以转换生成的 snapshot 创建 trunk Unit（保留快照中的 `unitID`），成功后发布 `unit_added` 事件；导出时由 SDK 物化 trunk head。DOCX 导入支持 `options.doc.docType`，默认 `traditional` 保留页面几何，`modern` 为无分页布局。
- **资产访问边界**：临时交换文件由文件 runtime 的内存 File Service 托管；嵌入资源使用 `source=3` 持久化在 `.univer` 文件中。仅从已存储 trunk Unit 发起的导出可读取该 Unit 所属的嵌入资源，直接上传的 JSON 快照不具备本地资源或在线附件读取权限。

### 2. Agent 工具的同步 Worktree / Trunk Office 交换

Host 授权并读写本地文件后，通过字节流调用 Gateway 的同步 Office 路由（Gateway 不接受任意本地文件路径）：

- **Worktree 导入**：`POST /uf/<enc>/worktrees/<worktreeId>/office-import?name=...&docType=...` 接收单个 multipart `file`，由 [direct-office-exchange.ts](../../src/gateway-app/exchange/direct-office-exchange.ts) 预留权威 `unitId`，调用 `importBufferToSnapshot` 并通过 `files.store` 将图片与内嵌 OLE 附件直接写入目标 `draft` worktree 的 `assetStore`，再经 `createWorktreeUnitFromSnapshot` 落盘并发布 `unit_added` 事件。
- **Worktree / Trunk 导出**：`GET /uf/<enc>/worktrees/<worktreeId>/units/<unitId>/export?format=...` 与 `GET /uf/<enc>/units/<unitId>/export?format=...` 直接在 Gateway 内通过 `materializeWorktreeUnit` / `materializeUnit` 物化快照并调用 `exportSnapshotToBuffer` 输出字节流（无需启动 headless Collaboration Runtime），Sheet 导出显式使用 `FormulaCalculationMode.FORCED` 重算公式（确保动态数组范围与溢出结果完整），嵌入资源按 `(unitId, worktreeId)` 作用域从本地 `assetStore` 读取，外链 URL 图片使用透明像素占位且不发起外网请求。

## 源码与测试入口

- Gateway 服务与路由：[server.ts](../../src/gateway-app/server.ts)、[gateway-file-runtime.ts](../../src/gateway-app/gateway-file-runtime.ts)、[transport/http.ts](../../src/gateway-app/transport/http.ts)、[collab-service.ts](../../src/gateway-app/collab-service.ts)
- Exchange 与日志：[exchange/gateway-exchange-service.ts](../../src/gateway-app/exchange/gateway-exchange-service.ts)、[exchange/direct-office-exchange.ts](../../src/gateway-app/exchange/direct-office-exchange.ts)、[sdk-logger.ts](../../src/gateway-app/sdk-logger.ts)、[sdk-runtime.ts](../../src/gateway-app/sdk-runtime.ts)
- 测试：[SQLite 与 Gateway 单元测试](../../test/unit/gateway-univerfile.test.ts)、[比较集成测试](../../test/integration/worktree-comparison.test.ts)、[格式往返测试](../../test/integration/exchange.test.ts)
