![Univer × DeepSeek](docs/assets/readme/univer-deepseek-banner.png)

# DSH × Univer Office

> 为 DeepSeek Harness 打造一个真正的办公环境。
>
> Univer Office 插件将电子表格、文档、幻灯片、画布、多维表格等汇聚到同一个运行时——数据互联、修改经过校验、变更按版本管理，并以隔离工作树支持多 Agent 协作。

[English](README.md) · 简体中文

[![npm](https://img.shields.io/npm/v/dsh-univer-office)](https://www.npmjs.com/package/dsh-univer-office)
[![Node.js](https://img.shields.io/badge/Node.js-%5E24.22.3%20%7C%7C%20%3E%3D26.13.1-339933?logo=node.js&logoColor=white)](package.json)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

`dsh-univer-office` 是 DeepSeek Harness（DSH）的 Univer 办公插件。告诉 Agent 你想要什么，它可以创建和编辑电子表格、文档、演示文稿、多维表格与画布，也可以处理现有的 Excel、Word 和 PowerPoint 文件。所有修改都会经过校验，并留在会话中供你预览、确认或放弃。

安装后直接用自然语言描述目标即可。Agent 会完成创建、编辑和校验，你可以在会话中实时查看过程、审阅结果，并把电子表格导出为 Excel（`.xlsx`），或按需交付 Word（`.docx`）和 PowerPoint（`.pptx`）文件。

## 看看实际效果

[![播放 DSH × Univer Office 演示视频](docs/assets/readme/nike-presentation-demo.png)](https://www.youtube.com/watch?v=k-2zW_CMiew)

下面的电子表格由 Agent 根据自然语言要求创建，并在同一个会话中继续添加条件格式和图表。完成后可以直接预览、继续修改、合入当前版本或丢弃。

![在 DSH 会话中审阅带条件格式和图表的电子表格](docs/assets/readme/chart-and-formatting.png)

> **可以直接交付 Excel 文件：** 审阅完成后，让 Agent 将电子表格导出为 `.xlsx`，即可使用 Excel、WPS Office 等常见办公软件继续打开和编辑。

<details>
<summary>查看从提出需求到审阅结果的完整过程</summary>

### 1. 用自然语言描述任务

![要求 Agent 创建班级成绩表](docs/assets/readme/spreadsheet-request.png)

### 2. 修改过程中实时查看结果

![Agent 工作时显示实时电子表格浮窗](docs/assets/readme/live-worktree.png)

### 3. 在会话中确认或放弃修改

![任务完成后的电子表格审阅卡片](docs/assets/readme/review-result.png)

</details>

### 从一句话生成可交付的演示文稿

Agent 可以根据主题、受众、页数、内容结构和视觉要求生成完整演示文稿，在制作过程中逐页检查内容与布局，并把结果留在会话中审阅。

![在 DSH 会话中审阅冒泡排序教学演示文稿](docs/assets/readme/presentation-review.png)

> **可以直接交付 PowerPoint 文件：** 审阅完成后，让 Agent 将演示文稿导出为 `.pptx`，即可使用 PowerPoint、WPS Office 等常见办公软件继续播放和编辑。

<details>
<summary>查看演示文稿从需求到成品的制作过程</summary>

#### 1. 说明主题、受众和页面要求

![要求 Agent 创建冒泡排序教学演示文稿](docs/assets/readme/presentation-request.png)

#### 2. 制作过程中实时查看和校验页面

![Agent 制作演示文稿时显示实时预览窗口](docs/assets/readme/presentation-live.png)

</details>

## 你可以让它做什么

- **分析和制作表格**：读取或创建 Excel 数据，清洗字段，编写公式，设置格式、数据验证和条件格式，创建表格、图表、透视表、筛选器、迷你图与图片，最后导出为 `.xlsx`、`.csv` 或 `.tsv`。
- **撰写和排版文档**：创建段落、富文本、列表、任务、表格、图片、图表、页眉页脚、分页与页面布局。
- **创建和修改演示文稿**：从大纲生成整套幻灯片，重设计指定页面，编辑文字、形状、图片、表格、图表与转场，并检查越界、溢出和文本重叠。
- **搭建多维表格**：创建表、字段、记录和视图，使用公式字段、筛选、排序、分组及 Sheet 数据引用。
- **绘制可编辑画布**：创建形状、文本、连接线、图片、原生图表和流程图，并检查连接关系与布局。
- **组合多种内容**：一个 `.univer` 文件可以同时包含 Sheet、Doc、Slide、多维表格（Base）和 Board；公式或嵌入内容可以引用同一文件中的其他内容。
- **处理 Office 文件**：导入 `.xlsx`、`.csv`、`.tsv`、`.docx`、`.pptx`，修改后按对应格式导出。
- **安全审阅 Agent 修改**：所有写入先进入隔离草稿。你可以实时预览差异，再选择确认或放弃，不会让 Agent 直接覆盖当前版本。
- **按语义比较 worktree 修改**：把草稿或已提交 worktree 从“查看”切换到“比较”，即可将 Sheet、Doc、Slide、Base 或 Board 与固定的主线版本或另一个活跃 worktree 并排审阅。

### 试试这些任务

```text
帮我做一个简单的工资计算表，包含员工、基本工资、奖金、扣款、应发工资和实发工资，自动计算汇总结果。

帮我做一个冒泡排序的幻灯片课件，用 6 页讲清楚原理、逐轮比较过程、伪代码和复杂度，每页完成布局检查。

帮我创建一份正式的项目周报文档，包含执行摘要、本周进展、风险表、下周计划和页眉页脚，最后导出 docx。

创建一个客户跟进多维表格，包含公司、联系人、阶段、预计金额和下次行动，并提供按阶段分组的视图。

在同一个 .univer 文件里创建销售数据 Sheet 和汇报 Slide，让 Slide 图表引用 Sheet 数据。
```

## 能力一览

| 内容类型 | 创建与编辑 | 校验与审阅 | 导入 | 导出 |
| --- | --- | --- | --- | --- |
| Sheet | 单元格、公式、样式、表格、图表、透视表、筛选、验证、图片等 | 结构化范围检查、公式重算、截图、PDF 打印、实时预览 | `.xlsx` `.csv` `.tsv` | `.xlsx` `.csv` `.tsv` |
| Doc | 段落、富文本、列表、任务、表格、图片、图表、页眉页脚、分页 | 文档结构回读、逐页截图、PDF 打印、实时预览 | `.docx` | `.docx` |
| Slide | 页面、文字、形状、图片、表格、图表、SVG 布局、转场 | 结构检查、布局检查、截图、PDF 打印、实时预览 | `.pptx` | `.pptx` |
| 多维表格（Base） | 表、字段、记录、视图、公式字段、筛选、排序、分组 | 结构化数据检查、工作台截图、实时预览 | — | `.xlsx` `.csv` `.tsv` |
| Board | 形状、文字、连接线、图片、原生图表、自动布线 | 元素分析、截图、PDF 打印、实时预览 | — | — |

所有类型都支持隔离草稿、并排语义比较、审阅、继续修改、确认或放弃。多维表格和 Board 支持结构校验；Board 暂不支持文件导出。

## 3 分钟上手

### 1. 安装插件

要求 DeepSeek Harness 版本满足 `^0.3.0-rc.1 || ^0.4.0-alpha.1`（详见 [package.json](package.json) 的 `peerDependencies`），以及 Node.js `^24.22.3 || >=26.13.1`。

如果 DSH 正在运行，先在启动它的终端按 **Ctrl+C** 停止进程。运行中可以执行安装命令，但当前 DSH 进程不会自动加载新插件。

从 npm 安装插件：

```sh
dsh plugin --profile web add dsh-univer-office
```

安装完成后重新启动 DSH：

```sh
dsh web
```

DSH 启动成功后，在已有的 DeepSeek Harness 浏览器页面按 **Cmd+R / Ctrl+R** 刷新。

### 2. 直接描述需求

```text
帮我生成一个月度支出表格，包含日期、分类、金额和合计，并填入几条示例数据。
```

### 3. 在会话中审阅

- Agent 工作时按文件显示实时浮窗，最多同时显示三个。浮窗内隐藏编辑功能区（Ribbon）。可以折叠单个浮窗，也可以点 × 在本会话中关闭该文件的实时浮窗。浮窗和全屏审阅卡片会避开桌面标题栏。
- 审阅卡片会保留在会话里，之后仍可折叠或全屏打开。全屏不受对话容器的布局限制，原位置保留卡片占位，切换时不重新加载 Viewer，按 Esc 可退出。
- 继续修改、确认或放弃都可直接在卡片内的 Univer 页面完成。

## 工作方式

1. 描述目标，并提供需要处理的源文件。
2. Agent 创建隔离草稿，在其中编辑 Univer 内容。
3. 通过实时预览查看结果，并继续提出修改要求。
4. 确认结果后更新当前版本，或放弃草稿而不影响当前版本。

确认和放弃都必须由用户明确提出。

## 内置工具

DSH 会自动选择这些工具，日常使用不需要手动调用。它们在加载任一内置 Univer 技能之后的下一步才披露给模型，也支持通过 `/univer` 或 `/univer-sheet` 等命令直接加载技能，因此与 Office 内容无关的任务不会为它们付出 schema token。

| 工具 | 作用 |
| --- | --- |
| `univer_new` | 创建空 `.univer` 文件，不覆盖已有文件 |
| `univer_status` | 查看文件内容与草稿状态 |
| `univer_worktree` | 创建、提交、继续修改、确认或放弃隔离草稿 |
| `univer_unit` | 添加或删除 Sheet、Doc、Slide、多维表格或 Board 内容 |
| `univer_import` | 把 Office 文件导入 `.univer` 文件；docx 默认保留页面设置，`docType` 可选 traditional（默认）或 modern |
| `univer_inspect` | 读取文档结构或指定 Sheet 范围 |
| `univer_execute` | 通过 Univer API 读取或编辑内容 |
| `univer_export` | 导出 Sheet、Doc、Slide 或多维表格内容 |
| `univer_lint` | 检查 Slide 文字越界、溢出和重叠 |
| `univer_compile_svg` | 将 SVG 布局按文字度量添加到 Slide |
| `univer_screenshot` | 把支持的内容渲染为 PNG 图片供审阅 |
| `univer_print_pdf` | 把 Sheet、Doc、Slide 或 Board 打印为会话可写路径中的 PDF 文件 |
| `univer_api` | 按关键词查找插件内置的 Univer API 符号并查看精确引用 |
| `univer_resources` | 查找和使用内置图标、Logo、Emoji 与插画 |

## 预览与审阅体验

- **文件树按需预览**：在 DSH 文件树中点击 `.univer` 文件即可在右侧栏打开预览，与 `.docx`、`.xlsx`、`.pptx` 的内置预览一致。整个过程不需要 Agent 执行任何操作，关闭自动实时预览后依然可用。版本切换与 worktree 审阅在 Viewer 内完成；打开文件时若未指定目标且主线没有文档，默认进入第一个活跃 worktree。
- **从 DSH 自带 Office 预览进入 Univer**：在 DSH 自带预览中打开受支持的 Office 或分隔文本文件（如 `.docx`、`.xlsx`、`.pptx`、`.csv`）时，预览标题栏提供 **在 Univer 中编辑**。点击后，Host 将当前文件导入为**同目录下的新 `.univer` 副本**并放入独立草稿 worktree，随后在右侧栏的 Univer 标签页中打开；原文件不会被修改，已有 `.univer` 文件也不会被覆盖。这是 DSH 自带只读预览与 Univer 结构化编辑之间的交接入口，需要在拥有原生右侧栏的 DSH 中使用。
- **实时 Univer 窗口**：修改默认自动显示在可拖动、缩放、折叠和放大的窗口中。可在侧边栏“插件”页面的 **dsh-univer-office** 详情页关闭 **自动打开实时预览**，不影响会话审阅卡片和文件树预览。
- **会话审阅卡片**：每个修改过的 `.univer` 文件都有独立的预览卡片。可在插件设置中关闭 **在会话中显示审阅卡片** 让会话更紧凑；文件树预览与实时窗口由各自开关独立控制。
- **固定版本的 worktree 比较**：在草稿或已提交 worktree 中选择“比较”，可与主线或另一个活跃 worktree 对照。打开比较时会固定两侧版本，可逐项定位变更；任一侧继续更新后会显示刷新入口。
- **历史审阅**：草稿、已提交修改、确认和放弃结果都会保留在会话中。只有最近一次操作文件的回合卡片默认展开，更早的卡片默认折叠，展开时才加载预览。
- **多会话隔离**：每个 DSH 会话只展示属于自己的窗口、卡片和审阅状态。
- **中英文界面**：插件外壳和已打开的 Viewer 跟随 DSH 的界面语言。
- **导入、导出与打印**：在当前版本（主线）视图中，可通过 Univer Ribbon 导入 Office 文件、导出受支持的内容并打印。草稿和审阅预览不开放导入导出；Board 仅提供打印。
- **五类 Unit 版本历史**：当前版本的 Sheet、Doc、Slide、Base 和 Board 均可查看按时间聚合的历史。只读视图可以查看版本，可编辑视图可以显式恢复。

## 要求与限制

本地文件可以用相对于会话工作目录的路径或绝对路径。启用 DSH 沙箱策略时，工具可以读取工作区外 Host 可读的文件。`workspace-write` 只允许写入 DSH 的可写目录，包括工作区、支持的额外授权目录和平台临时目录。`read-only` 允许查询和检查，禁止编辑文档、导出和保存截图。`danger-full-access` 允许写入 Host 可写的位置。例如，源表放在相邻目录时，可以直接导入当前工作区的草稿。打开交互式 Viewer 需要对原文件有写权限。未加载沙箱策略服务的 Host 仍只允许访问会话工作区。

- DeepSeek Harness，以及 Node.js `^24.22.3 || >=26.13.1`。
- 文件树预览直接支持 DSH 自带右侧栏，无需额外插件；若已安装 `dsh-better-sidebar`（`>=0.19.0`），则会自动接入为它的 `.univer` 文件预览器。
- **在 Univer 中编辑**注册在 DSH 自带文档预览标题栏的 `sidebar.right.tab.document.actions` 插槽；只有当会话拥有原生右侧栏时才出现，且仅对 Univer 可导入的格式显示。导入需要会话具有目标目录的写权限；它不会把修改写回原 Office 文件，编辑完成后仍需导出为 `.docx`、`.xlsx` 或 `.pptx`。
- 打开旧版 `.univer` 时会原地升级到 v3，即使只是用 DSH 只读会话查询状态也会触发升级。Host 需要有权限在原文件旁保存备份，并在迁移和验证成功后替换原文件。升级失败时原文件保持不变。再次打开同一份未变化的文件时复用这份备份，不会再复制一份。
- 截图、PDF 打印、Slide 布局检查和 SVG 文字度量需要本机 Chromium 系浏览器。Chrome/Chromium 与 Microsoft Edge 会被自动探测；如需指定特定浏览器（例如安装在非标准路径的浏览器），可配置 `browserExecutablePath`（绝对路径）或设置 `UNIVER_RENDER_BROWSER` 环境变量。
- Slide 的母版、版式页和演讲者备注不在当前编辑范围内。
- Board 暂不支持文件导出。
- 启用内置任务指引时，插件会替换 DSH 自带的 `office`、`office-docx`、`office-xlsx` 和 `office-pptx` 技能，使 Word、Excel 和 PowerPoint 任务走 Univer，而不是 python-docx、openpyxl 或 python-pptx。DSH 的 LibreOffice Kit 技能（`office-render`、`office-recalculate` 和 `office-export-pdf`）保持可用。如需保留 DSH 原有技能，设置 `skills: false`。

## 配置

默认配置适合本地使用：服务由操作系统自动分配本地回环端口。如需定制，可设置以下插件选项：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `autoOpenLivePreview` | `true` | Agent 修改文件时自动打开实时预览浮窗 |
| `conversationReviewCards` | `true` | 在会话中为修改过的文件显示审阅卡片 |
| `gatewayPort` | `0` | 本地服务回环端口；`0` 由操作系统自动分配，正整数绑定指定端口 |
| `autoStartGateway` | `true` | 首次访问时自动启动服务 |
| `gatewayStartupTimeoutMs` | `10000` | 服务启动超时 |
| `gatewayRequestTimeoutMs` | `3000` | 状态读取超时 |
| `gatewayMutationTimeoutMs` | `60000` | 写操作超时 |
| `unitContentOperationTimeoutMs` | `120000` | 导入、导出、检查和执行超时 |
| `unitContentCommitTimeoutMs` | `5000` | 等待协作提交确认的超时时间，超时后通过 pull 复核 |
| `unitContentRuntimeMaxEntries` | `50` | 检查、执行和渲染可缓存的 Unit runtime 数上限。每个 Worker 最多承载 10 个 runtime。缓存全部占用时，请求新的 Unit 返回 `COLLABORATION_POOL_CAPACITY_EXCEEDED`。`0` 表示每次操作都启动新进程 |
| `unitContentRuntimeIdleTtlMs` | `300000` | 预热的 Unit runtime 空闲多久后退出 |
| `stateCacheTtlMs` | `1000` | 文件状态缓存的有效期 |
| `unitCacheTtlMs` | `5000` | worktree 变更 Unit 列表缓存的有效期 |
| `screenshotOperationTimeoutMs` | `120000` | 一次浏览器截图操作的总超时 |
| `printPdfOperationTimeoutMs` | `120000` | 一次浏览器 PDF 打印操作的总超时 |
| `screenshotMaxPages` | `30` | 一次 Doc 或 Slide 截图最多渲染的页数 |
| `screenshotMaxPixels` | `16777216` | 每张截图允许的最大像素数 |
| `browserExecutablePath` | 自动探测 | 截图、PDF 打印和 Slide 检查使用的浏览器可执行文件（非空绝对路径）；设置后优先于 `UNIVER_RENDER_BROWSER` |
| `resourceCacheRoot` | `$DSH_HOME/cache/dsh-univer-office/resources` | 下载 SVG 资源的持久缓存目录（非空绝对路径）；未设置 `DSH_HOME` 时使用 `~/.dsh` |
| `resourceDownloadTimeoutMs` | `15000` | 单个 SVG 资源下载超时 |
| `resourceOperationTimeoutMs` | `120000` | 一次资源库工具操作的总超时 |
| `tools` | `true` | 启用 Agent 编辑能力 |
| `skills` | `true` | 启用内置任务指引 |
| `activationSkills` | 全部内置技能 | 成功加载其中任一技能后，从下一步起披露全部 `univer_*` 工具。空数组表示无条件披露；`skills: false` 也隐含此行为 |
| `telemetry` | `true` | 发送匿名产品遥测 |

Viewer 页面、HTTP API 与 WebSocket 协作流量直接挂载在 DSH WebServer 同源入口上（`/univer-viewer/...` 与 `/uf/...`），Gateway 始终只监听 loopback，不对外暴露，如果反向代理会剥离 `/proxy/3080/` 等前缀，请从带末尾斜杠的目录地址打开 DSH。查看器、静态资源、HTTP 请求和 WebSocket 都会保留该前缀。每个浏览器请求均需通过 DSH 浏览器鉴权；Viewer 文档打开与 `/univer-api` 请求还会校验指定会话的文件权限，后续 `/uf` API 与 WebSocket 请求仅依赖 DSH 浏览器鉴权，因此已通过鉴权的浏览器可以访问 Host 进程有权访问的任意 `.univer` 文件。路由与信任边界细节见[Viewer 同源部署](docs/operations/viewer-same-origin.md)。

## 遥测

插件激活后默认发送匿名使用统计（不含文件内容与路径），发布包不声明 `postinstall` 脚本。设 `DO_NOT_TRACK=1` 或配置 `telemetry: false` 关闭遥测。

## 卸载

```sh
dsh plugin --profile web remove dsh-univer-office
```

## 开发

本项目是一个标准 [DSH bundle](https://github.com/deepseek-ai/deepseek-harness/blob/main/docs/user/develop/basic/publish.md)。Host 组合 Univer Service Provider、Tools Consumer、webServer Consumer 和 Skill Provider；插件自带 Gateway、Viewer、池化 Collaboration Runtime Worker、无头 Unit Content Worker 与 Render Machine。可以先读[架构总览与模块索引](docs/architecture.md)，了解各组件如何协作，再查阅对应的模块设计。

项目要求 Node.js `^24.22.3 || >=26.13.1` 和 `pnpm@11.23.0`。

```sh
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test
```

`.npmrc` 让 `@univerkit` scope 从 Univer 的 insider registry（`https://insider-npm-registry.univer.work/`）解析。该源对外公开，不需要账号或 token，主要用于访问 Univer 的 insider 版本；正式版本推荐从 npm 下载安装。

## 官方包名

请只安装 `dsh-univer-office`。以下相似名称是本项目为防止仿冒而保留的 deprecated npm 占位包，不包含插件代码：

- `dsh-univer-plugin`
- `dsh-univer-office-suite`
- `dsh-univer-suite`
- `univer-office-suite`
- `univer-office`

## 许可

[Apache-2.0](LICENSE)
