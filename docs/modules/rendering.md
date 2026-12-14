# 渲染与输出

渲染与输出能力由 Host 侧装配数据、Render Machine 在无头浏览器中执行渲染组成。Render Machine（`artifacts/render-machine/`）与 Viewer 共享 `render-preset` 插件集合，并通过同版本的 `@univer-cli/univer-render-page` 与 `@univer-cli/univer-render-runtime` 协议通信。

## 渲染源装配

在执行截图或 PDF 打印前，[RenderSourceOperations](../../src/host/provider/render-source-operations.ts) 负责为主 Unit 装配完整的离线渲染上下文：

1. 通过 [Unit 内容模块](unit-content.md)拉取目标 Unit 的 `render-source` 快照。
2. 解析快照中的外部公式引用（`UNIVER_EXTERNAL_REFERENCE_PLUGIN`），从同一 scope（主线或 worktree）加载依赖的 Sheet 或 Base Unit 快照（若依赖 Unit 类型非 Sheet/Base，返回 `SCREENSHOT_REFERENCE_UNIT_TYPE_UNSUPPORTED`）。
3. 解析嵌入资源引用（`UNIVER_EMBED_RESOURCE_PLUGIN`），加载同 scope 内的子 Unit 快照。
4. 调用 `resolveUnitScreenshotImageAssets` 从 Gateway 拉取授权的嵌入图片字节，拼装为自包含的 `UniverRenderUnit`。

## 支持的渲染操作

| 操作 | 支持范围 | 输入与输出契约 |
| --- | --- | --- |
| Slide 布局检查（`lintUnitLayout`） | 仅 Slide（其他类型返回 `UNIT_LAYOUT_LINT_TYPE_UNSUPPORTED`） | 对指定页面执行真实浏览器布局，返回越界、溢出与重叠报告，不产出图片文件 |
| Slide SVG 编译（`compileSvg`） | Slide | 按会话读权限以 `realpath` 读取 SVG 及其引用本地资源，在无头浏览器中完成逐行文本度量并编译为 Facade 程序，由 Provider 提交到显式 `draft` worktree 的目标页面 |
| PNG 截图（`screenshotUnit`） | Sheet、Doc、Slide、Base、Board | 支持 Sheet A1 范围、Doc/Slide 指定页、Slide 联系表及 Board 区域/元素聚焦；受 `screenshotMaxPages`（默认 `30`）与 `screenshotMaxPixels`（默认 `16777216`）限制，PNG 写入会话可写目录 |
| PDF 打印（`printUnitPdf`） | Sheet、Doc、Slide、Board（Base 返回 `UNIT_PRINT_PDF_TYPE_UNSUPPORTED`） | 输出路径必须以 `.pdf` 结尾（否则返回 `UNIT_PRINT_PDF_OUTPUT_INVALID`）且通过会话写权限校验 |

底层 SDK 错误由 `renderError` 统一映射为带前缀的稳定 `UniverError` 错误码：`UNIVER_RENDER_*`、`UNIT_LAYOUT_LINT_*`、`UNIT_PRINT_PDF_*`、`SCREENSHOT_*` 与 `SVG_FACADE_*`。

## 浏览器探测与隔离清理

- **浏览器解析优先级**：`browserExecutablePath` 插件配置 > `UNIVER_RENDER_BROWSER` 环境变量 > 运行时自动探测本机 Chrome / Chromium / Microsoft Edge。缺失浏览器时返回 `UNIVER_RENDER_BROWSER_UNAVAILABLE`。
- **临时配置目录隔离**：`build:lib` 将渲染运行时内的 `puppeteer-core` 启动入口重定向至 [render-browser.ts](../../src/host/provider/render-browser.ts)。每次启动创建独立临时目录（`univer-render-profile-*`）；浏览器关闭或进程退出后，Host 启动独立子进程删除该目录（超时 `8000` ms 后 `SIGKILL`），避免 Windows 文件锁导致 `browser.close()` 卡死。清理失败或超时仅发出 `UNIVER_RENDER_PROFILE_CLEANUP_FAILED` 警告，不吞掉原有渲染结果或错误。

## 截图附件与视觉验证约束

`univer_screenshot` 与各工具一并注册在共享注册表，供每个 Agent 的工具集引用（见[Agent 工具与技能](agent-integration.md)）：

- 执行前检查当前模型的图片输入能力与 DSH 附件存储可用性；部署没有附件服务时返回结构化错误。
- 读取生成的 PNG 写入 DSH 附件前，再次校验实际输出文件路径的会话授权，并在结构化结果中保留图片尺寸、路径元数据与持久 `attachmentId`。
- 只有真正经由图片附件检查过的页面才构成视觉验证结论；结构化回读与 Slide 布局检查分别用于数据与排版校验，不能替代像素级审查。

## 源码与测试入口

- 渲染操作与源装配：[render-operations.ts](../../src/host/provider/render-operations.ts)、[render-source-operations.ts](../../src/host/provider/render-source-operations.ts)、[render-browser.ts](../../src/host/provider/render-browser.ts)
- 无头渲染页与工具定义：[src/render-machine/main.ts](../../src/render-machine/main.ts)、[tools/definitions/screenshot.ts](../../src/host/tools/definitions/screenshot.ts)、[tools/definitions/print-pdf.ts](../../src/host/tools/definitions/print-pdf.ts)
- 集成测试：[渲染集成测试](../../test/integration/render.test.ts)
