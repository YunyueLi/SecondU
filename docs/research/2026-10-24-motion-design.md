# 2026-10-24 光效、动效与产品界面研究

**设计演进摘要**：输入框执行态光效曾先后尝试 24 层 SVG 沿边拖尾与 conic 细环，均因偏离目标视觉而弃用。重新复核参考原片后，现行实现采用稳定边框、周围及内侧低透明弥散柔光与轻微呼吸效果；颜色共用全局唯一强调色，仅在任务真实执行时启用。规范见 [DESIGN](../DESIGN.md)，版本演进见 [DEVELOPMENT](../DEVELOPMENT.md) 与 [ITERATION](../ITERATION.md)。

## 1. 研究范围与公开来源

研究起点为 Rofix 的设计拆解视频[《【英雄联盟 S16】世界赛“风起今朝”视觉设计包装拆解》](https://www.bilibili.com/video/BV1MqHw6GEx8/)，辅以逐秒抽帧、关键动作序列、画面文字与公开主源核对（本地视频采样规格为 640×360、30 fps，时长约 266.92 秒；本地离线研究素材与校验值保留于未跟踪目录，公开仓库仅保留可核查的一手链接与分析结论）。

### 官方归属与设计评论区分

| 来源 | 已确认内容 | 采用边界 |
| --- | --- | --- |
| [BUCK 官方项目](https://buck.co/work/riot-games-world-championships) | 长期沿用的赛事基础系统、响应式网格及 2025 年度表达（署名 2D Animation Lead Marco van der Vlag）。 | 借鉴“长期基础系统 + 年度表现层”的分层思路。 |
| [Tendril 官方 Worlds 2022 项目](https://tendril.studio/work/worlds2022/) | 2022 赛事身份、可编辑工具包、重组式动效与 Manuka Bold／Fraktion 字体组合。 | 用作跨年份设计演进的对照样本。 |
| [LoL Esports 2026 赛事说明](https://lolesports.com/en-GB/news/worlds-2026-primer) | 当年赛事背景与主题说明。 | 提供赛事背景语境。 |
| 视频内字体、AI 助手与作品评论 | 视频作者对样式趋势与观感的个人拆解。 | 保留为设计观察假设，未经第二主源确认的归属不作官方事实引用。 |
| [Apple Intelligence 介绍](https://www.apple.com/newsroom/2024/06/introducing-apple-intelligence-for-iphone-ipad-and-mac/) 与 [Google AI Mode 资料](https://publicpolicy.google/ai-mode-starter-kit/) | AI 助手的公开产品视觉参考。 | 用于比较活动焦点与界面边缘的层级关系。 |

## 2. 视频分章：从画面观察到产品取舍

时间以本机视频为准。这里提炼可复用的设计关系，完整画面和前后动作保留在本机阅读器。

| 时间 | 画面与评论主题 | 可用于 SecondU 的结论 | 不直接移植的内容 |
| --- | --- | --- | --- |
| 00:00—00:19 | 开场、赛事主题、BUCK 相关讨论。 | 先建立稳定的系统层，再讨论具有辨识度的表现层。 | 未核实的年度制作归属。 |
| 00:20—00:50 | 沿轮廓移动的亮段，与 AI 助手视觉类比。 | 活动可以集中在边界，保留正文的阅读空间；亮段长度、头尾关系和速度需要独立控制。 | 让所有卡片持续发光，或把一圈动画当作完成率。 |
| 00:51—01:08 | Marco、玻璃渐变及转播中的流光应用。 | 观察光与边界、遮罩、背景的组合；留意明暗背景下对比变化。 | 根据画面观感臆测渲染软件、着色器或性能。 |
| 01:09—01:51 | Compacta Pro Bold、Parabolica、网格、蓝青配色的讨论。 | 字体、网格和信息层级先于装饰；字号和密度应由阅读任务决定。 | 将视频字体识别当作已确认授权字体，或替换产品既有中英文字体体系。 |
| 01:52—02:19 | 蓝白字形、遮罩、负空间与形状重构。 | 状态切换应有稳定的对齐关系；局部显现不应导致主要内容跳动。 | 在正文和高频控件上采用字形变形、反复翻转或大幅遮挡。 |
| 02:20—02:35 | 分层、拉伸与伪 3D 文字。 | 在少量品牌展示中研究深度；把它与日常任务状态分开。 | 在列表、表单或数据表中复制厚重挤出文字。 |
| 02:36—03:10 | 徽记、扁平形状与轮廓高光。 | 亮区可以帮助辨识轮廓；柔光面积和峰值亮度要受控。 | 把全表面过曝当作材质细节，或用光效覆盖可读内容。 |
| 03:11—03:38 | 2025／2026 与 Tendril 2022 的跨年比较。 | 比较共同结构、变化范围和使用场景；避免只挑单帧贴图。 | 把不同年份、不同团队的贡献合并为同一套官方系统。 |
| 03:39—04:00 | 长期基础与年度表达。 | 产品基础控件、状态含义保持稳定；强调效果应是可撤回的局部层。 | 每次增加功能就更换标题、圆角、按钮或导航语言。 |
| 04:01—04:26 | 历史包装与结尾。 | 从连续画面核对节奏、进入和退出；静态截图只能确认其中一个时刻。 | 用一张截图证明整圈运动、停止、恢复或可访问性已经正确。 |

## 3. 七类相近光效的区别

分类依据是“光落在哪里、由什么触发、向使用者传达何种语义”，而不是组件命名中是否带有 glow、shine 或 shimmer。

| 家族 | 视觉与机制 | 合适用途 | 禁用或需额外处理的情形 | 当前采用 |
| --- | --- | --- | --- | --- |
| **沿边光束** Border beam | 独立光头及尾迹沿闭合轮廓运动；路径与角度驱动具有不同速度特征。 | 用途明确的局部引导或研究样本，须另行说明状态含义。 | 把视频中的任何“高光”都归入此类；等待、失败或未知状态仍暗示执行。 | 不再作为当前输入框方向。原 SVG 拖尾与 conic 细环均已否定；当前目标是稳定边框周围及内侧的弥散柔光，见第 4 节。 |
| **整圈光晕** Perimeter aura | 整条边缘持续可见，外围模糊形成柔光；可叠加清晰边线。 | 单个重点展示对象、品牌材质探索。 | 大面积表单、密集列表、所有选中项同时发光；柔光侵入文字或相邻控件。 | 目录中可暂停的缓慢呼吸样本。 |
| **渐变轮廓** Gradient border | 多色沿边界分布，通常用背景和遮罩保留边框，也可用 SVG；静态即可成立。 | 辨识某种展示材质或局部强调。 | 未配文字时承载成功、错误或权限含义；把旋转渐变误称为沿矩形匀速移动。 | 目录中的静态研究样本。 |
| **指针聚光** Pointer spotlight | 由指针位置更新径向亮区，光落在表面或局部边缘。 | 桌面上的可交互区域探索，配有独立键盘反馈。 | 仅悬停才能发现关键内容；触屏丢失入口；指针移动逐帧更新整页 React 状态。 | 目录局部光点，半径随容器限制在 28–68px，离开后淡出，正文和边界始终可用。 |
| **内容占位扫光** Skeleton shimmer | 按预期内容结构绘制占位形状，让亮带扫过占位区。 | 首次加载且能预知大致布局的异步内容。 | 已有内容的刷新反复清空成骨架；空数据、错误和权限拒绝仍无限扫光；用它表达执行进度。 | 目录包含加载、完成正文和重新加载切换；业务采用须对应真实加载状态。 |
| **镜面扫光** Specular sweep | 一条线性亮带划过表面或字形，模拟材质反射。 | 一次悬停或聚焦反馈、有限的品牌展示。 | 每张卡片自动无限循环、覆盖小字、暗示后台活动；强光闪烁。 | 目录样本，悬停或聚焦时单次播放。 |
| **轮廓显现** Contour reveal | 接近或聚焦时局部轮廓显现，离开后减弱；可由距离、角度和遮罩控制。 | 辅助辨识相邻可交互表面。 | 代替 focus-visible、隐藏必要分隔、触屏没有替代反馈。 | 目录样本，独立保留键盘焦点。 |

### 公开实现中容易混淆的细节

[MagicUI Border Beam](https://magicui.design/r/border-beam.json)用运动路径及 `offsetDistance` 驱动局部光束；[Shine Border](https://magicui.design/r/shine-border.json)使用放大的径向渐变背景往返移动，再用遮罩保留边框。这两者的空间行为不同。后者源码有减少动态效果相关的 `motion-safe` 限定，不能由此推定整个组件库的每项示例都具备相同处理。

[Neon Gradient Card](https://magicui.design/r/neon-gradient-card.json)组合清晰轮廓与模糊光晕，示例模糊量与宽度有关；直接用于宽面板会扩大重绘区域。[Magic Card](https://magicui.design/r/magic-card.json)的指针聚光和 [Glare Hover](https://magicui.design/r/glare-hover.json)的线性亮带也承担不同的交互含义。[Shimmer Button](https://magicui.design/r/shimmer-button.json)虽然名称含 shimmer，其实现包含边缘光点的旋转与横移，不能把它归为加载骨架。[Animated Shiny Text](https://magicui.design/r/animated-shiny-text.json)是裁切到字形的渐变移动；[Backlight](https://magicui.design/r/backlight.json)则使用 SVG 滤镜形成背光。

[Aceternity Glowing Effect](https://ui.aceternity.com/registry/glowing-effect.json)按指针方向与接近范围控制锥形遮罩，含 inactive zone 与 proximity 概念；它的[说明页](https://ui.aceternity.com/components/glowing-effect)自述为另一网站风格的复现，不能标成该网站的官方源码。[Card Spotlight](https://ui.aceternity.com/registry/card-spotlight.json)还引入 Canvas Reveal 与 Three.js 相关依赖，成本边界超出一层 CSS 径向渐变。[Hover Border Gradient](https://ui.aceternity.com/registry/hover-border-gradient.json)在未悬停时也会轮换方向；[Glare Card](https://ui.aceternity.com/registry/glare-card.json)组合纹理、混色、亮区与倾斜，属于材质表现。

因此，SecondU 按上述交互机制自研小范围组件目录样本，不直接整包引入上述第三方展示代码。若后续复用外部组件源码，须逐项核对依赖与许可条款（[MagicUI MIT 许可](https://github.com/magicuidesign/magicui/blob/main/LICENSE.md)；[Aceternity 条款](https://ui.aceternity.com/terms)含商业产品语境，需单独核查适用范围）。

## 4. 对输入框光效的两次误判与重新复核

### 原片复核与现行实施目标

对原片 25.0—28.6 秒按 0.2 秒间隔抽样（共 20 帧），并结合 26.6—26.9 秒连续 10 帧复核输入框镜头：

| 原片时段 | 画面观察 |
| --- | --- |
| 25.4—26.4 秒 | 中性亮边从左上移向上边右段及右侧，表面、圆角和控件几何保持静止。 |
| 26.6—26.9 秒 | 紫蓝右边与右下柔光同底边中右红橙区域并存，连续帧显示宽色区渐变且向表面内侧扩散。 |
| 27.0—28.0 秒 | 底部多段色彩与左下青绿共存，随后左边、左上和上边左段渐亮，呈现空间迁移变化。 |
| 28.2—28.6 秒 | 顶部出现长段青蓝与红橙混色，右上柔和过渡后切镜。 |

该画面本质上是**边缘材质高光叠加向内扩散的宽幅弥散色光**：常同时覆盖长边、圆角与相邻边，边缘几何保持稳定。早期研究受限于“流动高光 / Border Beam”名称，先后转向 24 层 SVG 沿边拖尾与 conic 细环，遗漏了宽柔边与内侧染色特征，因此两次方案均已弃用。

现行实现采用稳定中性表面和基础边框，叠加三片低透明弥散色区在轮廓周围与内侧缓慢交替呼吸（三片分区与呼吸节奏为 SecondU 的主动产品设计）。颜色跟随全局唯一强调色，仅在任务处于真实 `running` 状态时启用；等待、停止中、失败、完成与未知状态立即关闭。验收重点为完整明暗周期内的材质观感、文字可读性与低干扰度。

### 已替代的 SVG 方案

早期 SVG 方案使用 `pathLength={100}` 与 24 层同头描边叠加长尾（最长覆盖 36 个归一化路径单位，叠加亮核、细芯与两层模糊）沿圆角矩形周长 `2(w + h − 4r) + 2πr` 运动（3.6s/圈）。实际渲染呈现明显阶梯分段与粗蓝带，与目标材质不符，连同更早的摘要小徽标方案一并移除。技术参考：[SVG pathLength](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/pathLength)、[stroke-dasharray](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/stroke-dasharray)。

### 已弃用的 conic 细环方案

随后尝试在 [`ActivityEdge.tsx`](../../src/design-system/ActivityEdge.tsx) 中用 `@property` 注册 `<angle>` 类型变量 `--activity-edge-angle`（3.6s 线性旋转 0°—360°），配合 `conic-gradient` 与固定圆角双层遮罩形成 0.75px/1px 中性细芯与 1.5px 前端柔光（模糊 0.8px，外扩裁切 3px）。该方案虽消除了 SVG 叠层阶梯，但仍停留在沿边跑动细线思路，缺少宽幅内侧弥散柔光，最终弃用。技术参考：[@property](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@property)、[mask-composite](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/mask-composite)。

### 保留的状态与外观契约

组件默认 `inactive`，`active=false` 时立即移除。业务省略 `intensity` 时继承全局关闭／柔和／鲜明（`off` / `subtle` / `expressive`）设置（`quiet` 保留为 `subtle` 兼容别名）。颜色读取全局唯一强调色 `--hither-accent`（石墨、蓝、紫、绿、青绿、暖金、多彩七预设及自定义 `#RRGGBB`），`html[data-accent=spectrum]` 启用局部多彩柔光；选项定义于[共享外观定义](../../shared/appearance-options.mjs)。

[外观设置](../../src/AppearanceSettings.tsx)已精简掉独立流光配色行与预览大块，保留自动保存、错误提示与未保存保护；多色对照统一放在组件目录中展示。显式样本强度始终服从系统或应用级的减少动态效果偏好。

### 保留的几何与浏览器实现要点

- `conic-gradient()` 按中心角度分配颜色，在非圆形矩形上角速度恒定会导致四边线速度不均；若未来需要精确路径匀速运动，可评估 CSS Motion Path（[Motion Path 规范](https://www.w3.org/TR/motion-1/)、[MDN：offset-path](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/offset-path)、[MDN：conic-gradient](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/gradient/conic-gradient)）。
- 组件目录复用真实 [`ComposerSurface`](../../src/composer/ComposerSurface.tsx) 在浅色与深色区域对照展示（见 [`MotionExamples.tsx`](../../src/catalogue/MotionExamples.tsx)），并从 `--composer-activity-radius` 继承断点圆角；目录内交互仅影响局部预览。
- 指针聚光通过 `requestAnimationFrame` 更新局部 CSS 变量（半径限制 28–68px），避免逐帧触发 React 重渲染；键盘聚焦时居中静止并保留独立焦点环（见 [`light-study-pointer.mjs`](../../src/catalogue/light-study-pointer.mjs) 与 [`motion-examples.css`](../../src/catalogue/motion-examples.css)）。
- 浏览器边界：`border-image` 不会自动随 `border-radius` 裁切，遮罩合成与 `@property` 动画的实际合成层开销需在目标浏览器实测确认（[border-image](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/border-image)）。

## 5. 活动状态、加载状态与退出规则

[任务活动模型](../../src/design-system/taskActivityModel.ts)是共同状态来源。真实 [AssistantWorkspace](../../src/AssistantWorkspace.tsx) 与 [AgentWorkspace](../../src/agents/AgentWorkspace.tsx) 通过 `isTaskActivityRunning` 复用 `isActivityModelRunning`，把结果传给共享输入框。活动柔光只在任务与活动模型均为 `running`，且不处于停止中、远端状态未确认、无活动动作时的审阅阻塞才出现；示例消息修订不触发真实活动柔光。[TaskActivity](../../src/design-system/TaskActivity.tsx)继续用共同模型显示状态与过程，已不挂载该装饰。装饰组件不启动任务、不控制完成、不修改进度。

| 业务状态 | 可见反馈 | 活动柔光 |
| --- | --- | --- |
| 未开始／排队 | 等待文案与静态图标，必要时说明原因。 | 关闭。 |
| 已确认执行中 | 当前动作、真实过程、停止入口；有可靠数据才显示进度。 | 在共享输入框上按外观设置隐藏、柔和或鲜明显示；减少动态效果时为静态轮廓。 |
| 等待审批／需要输入 | 明确下一步、审批对象或输入要求。 | 关闭。 |
| 停止请求已发出，尚无最终结果 | 停止中及执行状态说明，继续保护可能运行的资源。 | 关闭，不用动画暗示正常推进。 |
| 远端断线／结果未确认 | 最后已知状态、连接状况与恢复入口。 | 关闭，避免用运行动画掩盖远端失联状态。 |
| 成功／失败／取消／中断 | 对应结果、原因、成果或恢复操作。 | 立即关闭，留下静态结果。 |
| 首次读取未知内容 | 与内容结构相符的加载占位及可读说明。 | 根据实际操作语义决定；骨架不承担任务活动含义。 |
| 刷新已有内容 | 保留可读旧数据，显示刷新状态与数据时间。 | 不能清空内容反复播放骨架，也不能抹掉读取失败。 |

活动光效仅表达本地运行状态，不承载完成百分比或模型质量语义；组件目录中的状态切换仅作用于本地预览样本。

## 6. 可访问性与生命周期

持续动效必须能被减弱，状态仍应完整可读。当前实现同时响应系统 `prefers-reduced-motion` 与产品 `data-motion="reduced"`，任一生效即停止流动；启用中的装饰保留静态轮廓，外观选关闭时继续隐藏装饰。显式样本强度不覆盖减少动态效果。强制颜色模式使用系统色边界，避免依赖渐变或阴影。装饰层从辅助技术中隐藏，可见文字独立提供状态。真实百分比未知时不填写虚构的 `aria-valuenow`，含交互的整张卡片也不应仅为添加进度语义而改成 progressbar。[减少动态效果](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion)、[强制颜色](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/forced-colors)、[progressbar 语义](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/progressbar_role)

[可见性管理](../../src/design-system/activity-edge-visibility.ts)初始保持暂停，收到交叉观察结果后才运行；元素离屏、文档隐藏或局部预览暂停时停止动画播放，返回后继续原相位。卸载时清理观察器和监听器。关闭动画不会停止业务任务，业务任务也不能从动画是否可见推断状态。[Page Visibility](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)

验收须区分以下要求：

- [WCAG 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)是 A 级。自动开始、超过五秒、与其他内容并行等适用条件需要具体判断，不能一概把 loading 排除在外。
- [WCAG 2.3.3 Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html)是 AAA 级，不能写成 AA；减少非必要交互动效仍是产品采用的原则。
- [WCAG 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)是 AA 级。状态变化需要可程序识别且不抢夺焦点；逐秒计时和光束相位不应反复播报。
- 焦点环、选择态、错误态和触摸入口各自独立完整，由清晰文字、语义属性与高对比轮廓共同保障。

上述规则需结合屏幕阅读器、键盘连续操作、系统设置切换与目标浏览器实测共同确认。

## 7. 性能评估方法

弥散柔光、渐变、阴影与模糊的合成与重绘开销随浏览器引擎和硬件而异，实施时应优先评估 `transform`/`opacity`、严格限制模糊半径与重绘面积，避免对大量节点常驻 `will-change`（参考：[web.dev 动画性能指导](https://web.dev/articles/animations-guide)）。

WebGL 仅用于确有粒子或空间着色需求的区域，常规界面状态轮廓避免引入额外 3D 渲染栈；启用 Canvas/WebGL 时需验证高 DPR、显存释放、上下文丢失与低性能设备降级（[WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)）。

性能基线对比涵盖静态页面与开启动效两个状态，场景覆盖真实助理／Agent 输入框、目录双主题输入框、状态条、宽面板与多实例压力测试（1、8、24 实例），覆盖明暗主题、前后台切换、离屏暂停、缩放与系统减少动态效果，记录设备型号、刷新率、帧时间、长任务与绘制区域。

## 8. ChatGPT 与 Gemini 界面参照边界

ChatGPT 的服务目录、电脑设置、外观与输入区作为主要产品交互参照，重点借鉴信息密度、服务分类、说明到操作的层级、单一主入口及紧凑控件排布。SecondU 继续基于共享应用外壳与官方 `@openai/apps-sdk-ui` 实现完整闭环（详见 [RESEARCH.md](../RESEARCH.md)）。

| 模块 | SecondU 落地范围 | 验收边界 |
| --- | --- | --- |
| 连接目录与财务配置 | 紧凑服务行、按用途分类、服务详情到配置的连续流程、清晰状态与前置条件、统一字段间距。 | 实际能力受服务商准入、地区与用户账号授权约束。 |
| 电脑设置 | 本机与 SSH 分段，本机重新检测；SSH 添加、检查、准备、任务历史、可恢复归档与在途保护。 | 聚焦本机依赖与 SSH 远端运行；设备配对、屏幕控制与保持唤醒属后续方向。 |
| 品牌图标 | 保留官方原文件及清单（FactSet、Alpha Vantage、Daloopa 256px，Crunchbase 512px）。 | 按实际展示尺寸（32px）在明暗背景下核对锐度与留白。 |
| 组件目录 | 分类导航、双语搜索、控件状态、业务组合、七类光效与 32px 品牌图标样本。 | 用于集中复核组件规范，与具体业务页面实测互为补充。 |
| 对话输入框与外观 | 助理与 Agent 共用运行态判断，关闭／柔和／鲜明三档共用唯一强调色（含多彩与自定义 HEX），减少动态效果优先。 | 采用稳定边框叠加周围及内侧弥散柔光与轻微呼吸，支持浅深主题与窄屏。 |
| 首页推荐与输入区 | 个人与示例空间共用本地候选、来源详情与关闭／恢复；推荐仅预填草稿，文本草稿保存在当前会话。 | 覆盖补位、刷新恢复、来源跳转、草稿追加与宽窄布局。 |
| 财务页面 | 保留资产全景、账户穿透、七页导航、只读来源、收支与规划；窄屏将次要操作收入更多菜单。 | 视觉调整严格保持原有金额、原币、时间与统计口径不变。 |

品牌图标来源、尺寸与 SHA-256 记录于[研究服务图标清单](../../public/icons/connectors/finance-research-sources.json)和[账户服务图标清单](../../public/icons/connectors/finance-account-icon-sources.json)。

### Gemini 辅助比较

参考公开资料：[Gemini 4 Argon 官方介绍](https://blog.google/innovation-and-ai/products/gemini-app/gemini-4-argon-availability/)、[Gemini 新界面介绍](https://blog.google/innovation-and-ai/products/gemini-app/next-evolution-gemini-app/) 与 [Google Play 商店页面](https://play.google.com/store/apps/details?id=com.google.android.apps.bard&hl=en_US)。其待输入画面即带大范围环境光，且工具状态下输入区可扩展为多行。SecondU 仅借鉴其输入区层级与扩展结构，继续以 ChatGPT 工作区作为主界面风格参照。

## 9. 视觉与交互检查清单

每次改动按受影响范围实测，记录视口尺寸、主题、数据状态、交互路径与结果（历史版本演进与具体测试记录见 [DEVELOPMENT.md](../DEVELOPMENT.md#2026-10-24-设计研究组件目录与动效规范)）：

| 维度 | 核心检查项 |
| --- | --- |
| 字体与信息层级 | 页面标题、设置标题、正文、标签、辅助说明；中英文长值换行与同级页面横向一致性。 |
| 空间与密度 | 标题到内容、字段到控件、组间距与图标文字对齐，遵循清晰层级间距。 |
| 导航与布局 | 窄屏单一导航入口、分组展开与重载持久化、页面返回、内容宽度、滚动归属与吸顶行为。 |
| 控件与焦点 | SDK 原生状态、自然宽度与显式均分、键盘切换、disabled／loading、菜单关闭焦点恢复与触摸目标。 |
| 首页与输入区 | 推荐行完整文字、图标一致性、附件与工具托盘、多行输入增长、发送前预览与草稿保留。 |
| 服务发现与配置 | 分类筛选、空搜索、服务详情、返回、准入条件、密钥保护、失败重试与过期结果防护。 |
| 财务语义 | 未配置、无记录、部分数据、读取失败、旧数据、未知汇率、金额隐藏、原币、只读与显式确认。 |
| 电脑与远端 | 检测、准备、审批、完成、取消、未知状态、在途保护、历史产物、归档与恢复。 |
| 图标与素材 | 官方原文件、透明边缘、实际 CSS 尺寸、DPR、明暗背景与缓存更新。 |
| 动效生命周期 | 完整明暗周期、尺寸变化、启动与停止、等待／失败／完成、后台与离屏暂停、减少动态效果与强制颜色。 |
| 浮层与短屏 | 320／360／390px 窄宽、桌面与短横屏下的内部滚动、底部动作、长链接、表格与关闭返回。 |
| 重载与状态保留 | 保存结果、草稿、导航偏好、既有记录、授权状态与错误恢复。 |

## 10. 其他设计主源及采用理由

- [Vercel Geist Skeleton](https://vercel.com/geist/skeleton)：已知布局的异步占位规范，与 Spinner、Progress 和空态分离。
- [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines)：可中断动作、减少动态效果、焦点管理与多维度状态提示。
- [Fluent 2 Motion](https://fluent2.microsoft.design/motion)：动效服务功能、保持自然一致并控制注意力范围。
- [Fluent 2 iOS Shimmer](https://fluent2.microsoft.design/components/ios/core/shimmer/usage)：加载占位与 Reduce Motion 的产品处理参考。
- [Material 3 MotionScheme](https://developer.android.com/reference/kotlin/androidx/compose/material3/MotionScheme)：区分 standard 日常反馈与 expressive 重点表达的思路。
- [Linear 界面重设计记录](https://linear.app/now/how-we-redesigned-the-linear-ui)：信息层级降噪与真实环境校验方法。
- [Microsoft Reveal Highlight（2017）](https://learn.microsoft.com/en-us/shows/windows-windows-developer-day-fall-creators-update/windev013)：轮廓显现交互的历史设计参考。
- [MDN offset-distance](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/offset-distance)：沿路径位置计算规范。
- [MagicUI Border Beam 文档](https://magicui.design/docs/components/border-beam)：组件意图与源码实现对照参考。
- [Marco 作品入口](https://marco.works/)：原视频提及的公开设计师入口链接。
