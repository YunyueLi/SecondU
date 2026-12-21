import { HITHER_BASE_INSTRUCTIONS, HITHER_DEVELOPER_INSTRUCTIONS } from './identity.mjs';
import { runtimePolicy } from './execution-settings.mjs';
import brand from '../shared/brand.json' with { type: 'json' };
import { providerHeaders } from './provider-headers.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, realpath, mkdtemp, readFile, rm } from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { codexCommand } from './codex-runtime.mjs';
import { inlineImage, ATTACHMENT_COUNT } from './attachment-input.mjs';
import { runtimeError, cancelledError } from './codex-transport.mjs';

const execFileAsync = promisify(execFile);

export const MODEL_PROVIDER_ID = 'secondu';
export const API_KEY_ENV = 'HITHER_PROVIDER_API_KEY';
export const clientInfo = { name: 'hither', title: `${brand.name}`, version: '0.1.0' };

// Native capabilities disabled only for the bounded material-extraction turn.
// The installed runtime still exposes request_user_input; the host rejects it.
export const EXTRACTION_DISABLED_FEATURES = Object.freeze([
  'multi_agent',
  'multi_agent_v2',
  'shell_tool',
  'unified_exec',
  'view_image',
  'apps',
  'plugins',
  'remote_plugin',
  'memories',
  'browser_use',
  'computer_use',
  'image_generation',
  'code_mode',
  'code_mode_host',
  'sleep_tool',
  'goals',
  'skill_search',
  'hooks',
  'request_permissions_tool',
  'workspace_dependencies',
  'tool_suggest',
]);

const extractionProtocols = new Map();

export async function verifyExtractionProtocol({ nativeSchema }) {
  const command = codexCommand();
  let signature = command;
  try {
    const stat = statSync(command);
    signature += `:${stat.mtimeMs}:${stat.size}`;
  } catch {
    /* PATH commands are checked by schema generation. */
  }
  if (!extractionProtocols.has(signature)) {
    extractionProtocols.set(
      signature,
      (async () => {
        const directory = await mkdtemp(path.join(os.tmpdir(), 'secondu-codex-schema-'));
        try {
          await execFileAsync(
            command,
            ['app-server', 'generate-json-schema', '--experimental', '--out', directory],
            {
              timeout: 15000,
              maxBuffer: 1024 * 1024,
              env: {
                PATH: process.env.PATH || '/usr/bin:/bin',
                HOME: directory,
                CODEX_HOME: directory,
              },
            },
          );
          const load = async name =>
            JSON.parse(await readFile(path.join(directory, 'v2', name + '.json'), 'utf8'))
              .properties ?? {};
          const [thread, turn] = await Promise.all([
            load('ThreadStartParams'),
            load('TurnStartParams'),
          ]);
          return {
            environments:
              Object.hasOwn(thread, 'environments') && Object.hasOwn(turn, 'environments'),
            outputSchema: Object.hasOwn(turn, 'outputSchema'),
          };
        } finally {
          await rm(directory, { recursive: true, force: true });
        }
      })(),
    );
  }
  let supported;
  try {
    supported = await extractionProtocols.get(signature);
  } catch {
    extractionProtocols.delete(signature);
    throw runtimeError(
      '无法核对本机 Codex 的材料抽取协议，未启动模型。请检查或更新运行时。',
      'CODEX_EXTRACTION_UNSUPPORTED',
    );
  }
  if (!supported.environments || (nativeSchema && !supported.outputSchema)) {
    throw runtimeError(
      '本机 Codex 不支持所需的隔离抽取或结构化输出协议，未启动模型。',
      'CODEX_EXTRACTION_UNSUPPORTED',
    );
  }
}

export function toml(value) {
  if (Array.isArray(value)) return `[${value.map(toml).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}=${toml(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

export function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  );
}

export function providerConfig(settings) {
  if (!settings || settings.api !== 'responses')
    throw runtimeError('当前运行时需要 Responses API 配置。', 'INVALID_PROVIDER');
  if (
    typeof settings.model !== 'string' ||
    !settings.model.trim() ||
    settings.model.length > 200 ||
    /[\r\n\0]/u.test(settings.model)
  ) {
    throw runtimeError('请先填写有效的模型名称。', 'INVALID_PROVIDER');
  }
  let url;
  try {
    url = new URL(settings.baseUrl);
  } catch {
    throw runtimeError('模型服务地址无效。', 'INVALID_PROVIDER');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !loopback) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw runtimeError(
      '模型地址须为 HTTPS（本机服务可用 HTTP），且不能包含凭据、查询参数或片段。',
      'INVALID_PROVIDER',
    );
  }
  return {
    name: `${brand.name} Responses`,
    base_url: url.href.replace(/\/+$/u, ''),
    wire_api: 'responses',
    env_key: API_KEY_ENV,
    requires_openai_auth: false,
    supports_websockets: false,
    request_max_retries: 0,
    stream_max_retries: 0,
    http_headers: providerHeaders(settings),
  };
}

export async function prepareCodexSession({
  workspace,
  settings,
  apiKey,
  prompt,
  images,
  threadId,
  signal,
  codexHome,
  approvalMode,
  dynamicTools,
  allowSubagents,
  skills,
  skillReadRoots,
  skillEnvironment,
  extractOnly,
  outputSchema,
  verifyExtraction,
}) {
  if (signal?.aborted) throw cancelledError();
  if (
    extractOnly &&
    (dynamicTools.length ||
      threadId ||
      skills.length ||
      skillReadRoots.length ||
      Object.keys(skillEnvironment).length)
  ) {
    throw runtimeError(
      '材料抽取不能提供工具、技能或恢复其他任务会话。',
      'INVALID_EXTRACTION_SCOPE',
    );
  }
  if (
    outputSchema !== undefined &&
    (!extractOnly ||
      !outputSchema ||
      typeof outputSchema !== 'object' ||
      Array.isArray(outputSchema))
  ) {
    throw runtimeError('结构化输出只用于明确的材料抽取。', 'INVALID_EXTRACTION_SCHEMA');
  }
  if (extractOnly) {
    await verifyExtraction({ nativeSchema: outputSchema !== undefined });
    if (signal?.aborted) throw cancelledError();
    allowSubagents = false;
  }
  const policy = extractOnly
    ? { approvalPolicy: 'never', approvalsReviewer: 'user', access: 'read-only' }
    : runtimePolicy(approvalMode);
  const provider = providerConfig(settings);
  if (typeof apiKey !== 'string' || !apiKey.trim())
    throw runtimeError('请先配置模型 API Key。', 'MISSING_API_KEY');
  if (!Array.isArray(images) || images.length > ATTACHMENT_COUNT)
    throw runtimeError('每轮最多输入 6 张图片。', 'INVALID_IMAGE_INPUT');
  const imageInput = images.map(image => {
    if (image?.type !== 'image')
      throw runtimeError('图片输入必须使用已验证的本地原件。', 'INVALID_IMAGE_INPUT');
    inlineImage(image.url);
    return { type: 'image', url: image.url };
  });
  if (typeof prompt !== 'string' || (!prompt.trim() && !imageInput.length))
    throw runtimeError('任务内容不能为空。', 'INVALID_PROMPT');
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace))
    throw runtimeError('任务工作目录必须是绝对路径。', 'INVALID_WORKSPACE');
  await mkdir(workspace, { recursive: true, mode: 0o700 });
  workspace = await realpath(workspace);
  codexHome = path.resolve(
    codexHome || path.join(path.dirname(workspace), '.hither-codex', path.basename(workspace)),
  );
  await mkdir(codexHome, { recursive: true, mode: 0o700 });
  codexHome = await realpath(codexHome);
  if (isWithin(workspace, codexHome) || isWithin(codexHome, workspace)) {
    throw runtimeError('运行时状态目录与任务工作目录必须相互独立。', 'INVALID_WORKSPACE');
  }
  if (
    !Array.isArray(skills) ||
    skills.length > 12 ||
    !Array.isArray(skillReadRoots) ||
    skillReadRoots.length > 4 ||
    skills.some(
      item =>
        typeof item?.name !== 'string' ||
        typeof item?.path !== 'string' ||
        !path.isAbsolute(item.path) ||
        !isWithin(codexHome, path.resolve(item.path)),
    )
  ) {
    throw runtimeError('任务技能范围无效。', 'INVALID_SKILL_SCOPE');
  }
  const readRoots = [];
  for (const root of skillReadRoots) {
    if (typeof root !== 'string' || !path.isAbsolute(root))
      throw runtimeError('技能读取目录无效。', 'INVALID_SKILL_SCOPE');
    const real = await realpath(root);
    if (isWithin(real, workspace))
      throw runtimeError('技能目录不能扩大任务写入范围。', 'INVALID_SKILL_SCOPE');
    readRoots.push(real);
  }
  if (
    !skillEnvironment ||
    typeof skillEnvironment !== 'object' ||
    Array.isArray(skillEnvironment) ||
    Object.entries(skillEnvironment).some(
      ([key, value]) =>
        !/^[A-Z][A-Z0-9_]{0,99}$/.test(key) ||
        (key !== 'SECONDU_NODE_MODULES' &&
          /^(?:HOME|USERPROFILE|CODEX_HOME|PATH|SHELL|ENV|BASH_ENV|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONHOME|LD_.*|DYLD_.*|HITHER_.*|SECONDU_.*)$/.test(
            key,
          )) ||
        typeof value !== 'string' ||
        value.length > 10000,
    )
  ) {
    throw runtimeError('技能环境配置无效。', 'INVALID_SKILL_ENVIRONMENT');
  }
  const secrets = [
    apiKey,
    ...Object.entries(skillEnvironment)
      .filter(([key]) => key !== 'SECONDU_NODE_MODULES')
      .map(([, value]) => value),
  ];
  const config = {
    ...(allowSubagents ? {} : { 'features.multi_agent': false, 'features.multi_agent_v2': false }),
    ...(extractOnly
      ? Object.fromEntries(
          EXTRACTION_DISABLED_FEATURES.map(feature => [`features.${feature}`, false]),
        )
      : {}),
    model_provider: MODEL_PROVIDER_ID,
    model: settings.model.trim(),
    [`model_providers.${MODEL_PROVIDER_ID}`]: provider,
    approval_policy: policy.approvalPolicy,
    approvals_reviewer: policy.approvalsReviewer,
    // The legacy workspace-write policy allows reads across the whole host.
    // This named profile instead permits minimal OS reads and this directory only.
    ...(!extractOnly && approvalMode === 'full'
      ? { sandbox_mode: 'danger-full-access' }
      : {
          default_permissions: 'hither',
          'permissions.hither.filesystem': {
            ':minimal': 'read',
            [workspace]: extractOnly ? 'read' : 'write',
            ...Object.fromEntries(readRoots.map(root => [root, 'read'])),
          },
          'permissions.hither.network.enabled': false,
        }),
    'shell_environment_policy.inherit': Object.keys(skillEnvironment).length ? 'all' : 'none',
    ...(Object.keys(skillEnvironment).length
      ? { 'shell_environment_policy.include_only': Object.keys(skillEnvironment) }
      : {}),
    'shell_environment_policy.set': { PATH: process.env.PATH || '/usr/bin:/bin', HOME: workspace },
    allow_login_shell: false,
    project_doc_max_bytes: 0,
    web_search: 'disabled',
    'analytics.enabled': false,
    'feedback.enabled': false,
    'history.persistence': 'none',
    'features.memories': false,
    'features.remote_control': false,
    'features.remote_plugin': false,
    check_for_update_on_startup: false,
  };
  // Reqwest can discover the macOS system proxy even with an isolated env.
  // Keep local protocol bridges on loopback; remote providers keep their proxy.
  const env = {
    PATH: process.env.PATH || '/usr/bin:/bin',
    HOME: codexHome,
    CODEX_HOME: codexHome,
    NO_PROXY: 'localhost,127.0.0.1,::1',
    no_proxy: 'localhost,127.0.0.1,::1',
    ...skillEnvironment,
    [API_KEY_ENV]: apiKey,
    RUST_LOG: 'error',
  };
  for (const key of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'LANG', 'LC_ALL']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return {
    workspace,
    codexHome,
    policy,
    imageInput,
    allowSubagents,
    readRoots,
    secrets,
    config,
    env,
  };
}

export function verifyEffectiveConfig({
  effective,
  extractOnly,
  allowSubagents,
  approvalMode,
  policy,
  workspace,
  readRoots,
}) {
  if (
    extractOnly &&
    EXTRACTION_DISABLED_FEATURES.some(feature => effective?.features?.[feature] !== false)
  ) {
    throw runtimeError(
      '本机 Codex 未确认关闭材料抽取的工具能力，未启动模型。',
      'CODEX_EXTRACTION_UNSUPPORTED',
    );
  }
  if (
    !allowSubagents &&
    (effective?.features?.multi_agent !== false || effective?.features?.multi_agent_v2 !== false)
  ) {
    throw runtimeError(
      '本机 Codex 未确认禁用专家的再次委派，已停止本轮团队执行。',
      'CODEX_TEAM_BOUNDARY_UNSUPPORTED',
    );
  }
  const fs = effective?.permissions?.hither?.filesystem;
  if (
    effective?.approval_policy !== policy.approvalPolicy ||
    effective?.approvals_reviewer !== policy.approvalsReviewer
  ) {
    throw runtimeError(
      '本机 Codex 未确认所选审批策略，已停止运行；没有改用更宽松的策略。',
      'CODEX_APPROVAL_POLICY_UNSUPPORTED',
    );
  }
  if (
    !extractOnly && approvalMode === 'full'
      ? effective?.sandbox_mode !== 'danger-full-access' || effective?.default_permissions != null
      : effective?.default_permissions !== 'hither' ||
        fs?.[':minimal'] !== 'read' ||
        fs?.[workspace] !== (extractOnly ? 'read' : 'write') ||
        Object.entries(fs || {}).some(
          ([key, value]) =>
            value != null &&
            (![':minimal', workspace, ...readRoots].includes(key) ||
              (readRoots.includes(key) && value !== 'read')),
        ) ||
        readRoots.some(root => fs?.[root] !== 'read') ||
        effective?.permissions?.hither?.network?.enabled !== false
  ) {
    throw runtimeError(
      '本机 Codex 未确认任务目录权限配置，已停止运行。请升级到支持命名权限配置的版本。',
      'CODEX_SANDBOX_UNSUPPORTED',
    );
  }
}

export function buildThreadParams({
  workspace,
  settings,
  policy,
  extractOnly,
  approvalMode,
  threadId,
  dynamicTools,
}) {
  return {
    cwd: workspace,
    model: settings.model.trim(),
    modelProvider: MODEL_PROVIDER_ID,
    approvalPolicy: policy.approvalPolicy,
    approvalsReviewer: policy.approvalsReviewer,
    ...(extractOnly
      ? { environments: [], permissions: 'hither' }
      : approvalMode === 'full'
        ? { sandbox: 'danger-full-access' }
        : {}),
    baseInstructions: HITHER_BASE_INSTRUCTIONS,
    developerInstructions: HITHER_DEVELOPER_INSTRUCTIONS,
    ...(threadId ? { threadId } : dynamicTools.length ? { dynamicTools } : {}),
  };
}

export function buildTurnParams({
  threadId,
  workspace,
  prompt,
  imageInput,
  skills,
  settings,
  policy,
  extractOnly,
  outputSchema,
  approvalMode,
}) {
  return {
    threadId,
    cwd: workspace,
    input: [
      ...(prompt.trim() ? [{ type: 'text', text: prompt, text_elements: [] }] : []),
      ...imageInput,
      ...skills.map(({ name, path }) => ({ type: 'skill', name, path })),
    ],
    model: settings.model.trim(),
    ...(['low', 'medium', 'high', 'max'].includes(settings.reasoningEffort)
      ? { effort: settings.reasoningEffort }
      : {}),
    approvalPolicy: policy.approvalPolicy,
    approvalsReviewer: policy.approvalsReviewer,
    ...(extractOnly
      ? {
          environments: [],
          permissions: 'hither',
          ...(outputSchema !== undefined ? { outputSchema } : {}),
        }
      : approvalMode === 'full'
        ? { sandboxPolicy: { type: 'dangerFullAccess' } }
        : {}),
  };
}

const bounded = value => (typeof value === 'string' ? value.slice(0, 1000) : null);
function nativeDetail(value) {
  const trim = (part, limit) =>
    typeof part === 'string'
      ? part.slice(0, limit)
      : Array.isArray(part)
        ? part.map(item => trim(item, limit))
        : part && typeof part === 'object'
          ? Object.fromEntries(Object.entries(part).map(([key, item]) => [key, trim(item, limit)]))
          : part;
  let detail = JSON.stringify(value);
  for (let limit = 512; detail.length > 14000 && limit >= 16; limit /= 2)
    detail = JSON.stringify({ ...trim(value, limit), truncated: true });
  return detail;
}

export function formatCollaborationEvent(method, nativeItem, childThreads) {
  if (nativeItem.type === 'collabAgentToolCall') {
    for (const thread of nativeItem.receiverThreadIds ?? [])
      if (typeof thread === 'string' && childThreads.size < 64) childThreads.add(thread);
    return {
      type: 'runtime.collaboration',
      label: method === 'item/started' ? 'Codex 开始协作操作' : 'Codex 协作操作已返回',
      detail: nativeDetail({
        itemId: bounded(nativeItem.id),
        tool: bounded(nativeItem.tool),
        status: bounded(nativeItem.status),
        senderThreadId: bounded(nativeItem.senderThreadId),
        receiverThreadIds: (nativeItem.receiverThreadIds ?? []).slice(0, 8).map(bounded),
        prompt: bounded(nativeItem.prompt),
        model: bounded(nativeItem.model),
        reasoningEffort: bounded(nativeItem.reasoningEffort),
        agentsStates: Object.fromEntries(
          Object.entries(nativeItem.agentsStates ?? {})
            .slice(0, 8)
            .map(([key, state]) => [
              key.slice(0, 128),
              {
                status: String(state?.status ?? 'unknown').slice(0, 40),
                message: typeof state?.message === 'string' ? state.message.slice(0, 400) : null,
              },
            ]),
        ),
        omittedAgents: Math.max(0, Object.keys(nativeItem.agentsStates ?? {}).length - 8),
      }),
    };
  }
  if (typeof nativeItem.agentThreadId === 'string' && childThreads.size < 64)
    childThreads.add(nativeItem.agentThreadId);
  return {
    type: 'runtime.subagent_activity',
    label: 'Codex 子任务状态已更新',
    detail: nativeDetail({
      itemId: bounded(nativeItem.id),
      kind: bounded(nativeItem.kind),
      agentThreadId: bounded(nativeItem.agentThreadId),
      agentPath: bounded(nativeItem.agentPath),
    }),
  };
}
