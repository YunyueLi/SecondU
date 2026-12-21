# 模型连接预设

SecondU 内置以下官方兼容模型服务预设，均采用 Bearer API Key 与 Chat Completions 协议（请求地址为 Base URL 后拼接 `/chat/completions`）：

| 服务 | 默认 Base URL | 官方依据 |
| --- | --- | --- |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | [Google OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai) |
| Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | [百炼 Base URL 总览](https://help.aliyun.com/zh/model-studio/base-url) |
| GLM | `https://open.bigmodel.cn/api/paas/v4` | [智谱 OpenAI SDK](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction) |
| Doubao | `https://ark.cn-beijing.volces.com/api/v3` | [方舟 OpenAI SDK](https://docs.volcengine.com/docs/ark/compatible-with-openai-sdk?lang=zh)、[鉴权](https://docs.volcengine.com/docs/ark/base-url-and-authentication?lang=en) |
| MiniMax | `https://api.minimax.cn/v1` | [MiniMax OpenAI SDK](https://platform.minimax.cn/docs/api-reference/text-openai-api) |

## 服务配置说明

- **Qwen**：默认指向北京地域；地域、业务空间与计费方案需与密钥匹配。
- **GLM**：默认使用通用 API 地址；Coding Plan 需切换为对应专用地址。
- **Doubao**：使用方舟 API Key，模型 ID 填写账号已开通的模型名或推理接入点。
- **MiniMax**：默认采用中国站 API 地址（`api.minimax.cn`），国际站账号按控制台说明调整 Base URL。

上述预设仅在新建连接时提供快捷填充，不会改动或覆盖已保存的连接地址、模型、密钥、默认连接与助理绑定。新建连接时模型 ID 默认留空，由用户按官方控制台填写，不提供硬编码猜测列表。由于各模型思考参数规范不同，这五家预设均采用模型默认推理配置，不自动附带通用 `reasoning_effort`。

## 测试与图标来源

`tests/provider-presets.test.mjs` 使用本地测试服务校验预设元数据、SVG 来源与哈希、本地 Chat 请求格式、编辑保存后的模型保留以及既有默认连接的稳定性；实际云端模型的工具调用、多轮推理与多模态支持以用户选定模型的在线验证为准。

图标位于 `public/brand/providers/`，源自固定版本的 Lobe Icons（MIT 许可）并附逐文件哈希校验，选择器统一展示彩色图标符号。
