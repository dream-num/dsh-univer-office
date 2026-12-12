# DSH × Univer 架构总览

`dsh-univer-office` 以单个 DeepSeek Harness（DSH）bundle 交付。Agent 与用户在同一个 `.univer` 文件上协作：Host 提供会话服务与安全边界，Gateway 管理文档、版本与协作协议，Worker 处理 Unit 内容和 Office 转换，Render Machine 执行无头浏览器渲染，Viewer 在浏览器中呈现文档与审阅界面。

## 系统入口与数据流

```mermaid
flowchart TB
    Model["DSH Agent"] -->|调用 univer_* 工具| Tools
    subgraph Browser["用户浏览器"]
        Client["DSH Client"] -->|打开 Host 授权的 URL| Viewer["Viewer · 文档编辑与比较"]
    end
    subgraph Host["DSH Host"]
        Tools["Tools Consumer"] -->|ctx.univer| Service["UniverService"]
        API["webServer · /univer-api"] -->|ctx.univer| Service
        Service -.->|实现| Provider["Service Provider"]
        Proxy["webServer · Viewer 同源代理"]
    end
    Client -->|查询状态与发起审阅操作| API
    Viewer -->|协作请求与实时订阅| Proxy
    Proxy -->|转发 HTTP / WebSocket| Gateway["Gateway · 协作服务"]
    Provider -->|管理文件与 worktree| Gateway
    Gateway -->|读写| File[(".univer · SQLite")]
```

- **Agent 路径**：模型从 DSH Skill Registry 按需加载内置技能，调用 `univer_*` 工具，经 `ctx.univer` 进入 Service Provider。Provider 校验会话文件策略后，通过 Gateway 和 Worker 读写目标 Unit，并将文件、worktree 与 Unit 标识写入可回放的会话事件。
- **用户路径**：DSH Client 从会话事件或文件树获取目标，向 `/univer-api` 查询权威状态，并用 Host 返回的同源 URL 打开 Viewer。Viewer 的 HTTP 与 WebSocket 流量经同源代理转发到本机 loopback Gateway，多个 Viewer 可同时订阅同一文档。

## 进程与运行时边界

```mermaid
flowchart TB
    Provider["Service Provider · 路径授权与编排"]
    Provider -->|按需启动与回收| Supervisor["Gateway Supervisor"]
    Supervisor -->|子进程 + IPC| Gateway["Gateway · 提交确认与持久化"]
    Provider -->|文件与 worktree 控制| Adapter["Gateway Adapter"]
    Adapter -->|HTTP| Gateway
    Provider -->|检查、执行、读取渲染快照| Pool["Runtime Pool"]
    Pool -->|按 key 复用| Runtime["Collaboration Runtime Worker"]
    Provider -->|Office 导入与导出| Worker["Unit Content Worker · 一次性"]
    Runtime -->|同步 Unit 内容| Gateway
    Worker -->|导出时读取 Unit| Gateway
    Provider -->|装配快照、依赖与资源| Render["Render Machine · 无头浏览器"]
```

| 边界 | 约束 |
| --- | --- |
| 服务接缝 | Tools 与 webServer 只依赖 `ctx.univer`（`UniverService`），不直接访问 Gateway、Worker、子进程或本地文件。 |
| 通信契约 | Client 与 Host 仅通过 `src/shared/wire/` 中的 JSON 可序列化结构交互；Gateway、Worker、Viewer 与 Render Machine 各自独立构建，通过显式协议通信。 |
| 鉴权边界 | Host 按 DSH 会话文件策略授权工具调用、`/univer-api` 请求及 Viewer 文档首次打开；后续 `/uf` API 与 WebSocket 隧道复用 DSH 连接鉴权，不绑定插件会话 cookie。详见 [Viewer 同源部署](operations/viewer-same-origin.md)。 |
| 事实来源 | Gateway 持有文档内容、revision 与 worktree 状态的唯一真相；Client 只投影会话事件与 Host 状态，不直接读本地文件或管理 Gateway 进程。 |

## 文档索引

### 模块设计

| 关注点 | 文档 |
| --- | --- |
| 文件授权、会话 API、状态缓存与 Gateway 进程管理 | [Host 服务](modules/host-service.md) |
| 工具按需披露、审批规则与技能路由覆盖 | [Agent 工具与技能](modules/agent-integration.md) |
| 回合归约、审阅卡片、实时浮窗、设置与文件树预览 | [Client 预览与审阅](modules/client-preview-and-review.md) |
| 主线 / worktree / 合入预览、双栏比较、历史与焦点控制 | [Viewer](modules/viewer.md) |
| 协作栈、`.univer` SQLite 持久化、历史分段、Compare 与 trunk Exchange | [Gateway 与文档状态](modules/gateway.md) |
| 池化运行时 Worker、一次性 Worker 与 Office 导入导出 | [Unit 内容与 Worker](modules/unit-content.md) |
| 渲染源装配、Slide 布局检查、SVG 编译、PNG 截图与 PDF 打印 | [渲染与输出](modules/rendering.md) |
| 内置 SVG 资源检索、下载缓存与导出校验 | [SVG 资源库](modules/resource-library.md) |
| 匿名产品遥测事件白名单、去重状态与禁用方式 | [产品遥测](modules/telemetry.md) |

### 部署与运维

| 关注点 | 文档 |
| --- | --- |
| DSH 同源代理、桌面端 WebSocket 隧道、鉴权与失败模式 | [Viewer 同源部署](operations/viewer-same-origin.md) |
| 构建产物、SDK 版本同步、原生绑定注入、License 与发布验证 | [构建与发布](operations/build-and-release.md) |

开发命令、分层测试范围与代码规范见 [AGENTS.md](../AGENTS.md)。
