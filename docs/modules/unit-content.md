# Unit 内容与 Worker

Provider 完成文件授权与目标解析（文件、worktree、Unit 与类型）后，将 Unit 检查、代码执行、渲染快照读取及 Office 格式转换分派给独立的 Node Worker 进程。Worker 通过 Host 传入的 loopback Gateway 地址同步文档内容。

## Worker 分工

| Worker 类型 | 构建产物 | 承担操作 | 生命周期 |
| --- | --- | --- | --- |
| Collaboration Runtime Worker（池化） | `artifacts/collaboration-runtime-worker.mjs`（引导脚本 `lib/worker-child.mjs`） | `inspect`、`execute`、`render-source` 读取 | 由 `@univer-cli/univer-collaboration-runtime-pool` 按 key 复用；配置 `unitContentRuntimeMaxEntries: 0` 时退回一次性 Worker |
| Unit Content Worker（一次性） | `artifacts/unit-content-worker.mjs` | Office `import`、`export`（及无池模式下的全部操作） | 每次操作启动独立子进程，完成或取消后立即退出 |

两类 Worker 共用 `artifacts/worker-chunks/` 中的打包 chunk，且使用相同的 server backend 连接 Gateway。

## 池化执行契约

Unit Content Adapter 通过 [UnitContentRuntimePool](../../src/host/adapters/unit-content/runtime-pool.ts) 按复合 key 租借（lease）Unit runtime：

- **Key 与隔离**：key 由 `Gateway origin + 文件路径 + trunk/worktree scope + Unit ID + Unit type` 组成，每个 key 持有独立的 Unit runtime 与 Univer 实例。每个 Worker 子进程按 SDK 默认值最多承载 `10` 个 runtime。
- **每次使用先 pull**：执行前必须调用 `pullUnitContent` 从 Gateway 同步最新状态。Gateway 始终是内容与 revision 的唯一真相，缓存的 runtime 不构成授权或状态依据。
- **容量与空闲回收**：总缓存数由 `unitContentRuntimeMaxEntries` 控制（默认 `50`），满额时按 LRU 淘汰最久未用的空闲 runtime；全部处于忙碌状态时，请求新 key 返回 `COLLABORATION_POOL_CAPACITY_EXCEEDED`。runtime 空闲超过 `unitContentRuntimeIdleTtlMs`（默认 `300000` ms / 5 分钟）后回收，Worker 中最后一个 runtime 关闭后进程自动退出。
- **释放、失效与卸载**：
  - 操作成功时调用 `lease.release()` 归还复用；失败或触发 `AbortSignal` 取消时调用 `lease.invalidate()`，确保下次操作重新从 Gateway 加载。
  - 若 Worker 崩溃或因超时被终止，同一进程中其他 runtime 尚未提交的变更会随之丢失，已确认的 revision 仍安全保存在 Gateway 中。
  - Host 不在 `merge`/`discard` 或删除 Unit 时主动驱逐 runtime，依赖空闲超时或 LRU 自然回收。插件卸载时，Provider 先关闭 Runtime Pool 再停止 Gateway。
- **错误诊断**：Runtime Pool 忽略子进程 stdio，池化 Worker 的异常仅通过结构化错误码与消息向上返回，不附带 stderr 文本。

### 检查与执行边界

- `univer_inspect` 支持主线或显式 worktree，可读取 Sheet 范围、Doc/Slide 结构、Base 概览及 Board 元素详情。
- `univer_execute` 仅允许写入显式 `draft` worktree 中的 Unit，以 Gateway 确认的 revision 判定提交结果（等待提交确认受 `unitContentCommitTimeoutMs` 约束，默认 `5000` ms）。

## Office 导入与导出

### 导入流程与 ID 保持

1. 一次性 Unit Content Worker 先生成随机 UUID 作为 `unitId`，并传入 `@univerjs-pro/exchange-node` 的 `importFile()`。
2. Worker 校验转换结果的 `data.id === unitId` 后返回给 Provider。
3. Provider 将转换快照交给 Gateway，Gateway 沿用该 `unitId` 在目标 `draft` worktree 中创建 Unit，确保图片等嵌入资源引用与 Unit ID 保持一致。

### 导出与格式规则

导出时，一次性 Worker 从 Gateway 拉取指定主线或 worktree 的 Unit 并写出目标文件：

| 格式 | 关键行为 |
| --- | --- |
| Sheet（`.xlsx`） | 导入时强制计算公式（`FormulaCalculationMode`）；导出时使用当前已有计算结果 |
| Doc（`.docx`） | 导入默认采用 `traditional` 模式以保留页面几何，可通过 `docType: 'modern'` 切换为无分页布局 |
| 分隔文本（`.csv` / `.tsv`） | 单文件对应单张工作表或 Base 数据表；仅有一张表时自动选中，多表时必须显式传入 `worksheetId` 或 `tableId`，解析失败会在写盘前中止 |

### 导出时的嵌入资源解析

- Doc/DOCX、Sheet/XLSX 与 Slide/PPTX 导出共用 [office-export-files.ts](../../src/shared/office-export-files.ts) 提供的 `files.load` 回调解析当前 Unit 的 UUID 嵌入资源；外链 URL 图片沿用 Collaboration Exchange Service 的透明占位图策略。Base 及 CSV/TSV 导出不传资源回调。
- Worker 从当前文件与 scope 的 `universer-api/file/<id>/content?source=3&assign=<unitId>` 拉取资产字节，Gateway 按资产所属 Unit 与 worktree 可见性校验访问权限。

Viewer Ribbon 内的主线交互式导入导出走 [Gateway 的 trunk Exchange 协议](gateway.md)。

## 源码与测试入口

- Provider 编排与适配器：[unit-content-operations.ts](../../src/host/provider/unit-content-operations.ts)、[runtime-pool.ts](../../src/host/adapters/unit-content/runtime-pool.ts)、[worker.ts](../../src/host/adapters/unit-content/worker.ts)
- Worker 入口与共享会话：[unit-content/entry.ts](../../src/workers/unit-content/entry.ts)、[collaboration-runtime/entry.ts](../../src/workers/collaboration-runtime/entry.ts)、[unit-content-session.ts](../../src/shared/unit-content-session.ts)
- 集成测试：[Unit 内容测试](../../test/integration/unit-content.test.ts)、[格式往返测试](../../test/integration/exchange.test.ts)
