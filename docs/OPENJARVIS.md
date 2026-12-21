# OpenJarvis 设计参考与架构落地

OpenJarvis 在 SecondU 中作为模块边界与运行时度量的架构参考。SecondU 未安装或运行 OpenJarvis，未复制其源码，也未嵌套第二套 Agent 执行循环；真实任务执行由 Codex app-server 适配器负责，本地示例流程保持独立且明确标识为确定性演示。

设计对照基于公开提交 [`52659ca7c221703265fe46ff28c5b0a6e2b64c4a`](https://github.com/open-jarvis/OpenJarvis/tree/52659ca7c221703265fe46ff28c5b0a6e2b64c4a)（许可证：[Apache-2.0](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/LICENSE)，上游包元数据处于 Alpha 阶段）。

## 参考机制与落地边界

| 参考机制 | SecondU 已落地 | 后续规划 |
| --- | --- | --- |
| 模型、引擎、Agent、工具/记忆各自拥有状态 | `store/domain` 管理个人认知与产品实体；`runner` 管理任务、分工、审批与产物；`codex` 封装执行协议；`rooms` 管理会话与任务关联 | 实现第二套可替换执行适配器，完成受控对比后再决定是否引入 |
| 引擎能力登记与健康检查 | `GET /api/runtime/capabilities` 返回本机执行器可用性、模型配置状态、文本连接测试及能力边界 | 按提供方与模型逐项验证工具调用、流式响应与多模态兼容性 |
| 逐轮执行轨迹 | `GET /api/tasks/:id/trace` 返回原始事件、运行尝试、角色、审批和产物计数；每次启动记录当时的 adapter/provider/model/api，密钥绝不写入轨迹 | 跨设备统一轨迹、外部动作结果对账与可移植检查点 |
| 质量与性能分离评测 | 本地测试覆盖证据选择、审批、恢复、版本保护、会话、导入和迁移；轨迹记录真实本地墙钟耗时 | 模型质量评测、真实费用/能耗测量及同模型同任务对照；未测量的字段保持 `null` |
| 记忆与可追溯来源 | 仅向任务传递所选认知与有限来源摘录；原始来源与事实修订保留在 SecondU 数据层 | 自动检索、向量索引与模型抽取候选验证；自动抽取结果始终进入候选区，不覆盖正式认知 |

公开设计依据：[官方架构](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/docs/architecture/overview.md#L10-L54)、[InferenceEngine](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/src/openjarvis/engine/_stubs.py#L54-L131)、[工具规格](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/src/openjarvis/tools/_stubs.py#L119-L148)、[质量/性能评测区别](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/docs/user-guide/evaluations.md#L3-L56)、[多轮轨迹执行器](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/src/openjarvis/evals/core/agentic_runner.py#L1-L62)。

## 运行时能力与轨迹接口

`GET /api/runtime/capabilities` 返回 `RuntimeCapabilities`：
- `codex-app-server.available` 表示本机检测到可用的 Codex 可执行程序。
- `provider.configured` 表示当前连接已保存密钥。
- `textConnectionTest` 验证文本 Responses 连通性（工具调用兼容性需另行验证）。
- `openJarvis` 固定返回 `{ integration: 'design-reference', codeReused: false, installed: false }`。

`GET /api/tasks/:id/trace` 返回 `TaskTrace`：
- `attempts` 由真实的 `started` 与终态事件汇总，包含起止时间、结果及运行时的配置快照；未记录历史配置的旧任务返回 `runtime: null`。
- `measurements.wallClockMs` 统计各次尝试的本地事件墙钟差值（涵盖等待审批与人工介入时间，反映整体交互周期而非纯模型推理耗时）；运行中的尝试持续累加。
- `agentRunCount`、`approvalRequestCount`、`artifactCount` 直接来自持久化任务记录。
- `inputTokens`、`outputTokens`、`costUsd`、`energyJoules` 当前返回 `null`，`quality` 返回 `'not_assessed'`；未知指标显式留空，任务 `completed` 状态与人工质量验收分开记录。

## 引入第二执行器的准入标准

在决定是否引入 OpenJarvis 引擎、工具或评测模块作为第二执行器前，需在相同模型、相同工具权限与同一组中文任务下，受控对比以下指标：所选认知与原文利用率、用户纠正响应、实际任务完成率、产物可编辑性、中断恢复、首个有效反馈延迟、总耗时及实际调用费用。

对上述固定提交的源码核查也记录了三项上游实现边界（仅适用于该版本快照）：
- DeepSeek 非流式请求未转发 `tools` / `tool_choice`（见 [DeepSeek 请求实现](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/src/openjarvis/engine/cloud.py#L1211-L1261)）。
- 浏览器工具启动独立无头 Chromium 进程（见 [浏览器实现](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/src/openjarvis/tools/browser.py#L14-L32)）。
- 检查点机制只恢复本地运行状态，外部动作的幂等性与精确一次执行需由上层协议保障（见 [恢复接口](https://github.com/open-jarvis/OpenJarvis/blob/52659ca7c221703265fe46ff28c5b0a6e2b64c4a/src/openjarvis/agents/manager.py#L377-L437)）。
