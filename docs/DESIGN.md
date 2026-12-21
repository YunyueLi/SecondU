---
name: SecondU Desktop
description: 以可追溯个人认知推进具体任务的本机桌面工作台
colors:
  surface: "var(--color-surface)"
  surface-secondary: "var(--color-surface-secondary)"
  surface-tertiary: "var(--color-surface-tertiary)"
  text: "var(--color-text)"
  text-secondary: "var(--color-text-secondary)"
  border: "var(--color-border)"
  border-subtle: "var(--color-border-subtle)"
typography:
  page-title:
    fontFamily: "var(--font-sans)"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.35
  welcome:
    fontFamily: "var(--font-sans)"
    fontSize: "30px"
    fontWeight: 550
    lineHeight: 1.4
  body:
    fontFamily: "var(--font-sans)"
    fontSize: "14px"
    lineHeight: 1.75
  section-title:
    fontFamily: "var(--font-sans)"
    fontSize: "16px"
  label:
    fontFamily: "var(--font-sans)"
    fontSize: "14px"
  caption:
    fontFamily: "var(--font-sans)"
    fontSize: "13px"
  meta:
    fontFamily: "var(--font-sans)"
    fontSize: "12px"
  composer:
    fontFamily: "var(--font-sans)"
    fontSize: "16px"
    lineHeight: "24px"
rounded:
  control: "8px"
  panel: "12px"
  dialog-base-token: "16px"
  dialog-desktop: "16px"
  dialog-settings: "14px"
  composer-compact: "30px"
  composer-expanded: "24px"
spacing:
  step-1: "4px"
  step-2: "8px"
  step-3: "12px"
  step-4: "16px"
  step-5: "24px"
  step-6: "32px"
  step-7: "40px"
  step-8: "48px"
---

# SecondU 桌面设计规范

## Overview

**让个人背景、正在进行的工作和可编辑成果始终有清楚的位置。** 界面采用中性底色、克制导航与适合连续阅读的正文；信息层级依靠排版、留白、分隔和交互状态建立。任务以连续对话推进，资料按其自身结构呈现。

SecondU 直接使用 **OpenAI 公开的 `@openai/apps-sdk-ui` 0.2.2** 作为基础设计 tokens、React 控件与样式体系（上游仓库：[openai/apps-sdk-ui](https://github.com/openai/apps-sdk-ui)），在此之上构建本地桌面工作台、认知图谱、时间轴与多格式成果面板。

### 文档层次说明

| 层次 | 含义 | 使用方式 |
|---|---|---|
| **标准** | 新增或修改界面时应遵循的规则 | 作为实现与代码审查依据。 |
| **实施** | 当前源码中实际生效的样式、控件与数值 | 反映工作区现状，供对照与维护。 |
| **待验收** | 需在真实浏览器或原生窗口中实测确认的交互与视觉项 | 验证结果按版本记录于 [DEVELOPMENT.md](DEVELOPMENT.md) 与 [ITERATION.md](ITERATION.md)。 |

本规范对应以下核心源码：[PRODUCT.md](PRODUCT.md)、[产品 tokens](../src/design-system/tokens.css)、[全局样式](../src/styles.css)、[桌面覆盖样式](../src/desktop-refinement.css)、[页面布局](../src/design-system/page-layout.css)、[设置样式](../src/settings.css)、[通用组合](../src/components.tsx)、[主壳](../src/App.tsx) 与 [组件目录](../src/ComponentCatalogue.tsx)，依赖版本见 [package.json](../package.json)。

文首 YAML 摘录核心角色与基础取值。产品尺度由 `src/design-system/tokens.css` 统一定义，具体容器的最终尺寸同时受桌面及业务样式层叠影响（部分局部数值仍保留按容器微调）。修改尺度时先更新样式源码，再同步更新本规范，保持单一事实来源。

## Colors

### 中性层级

| 角色 | 使用 token | 标准与当前实施 |
|---|---|---|
| 主工作表面 | `--color-surface` | 主内容、任务对话、文稿正文；保持连续阅读空间。 |
| 次级表面 | `--color-surface-secondary` | 侧栏、用户消息、来源原文区域、成果工具栏；表明所属区域，不表示禁用。 |
| 局部区分 | `--color-surface-tertiary` | 头像底、较轻的选中或辅助层；不能用它代替明确的 selected 语义。 |
| 主文字 | `--color-text` | 正文、标题、关键动作与焦点。 |
| 次级文字 | `--color-text-secondary` | 日期、解释、角色、来源提示；仍须达到相应可读性目标。 |
| 弱分隔 | `--color-border-subtle` | 连续列表、壳体、工具栏分区。 |
| 显式边界 | `--color-border` | 输入边界、需要成组的面板、审批、图谱线条。 |

当前兼容别名 `--color-background-primary/secondary/tertiary` 分别指向三个 surface token；`--color-text-primary` 指向 `--color-text`。认知页面沿用这些别名，不形成另一套主题。

产品层的 `--hither-color-canvas/inset/hover/line` 也分别引用 SDK 的主表面、次表面、三级表面和弱边界。这些是业务用途别名，不是另定义的品牌色；新增色彩仍应先选择官方语义。

**标准：** 主操作使用官方 `Button color="primary"`，次级操作用 `secondary` 的 outline、ghost 或 soft 变体。错误与警示等语义色由官方 Alert/Badge 承担，正文区域保持中性底色。成功状态无需强行染绿，确认状态须附带明确文字说明。

链接按钮遵从同一规则：`ButtonLink` 的前景、背景、hover 与焦点样式由 SDK 的 color/variant 决定。禁止在未分层的全局 `a` 规则中写 `color: inherit`，以免覆盖 SDK 分层组件样式导致主按钮前景色异常；通用链接继承规则留在基础层，业务链接使用有作用域的类。

`--hither-accent` 是选中态、聚焦态和局部活动柔光共用的唯一强调色，提供七种预设（含多彩）与自定义 `#RRGGBB`。多彩在普通控件中使用高可读实色，在活动柔光中使用局部连续多彩渐变。错误、焦点、选中与连接状态均由独立文字、图标与语义属性明确表达。

**实施：** 主题通过 `html[data-theme]` 切换，支持 `light`、`dark`、`system`（跟随系统偏好）。选中文字使用主文字与三级表面。原始 HTML 成果的 iframe 保持独立白色文档表面，以还原导入文档原始外观。

**对比度目标：** 浅色与深色主题下普通文字对比度目标 ≥ 4.5∶1，大字号文字与关键控件边界/图形目标 ≥ 3∶1，实测以渲染后的计算色为准。禁用态须与可操作状态明显区分，错误与确认状态同时提供文字或图标提示。

## Typography

统一使用 `var(--font-sans)`；代码、路径和源码编辑使用 `var(--font-mono)`。字栈沿用官方包默认回退顺序（系统 sans、Apple 系统字体、Segoe UI、Noto Sans 与系统等宽字体），全站不混用装饰字体。

实际产品字号入口为 `--hither-font-body: 14px`、`--hither-font-label: 14px`、`--hither-font-caption: 13px`、`--hither-font-meta: 12px`、`--hither-font-page-title: 24px`、`--hither-font-section-title: 16px`。新增相同角色直接使用这些变量；欢迎标题、正文内标题和输入字号等少量特殊角色仍按下表处理。

| 用途 | 默认取值 | 应用规则 |
| --- | --- | --- |
| 页面主标题 | `--hither-font-page-title`，24px | 全页唯一主标题；不能当作表单标签。 |
| 设置窗口标题 | `--hither-font-settings-title`，17px / 1.35，550 | 设置与 Agent 详情共用。 |
| 设置内容标题 | `--hither-font-settings-heading`，18px / 1.4，550 | 每个设置页的内容标题。 |
| 普通区块标题 | `--hither-font-section-title`，16px / 1.5，550 | 页面内的下一级分组。 |
| 正文、表单标签、按钮、选中值、页签 | `--hither-font-body` / `label` / `form`，14px | 配置页面不得使用 11–12px 的元信息字号；页签保持单行。 |
| 次级说明、字段提示 | `--hither-font-caption`，13px / 1.7 | 补充说明当前控件或对象。 |
| 时间、版本、次要计数 | `--hither-font-meta`，12px / 1.6 | 仅用于元信息。授权说明、错误和操作按钮不使用该角色。 |

### 设置与 Agent 详情的共同基准

设置页的既有字号层级作为全部配置页面的基准。各配置表面严格按文字角色复用现有尺度，不随窗口尺寸整体放大或为窄屏强行缩字号。

运行时基础来源是 `src/design-system/tokens.css`，配置表面共用 `src/design-system/settings-type-scale.css` 的 `settings-type-scale` 类。设置、Agent 详情和群聊配置共用同一套表单文字角色，直接读取现有 token 而不覆写用户的外观字号选择。设置窗口与 Agent 详情桌面上限为 900×640，标题、页签与底部操作固定，内容区独立滚动；简单确认框按内容自适应高度。

组件库 `#components` 同时展示基础文字角色与“设置／Agent 详情”同尺度示例（`src/catalogue/SettingsScaleExample.tsx`），直接复用实际 `Field`、`Input`、`Button` 控件，便于在中英文与窄屏下核对计算字号与可读性。

中文以自然句段建立阅读节奏，正文可使用列表与表格，避免将连续说明拆成零碎标签墙。桌面任务与 Agent 对话的阅读主轴使用 `--hither-conversation-width: 768px`（通用阅读宽度变量 `--hither-reading-width: 740px` 仍供常规文稿使用）；文稿约 70ch，认知条目约 70–75ch。长链接、文件名与连续英文字符允许断行，原文显示保留换行；大表格与代码块支持局部横向滚动，整页保持无横向溢出。

## Layout

元信息禁止使用中点、圆点串联成一长行。模型、阶段、人数等不同维度使用有标签的独立字段；相关文件种类和大小使用对齐与间距区分。原始文稿及用户历史消息保留其内容，不为界面规范改写证据。

### 间距与壳体

官方包的 spacing 基础为 4px；产品层已定义 `--hither-space-1` 至 `--hither-space-8`，依次为 **4、8、12、16、24、32、40、48px**。4/8 为紧密关联，12/16 为控件与短内容，24 为面板内距和段落组，32/40/48 为较大分区。新增同类布局直接使用这些 tokens。现有 18、20、21、26 等局部光学校正仍存在，不把它们误写成已消除或另一套通用刻度；新例外应有明确的对齐理由。

| 区域 | 当前实施 | 复用标准 |
|---|---|---|
| 桌面壳 | `100dvh`，侧栏与主工作区并列 | 保留各区域的独立滚动，输入栏不随长对话消失。 |
| 侧栏 | 常态 232px，≤1200px 时 216px | 导航、近期任务、空间身份分组；折叠应增加工作空间。 |
| 顶栏 | 桌面覆盖后 52px；基础声明为 56px | 页面/任务标题、导航开关、本机入口；窄屏页面可以把导航放入自身标题行。 |
| 原生拖动区 | 顶部 30px | 与窗口控制、导航点击区分离；不能覆盖有效点击目标。 |
| 页面内容 | 共用布局上限 `--page-content-width: 1240px` | 一般页面和非沉浸式认知页面复用；具体阅读段落另限行长。 |
| 任务阅读 | 桌面 `--hither-conversation-width: 768px` | 以一条阅读主轴呈现消息、来源、审批和成果入口。 |
| 输入外框 | 桌面与对话共同上限 768px；首页置于欢迎区 | 保持与对话对齐；上下文与角色属于当前任务选择。 |
| 成果并栏 | `clamp(400px,43%,640px)`；≤1200px 时约 46%、最小 360px | 对话保留推进能力，成果可独立预览、编辑、看版本和关闭。 |

不把页面等同于整齐的卡片网格。认识、历史记录、关系和执行消息应分别采用阅读列表、时间轴、图谱加详情、连续对话等结构。所有新结构继续使用同一套控件和 token。

设置页通过分组、留白和字段关联建立密度：`.settings-form` 字段组间距为 18px，设置与组件目录中的 `.form-field` 标签、控件及提示间距为 6px，不再叠加通用 Field 外边距。面板标题后直接呈现配置项，限制、风险与填写说明紧邻对应字段放置。

组件目录按“分类 → 示例名称与规则 → 真实控件”组织，导航及示例名称使用 14px 标签、说明使用 13px、实现名称与计数使用 12px。示例行默认上下留白 24px，以分组标题分隔，不为每一行叠加边线或卡片。源码与业务页面必须引用相同组件；研究材质单独标明采用范围。

### 响应与导航

| 当前断点 | 已有代码行为 | 必须继续验收的边界 |
|---|---|---|
| ≤1200px | 缩小侧栏及页面边距，调整成果比例 | 长标题、两栏输入、较多工具按钮不挤压正文。 |
| ≤1000px | 成果成为右侧覆盖面板；组件目录导航移到上方，分类单行横向滚动 | 成果宽度最多 590px 或可用宽度；目录分类不挤成多行，搜索仍可达。 |
| ≤850px（认知） | 图谱与人物详情上下排，目标约束转单列 | 图谱仍有可用高度，人物列表始终可达。 |
| ≤800px（窗口） | 侧栏为 246px 抽屉，有遮罩；设置对话框距视口四边至少 16px | Escape、点击遮罩、焦点返回和背景键盘隔离逐项检查；不把这个断点写成设置分类重排条件。 |
| ≤730px（设置容器） | 桌面设置隐藏左侧分类，标题栏出现“当前分类＋下拉菜单” | 依据 `settings-workspace` 容器宽度；分类菜单项目至少 44px，不改成换行标签墙。 |
| ≤720px（组件目录） | 搜索与分类上下排列，示例名称与控件转为单列 | 分类继续单行横向滚动；长说明、宽控件和浮层可操作。 |
| ≤650px（认知） | 社交对话变单列，会话列表横向滚动；认知条目重排 | 长姓名、日期和来源标签不遮住操作。 |
| ≤560px | 首页上下文单列，欢迎区和输入控件进一步收紧 | 发送、停止、模式选择不丢失；无需水平滚动整个页面。 |

上述为业务层自定义断点（独立于 SDK 内置 Tailwind 断点）。页面框架另在 1080/760/420px 调整边距，设置表单在自身容器 ≤440px 时转为单列；响应式编排应区分窗口宽度与组件容器宽度。`body` 最小宽度为 320px，窄屏验证覆盖 320、360、390px 视口。

**实施：** 桌面侧栏折叠状态持久化至本机 `localStorage`（`hither.sidebarCollapsed`），重开窗口自动恢复；存储不可用时仍允许当前会话切换。窄屏抽屉状态独立于桌面折叠偏好。主题设置同样本地持久化。成果栏宽度通过固定断点与展开开关切换。

## Elevation & Depth

基础工作表面通过底色与细边界区分，主要内容保持扁平；离开文档平面的临时浮层才使用遮罩或轻阴影。

- **当前实施：** 首页输入层带轻投影；弹窗基础样式采用官方 `--shadow-xl`，桌面覆盖采用 `--hither-float-shadow`；窄屏成果覆盖层带向左轻阴影。
- **标准：** Modal 遮罩表达交互层级；Popover、Select 菜单通过独立 Radix portal 层级置于弹窗上方，避免被对话框遮挡。
- **检查重点：** 多层菜单、抽屉、成果面板与原生拖动区同时出现时的堆叠层级、关闭顺序与键盘焦点隔离。

## Motion

动效用于表达正在进行的活动、交互反馈与内容过渡，静态页面保持安静。状态默认由清晰文字与稳定轮廓传达，循环光效仅施加于确认执行中的局部载体；完成、失败、停止、等待批准、等待输入与排队状态均立即关闭执行光效。

### 效果分类与采用边界

组件目录的[动效示例](../src/catalogue/MotionExamples.tsx)涵盖七类光效研究样本。现行输入框执行态采用**环境柔光**方案，早期沿边光束（SVG 24 层拖尾与 conic 细环）已归档为设计演进历史。

| 家族 | 视觉与行为 | SecondU 采用范围 |
|---|---|---|
| 输入框环境柔光（现行） | 稳定表面与基础边框，周围和内侧低透明色光缓慢交替增强、减弱 | 以弥散色区与轻微呼吸表达真实运行态，颜色跟随唯一强调色；支持浅色、深色、320px 窄屏、减少动态效果、关闭及完成即停。 |
| 沿边光束（Border beam） | 孤立光头及尾迹沿边缘移动 | 已弃用（早期摘要徽标、24 层 SVG 拖尾与 conic 细环保留为研究记录）。 |
| 整圈光晕（Perimeter aura） | 连续边缘加柔和外围光 | 仅作为组件目录研究样本。 |
| 渐变轮廓（Gradient border） | 色彩沿轮廓静态分布 | 仅作为组件目录研究样本。 |
| 指针聚光（Pointer spotlight） | 局部亮区随指针位置移动，离开后消退 | 仅作为组件目录交互研究样本；亮区半径限制在 28–68px，每帧最多更新一次局部样式，键盘聚焦时居中静止并保留独立焦点环。 |
| 内容占位扫光（Skeleton shimmer） | 亮带穿过结构化占位区域 | 仅作为组件目录研究样本；用于首次加载未知内容，已有内容刷新时保持旧内容可见，错误时切换为明确错误态。 |
| 镜面扫光（Specular sweep） | hover 或 focus 时单次划过 | 仅作为组件目录研究样本，不循环播放。 |
| 轮廓显现（Contour reveal） | 指针附近的轮廓局部显现，离开后退去 | 仅作为组件目录研究样本，独立于 selected 与 focus 状态。 |

运行任务以对话输入框为唯一柔光载体，任务摘要保留清晰的状态文字与过程信息，不在整段对话、全部消息或嵌套卡片上叠加循环光效。

### 输入框环境柔光的运行规则

现行输入框动效基于原参考视频 25.4—28.6 秒的画面复核确立：参考呈现稳定边框上的宽幅色光迁移与向表面内侧扩散的柔光，早期的 24 层 SVG 沿边拖尾与 conic 细环方案因偏离该视觉特征均已弃用。SecondU 采用三片低透明弥散色区在稳定轮廓附近缓慢交替呼吸，同时向输入框内侧柔和扩散，中央文字、按钮与底色保持稳定（详见[动效设计研究](research/2026-10-24-motion-design.md#4-对输入框光效的两次误判与重新复核)）。

[ActivityEdge](../src/design-system/ActivityEdge.tsx) 是纯装饰层组件，完全由调用方传入真实状态驱动，不触发请求、计时或进度计算。接受参数：`active`、`radius`、可选 `intensity`（`subtle` / `expressive`，`quiet` 为 `subtle` 的兼容别名）、仅用于目录对照的可选 `palette`（`theme` / `graphite` / `violet` / `teal` / `amber` / `spectrum`）以及 `paused`。默认 `inactive`，当 `active` 转为 `false` 时立即移除。

外观设置提供关闭、柔和、鲜明（`off` / `subtle` / `expressive`）三档，默认**多彩强调色 + 柔和**。颜色统一读取全局唯一强调色 `--hither-accent`（含多彩与自定义 `#RRGGBB`），当 `html[data-accent=spectrum]` 且未传显式 `palette` 时启用局部多彩柔光。选项与色值定义在[共享外观定义](../shared/appearance-options.mjs)。系统或应用级的“减少动态效果”始终优先生效。

[外观设置页](../src/AppearanceSettings.tsx)统一收口为单行强调色与光效档位选择，修改自动持久化并保留错误与未保存保护；多色效果对照集中在组件目录展示。

[AssistantWorkspace](../src/AssistantWorkspace.tsx) 与 [AgentWorkspace](../src/agents/AgentWorkspace.tsx) 通过 `isTaskActivityRunning` 复用 [isActivityModelRunning](../src/design-system/taskActivityModel.ts)，将真实执行态传入 [ComposerSurface](../src/composer/ComposerSurface.tsx)：仅当任务与模型均为 `running` 且无停止中、远端未确认或审批阻塞时启用柔光，示例消息修订不触发。[TaskActivity](../src/design-system/TaskActivity.tsx) 专注呈现状态文案与过程信息，不挂载该装饰层。

下表保留已弃用 conic 描边方案的历史参数以供回溯（不作为现行柔光规范）：

| token / 几何 | 旧方案值 | 当时约束 |
|---|---|---|
| `--hither-motion-fast` | 150ms | 简短反馈基础时长（侧栏等局部过渡另用 220ms）。 |
| `--hither-motion-activity-cycle` | 3.6s / 360°，linear | 恒定角速度循环（在非圆形边界上沿周长速度不均）。 |
| `--activity-edge-core-width` | subtle .75px / expressive 1px | 固定环形遮罩的中性细芯宽度。 |
| `--activity-edge-core-opacity` | subtle .45 / expressive .65 | 细芯读取主题文字色。 |
| `--activity-edge-halo-opacity` | subtle .16 / expressive .22 | 前端局部柔光读取强调色。 |
| 柔光范围 | 1.5px 环形材质、.8px blur，宿主外侧最多 3px 裁切区 | 限制局部融边范围。 |
| 容器圆角 | 调用者传入；输入框使用 `--composer-activity-radius` | 遮罩随宿主圆角与尺寸更新。 |

组件目录默认复用真实 `ComposerSurface`，在浅色与深色区域同步展示输入框（并支持切换宽面板与紧凑状态条），七类材质均提供浅深样本与暂停入口，目录内主题与色板切换仅影响局部预览。

技术参考：[@property](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@property)、[mask-composite](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/mask-composite)、[conic-gradient](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/gradient/conic-gradient)、[border-image](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/border-image)。

### 可访问性与生命周期

- 装饰层设置 `aria-hidden` 与 `pointer-events: none`，不截获点击、焦点或朗读；状态文字通过礼貌播报呈现，进度未知时不设置 `aria-valuenow`，也不将含交互按钮的卡片设为 `progressbar`（参考：[状态消息](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)、[progressbar](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/progressbar_role)）。
- 系统 `prefers-reduced-motion: reduce` 或应用 `data-motion="reduced"` 生效时停止流动并保留静态轮廓；外观选关闭时隐藏装饰层，真实状态文字始终可见。
- `forced-colors: active` 模式下使用系统 Highlight 静态描边并关闭柔光；焦点环由控件独立渲染，不被装饰层裁切。
- 目录循环样本提供暂停控制（符合 [WCAG 2.2.2 暂停、停止、隐藏](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) A 级，同时践行 [WCAG 2.3.3 交互动画](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) AAA 原则）。
- `ActivityEdge` 默认暂停，待收到可见性检测结果后启动；移出视口、标签页隐藏或手动暂停时冻结相位并在恢复后继续，卸载时清理观察器与监听。动效生命周期独立于后台任务状态。

### 性能与验收要点

弥散渐变、阴影与模糊的绘制开销取决于浏览器与硬件，需限制模糊面积并避免大范围常驻 `will-change`（参考：[动画性能指导](https://web.dev/articles/animations-guide)）；可见性控制避免逐帧 React 重渲染，并在后台或离屏时暂停。

视觉与性能验收覆盖浅色、深色、紧凑、展开与 320/390px 窄屏场景，检查完整明暗周期内的过渡平滑度、文字可读性、状态切换（启动到停止）、减少动态效果、强制颜色、离屏暂停与卸载重建。压力评估可对比 1、8、24 个实例的帧时间与重绘区域（60Hz 下单帧总预算约 16.7ms）。完整研究记录见[动效设计研究](research/2026-10-24-motion-design.md)。

## Shapes

业务面板以 12px 为基础，输入框和配置窗口按实际用途保留明确例外。已定义的基础 token 为 `--hither-radius-control: 8px`、`--hither-radius-panel: 12px`、`--hither-radius-dialog: 16px`、`--hither-radius-composer: 24px`；最终轮廓还需读取具体容器的覆盖规则。官方控件使用包本身的 radius 与变体，不能覆盖控件语义来强行统一所有外形。

| 形状 | 规则与实施范围 |
|---|---|
| 12px 面板 | 审批卡、成果入口、独立成果容器、认知分栏外框、约束和协作提示。 |
| 30px 紧凑 / 24px 展开 composer | 会话与手机保留各自的输入形态；桌面首页固定上方两行文本区、下方工具条，可见主表面 26px 圆角，窄屏 24px。首页外层透明，实际轮廓在 `.composer-main-layer`。权限随附件放在主表面底部；项目、文件、连接器、分身和本机入口放在下层。 |
| 含上下文栏的 composer | 普通会话直接包含上下文栏时为 25px，≤520px 时 22px；这是该结构的局部覆盖，不应另建一个全局圆角 token。 |
| 14px 设置与 Agent 详情 | 通过具体对话框选择器覆盖；桌面上限 900×640。 |
| 普通对话框 | 基础与桌面 `.app-dialog` 共同使用 `--hither-radius-dialog: 16px`；设置等专用容器的明确轮廓单独核对。 |
| 8px 控件/行 | 侧栏行、局部来源或代码背景等；官方控件自身仍遵从其 size、pill、variant API。 |
| 圆形 | 头像、图谱节点、少量图标主按钮；不将所有操作变成无文字圆点。 |

这是按职责划分的轮廓，不是把所有内容框都改成 12px。用户消息当前有非对称 20px 气泡，完整成果侧栏是直边分栏；聊天记录也有其消息轮廓。列表和时间轴可以只用分隔线，不为圆角而额外套卡片。

## Components

### 组件来源与复用边界

| 层次 | 当前基础 | 新增规则 |
|---|---|---|
| 公开基础组件 | 直接导入官方 Button/ButtonLink、Input、Textarea、Select、Checkbox、Switch、SegmentedControl、Badge、Alert、EmptyMessage、Indicator、Markdown、TextLink、Icon 等 | 优先查询已安装版本的导出与 props，直接复用官方组件。 |
| SecondU 通用组合 | `TaskBadge`、`ErrorNotice`、`Busy`、`Empty`、`PageHeading`、`Field`、`RichText`、`Dialog` | 跨页面复用，保持焦点、错误与空状态一致。 |
| SecondU 业务展示组件 | [TaskApproval](../src/design-system/TaskApproval.tsx)、[ArtifactCard](../src/design-system/ArtifactCard.tsx)、[SourcePill](../src/design-system/SourcePill.tsx) | 纯 UI 展示组件，业务页面与组件目录引用同一实现；请求、授权与持久化由外部回调处理。 |
| SecondU 活动装饰 | [ActivityEdge](../src/design-system/ActivityEdge.tsx) | 仅作真实运行态的视觉增强，由共享输入框与目录示例共用。 |
| 业务组合 | Composer、审批、认知条目与来源、记录对话、时间轴、关系图、二维码预览、成果编辑 | 共享同一套 token 与基础控件，按业务状态机驱动。 |

`Dialog`（自有 portal 与焦点管理，内部组合官方按钮）、关系图（SVG）、时间轴与业务布局均为 SecondU 在 SDK 基础上的自研组合；组件目录用于集中呈现应用实际采用的组件与状态。

### 品牌与连接器图标

品牌图标优先采用官方站点、开发者文档或官方发布页的原始 SVG。位图源像素尺寸至少达到 CSS 展示尺寸的 2 倍（如 32px 图标至少 64px 源图），禁止放大低清缩略图、重绘、改色或裁切品牌安全区。

每个图标记录来源页面、素材 URL、采集日期、格式、实际尺寸、viewBox（SVG）与 SHA-256，清单见[金融研究服务来源](../public/icons/connectors/finance-research-sources.json)和[金融账户来源](../public/icons/connectors/finance-account-icon-sources.json)。更新图标时在组件目录按原尺寸逐项检查浅色、深色、透明边缘、留白与视觉对齐；与名称同框时图标对辅助技术隐藏，由文字名称承担可访问标识。

### 通用状态矩阵

| 状态 | 标准 | 实施与待验收 |
|---|---|---|
| 默认 / hover | 主次明确；hover 只提示可操作，不承载唯一信息 | 官方控件和业务行已有样式；静态文本不能伪装成按钮。 |
| selected | 明确区分“已选择”和“鼠标经过”；保持文字和语义属性 | 导航用 `aria-current`，按钮/分段选择用 selected，图节点用 `aria-pressed`；跨主题需检查。 |
| focus | 键盘焦点持续可见，不只改极淡底色 | 当前全局按钮、链接及 summary 使用 2px 强调色混合轮廓、3px 偏移；组件目录另用主文字色，SDK 控件保留自身焦点规则。需检查实际对比、裁切和覆盖。 |
| disabled | 使用真实 disabled，说明不可用原因，不能只降低透明度 | 空输入、请求中、缺配置等已有禁用；新增状态须检查原因是否可见。 |
| loading / saving | 显示具体动作并抑制重复提交，保留用户输入 | Button loading、Busy/Indicator、成果保存状态已有实现；异步出错后应恢复操作。 |
| error | 在发生位置说明“什么没完成”和可采取的下一步 | ErrorNotice/Alert 已复用；不得用通用成功提示覆盖服务端失败、版本冲突或过时结果。 |
| empty / no results | 区分尚无资料、筛选为空、连接失败；给一项合适入口 | Empty/EmptyMessage 和列表空状态已使用；不能用同一“暂无数据”掩盖加载失败。 |
| stale / unsaved | 保留当前草稿，说明所见版本或旧缓存 | 成果有脏状态、版本冲突提示；断连显示上次内容与重试，不能伪装实时。 |

### 桌面业务模式

| 模式 | 用户必须看见的内容 | 当前实现与明确边界 |
|---|---|---|
| **任务与协作** | 连续对话、当前模式、状态、所选认知、分工、审批、成果；活动细节按需展开 | 本地演示与模型任务分开；角色输出带身份。多角色为顺序角色轮次，不用视觉动画暗示并行自治。 |
| **认知与证据** | 陈述、已确认/推断/待确认/已替代、来源入口、版本与修订原因 | 可纠正、查修订、用于任务。来源原文与认知判断分别呈现；历史任务显示本轮快照。来源摘录和完整原文不能混称。 |
| **社交对话** | 会话列表、参与人、原始消息、时间、关联来源与示例标记 | 当前是已保存记录浏览，不是正在给真实联系人发消息；不能使用“已送达”等未实现状态。 |
| **人生时间轴** | 日期、事件、关联人、来源和类别 | 日期轴服务检索和回忆，不用装饰性成就徽章替代事实；窄屏保持日期与内容关联。 |
| **人物关系** | 图、可键盘操作的人物列表、选中人物详情、关系说明与证据 | 图节点和列表均能选择；线与位置不表示未经定义的亲密度或因果强度。需验收 SVG 与辅助技术的真实可访问性。 |
| **目标与当前生活** | 可推进目标、状态、期限、个人限制 | 目标列表和约束并置；“标记完成”是用户的明确操作，不能依据漂亮的计划自动完成目标。 |
| **助理与二维码** | 角色名称、分工、指令；导入预览与明确确认 | 支持名片导出及图片/文本解析，导入需经预览与确认；摄像头扫码在后续移动端接入。 |
| **单次审批** | 动作、范围、可展开细节、拒绝与“允许这一次” | 审批嵌入任务并留存处理历史，逐次确认且不自动勾选未来授权。 |
| **成果与反馈** | 预览/编辑/版本、保存状态、下载、与任务的关系；中断产物的待验收提示 | 支持 Markdown、代码、表格、图片、PDF、Office 与受限 HTML 预览，提供草稿恢复与版本冲突保护；保存、发布与外部验收各自分离。 |
| **设置与自动化** | 模型配置是否齐全、本机是否在线、测试范围；触发条件和最近任务 | 预设仅提供连接起点；文本测试检验连通性，工具与多模态按提供方分别验证；本机离线时如实展示离线状态。 |

### 键盘与辅助交互

**标准：** 全部主流程支持纯键盘操作。图标按钮具备可访问名称，表单控件关联明确 label，错误通过文本与语义提示清晰传达，加载与保存反馈采用礼貌状态播报。

**已实现能力：** 跳到主内容、导航 `aria-current`、关系节点 Enter/Space 操作、任务输入 Enter 发送与 Shift+Enter 换行（避开中文输入法组合态）、成果 Cmd/Ctrl+S 保存、Cmd/Ctrl+K 新建任务、Cmd/Ctrl+Shift+F 展开导航并聚焦搜索；`Dialog` 支持初始焦点、Tab 环绕、Escape 关闭、背景 inert、关闭后焦点恢复以及 Select portal 兼容。

**交互验收重点：** 折叠侧栏下搜索快捷键行为、窄屏抽屉与覆盖成果的焦点隔离、菜单与对话框的 Escape 层级顺序、图谱节点的辅助技术可读性、200% 缩放、中文输入法组合态，以及轮询刷新时的焦点与滚动稳定性。

紧凑桌面交互目标至少 24×24px，主要动作优先 36px 及以上，触摸场景目标约 44px；窄屏适配通过合理重排而非盲目缩小字号与按钮完成。

## Do's and Don'ts

### 持续维护规则

- **Do：** 直接使用官方语义 token 和导出控件，新业务组合同步补充可操作的组件目录示例；升级依赖时复核默认样式与交互。
- **Do：** 关键页面覆盖长内容、空数据、错误、加载与待用户确认状态，样式严格映射真实数据状态。
- **Do：** 保持来源、认知修订、任务快照与成果版本全程可追溯，示例资料持续显式标注。
- **Do：** 复用面板、紧凑及展开输入框轮廓、统一阅读宽度与中性层级，必要例外写明职责与作用域。
- **Do：** 动效严格绑定真实运行态并遵循减少动态效果偏好；品牌图标保留可追溯清单并按实际展示尺寸检查。
- **Don't：** 将主工作区改为指标卡片墙、绿色拼贴、装饰性渐变或割裂的多套视觉语言。
- **Don't：** 隐藏错误、草稿、拒绝、断连或中断状态以换取简化的演示外观。

### 视觉与交互验收矩阵

每次变更按受影响范围执行实测，记录代码版本、运行方式、主题、视口尺寸与结果（具体版本记录见 [DEVELOPMENT.md](DEVELOPMENT.md)）：

| 验收面 | 场景与通过条件 |
|---|---|
| 基础组件与状态 | 在组件目录与业务页检查默认、hover、selected、focus、disabled、loading、error、empty 状态一致性。 |
| 大桌面 / 双栏 | 1440×900 下检查侧栏展开/折叠、长对话与成果并栏、三种视图切换，无遮挡或重复滚动。 |
| 小桌面 / 覆盖成果 | 1024×768、900×700 下检查并栏与覆盖层切换，关闭后正确恢复原任务与草稿。 |
| 窄屏 | 390×844 及 320/360px 下检查导航抽屉、审批、图谱列表、QR、长文件名、表单与容器级设置菜单。 |
| 明暗主题 | 覆盖 light、dark 与 system 切换，确保文字与关键边界清晰可读。 |
| 键盘 / 输入法 | 覆盖 Tab/Shift+Tab、Enter/Space、Escape、Cmd/Ctrl+K/S、Cmd/Ctrl+Shift+F 与中文输入法组合态，无焦点陷阱。 |
| 可读性 / 动效 | 覆盖 200% 缩放、对比度、减少动态效果、长消息滚动稳定性。 |
| 活动柔光 / 研究材质 | 覆盖完整明暗周期、运行到停止切换、浅深主题、窄宽容器、减少动态效果、强制颜色、后台与离屏暂停。 |
| 品牌图标 / 链接按钮 | 32px 图标清晰度、透明边缘与明暗背景；SDK `ButtonLink` 主次变体前景、hover 与 focus。 |
| 状态真实性 | 缺密钥、连接失败、拒绝审批、服务退出、版本冲突、中断产物与待处理自动化。 |
| 原生窗口 | 拖动区与窗口控制、最小尺寸、焦点切换、重启恢复与离线字体资源。 |

## 可读性与灰阶规范

全局文字角色保持清晰层级：正文与标签 14px、辅助说明 13px、元信息 12px（元信息下限 12px，同时响应用户外观字号设置）；自动化表头采用 13px/500 正文色，避免用低透明度弱化正文或标签。

灰阶严格沿用官方 SDK 变量：浅色模式次要正文使用 `gray-600`、元信息使用 `gray-500`；深色模式分别使用 `gray-800` 与 `gray-700`，避免出现小于 12px 的固定像素说明文字。

### 相关页面入口

区块标题旁的时间轴、图谱等入口复用 `src/design-system/SectionLink.tsx`：官方 ButtonLink、secondary / outline / sm、14px 标签及右箭头。保留真正的链接语义和官方 hover/focus-visible 状态，不使用看起来像普通文字的裸链接。组件库“导航与浮层”包含同一组件的实例。

### 通信平台选择

导入记录、通信工具连接与组件库共用 `src/cognition/PlatformSelect.tsx`。触发器和选项都显示相同品牌图标，保留搜索与选中标记；菜单左对齐，宽 220px（最小 190px，最大 240px），不随整列输入框拉宽。平台名称来自同一映射，OpenClaw 的 `msteams` 复用 Teams 标识。新增平台字段必须调用该组件，不单独重建纯文本 Select。

### 首页推荐任务

首页推荐项与组件库共用 `src/design-system/SuggestionRow.tsx` 和 `RecommendationIcon`。任务语义与品牌来源集中在 `shared/recommendation-icons.ts`：28 种任务类型覆盖研究、写作、反馈、演示、旅行、家庭、健康、日程、预算、购物、编程、学习、求职、音乐、摄影、饮食、运动、阅读、邮件、会议、数据分析、翻译、设计、视频、归档、提醒、对话与文档；18 个应用品牌直接复用 `PlatformIcon` 的现有素材与署名，不另画品牌图标。

匹配顺序固定为：有效的显式 `app` → 有效的显式 `kind` → 内容中明确出现的应用品牌 → 中英文任务关键词 → 通用 Chat／Document。显式类型不被文案猜测覆盖；未知 `app`／`kind` 安全回退。英文关键词按词边界匹配；LINE、Signal、Matrix 等普通词不会单独触发品牌。解析函数只读取当前推荐文字的前 2000 字符，不调用模型、不联网、不保存文字。原 `feedback` → Chat、`trip` → Calendar、`presentation` → FilePresentation 映射继续有效。

前置图标保持 18px、图文间距 12px；整行保留链接、完整任务文字与右箭头。纯文本推荐可以直接省略 `kind`，由文字匹配；复杂 React 内容应传 `iconText`，已知应用或任务类型时显式传入 `app`／`kind`。图标本身隐藏于辅助技术，完整文字负责说明任务。组件库的「推荐图标目录」可筛选全部类型与品牌，并用同一个解析函数预览匹配结果与依据。

首页示例任务通过当前资料集的 `profile.exampleTaskIds` 选择，不写死中文任务 ID；无列表时使用前三个未归档、已完成的普通任务。


### 同类控件与配置表单

页面之间相同角色的控件使用相同的官方 API、尺寸和变体。普通 Button、Select、SegmentedControl 使用 SDK 默认轮廓，Input 保留官方输入框轮廓；业务页不得重定义整套 `--control-radius-*` 或用笼统选择器覆盖全部按钮。表格展开行、头像选择项等复合结构允许明确使用 `pill={false}`。窄屏导航行统一使用 40px 尺寸变量，纯图标按钮的宽高同时由该变量决定。

财务、Agent、项目、自动化编辑表单采用公共配置字号：标题 17px、字段 14px，标签与控件间距 6px；标准输入控件使用默认尺寸。配置 Dialog 的内边距为 24px，≤480px 为上下 20px、左右 16px，视口外边距交由公共 overlay 管理。桌面最大宽度由内容决定，不重复扣除窄屏边距。

菜单动作使用官方 Menu 的项目、分隔和键盘行为；紧凑窗口优先在同一菜单中列出相关动作，避免多级菜单超出视口。打开含自动聚焦输入的弹窗时，在子组件挂载前记录原触发点；关闭后恢复到该入口。实际修正与验收范围见[开发记录](DEVELOPMENT.md#2026-10-25-公共控件一致性修正)。


### 总览展示币种与原币筛选

财务总览以全部资产和已记录负债为统计范围。“显示币种”仅改变折算单位，使用共用 CurrencySelect 的国旗与代码入口，展开后显示完整币种名称。按账户原币缩小范围的操作放在账户或负债明细页，不得让该筛选改变总览的“总资产”。账户余额、交易和行情按各自明确标注的原币展示；汇率缺失必须显示待折算。

模型名称按输入框工具行的可用宽度显示，不使用固定字符数或固定窄宽度提前替换、截断。空间不足时允许视觉省略，菜单和辅助名称保持全文。


### 工作流与模型可视化

工作流沿用 ZCode 的确认卡、阶段依赖图、运行概览与详情侧栏层级，以 SecondU 的 SDK 组件与设计变量呈现。并行分工使用独立轨道，连线只表达实际依赖；长流程在图内横向浏览，不能造成页面整体溢出。阶段与成员不假定固定数量。

默认模型、成员覆盖与实际执行模型必须分开；运行后以节点模型快照为准。提供方标识与 Agent 头像在确认卡、详情、任务资料及对话中保持一致。操作记录作为工作流内层，可返回概览，不新增重复顶层导航。

流程保存保留分工、依赖、模型与并发。旧任务的数据、具体成果结论及输入文件不得自动成为新任务的材料；新任务通过对话生成方案并再次确认。团队文件的待复核状态不暗示任务中断。

### 专家会话与协作记录

专家私聊和群聊沿用 Apps SDK UI 颜色与字体：用户消息采用 `--color-text` 背景与反色文字，助理消息采用 `--color-surface-secondary`，气泡圆角 18px，窄屏 17px；助理头像为 24px，作者信息为 11px，普通消息间隔为 24px。用户姓名与头像无需每条重复显示，时间通过消息标题保留。消息列最多 760px，宽度与内边距只计算一次，避免窄屏出现双层缩进。

协作事件以较小的文字、成员头像和状态提示构成可点击行，归属于发起它的用户消息。主要成果直接跟随负责人答复；其余文件可以展开。协作详情用已保存的分派、回复和交接内容组成只读记录，完整流程图和工具执行在下一级可达。需要用户确认、补充或处理错误的内容继续明确展示。

桌面空输入保持紧凑圆润形态，长草稿与附件自然展开；窄分栏按实际容器宽度调整工具行，手机入口使用独立上下文工具面板。主对话和协作记录各自管理滚动，返回时恢复原位置；进入记录的短转场及活动指示遵循减少动态效果设置。
