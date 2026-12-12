# SVG 资源库

Provider 基于随包 manifest（`@univerjs-pro/cli-assets/manifest.json`）与 `@univer-cli/resource-library` 构建多 registry 的 SVG 资源库，通过 `univer_resources` 工具为 Slide 等创作工作流提供图标、Logo、Emoji 与插画检索、读取和导出能力。

## 操作契约

[ResourceOperations](../../src/host/provider/resource-operations.ts) 暴露 5 类操作：

| Action | 作用 | 说明 |
| --- | --- | --- |
| `registries` | 列出所有可用 registry | 只读本地 manifest，不触发网络请求 |
| `find` | 按关键词（`queries`）、可选 `registries` 与 `limit` 检索资源 | 返回匹配的资源 handle 与元数据 |
| `read` | 按 `handle` 读取 SVG 内容 | 命中本地缓存直接返回，未命中时经 HTTPS 下载并写入缓存 |
| `export` | 按 `handles` 将 SVG 文件导出到目标目录 | 写入前、写入时、写入后均校验会话写权限 |
| `clear-cache` | 清空本地资源缓存目录 | 返回 `{ resourceCount, byteCount }` |

## 下载、缓存与安全边界

- **下载与取消**：通过 `HttpsResourceDownloader` 下载资源，合并工具级取消信号与单次下载超时 `resourceDownloadTimeoutMs`（默认 `15000` ms）；整体工具调用受 `resourceOperationTimeoutMs`（默认 `120000` ms）约束。
- **持久化缓存隔离**：缓存根目录由 `resourceCacheRoot` 指定（默认 `$DSH_HOME/cache/dsh-univer-office/resources`，`DSH_HOME` 未设置时回退 `~/.dsh`），启动时校验必须为非空绝对路径。工具返回结果不暴露内部缓存根路径。
- **三段导出写权限校验**：
  1. 调用底层 `library.export()` 前，对目标目录执行 `assertWritableOutput`。
  2. 底层输出回调写入每个文件前，对 `resolve(destination, filename)` 再次执行 `assertWritableOutput`（缺失会话 scope 时返回 `SESSION_SCOPE_UNAVAILABLE`）。
  3. 导出完成后，对每个实际落盘文件路径并发执行 `assertWritableFile` 复核。
- **错误码映射**：底层 `ResourceLibraryError` 的 `code` 统一转为大写下划线格式（例如 `not-found` → `NOT_FOUND`）并封装为 `UniverError`。

## 源码与测试入口

- 实现与工具定义：[resource-operations.ts](../../src/host/provider/resource-operations.ts)、[tools/definitions/resources.ts](../../src/host/tools/definitions/resources.ts)
- 集成测试：[Unit 内容与资源库测试](../../test/integration/unit-content.test.ts)
