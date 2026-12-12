# Viewer

Viewer 是运行在浏览器 iframe 中的独立协作客户端应用。DSH Client 将 Host 授权的同源 URL 交给 iframe 后，Viewer 负责 Unit 导航、实时协作或静态快照加载、双栏语义比较、历史查看、Office 导入导出与内嵌焦点控制。

浏览器传输与同源代理契约见 [Viewer 同源部署](../operations/viewer-same-origin.md)，外层卡片与浮窗生命周期见 [Client 预览与审阅](client-preview-and-review.md)。

## 视图模式与导航规则

| 视图模式 | 数据来源 | 编辑权限 | 辅助功能 |
| --- | --- | --- | --- |
| 主线（Trunk） | Gateway 实时协作 Unit | 由当前模式、待审 worktree 状态与显式编辑选择共同决定 | 支持 5 类 Unit 版本历史（可编辑视图支持显式恢复）、Ribbon 导入/导出与打印 |
| Worktree（`draft` / `ready`） | Gateway 实时协作 Unit | 只读（禁用本地编辑命令与 Sheet 编辑权限） | 支持 worktree 审阅操作与 Compare 切换；不展示历史与导入导出 |
| 合入预览（Merge Preview） | Gateway 物化的静态合并快照 | 只读；Sheet 加载后触发客户端公式重算，超时或失败仍展示物化快照 | 仅 `ready` worktree 可用；不展示历史与导入导出 |
| 浮窗模式（`surface=floating`） | 同对应视图 | 同对应视图 | 隐藏编辑 Ribbon，保持紧凑预览 |

默认导航规则：当完整 Viewer 打开一个未指定 `worktreeId` 或 `unitId` 的文件链接，且主线不存在任何 Unit 时，按 worktree 列表顺序自动进入第一个 `draft` 或 `ready` worktree；若也不存在活跃 worktree，则展示空状态。显式指定目标及嵌入（embedded）scope 不受此回退影响。

## 跨 Unit 引用与资源加载

- Viewer 与 `IMPORTRANGE` 插件通过 `@univerjs-pro/resources` 解析跨 Unit 资源引用，识别同文件内的 Sheet 区域与 Base 表选择器。
- 共享渲染预设（[render-preset/index.ts](../../src/viewer-support/render-preset/index.ts)）通过 `@univerjs-pro/resources` 的 `IAttachmentIoService` 配置 Base 附件的读写访问。

## 语义比较、历史与 Ribbon 文件交换

- **固定版本 Compare**：Compare 是 [Gateway](gateway.md) 比较接口的只读 Consumer，不扩大 Client 权限。Viewer 复用当前 URL 已绑定的文件与 worktree 创建固定比较会话，并将同一份 `/diff` 语义结果同时驱动差异列表、双栏渲染与实体定位。双栏比较组件由开源包 [`@univerkit/unit-comparison-viewer`](https://github.com/dream-num/univerkit/tree/main/packages/unit-comparison-viewer) 提供，覆盖 Sheet、Doc、Slide、Base 与 Board；任一侧 live head 前进时提示用户显式刷新会话。
- **版本历史**：主线视图为 Sheet、Doc、Slide、Base 与 Board 分别注册官方 History UI 插件，按时间聚合展示修订记录。只读视图可查看历史但禁止恢复，可编辑主线视图可显式恢复。
- **主线导入与导出**：主线 Ribbon 的 Sheet/Doc/Slide 文件菜单与 Base 工具栏按钮由 `src/viewer-support/render-preset/import-export/` 提供，仅在传入 `exchangeClientConfig` 时注册在对应 exchange-client 插件之后，底层调用 Gateway 的 trunk Exchange 服务。

## 嵌入 iframe 的键盘焦点控制

每个嵌入的 Viewer 持有独立的 Univer 实例。为防止后台 Sheet 初始化单元格编辑器时抢走 DSH 对话输入框焦点，同时保证用户点击进入 Viewer 后可直接选中单元格并键入，共享渲染预设监听 iframe 焦点事件并动态切换 Univer SDK 的自动聚焦标志；Univer 实例销毁时解除全部监听。

## 源码与测试入口

- 应用与核心挂载：[ui/app.tsx](../../src/viewer-app/ui/app.tsx)、[core/viewer.ts](../../src/viewer-app/core/viewer.ts)、[core/viewer-readonly.ts](../../src/viewer-app/core/viewer-readonly.ts)
- 桌面传输与配置：[core/config.ts](../../src/viewer-app/core/config.ts)、[core/desktop-transport.ts](../../src/viewer-app/core/desktop-transport.ts)
- 渲染预设与导入导出 UI：[render-preset/index.ts](../../src/viewer-support/render-preset/index.ts)、[render-preset/import-export/](../../src/viewer-support/render-preset/import-export)
- E2E 测试：[Viewer 浏览器测试](../../test/e2e/viewer.test.ts)
