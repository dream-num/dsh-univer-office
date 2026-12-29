# Viewer 同源部署

Viewer 页面、Gateway HTTP API 与 WebSocket 协作流量全部由插件挂载在 DSH WebServer 同源入口上。Gateway 仅监听 `127.0.0.1` 回环地址，不对外暴露，因此本地 Web、远程部署和 DSH 桌面端都复用宿主现有的访问与鉴权入口。

## 流量拓扑与路由契约

```text
Viewer 文档页面       → DSH 连接鉴权 → 会话写权限校验 → loopback Gateway
Viewer 文件 API / WS  → DSH 连接鉴权                 → loopback Gateway
Agent 工具            → Host Provider（会话策略校验） → loopback Gateway
Worker                → loopback Gateway
```

`univer-web` 插件在 DSH WebServer 上注册以下同源路由（所有路由均声明 `auth: 'required'`）：

| 路由 | 类型 | 职责 |
| --- | --- | --- |
| `/univer-viewer` | HTTP prefix | 转发 Viewer HTML 与静态资源到 Gateway 同路径；访问入口文档时校验会话写权限 |
| `/univer-viewer/runtime-config` | HTTP `GET` | 通过连接鉴权后返回 `{ desktopStreamBaseUrl }`，禁止缓存（`no-store`），非 `GET` 返回 `405` |
| `/uf` | HTTP prefix | 校验 `/uf/<fileKey>` 格式后原样转发 Gateway 领域 API（snapshot、changeset、exchange、history、compare 等） |
| `/univer-viewer/ws` | 精确路径 upgrade | WebSocket 隧道：`target` 指定 `/uf/...` 上游路径，其余 query 参数（如 comb 的 `sessionTicket`）逐字透传 |

DSH WebServer 的 WebSocket upgrade 注册只支持精确路径，而 Gateway 的 WebSocket 路径包含动态 fileKey 和可选 worktree 段（`/uf/<key>[/worktrees/<id>]/universer-api/comb/connect` 与 `/uf/<key>[/worktrees/<id>]/events`）。因此在代理模式下，Viewer 将两类连接改写为 `/univer-viewer/ws?target=<path>` 隧道请求；浏览器与 DSH 之间的 HTTP 与隧道 URL 都保留公开部署前缀，隧道的 `target` 仅携带 Gateway 的 `/uf/...` 路径和查询参数。

## 桌面端 WebSocket 地址

普通浏览器使用页面来源和部署前缀拼装 `ws:` / `wss:` 隧道地址。在 DSH 桌面端的 `dsh-app:` 页面中，Viewer 启动时会先执行以下初始化流程：

1. 请求同源 `GET /univer-viewer/runtime-config`（`cache: 'no-store'`）。
2. Host 从当前已接受连接的 `req.socket.localPort` 构造 `http://127.0.0.1:<port>`，不依赖写死端口或请求 `Host` 头；若端口不可用返回 `502`。
3. Viewer 严格校验 `desktopStreamBaseUrl` 必须是 `http://127.0.0.1:<port>` 且不含凭据、路径、query 或 hash。
4. 协作与生命周期 WebSocket 统一连向该 Host 地址的 `/univer-viewer/ws`，桌面壳负责按当前 Host 地址注入鉴权 cookie；HTTP 请求仍走 `dsh-app:` 转发。

配置拉取或格式校验失败时，Viewer 直接报启动错误，不会回退到无效的 `ws://app`。该机制独立于宿主页面的 preload 接口。

## 鉴权与信任边界

请求按两层校验放行：

| 校验层 | 覆盖范围 | 规则 |
| --- | --- | --- |
| DSH 浏览器连接鉴权 | 全部 HTTP 路由与 WS upgrade | 若 WebServer 在路由准入阶段传入已认证 `peer`，检查 `peer.signal.aborted`；否则回退调用 `connection.requestRejection(req)` 并透传 `401`/`403`。两者均不可用或 `peer` 已中止时返回 `401`。 |
| 会话文档范围校验 | `GET /univer-viewer`（含尾部 `/`）与 `/univer-api` | 解码 `?file=<gatewayKey>` 并结合 `?sessionId=<sid>` 校验该活跃会话对原文件具备写权限（`resolveWritableUniverPath`）；缺少参数、fileKey 非法或越权均返回 `403`。 |

后续的 `/uf/*` API 与 `/univer-viewer/ws` 隧道仅依赖 DSH 浏览器连接鉴权，不读写插件自有会话 cookie，也不重复执行会话工作区校验：

- DSH 桌面壳会剥离响应中的 `Set-Cookie` 并将请求 cookie 替换为宿主鉴权 cookie，因此插件 cookie 不能作为请求前置条件。
- 转发到 Gateway 的 HTTP 请求会剥离 `host`、`connection`、`cookie`、`upgrade` 及 `sec-websocket-*` 请求头。
- 已通过 DSH 鉴权的浏览器可以寻址 `/uf/<key>` 访问 Host 进程有权打开的任意 `.univer` 文件（含写入与 worktree 操作），远程部署适用相同语义。Gateway 仍执行自身业务校验与 comb 一次性 `sessionTicket` 校验。`sessionId` 仅作为文档打开范围句柄，插件不提供多租户文件权限体系。

## 构建前缀与 URL 投影

- **Viewer 静态资源**：Viewer 以 `base: './'` 构建；Gateway 同时在 `/univer-viewer` 与根路径 `/` 挂载同一份静态目录，因此代理层原样转发、不做路径改写，测试或排障仍可直接访问 Gateway 根路径。
- **`FileState` URL 投影**：Provider 计算出的 `viewerUrl`、`openUrl`、`worktreeUrl`、`mergeUrl`（及其 unit 变体）均使用同源相对路径 `/univer-viewer/?file=<key>`；`gateway` 字段保留 loopback origin 作为模型可见事实。`/univer-api/state` 路由层为投影 URL 统一追加 `&sessionId=<sid>`，Client 根据 DSH 文档的 `baseURI` 解析这些路径与 `/univer-api`，仅附加呈现类参数（如语言、`surface`）。

## 失败模式与资源回收

| 场景 | 行为 |
| --- | --- |
| Gateway 未启动或自动启动失败 | HTTP 代理返回 `502`；WebSocket 隧道销毁 socket。 |
| DSH 浏览器连接鉴权失败 | HTTP 返回 `401`/`403`；WS upgrade 写回 `401`/`403` 后关闭 socket。 |
| Viewer 文档缺少参数、fileKey 非法或会话无写权限 | 返回 `403`。 |
| `/uf` 路径无合法 fileKey，或 WS `target` 不以 `/uf/` 开头 | 返回 `403`；其余未匹配路径返回 `404`。 |
| WS 上游尚未 `OPEN` 时收到客户端帧 | 缓冲帧并保留原始 `binary`/文本帧 opcode，上游打开后按序发送（避免 comb 文本帧被错发为二进制导致 `1003` 关闭）。 |
| WS 任一侧关闭、出错或插件卸载 | 双向关闭两侧连接并从活跃桥接集合移除；`dispose()` 关闭所有桥接与 `WebSocketServer`，确保卸载达到静默。 |

## 源码与测试入口

- 路由注册：[webServer 插件](../../src/host/webServer/plugin.ts)、[连接鉴权适配](../../src/host/webServer/connection-trust.ts)
- 代理与隧道实现：[Viewer 同源代理](../../src/host/webServer/viewer-proxy.ts)、[桌面端传输配置](../../src/viewer-app/core/desktop-transport.ts)
- 单元测试：[Viewer 传输测试](../../test/unit/viewer-transport.test.ts)
- 集成测试：[Viewer 同源代理集成测试](../../test/integration/viewer-proxy.test.ts)、[Host 集成测试](../../test/integration/host.test.ts)
