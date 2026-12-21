# 内置 Codex CLI 与版本更新

从 v0.3.0 起，SecondU 桌面构建内置固定版本的 Codex CLI，通过本地 `stdio` app-server 驱动任务执行，并随桌面应用整体升级。用户安装 SecondU 后只需配置模型连接即可使用，无需单独安装 Codex App、Node.js 或 CLI。

## 版本清单与打包机制

- **版本清单**：[`shared/codex-runtime.json`](../shared/codex-runtime.json) 是唯一版本源，固定记录稳定版本号、官方 npm 下载地址、目标架构与 SHA-512 校验值。
- **构建校验**：[`scripts/package-codex-runtime.mjs`](../scripts/package-codex-runtime.mjs) 在打包阶段下载并校验原始压缩包（命中缓存时同样重新校验），每次从原始包干净解压，核对版本号、目录布局和可执行文件，并保留配套程序、资源与上游许可声明。
- **打包封装**：`npm run desktop:package` 将组件放入 `SecondU.app/Contents/Resources/app/runtime/codex/` 后执行应用签名。仓库仅跟踪清单与许可文件，下载缓存与应用构建产物均被忽略。
- **运行时隔离**：已打包应用严格加载内置组件；若组件缺失或版本不符则报告不可用，不回退到 `PATH`、其他应用或开发环境变量。源码开发模式继续支持 `HITHER_CODEX_BIN` 与本地发现机制。
- **状态隔离**：内置 CLI 使用 SecondU 专属隔离目录，升级应用不会影响用户独立安装的 Codex 及其账户配置。组件版本与构建标识写入后端身份，防止旧服务跨版本复用。

当前桌面打包器支持 macOS；清单中的 Linux x64 条目用于兼容性 CI。各架构（macOS arm64、Intel Mac、Linux x64）的运行状态以对应平台的实测与 CI 结果为准。

## 上游版本跟踪

[`ci.yml`](../.github/workflows/ci.yml) 对清单锁定的版本执行真实 CLI 与本地合成模型的协议回归，覆盖启动、权限、工具进程、取消、结构化抽取、三种协议接口、动态工具、文件结果和跨进程恢复，全程不接触私人数据或真实计费模型。

[`codex-compatibility.yml`](../.github/workflows/codex-compatibility.yml) 按日定时（并支持手动触发）检查官方稳定版；发现新版本后在 macOS 与 Linux 运行兼容性测试，候选产出仅写入 `.local`，不修改正式清单，也不触发自动发布。

维护者升级流程：

1. 审阅候选兼容性测试结果、上游变更日志与许可证更新。
2. 将通过验证的清单写入 `shared/codex-runtime.json`，同步更新 `docs/licenses/codex-版本-LICENSE.txt` 与 `NOTICE.txt`。
3. 构建桌面应用，验证真实任务、旧会话恢复、资料保留和安装包完整性。
4. 按正式发布流程生成签名更新包与发布说明。客户端后台检测更新后，仅在确认无进行中任务且数据已保存时执行安装与重启，避免在任务中途替换 CLI。

本地候选检查命令：

```sh
node scripts/check-codex-update.mjs
node scripts/check-codex-update.mjs --prepare
node scripts/package-codex-runtime.mjs .local/codex-candidate/runtime .local/codex-candidate/lock.json .local/codex-candidate/notices
HITHER_CODEX_BIN="$PWD/.local/codex-candidate/runtime/bin/codex" HITHER_TEST_REAL_CODEX=1 node --test tests/codex.test.mjs tests/codex-extraction-runtime.test.mjs tests/codex-runtime-integration.test.mjs
```

定时检查工作流在合并至 GitHub 默认分支后自动按计划执行。

## 隔离安装与升级验证

可使用 `HITHER_USER_DATA_DIR` 指定独立桌面资料目录，或使用 `HITHER_DATA_DIR` 指定独立后端资料目录进行隔离测试，无需改动默认用户目录。验证时应搭配干净 `PATH` 与故意失效的外部 CLI 路径，确认应用准确报告内置版本、正常完成工具调用并支持会话恢复。

本机隔离目录验证、全新设备安装、真实模型连通性与正式签名自动更新属于不同阶段的验证范围，需分别执行并记录结果。

参考文档：[OpenAI app-server 文档](https://learn.chatgpt.com/docs/app-server)（协议结构随 CLI 版本演进）。
