# 设计来源与采用理由

本文件记录 SecondU 核心架构与交互设计所参照的公开产品、开源项目及官方规范，明确说明每项参考机制的采用方式、拒绝或暂缓理由与当前实现边界。

## 核心参考总览

| 来源                                                           | 核心启发                                                                                      | SecondU 的采用方式与取舍                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Manus 2.0](https://manus.im/zh-cn/blog/introducing-manus-2-0) | 持久电脑、任务工作区、按需专业能力、定时与事件触发、可编辑交付物                              | 采用独立任务工作区、Codex 能力适配、角色分工、定时／资料导入触发与成果版本编辑；不追求复现其云端 Cascade 机制。                                                                                                                                                                                                           |
| [Cue](https://cue.im/)                                         | 持久助理身份、工牌下直达能力资源、多角色协同、现实世界二维码入口                              | 采用助理档案、紧凑能力入口条（点击打开统一详情浮层）、共享任务协作与二维码名片导入预览；拒绝在工牌下堆叠大块双列清单；真实通信、支付与点餐留待后续接入。                                                                                                                                                                  |
| [Grok Bot](https://x.ai/news/designing-grok-bot)               | 持续身份、对话内协作、轻量协作事件、只读通信记录、按需展开工作区与完整聊天体验                | 详见[Grok Bot 对话与协作体验](#grok-bot-对话与协作体验)；执行运行于用户本机或自有 SSH 主机，保持 Apps SDK UI 视觉语言。                                                                                                                                                                                                   |
| Meta Muse                                                      | 连续的主关系、独立持久任务、目标与资料库、可审阅的活动和权限                                  | 保持单一数字分身主关系，将任务、目标、资料库与审批过程并置呈现；完整云电脑服务不在当前交付范围。                                                                                                                                                                                                                          |
| CopilotKit OpenMuse                                            | 对话之外的持久任务对象、可检查的执行电脑、绑定具体动作的审批回执与 `outcome_unknown` 恢复语义 | **采用**：任务独立于聊天生命周期持久化、执行环境状态可查、逐次审批绑定具体操作并在中断后显式落入不确定态（`unknown` / `outcome_unknown`）以防盲目重放。<br>**拒绝**：不切换至 React Native / CopilotKit 前端技术栈（坚持 Electron/React + `@openai/apps-sdk-ui`），不采用云端 Rich Threads 存储（坚持本机 SQLite 优先）。 |
| [OpenJarvis](https://github.com/open-jarvis/OpenJarvis)        | 模型、引擎、Agent、工具、存储、轨迹与评测的分层职责                                           | **采用**：模块边界划分、运行能力自检、逐轮轨迹与质量／性能分离评测（详见 [OPENJARVIS.md](OPENJARVIS.md)）。<br>**拒绝**：不在 Codex 外层嵌套第二套 Agent 循环，不引入其默认遥测，也不使用其 Alpha 通用记忆／检查点替代个人事实版本治理。                                                                                  |
| [Codex CLI](https://github.com/openai/codex)                   | 工程级 Agent 执行循环、OS 沙箱、结构化事件与审批协议                                          | 作为统一执行底座，通过 `codex app-server` 管理会话、工具、审批、取消与恢复（详见 [HARNESS.md](HARNESS.md) 与 [CODEX-RUNTIME.md](CODEX-RUNTIME.md)）。                                                                                                                                                                     |
| [Apps SDK UI](https://github.com/openai/apps-sdk-ui)           | 官方 ChatGPT 应用组件、中性底色与无障碍规范                                                   | 直接依赖 `0.2.2` 的 tokens 与 React 控件；关系图谱、时间轴与业务工作台在同一规范上自研组合。                                                                                                                                                                                                                              |

## 执行层架构决策

Codex 负责单轮任务内的工具调用循环与操作系统沙箱；SecondU 应用层负责个人认知、任务持久化状态、跨轮次人工介入、单次审批记录、成果版本与本机自动化，两层职责清晰分离。

上游代码核查基准为 Codex `a9118edae8b77bf23b7182fd071a7b6251898bed` 与 OpenJarvis `52659ca7c221703265fe46ff28c5b0a6e2b64c4a`（实际运行版本以桌面应用设置页报告的内置或本地 CLI 版本为准）。OpenJarvis 在该提交中仍处于 Alpha 阶段，其通用记忆缺少个人事实版本、时效与纠错治理，DeepSeek 非流式请求未转发工具参数，检查点也不单独保证外部动作的精确一次执行，因此定位为架构参考而非直接运行时依赖。

## 品牌演进

产品早期原型曾使用名称 Hither，现已统一更名为 **SecondU**，并保留底层目录与兼容键名以保护既有数据。具体素材、商标保护与兼容映射见 [BRANDING.md](BRANDING.md)。

## 助理详情与首次模型接入

### 助理工牌与能力入口

参考 [Cue](https://cue.im/) 与 [Manus 2.0](https://manus.im/blog/introducing-manus-2-0) 的身份页组织方式（角色身份下方直接排列邮箱、电话、电脑、支付、应用与周期任务入口），SecondU 保留核心工牌，并在其下方放置一排紧凑能力入口，点击任一入口均打开统一详情浮层的对应分区，放弃了占用过多视觉空间的大块双列列表。

### 新用户首次模型接入

面向无预置连接的新用户，首次接入应尽量降低配置门槛，避免在首屏要求用户手填连接名称、协议类型、Base URL 与模型 ID：

| 参考产品                                                                                                                                   | 官方首次接入路径                                  | 对 SecondU 的借鉴与边界                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------- |
| [Cursor Quickstart](https://cursor.com/docs/get-started/quickstart)                                                                        | 安装、登录、打开目录、开始首个任务                | 产品负责封装底层模型配置，减少前置心智负担。                     |
| [Claude Code 身份验证](https://code.claude.com/docs/en/authentication) / [Agent SDK](https://code.claude.com/docs/en/agent-sdk/quickstart) | 浏览器登录官方账号；第三方接入遵循独立规范        | 区分自有客户端登录与第三方合法授权路径。                         |
| [Kimi Code Desktop](https://www.kimi.com/code/docs/en/kimi-code-desktop/getting-started.html)                                              | 授权后拉取账号可用模型，保留第三方 API 入口       | 授权后优先拉取可用模型列表，避免空白模型 ID。                    |
| [Gemini CLI](https://geminicli.com/docs/get-started/authentication/)                                                                       | 个人用户优先账号登录，API Key 与企业平台分流      | 将普通个人路径与专业配置路径分离。                               |
| [OpenCode Providers](https://opencode.ai/docs/providers)                                                                                   | 先连接服务再选模型；OpenAI 同时支持账号与手填 Key | 授权与模型选择分步进行。                                         |
| [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)                                                       | 本地／开源应用通过官方流程请求授权并获取令牌      | 面向本地开源应用的官方授权参考，需完整实现资格校验、撤销与续期。 |
| [OpenRouter OAuth](https://openrouter.ai/docs/guides/overview/auth/oauth)                                                                  | 浏览器登录授权后通过 PKCE 换取用户可控的访问密钥  | 免去手动复制粘贴 Key，额度与模型权限继续由用户账号掌控。         |

**采用策略**：优先支持清晰的预设服务与官方授权路径，同时保留“使用 API 密钥”与高级自定义端点入口；通过标准预设自动填充地址与协议，引导用户仅处理必要凭据与模型选择。

## Agent 市场、Dating 与答复反馈

Agents 导航采用「我的 Agent」「发现专家」「Agent 市场 Dev」「Agent Dating Dev」四个独立入口（早期将市场与交友合并为“Agent 网络”以及在市场中使用人物照片的方案均已否定并弃用）。市场列表与详情直接复用原有 `AgentBadgeStage` 工牌组件。

### 专业能力市场参考

| 官方来源                                                                                                                                                                                                                                    | 参考机制                                                   | 采用方式与边界                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [Google Cloud AI Agent 市场](https://docs.cloud.google.com/marketplace/docs/explore-ai-agents) / [发布教程](https://cloud.google.com/blog/topics/developers-practitioners/publish-agents-in-gemini-enterprise-and-google-cloud-marketplace) | 按任务检索筛选、产品卡呈现提供方与能力、详情展开概览与定价 | 市场先展示 Agent 身份与服务范围，详情呈现交付物与价格；不照搬企业云部署流程。                                            |
| [Relevance Marketplace](https://marketplace.relevanceai.com/) / [上架教程](https://relevanceai.com/blog/how-to-submit-to-the-relevance-ai-marketplace)                                                                                      | 按工具与用途分类，标明创建者、价格、依赖与示例结果         | 清晰呈现提供方、专业能力与交付示例，不展示无真实依据的克隆数或评分。                                                     |
| [Oracle AI Agent Marketplace](https://www.oracle.com/il-en/a/ocom/docs/oracle-fusion-apps-ai-agent-marketplace.pdf)                                                                                                                         | 搜索、分类、独立 Agent 卡片、合作方与模板复制              | 借鉴按能力与提供方组织卡片，视觉上统一使用 SecondU 工牌组件。                                                            |
| [Virtuals ACP SDK](https://github.com/Virtual-Protocol/acp-node-v2) / [CLI](https://www.npmjs.com/package/@virtuals-protocol/acp-cli)                                                                                                       | 明确 offering（价格、时限、输入与交付）及状态流转          | 借鉴「选服务 → 明输入 → 确认报价 → 处理 → 交付 → 验收」顺序；拒绝引入链上钱包与资金托管，当前市场页为本地 Dev 流程演示。 |
| [Second Me 快速开始](https://docs.second-me.cn/getting-started/quick-start) / [Avatar Hub](https://docs.second.me/features/avatar-hub)                                                                                                      | 面向场景配置分身、任务说明、开场白与收费，支持本人接管     | 借鉴场景化专业能力表达与人工接管理念。                                                                                   |

### Dating 交互参考

综合 [Hinge Discover Feed](https://help.hinge.co/hc/en-us/articles/36311592824595-Discover-Feed)（针对具体内容点赞／评论及双向确认匹配、[匹配与聊天说明](https://help.hinge.co/hc/en-us/articles/360011090134-How-Do-I-Match-with-Someone-and-Start-Chatting)）、[Bumble New Era](https://bumble.com/en/the-buzz/bumble-new-era)（明确交友意图、共同兴趣与 Opening Moves）以及 [Tinder Likes 说明](https://www.help.tinder.com/hc/en-us/articles/115005246123-Likes)（逐人略过或同意），SecondU 的 Agent Dating Dev 采用偏好设置、逐人浏览、可解释推荐理由、虚构 Agent 初聊示例与可编辑开场白草稿，拒绝引入付费墙与不透明分数撮合。界面氛围插画采用原创克制油画 `public/art/dating-oil-meeting-v2.png`（替代早期水彩版）。

### 答复反馈与消息编辑

- **反馈分层**：普通赞／踩与可选原因仅作用于当条答复；需要长期生效的个人背景修订通过独立的「纠正个人理解」入口保存为候选，经本人确认后生效。
- **继续修改与消息编辑**：「继续修改」将原答复带入新草稿，消息编辑则在原消息位置创建可回溯原版的新分支（不提供盲目一键重放含工具调用的整项任务）。

## Dots、DeepSeek Harness 与 Rakazo

| 参考来源                                                                                                                                                                                                                                              | 借鉴机制                                                                                                | SecondU 采用与拒绝                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **ChatGPT Dots**（[Channels](https://learn.chatgpt.com/docs/dots/channels)、[Controls](https://learn.chatgpt.com/docs/dots/controls)）                                                                                                                | 紧凑消息操作栏、六项快捷表情与可移除回应、只读主动评估与回到普通对话延续                                | 采用六项快捷表情与群聊独立持久化回应（不混入赞踩或认知纠正），并将只读主动评估闭环落入 [PROACTIVE_CONTACT.md](PROACTIVE_CONTACT.md)。 |
| **DeepSeek Harness**（[`639ed015`](https://github.com/deepseek-ai/deepseek-harness/tree/639ed015397290b3745d163aafe02ffee4aa3f84)、[`22ddee37`](https://github.com/deepseek-ai/deepseek-harness/tree/22ddee3792402c3e70ec5f86a63c3e3e895a2f60)，MIT） | 按内容类型路由代码、Markdown、CSV/TSV、隔离 HTML/SVG、图片与 PDF 预览器；技能按需加载与 Office 辅助流程 | 采用分格式内容预览架构、HTML 只读隔离边界与可验证 Office 流程；**拒绝**引入其执行器运行时，继续以 Codex CLI 为唯一执行底座。          |
| **Rakazo**（[`6c731814`](https://github.com/elie222/rakazo/tree/6c7318149b566bc1bd31fb3f61fd537500bf5c25)，Apache-2.0）                                                                                                                               | 区分负责人、常驻专家身份与临时执行节点，受限派发、等待回传与取消传播                                    | 将该三层模型落地于 `Task.teamRuns`（见 [HARNESS.md](HARNESS.md#按需团队执行)）；**拒绝**整包引入 Pi 运行时、数据库与部署栈。          |

## ChatGPT 财务界面与集成取舍

参考 [Finances in ChatGPT 帮助页](https://help.openai.com/en/articles/20001222-finances-in-chatgpt) 与 [个人财务发布页](https://openai.com/index/personal-finance-chatgpt/)，结合 Codex 侧边“更多”菜单的可选模块交互，形成 SecondU 财务工作区设计：

| 设计维度           | 参考要点                                                                 | SecondU 落地决策                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模块入口与导航     | 从全局探索进入同一应用壳，可按需固定到侧栏                               | 财务、Agents、资料库归入“更多”并支持按空间固定；财务展开为总览、账户、持仓、行情、负债、收支、规划七页，去除独立玻璃或透明标题效果。                             |
| 对话与数据衔接     | 对话与财务数据同处同一工作上下文                                         | 通过「聊聊财务」及对象级入口生成附带受控数据快照的对话草稿，复用既有 Composer 与任务状态。                                                                       |
| 真实空状态         | 无数据时保持简洁空状态与清晰接入引导                                     | 空账户空间不填充演示资产曲线，演示空间与个人空间严格隔离。                                                                                                       |
| 连接分流与前置说明 | 接入前先说明用途、地区、凭据与权限，再进入授权                           | 复用统一连接器目录，已实现 Moomoo、Plaid、Teller、TrueLayer、IBKR Flex 与 SnapTrade 只读适配；Experian 自动征信暂未接入。                                        |
| 手动记录与估值     | 支持现金、投资、房产、车辆、保险与贷款等手动类别                         | 保留原币、日期与估值来源，支持关联负债但不重复计值；保险仅计现金价值。                                                                                           |
| 总览组件组织       | 以一组数据回答一个具体问题（支出分类、当月支出、订阅、投资组合、信用等） | 在九类核心组件基础上扩展最近交易、目标、预算与财务记忆共 13 类组件，按真实数据有无动态显隐；信用记录在缺少评级阈值时仅呈现实际量表与分数位置，不照搬彩色评级条。 |
| 低频控制分层       | 固定模块、隐藏金额等快捷项归入更多菜单                                   | 保留即时金额显隐，不额外增设独立的财务设置页或隐私控制页。                                                                                                       |

## 专家、Skill 与连接器生态

结合 [WorkBuddy 专家中心](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Expert-Center)、[技能市场](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Skills-Market)、[连接器](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector)、[资料库](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Library) 及其[开放平台规范](https://open.workbuddy.cn/docs/what-is-open-platform)（[专家](https://open.workbuddy.cn/docs/expert)、[专家团](https://open.workbuddy.cn/docs/expert-team)、[Skill](https://open.workbuddy.cn/docs/skill)、[连接器](https://open.workbuddy.cn/docs/connector)、[Buddy App](https://open.workbuddy.cn/docs/buddy-app)、[第三方应用](https://open.workbuddy.cn/docs/third-party-app)），并横评以下开放生态规范：

| 开放参考                                                                                                                                                                     | 核心机制                                                 | SecondU 采用与边界                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [Agent Skills 规范](https://agentskills.io/specification) / [客户端指南](https://agentskills.io/client-implementation/adding-skills-support)                                 | 元数据发现、按需读取 `SKILL.md` 正文与附带脚本／资源     | 采用标准 `SKILL.md` 目录结构，运行前记录版本、摘要与加载状态，权限仍由宿主显式控制。                            |
| [Agency Agents](https://github.com/msitarzewski/agency-agents)（[MIT](https://github.com/msitarzewski/agency-agents/blob/main/LICENSE)）                                     | 结构化角色方法、交付模板与检查清单                       | 作为可追溯的开放方法来源；原文件中的工具声明与人设不自动转化为 SecondU 工具权限。                               |
| [Anthropic Skills](https://github.com/anthropics/skills)                                                                                                                     | 通用技能参考（注意其文档四件套为 source-available 许可） | 严格遵守许可边界，不复制分发 source-available 文档技能；办公流程基于自有与明确开源依赖实现。                    |
| [OpenAI Plugins](https://github.com/openai/plugins) / [插件规范](https://developers.openai.com/plugins/build/plugins)                                                        | 根 `plugin.json`、`skills/` 与 `mcp.json` 组织可移植插件 | 兼容可移植技能与服务声明，账号映射与生命周期钩子按本机安全模型独立适配。                                        |
| [Codex App Server](https://learn.chatgpt.com/docs/app-server)                                                                                                                | 原生 `skills/list` 与技能输入接口                        | 通过独立 `CODEX_HOME` 挂载当前任务所需技能副本，严格按已安装 CLI 支持的协议字段调用。                           |
| [OpenClaw Skills](https://docs.openclaw.ai/tools/skills) / [Vercel Skills](https://github.com/vercel-labs/skills)                                                            | 声明命令／环境／平台依赖及跨宿主安装管理                 | 解析依赖并展示缺项、保留版本与许可证，不修改用户其他 AI 工具的全局目录，也不自动执行第三方安装脚本。            |
| [Agent Browser](https://github.com/vercel-labs/agent-browser)（Apache-2.0）                                                                                                  | 独立浏览器自动化工具                                     | 预留为可选工具依赖，登录态与外部操作继续受显式授权约束。                                                        |
| [Dify](https://github.com/langgenius/dify) / [CrewAI](https://github.com/crewAIInc/crewAI) / [LangGraph 持久化](https://docs.langchain.com/oss/python/langgraph/persistence) | 工作流、角色协作与持久化检查点                           | 借鉴状态分层与恢复语义，坚持以 SecondU `TaskRunner` 与 Codex 作为唯一任务真相源，外部工作流仅通过服务连接接入。 |
| [MCP 服务端概念](https://modelcontextprotocol.io/docs/learn/server-concepts)                                                                                                 | 区分可调用工具、只读资源与提示模板                       | 保留连接与调用级审批，技能包与专家包均不携带用户账号凭据。                                                      |

### 三层能力解耦与演进原则

1. **专家／专家团**：承载面向任务的角色方法、示例任务、绑定技能与团队分工；采用自然语言对话协助创建、试运行与修订（**拒绝**堆砌复杂静态配置表单的早期方案）。
2. **Skill**：作为独立可安装、可版本化、可启停的能力包管理，供普通对话与专家共用；严格区分“生成文件”“加入已安装列表”“任务实际加载”三个状态。
3. **连接器**：承载外部服务工具与账号授权，按需与专家和 Skill 组合使用。

## ZCode 动态工作流与任务模型选择

基于公开使用案例（[程序员鱼皮教程检查](https://cloud.tencent.cn/developer/article/2766636)、[萤柳设计竞品拆解](https://www.woshipm.com/ai/6482213.html)、[苏米客办公调研案例](https://www.xmsumi.com/detail/4455)、[银行对账与财报分析案例](https://ai-bot.cn/zcode-office-mode-review/) 及社区讨论 [jfricker](https://www.reddit.com/r/ZaiGLM/comments/1wkshv7/zcode_workflows_are_nice/)、[tuhdo](https://www.reddit.com/r/ZaiGLM/comments/1x1k3jc/plan_generated_by_sol_61_zcode_picks_up_as/)、[错误处理讨论](https://www.reddit.com/r/ZaiGLM/comments/1wasjnq/zcode_is_unusable/)）以及 ZCode 官方文档与源码快照 `3c5b227649371507ddc4eb46ac5133afe6db1cab`（[更新记录](https://zcode.z.ai/cn/changelog)、[子智能体说明](https://zcode.z.ai/cn/docs/subagents)、[目标模式](https://zcode.z.ai/cn/docs/goal)、[自动化](https://zcode.z.ai/cn/docs/automations)），SecondU 提炼出以下工作流设计准则：

- **三层模型解析**：参照 [authoring.md 模型选择说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/dynamic-workflow/authoring.md#choosing-a-model-per-subagent) 与 [presentation.md 确认卡说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/dynamic-workflow/presentation.md#the-confirmation-window)，清晰区分主会话模型、工作流默认模型与逐成员模型覆盖；模型名在启动前从已配置目录校验，运行后以节点模型快照为准。
- **结构化交接与成果分离**：参照 [typed results](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/dynamic-workflow/authoring.md#typed-results) 与 [artifacts 接口](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/dynamic-workflow/authoring.md#artifacts-what-the-user-keeps)，将阶段间结构化交接（来源与证据表 → 统一结论）与最终面向用户的可编辑文件（文档／表格／演示）分层展示，并区分“成员执行进度”与“文件处理覆盖率”。
- **清晰区分三种续跑语义**：
  - **原样继续**（参照 [ResumeWorkflowRun](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/packages/core/src/tool/handlers/resume-workflow-run.ts)）：沿用同一运行标识，保留已完成节点，仅重新派发未完成步骤；用户主动停止后不自动恢复。
  - **修订方案后重跑**（参照 [AmendWorkflow](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/packages/core/src/tool/handlers/amend-workflow-description.ts)）：创建关联的新运行，明确标示可复用结果与需重做步骤；明确区分“新步骤改用新模型”与“用新模型重审旧成果”。
  - **运行中调整并发**（参照 [amend-workflow-retune](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/packages/core/src/tool/handlers/amend-workflow-retune.ts)）：原地更新并发度，保持当前运行上下文连续。
- **保存复用与开销透明**：参照 [工作流管理页设计](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/dynamic-workflow/launch.md#the-hub-page) 与 [用量说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/dynamic-workflow/authoring.md#usage-not-budget)，复用模板仅保存分工、依赖、参数与模型配置（不自动继承旧任务的输入数据与结论），同时在运行中展示累计开销、停止入口与异常恢复指引。

## Grok Bot 对话与协作体验

参照 [Grok Bot 官方设计页](https://x.ai/news/designing-grok-bot)、[消息与协作指南](https://docs.x.ai/grok-bot/chat-and-collaboration) 与 [移动端指南](https://docs.x.ai/grok-bot/mobile)，SecondU 对专家对话与协作工作流进行了系统梳理与落地：

| 交互维度           | 参考要点                                                                  | SecondU 落地方式                                                                                                                |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 对话身份           | 顶栏常驻身份，连续发言减少重复姓名与大头像，协作记录保留清晰发言者标识    | 私聊、群聊与协作记录分层呈现作者信息；用户消息气泡无需逐条重复姓名头像，群聊保持完整发言者辨识。                                |
| 消息气泡与留白     | 左右位置、自适应内容宽度与明暗对比区分发言，留白承担轮次分组              | 统一消息列宽度上限（760px）、18px 气泡圆角与 24px 轮次间距，色彩与字体沿用 Apps SDK UI 体系。                                   |
| 轻量协作摘要       | 主对话中以紧凑可点击行呈现协作事件与极小成员头像                          | 主对话聚焦负责人表达、轻量协作事件行与核心交付物，将完整阶段图、执行统计与诊断收进工作区与下钻记录。                            |
| 只读协作记录       | 独立阅读同一次多 Agent 协作过程，带时间分隔与只读边界，返回恢复原滚动位置 | 点击协作事件进入真实的分派、回复与交接只读视图（按真实记录如实命名，不伪造未发生的 Bot 对话），返回时恢复主对话阅读位置与草稿。 |
| 对话内结构化操作   | 选项卡、确认卡与可编辑草稿融入同一上下文                                  | 需要澄清或确认时在对话内提供可操作的选项与确认卡，保留已处理状态并支持自然语言补充。                                            |
| 状态感知输入区     | 底部紧凑组织附件、文本输入与主动作，随输入内容自然扩展                    | 桌面空输入保持紧凑圆润形态，模型、权限与附件控件不挤压主输入与发送动作；窄分栏按实际容器宽度自适应。                            |
| 静默静态与真实动效 | 静态消息保持安静，活动状态按需查看                                        | 动效严格绑定真实运行态并遵循减少动态效果设置，错误、等待与人工介入明确提示。                                                    |

具体界面落地与验证记录见[对话视觉与协作记录落地](DEVELOPMENT.md#2026-10-29-对话视觉与协作记录落地)及[对话确认、流程复用与异常状态闭环](DEVELOPMENT.md#2026-10-29-对话确认流程复用与异常状态闭环)。

## WebGL2 光学液态玻璃（`@moerat/liquid-glass`）局部采用与边界评估

参照开源 MIT 项目 [`@moerat/liquid-glass`](https://github.com/unzoid/liquid-glass)（[在线文档](https://moerat.dev/liquid-glass)，基于 `Glass-HQ/liquid-glass` 与 `ktiays/UiUi` 的 Web Worker + WebGL2 DOM 捕获折射方案），SecondU 明确采取**「局部高收益增强、全局保持克制降级」**的工程策略：

- **采用范围**：仅在用户处于「液态玻璃」界面材质且未开启「减弱动态」时动态懒加载，并严格限定在**节点轻量且浮于摄影/媒体之上的焦点控件**——目前仅用于视觉记忆影院灯箱悬浮工具栏与胶片栏（`OpticsGlassScene` / `OpticsGlassSurface`）。
- **明确不采用范围**：不在大段白底静谧阅读页（个人档案、待办、语音时间线阅读区、长对话流、相册顶栏单色分段条或整页无限滚动照片墙）启用 DOM-to-WebGL2 捕获，避免白底泛溢、组件自带高亮色偏移、无意义 GPU/显存消耗与高频滚动帧延迟；在「经典简约」材质、减弱动态或无 WebGL2 环境下自动零开销回退至 SecondU 原生单色光学 CSS 令牌与 `@openai/apps-sdk-ui` 原语。
