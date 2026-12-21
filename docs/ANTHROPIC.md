# Anthropic Messages 接入

SecondU 直接向 Anthropic `/v1/messages` 发起原生请求（不经过 OpenRouter），由本机 Codex app-server 统一管理任务工具、安全边界与逐次审批。

## 连接配置

连接参数为 `provider: anthropic`、`api: messages`，默认地址 `https://api.anthropic.com/v1`。模型 ID 由用户按账号可用权限自行填写（官方模型文档包含 `claude-sonnet-5-5` 等型号），连通性与权限以连接测试结果为准。配置新连接时保留既有连接与默认模型。

请求头携带 `x-api-key` 与 `anthropic-version: 2023-06-01`。密钥保存在每连接隔离的本机凭据文件中，不会写入 bootstrap、事件日志或导出文件。当前支持标准 API Key 认证（多工作区密钥选择、OAuth、Bedrock 与 Vertex IAM 暂未接入）。

## 协议桥接与行为

- **连接测试**：原生非流式文本请求，校验完整 `end_turn` 与非空文本响应，拦截 HTTP 200 空对象。
- **协议转换**：将 Codex Responses 请求映射为 Messages 的 `system`、`messages` 及客户端 `tools/input_schema`；保留函数命名空间与自由文本工具身份，并将工具结果紧接调用后以 `user/tool_result` 回传。
- **响应交付**：本机桥接入口使用随机令牌鉴权，待上游返回完整响应后向 Codex 交付 Responses 事件（整段返回模式，非逐 token 流式）。
- **严格校验**：仅接受合法的 `end_turn` 与 `tool_use`；遇到截断、空响应、未知内容块、未声明工具或 HTTP 错误时立即报错终止，不做隐式重试、不切换模型、不合成结果。
- **取消与产物**：取消任务时立即中止上游请求并清理本机桥与 Codex 进程；普通文本回复仅保留为对话消息，只有实际写入的工作区文件进入任务产物。

## 思考块与续跑边界

由于新款 Anthropic 模型不支持统一关闭思考模式（`thinking: disabled`），SecondU 对该连接不发送 OpenAI `reasoning_effort`，也不覆盖 Anthropic `thinking` / `output_config`，保持模型默认行为，并在设置页隐藏思考强度选项。

在工具调用回合中，响应可能包含 `thinking`、`redacted_thinking` 及对应签名。遵循官方文档要求，本机桥仅在单次执行的内存中缓存完整消息块，校验原始前缀后原样回送，不将原始思考内容暴露为活动摘要，也不持久化到事件、对话或导出文件中。单次执行缓存上限为 256 个工具调用、16 MiB。

用户继续已有任务时，系统会创建新的 Codex thread，并依据该任务已有对话与工作区文件重建上下文，避免复用缺失签名块的旧工具历史。先前对话作为参考上下文注入提示词（最近 30 条保留角色），用户指令与纠正单独完整列出；已有文件与审批记录完整保留，且不会自动重放历史动作。

当前桥接范围限于纯文本与客户端工具调用：明确拒绝图片、音频、文档块、Anthropic 服务端工具、强制工具选择以及 Responses 服务端会话状态。默认最大输出为 8192 tokens，单次上游请求超时 120 秒（实际配额受具体模型与账号限额约束）。

## 测试覆盖

`tests/anthropic.test.mjs` 覆盖原生认证与文本测试、带签名思考块的工具回送、无原始思考泄漏、不支持内容拦截、HTTP 错误处理与请求取消。设置 `HITHER_TEST_REAL_CODEX=1` 时，回归测试通过本地 Anthropic fixture 驱动真实 Codex 执行 `printf`，验证工具结果往返、普通回复零产物以及续跑重建 thread。实际云端账号、具体模型表现、长上下文与多模态支持以对应环境的在线验证为准。

## 官方参考

- [API overview：端点与认证](https://platform.claude.com/docs/en/api/overview)
- [Models overview：当前模型 ID](https://platform.claude.com/docs/en/models/overview)
- [Using the Messages API：完整对话历史与消息结构](https://platform.claude.com/docs/en/build-with-claude/working-with-messages)
- [Handle tool calls：tool_use/tool_result 与顺序约束](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
- [API errors：思考块不可改写、不能禁用思考的模型、错误结构](https://platform.claude.com/docs/en/api/errors)
