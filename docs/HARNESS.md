# SecondU 的执行底座与身份边界

本文说明 SecondU 的运行时执行架构、身份与上下文注入机制、按需团队协作、文档预览、构建指纹握手、通信运行环境及测试覆盖范围。

## 执行底座选型

SecondU 以 Codex CLI app-server 作为统一执行底座，模型供应商与执行底座解耦管理：DeepSeek 及其他模型提供方均通过对应协议适配器接入同一执行底座（此前对 DeepSeek Harness 的研究保留于设计参考文档中，不接入其运行时）。

桌面应用打包内置固定版本的 Codex CLI，随应用整体更新；已打包应用严格加载内置组件，开发侧通过上游稳定版检查与候选兼容性工作流跟进升级。组件分发、维护流程与验收边界见[执行组件版本管理](CODEX-RUNTIME.md)。

## 产品身份

SecondU 是用户的个人 Agent（产品中的“数字分身”）：依据用户确认的背景、偏好和目标持续协作，在授权范围内处理事务。数字分身以助手身份配合本人工作，保留事实与推断边界；命名 Agent 则作为该体系中的专项分工角色参与协作。

身份定义集中在 [`server/identity.mjs`](../server/identity.mjs)：`baseInstructions` 声明产品身份，`developerInstructions` 约定证据、工具与授权边界；[`buildPrompt`](../server/runner.mjs) 每轮重新注入身份说明、当前消息与所选证据。通过 app-server 原生基础指令覆盖上游编码助手默认定位，同时保持原有工具协议、权限配置与审批机制不变。

数字分身开关控制个人上下文注入：
- 开启（`digitalTwinEnabled = true`）时，[`personalContextFor`](../server/personal-context.mjs) 按当前消息、显式引用、领域与用途，以确定性词项匹配检索已确认认知及相关人物、关系、事件、目标和项目。普通用途仅使用已确认记录，明确指定核对用途时另行单列未确认候选。默认上限为 32 条事实、8 位人物、12 条关系，并受联合字符预算约束（默认 20,000 字符，可配置 4,000–40,000）。结构化上下文与来源摘录分别计入预算，附带来源 SHA-256、版本号、偏移与截断标记。
- 关闭（`digitalTwinEnabled = false`）时，不注入个人档案与认知记录；历史任务继续兼容既有字段。
- 本地记忆导入复用同一机制：仅本人确认的条目进入常规检索，来源摘录限定在被选中的条目范围内。详见 [MEMORY-IMPORT.md](MEMORY-IMPORT.md) 与 [API.md](API.md#personal-context-and-task-feedback)。

## 实际调用路径

| 环节 | 当前实现与入口 |
| --- | --- |
| 本地任务层 | [`TaskRunner`](../server/runner.mjs) 持久化任务、消息、事实版本与受限来源摘录；真实任务调用 `runConfiguredCodex`（测试夹具可通过注入 `runCodex` 隔离验证）。 |
| Responses 协议 | [`runConfiguredCodex`](../server/chat-bridge.mjs) 直接调用 `runCodex`，由配置的提供方处理模型请求。 |
| Chat Completions / Anthropic Messages | 在本机启动受保护的 Responses 转接层，再进入同一个 Codex 运行时；协议能力与限制以对应适配器说明为准（见 [ANTHROPIC.md](ANTHROPIC.md)）。 |
| 本机执行器 | [`AppServerTransport`](../server/codex.mjs) 启动 `codex app-server --listen stdio://`，依次执行 `initialize`、`initialized`、`config/read`、`thread/start` 或 `thread/resume` 与 `turn/start`。 |
| 工具与审批 | 运行时产生真实工具事件，宿主负责逐次审批、拒绝与中断；创建线程前先校验任务工作区权限。最终回复写入对话消息，只有实际写入工作区且通过边界检查的文件收录为产物。 |
| 演示引擎 | [`demo.mjs`](../server/demo.mjs) 仅用于明确标识的确定性演示或测试夹具，不调用外部模型，也不作为真实模式失败后的回退。 |

模型服务与执行节点相互独立：执行器运行在用户本机（或用户显式配置的远端 SSH 主机），云端模型按请求接收本轮选定的显式上下文。

## 续聊与身份同步

每次 `runCodex` 启动独立的 app-server 进程，结束后在 `finally` 中关闭。新建线程与冷恢复旧线程均显式传入最新版本的 `baseInstructions` 与 `developerInstructions`：

- 当模型连接、数字分身开关与所选连接器版本均未变化时，Responses / Chat 路径复用原线程；任一绑定发生变化时重建运行时上下文，防止关闭数字分身后继续沿用已包含个人认知的线程。空闲会话允许切换模型或模式，运行中与等待审批期间禁止改绑。
- Anthropic Messages 路径在续跑时创建新运行时线程，并从持久化任务对话重建文本上下文，避免跨轮复用缺失签名的思考块或工具历史。

依据上游文档（[`thread/resume` 配置覆盖](https://learn.chatgpt.com/docs/app-server)）及固定提交 `a9118edae8b77bf23b7182fd071a7b6251898bed` 的源码核查：恢复处理器会将两项指令写入配置覆盖（[thread_processor.rs](https://github.com/openai/codex/blob/a9118edae8b77bf23b7182fd071a7b6251898bed/codex-rs/app-server/src/request_processors/thread_processor.rs#L3899)），核心优先采纳配置覆盖中的基础指令（[session/mod.rs](https://github.com/openai/codex/blob/a9118edae8b77bf23b7182fd071a7b6251898bed/codex-rs/core/src/session/mod.rs#L708)），从而覆盖上游默认的编码助手提示（[默认提示源码](https://github.com/openai/codex/blob/a9118edae8b77bf23b7182fd071a7b6251898bed/codex-rs/protocol/src/prompts/base_instructions/default.md#L1)）。

需注意一项上游实现约束：在同一 app-server 进程内恢复已加载线程时，上游会忽略指令覆盖并报告差异（[源码](https://github.com/openai/codex/blob/a9118edae8b77bf23b7182fd071a7b6251898bed/codex-rs/app-server/src/request_processors/thread_processor.rs#L218)）。当前每轮独立进程避免了该路径；若未来改为常驻进程，需重新验证配置热更新。

## 能力边界与核心测试

- **个人上下文**：每轮仅传递经检索选中的已确认事实、启用时的个人档案及关联来源的受限摘录（附版本、SHA-256 与截断标记）。
- **资源连接器**：显式选中的本机资料库或项目目录向 Codex 暴露只读动态工具；自定义 MCP HTTP 先完成 `initialize` 与 `tools/list` 校验，每次工具调用单独审批并绑定工具名、参数与连接版本。详见 [CONNECTORS.md](CONNECTORS.md)。
- **日常活动**：电脑活动页当前为 Dev 前端示例，不含后台跨应用采集或录屏权限；从示例追问时草稿保留虚构标注。本地保存的 SecondU 活动、人工记录与确认导入不自动升级为正式人生事实。
- **核心回归测试**：[`identity.test.mjs`](../tests/identity.test.mjs)、[`codex.test.mjs`](../tests/codex.test.mjs)、[`context-selection.test.mjs`](../tests/context-selection.test.mjs)、[`digital-twin-mode.test.mjs`](../tests/digital-twin-mode.test.mjs)、[`task-config.test.mjs`](../tests/task-config.test.mjs)、[`demo-replies.test.mjs`](../tests/demo-replies.test.mjs)、[`group-turns.test.mjs`](../tests/group-turns.test.mjs)。测试使用本地夹具验证指令交付、协议往返、证据筛选与状态转换；真实云端模型的遵循质量与长期协作效果需结合具体模型另行评估。

## 按需团队执行

普通群聊沿用常规回应规则；显式配置 `team: {leadAgentId}` 的群聊进入负责人按需调度模式：

- 宿主先启动负责人节点；负责人可直接回答，也可调用 `team_delegate` 向团队成员分派子任务，并通过 `team_wait` 收齐结果。未发生实际派发时不创建专家节点；负责人须收齐所有已派发节点结果后，该轮才进入完成状态。失败的专家节点保留 `failed` 状态，负责人可基于其余结果汇总并如实报告失败项。
- 调度层与模型供应商解耦，统一支持 Responses、Chat Completions 与 Anthropic Messages 协议；缺少密钥或协议不受支持时显式报错，未派发专家不会预先发起模型请求。
- 宿主强制执行配额限制：单轮最多 8 个节点（含负责人）、最多 4 位专家并发。专家节点作为临时执行单元运行在独立任务目录中，复用所选专家的身份与模型连接，接收显式分派说明及本轮选中的认知、附件与连接器，不共享或修改负责人原项目目录。当前交付方式为有长度上限的文本汇总。
- 负责人与专家共用用户的审批策略（包括 MCP 逐次审批）。宿主仅向负责人开放三个团队工具，并在启动前通过 `config/read` 确认运行时原生 `multi_agent` 与 `multi_agent_v2` 均已关闭，防止非受控的嵌套委派。取消操作会级联中止所有活跃专家、拒绝未决审批并等待进程退出；应用重启后将未完成节点标为 `interrupted`，不自动重放。
- 执行树持久化于任务的 `teamRuns` 字段，记录父节点、角色、目标、状态、结果／错误与时间戳。单节点结果先脱敏再截取前 16,000 字符，并通过 `resultTruncated` 与 `resultOriginalChars` 标注是否节选及脱敏后原文长度。普通 Codex 任务产生的原生 `collabAgentToolCall`、`subAgentActivity` 仅记为活动日志，不替换负责人答复，也不扩展额外工具权限。

对应自动化测试为 [`team-runs.test.mjs`](../tests/team-runs.test.mjs) 与 [`codex.test.mjs`](../tests/codex.test.mjs)，覆盖派发与收齐、成员白名单、并发与节点上限、并行审批、失败处理、取消级联、重启恢复、多协议适配与原生协作事件处理。

## PDF、Office 预览与桌面构建握手

### Office 原件与本机转换

DOCX、XLSX 与 PPTX 均以原始字节保存、收录与下载；查看预览时通过本机安装的 LibreOffice 将选定历史版本转换为 PDF 后交由内置阅读器渲染。缺少 LibreOffice 时界面提示预览不可用，原件下载继续保持可用，不自动安装软件或上传文件至外部服务。

容器与内容校验覆盖 ZIP 路径、重复成员、CRC、压缩／解压体积、宏类型与主文档类型，收录前扫描解压文本中的凭据特征。预览转换前拦截外部关系、OLE 嵌入对象及主动数据加载结构，并以独立临时 profile、禁用宏与外链、20 秒超时及清理机制运行转换进程（属于文件内容与进程级防护，详见 [API.md](API.md#local-office-previews)）。自动化测试见 [`office-artifacts.test.mjs`](../tests/office-artifacts.test.mjs)（支持 `HITHER_TEST_REAL_OFFICE=1` 调用本机 LibreOffice）。

### 内置 PDF 渲染

[`PdfPreview`](../src/artifacts/PdfPreview.tsx) 基于延迟加载的本地 PDF.js 单页画布，支持翻页、适宽、缩放与错误重试；切换文件或组件卸载时中止渲染并销毁加载任务与 worker。传递给 worker 的字节经过复制，确保原件下载不受影响；单页像素绘制上限为 16 MP。生产服务确保 `.mjs` 以 `text/javascript`、`.wasm` 以 `application/wasm` 返回。相关测试见 `tests/artifact-format.test.mjs` 与 `tests/artifact-pdf.test.mjs`。

### 构建指纹与进程握手

[`runtime-revision.mjs`](../server/runtime-revision.mjs) 在服务端启动时计算构建指纹；[`desktop/main.cjs`](../desktop/main.cjs) 在复用或拉起本机服务时校验应用名、版本号、资料空间 ID 与构建指纹完全一致，避免复用过期服务或干扰旧进程。相关测试见 `tests/startup.test.mjs` 与 `tests/runtime-revision.test.mjs`。

打包并启动桌面应用后，可在仓库根目录执行以下只读脚本核对应用包路径与各端口握手匹配状态：

```sh
node --input-type=module <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const packagedRoot = fs.realpathSync('out/SecondU.app/Contents/Resources/app');
const manifest = JSON.parse(fs.readFileSync(path.join(packagedRoot, 'package.json'), 'utf8'));
const { computeRuntimeRevision } = await import(pathToFileURL(path.join(packagedRoot, 'server/runtime-revision.mjs')).href);
const revision = computeRuntimeRevision(packagedRoot);
const dataDir = process.env.HITHER_DATA_DIR || path.join(os.homedir(), 'Library/Application Support/Hither/data');
const spaceId = fs.existsSync(dataDir) ? createHash('sha256').update(fs.realpathSync(dataDir)).digest('hex').slice(0, 24) : null;
console.log({ packagedRoot, expectedRevision: revision, expectedSpaceId: spaceId });
for (const port of [58645, 58646, 58647, 58648, 58649]) {
  try {
    const health = await (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(800) })).json();
    const matches = health.status === 'ok' && health.application === manifest.name && health.version === manifest.version && health.revision === revision && spaceId !== null && health.spaceId === spaceId;
    console.log({ port, matches, revision: health.revision, spaceId: health.spaceId });
  } catch { console.log({ port, matches: false, health: 'unavailable' }); }
}
NODE
```

## 通信运行环境与授权

[`ImSetupService`](../server/im-setup.mjs) 实现运行环境选择、账号授权与目标会话绑定的三步连接向导。SecondU 托管环境位于当前空间的 `im/openclaw/`，锁定 OpenClaw `2026.9.7` 及固定版本官方插件（13 个渠道的授权条件与读写能力见 [COMMUNICATIONS.md](COMMUNICATIONS.md#授权方式与安装条件)）。安装由用户显式触发并校验版本号与 npm 完整性，不影响系统 Node.js 或全局 OpenClaw（托管环境要求 Node 24.16+ 或 26.1+）。

- **既有工具模式**：仅做版本探测、渠道列表查询与用户发起的显式检查／调用，不改动原工具凭据、插件或守护服务。
- **托管模式**：配置保存于 `0600` 权限文件，关闭自动回复与入站触发，不继承模型 Key；令牌不进入命令行参数或 API 状态；WhatsApp 二维码矩阵仅驻留内存并在过期或结束后清除，原始 CLI 输出不透传给前端。
- **进程生命周期**：通信网关以应用持有的前台子进程与本机空闲端口运行，不注册系统守护进程；账号在线状态需经结构化探活确认，读取与发送继续走预览保存与单次确认流程。

自动化测试覆盖于 `tests/im-setup.test.mjs` 与 `tests/im-cli.test.mjs`。官方参考：[渠道 CLI](https://docs.openclaw.ai/cli/channels)、[OpenClaw v2026.9.7 源码](https://github.com/openclaw/openclaw/tree/v2026.9.7)、[MIT 许可](https://github.com/openclaw/openclaw/blob/v2026.9.7/LICENSE)。

## 个人上下文冷启动与对外读取

- **本地记忆导入**：支持文件选择或摘要粘贴，在同层向导中逐条修正、确认并准备任务草稿。常规 `commit` 仅存候选，`review` 在单次事务中持久化原文、候选 v1 与确认 v2，并以完整核对内容做幂等绑定。已确认条目才进入常规检索，导出包保留状态、版本与简短证据。详见 [MEMORY-IMPORT.md](MEMORY-IMPORT.md)。
- **只读 MCP 授权**：通过独立本地 `stdio` MCP 服务向外部 AI 客户端暴露经本人审阅的固定快照。授权默认关闭，后续新增导入或修订不会自动扩大已授范围；每次工具调用实时重读授权文件，禁用后立即拦截下一次读取。详见 [INTEROPERABILITY.md](INTEROPERABILITY.md)。
