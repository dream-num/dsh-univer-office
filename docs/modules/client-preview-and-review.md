# Client 预览与审阅

DSH Client 通过三个前端入口嵌入 Viewer：回合尾部审阅卡片、实时浮窗与文件树按需预览。Client 只投影可回放的会话事件与 Host 返回的权威 `FileState`，不直接读写本地文件、不持有 worktree 真相，也不管理 Gateway 进程。HTTP 请求统一收口在 `src/client/api/`，轮询与变更封装在 hooks 中。

## 会话事件投影与状态查询

- **事件归约**：[univerTurnDefinition](../../src/client/conversation/univer-turn-definition.ts) 消费 `turn/start`、`tool/call` 与 `tool/result`，按 `callId` 配对工具调用与结果，并按文件路径汇总该回合的操作序列、执行阶段（`pending` / `succeeded` / `failed`）及 `worktreeId` / `unitId`。失败调用保留在记录中，仅成功结果参与回合 outcome 归约。
- **权威状态查询**：[useUniverStates](../../src/client/hooks/use-univer-state.ts) 向 `/univer-api/state` 查询文件的 `FileState`（含当前 worktree 状态、changed Units 与已附加 `sessionId` 的不透明 Viewer URL）。历史回合记录与当前实时状态分别维护。

### 回合目标归约规则

对同一回合、同一文件的成功操作按顺序归约出 `{ primaryWorktreeId, lifecycle, preferredUnitId, changedContent }`：

| 操作类型 | 涉及工具 | 归约规则 |
| --- | --- | --- |
| 新建文件 | `univer_new` | 进入 `trunk`，清空 `primaryWorktreeId`，标记 `changedContent` |
| Worktree 生命周期 | `univer_worktree`（`create` / `reopen` / `ready` / `merge` / `discard`） | `create`/`reopen` → `draft`；`ready` → `ready`；`merge` → `merged`；`discard` → `discarded`。只有后续成功的生命周期操作可改写已有生命周期结论 |
| 内容写入 | `univer_execute`、`univer_import`、`univer_unit`（`create`/`remove`）、`univer_compile_svg` | 标记 `changedContent`；若当前处于 `unchanged`/`trunk`/`draft`，绑定该操作的显式 worktree 并进入 `draft`，不覆盖已形成的 `ready`/`merged`/`discarded` 结论 |
| 只读操作 | `univer_status`、`univer_inspect`、`univer_export`、`univer_lint`、`univer_screenshot`、`univer_print_pdf` | 不改变生命周期；若尚无 `primaryWorktreeId`，首个带显式 `worktreeId` 的成功读取成为目标，否则指向主线 |

任何成功操作只要携带非空 `unitId`，都会更新 `preferredUnitId`。渲染前，Host 返回的权威 worktree 状态仍会校准投影结果（例如投影为 `draft` 但 Host 已转为 `ready` 时展示 merge preview）。

## 回合审阅卡片（`PreviewCard`）

插件通过 `conversation.chat.turnTail` slot 为每个 `Turn + file` 渲染一张统一卡片：

- **布局契约**：Header 展示文件名、worktree 名称、完整路径、状态、全屏与折叠控件；Body 展示 changed Unit chips 与嵌入 Viewer（默认折叠左侧边栏，桌面端展开高度约 `650px`）。不添加外部操作摘要或底部 action footer，提交、丢弃与合入均通过 Viewer 内置按钮完成。
- **目标映射**：

| 投影 scope / 权威状态 | 展示内容 |
| --- | --- |
| `trunk` / `merged` / `discarded` | 当前主线完整 Viewer（终态 worktree 保留在所属回合，展示主线） |
| `draft` | 对应 worktree 页面 |
| `ready` | 对应 merge preview 页面 |
| 加载中 / worktree 不可用 | 同一卡片容器内的加载或不可用占位状态 |

- **错误与临时文件抑制**：状态查询失败不得回退旧卡片。收到 `SESSION_SCOPE_DENIED` 时撤下旧 Viewer 并提示在授权会话中打开；暂时性网络错误保留已挂载的 Viewer（未挂载时显示错误），待下次轮询恢复。若 Host 返回结构化 `INVALID_FILE_PATH` 确认文件已不存在（例如临时 `.univer` 被删除），直接不渲染卡片。
- **并发 Viewer 数量控制**：每个挂载的 Viewer 都是独立协作客户端，多实例同时连接同一文件会导致重复光标、revision 增长和输入法预输入被打断。因此卡片遵循以下折叠策略：
  1. 仅会话中**最近一个产生 Univer 卡片的回合**默认展开（不含 Univer 文件的普通对话回合不影响该判定）；更早回合默认为历史卡片并折叠。
  2. 折叠时不挂载 Viewer iframe，展开时加载、再次折叠时卸载。
  3. 卡片退化为历史卡片时自动折叠，但**处于全屏状态**或**用户手动展开**的历史卡片保持展开。历史卡片展开后呈现的是当前文件状态，而非历史静态快照。
- **非重载全屏**：卡片日常渲染为文档流中的非模态 `<dialog>`，全屏时调用 `showModal()` 提升至浏览器 top layer，不迁移 DOM 也不重载 iframe，原位置保留等高占位。`Esc` 同时监听 Host 与同源 Viewer，已被 Viewer 内部消费的按键不触发退出全屏。

## 实时浮窗（`UniverDock`）

`UniverDock` 挂载在 `conversation.input.dock` slot，按 `sessionId` 作为 key 隔离会话状态，仅在会话运行且实时预览偏好开启时显示浮窗与轮询：

- **触发规则**：`univer_new`、`univer_worktree`（`create`/`reopen`/`ready`）以及所有内容写入操作（`univer_execute`、`univer_import`、`univer_unit create/remove`、`univer_compile_svg`）会主动拉起或原位更新对应文件的浮窗。所有只读操作不拉起浮窗；`merge` 与 `discard` 不拉起已关闭浮窗，并在 Host 确认终态后关闭已打开的浮窗。
- **容量与展示**：同一文件共用一个浮窗，最多同时打开 `3` 个文件（`MAX_WINDOWS = 3`，最小化仍占名额，满额时跳过新文件）。浮窗为 Viewer 附加展示参数 `surface=floating` 以隐藏编辑 Ribbon；最小化时标题栏收紧，展开后恢复原尺寸或最大化状态。
- **跨回合延续**：上一回合结束时保留打开意图，下一回合启动后按权威状态校正：`draft`/`ready` 继续展示；`merged`/`discarded`、路径无效或目标 worktree 消失时关闭并释放名额；临时查询失败保留意图等待重试；`univer_new` 拉起的 Trunk 浮窗在后续创建 worktree 时原位升级。历史回合触发的目标须经 Host 确认存在后再展示，当前回合进行中的 `univer_new` 可先显示加载态。
- **会话级关闭记忆**：点击浮窗 `×` 关闭该文件并释放名额，同时将解析后的文件路径记入内存 `dismissedFiles`（按 `sessionId` 隔离）。本会话后续对该文件任意 worktree 的修改不再自动拉起浮窗，不影响其他文件及审阅卡片；Client 重启后清空。

## 插件设置与文件树按需预览

### 偏好设置（`UniverPreferences`）

Host 从根插件 `Config` 的两个 `volatile` 字段派生配置表单，Client 通过可选子注入 `ctx.inject(['configForms'], ...)` 读取 [cordis.patch.yml](../../cordis.patch.yml) 中 id 为 `univer` 的条目，并在 `plugins.bundle.config` 展示设置卡片：

| 设置项 | 默认值 | 作用 |
| --- | --- | --- |
| `autoOpenLivePreview` | `true` | 控制实时浮窗及其轮询 |
| `conversationReviewCards` | `true` | 控制回合尾部审阅卡片渲染 |

两项偏好彼此独立，均不影响文件树按需预览。设置加载中（`loading`）时偏好投影为关闭，防止被禁用的表面闪烁；若 `configForms` 服务缺席或设置文档加载失败，则回退为默认开启，不阻塞核心功能。设置表单按字段累计草稿并一次保存，写入失败时保留草稿供重试。

### 文件树按需预览与宿主双路径

文件树入口不依赖 Agent 工具事件，直接将 `.univer` 资源地址交由 Viewer 渲染。DSH 右侧栏按**档位（`extension` > `builtin` > `fallback`）→ 模式字符串长度 → 注册顺序**认领地址，因此插件按可选服务同时适配两种宿主形态，任一时刻只有一条路径生效：

| 宿主形态 | 注入服务 | 注册方式 |
| --- | --- | --- |
| DSH 原生右侧栏 | `sidebarRightTabs` | 注册自有 tab 类型（`priority: 'extension'`、`patterns: ['*.univer']`、`canOpen` 仅接受 `session` 作用域地址），正文注册在 `sidebar.right.pane.tab` |
| 安装 `dsh-better-sidebar` | `betterSidebar` | 该插件以同档更长模式 `dsh-resource://file/**` 接管文件地址，本插件向其注册 `.univer` 文件预览器（`fetchStrategy: 'none'`），避免 `.univer` 二进制容器落入通用文本预览或下载面板 |

两条路径共享同一预览正文组件 [UniverPreviewBody](../../src/client/components/univer-preview-body.tsx)，复用 `FileState` 轮询并以主线 URL 打开完整 Viewer，由 Viewer 内部处理版本切换与 worktree 审阅。

### 与 DSH 自带 Office 预览的交接

DSH 自带的右侧栏文档预览（`.docx`/`.xlsx`/`.pptx`/`.csv` 等）保持只读查看职责；插件不接管这些格式的文件树预览，而是在其标题栏的 `sidebar.right.tab.document.actions` 插槽注册 `OfficeEditAction`（仅当宿主提供 `sidebarRightTabs` 时注册）。该插槽在 DSH 0.3.0-rc.2 起提供，向贡献组件传入 `absolutePath` 与本会话 `sessionId`。组件用 `isOfficeImportablePath` 判断扩展名，对不可导入的文件直接返回 `null`。

点击 **在 Univer 中编辑** 后，组件调用 `POST /univer-api/import-for-edit`（见 [Host 服务](host-service.md)）；成功时 Host 返回新 `.univer` 副本的绝对路径与草稿 worktree id。组件用 `sessionFileAddress(sessionId, file)` 构造 DSH 文件资源地址，并调用 `ctx.sidebarRight.openResource(address, { kind: 'univer', params: { worktree } })` 在原生右侧栏打开该 `.univer` 标签页。这里显式指定插件的 `univer` 标签类型，避免安装了 `dsh-better-sidebar` 时文件地址被其优先级更高的文件查看器接管而丢失 worktree 参数。`UniverSidebarTabBody` 从 `tab.navigation.params.worktree` 读取目标，传给 `UniverPreviewBody`；后者优先使用该 worktree 的 `openUrl`（草稿打开 URL），缺失时才回退到主线 `viewerUrl`。因此这条入口直接打开可编辑的草稿，而普通文件树入口仍在主线视图打开。

交接不修改原 Office 文件，也不覆盖已有 `.univer` 文件；新副本的合入、丢弃、版本比较与导出继续由既有 Viewer 和审阅流程负责。未提供原生右侧栏的宿主不会显示该按钮；沙箱拒绝写入、会话不可用或导入失败时，按钮旁就地显示本地化错误并允许重试。

### Gateway 状态恢复诊断

卡片、浮窗与文件树预览共用诊断逻辑：仅当文件查询返回 `GATEWAY_UNAVAILABLE` 或文件状态标记 Gateway 未运行时，才查询 `/univer-api/status`；确认停止或失败后展示启动按钮，诊断期间每 2 秒复查一次，待 Viewer 恢复或组件卸载时停止轮询。

## 源码与测试入口

- Client 入口与宿主注册：[src/client/index.tsx](../../src/client/index.tsx)、[sidebar-right.ts](../../src/client/sidebar-right.ts)、[better-sidebar.ts](../../src/client/better-sidebar.ts)
- 事件归约与状态 Hook：[univer-turn-definition.ts](../../src/client/conversation/univer-turn-definition.ts)、[use-univer-state.ts](../../src/client/hooks/use-univer-state.ts)、[use-gateway-status.ts](../../src/client/hooks/use-gateway-status.ts)
- 核心组件：[preview-card.tsx](../../src/client/components/preview-card.tsx)、[univer-dock.tsx](../../src/client/components/univer-dock.tsx)、[univer-preview-body.tsx](../../src/client/components/univer-preview-body.tsx)、[settings-card.tsx](../../src/client/components/settings-card.tsx)
- 测试：[回合归约单元测试](../../test/unit/client/univer-turn.test.ts)、[Client 集成测试](../../test/integration/client)、[布局 E2E 测试](../../test/e2e/client-layout.test.ts)
