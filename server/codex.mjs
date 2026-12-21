import { contextUsageFromRuntime } from './execution-settings.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { codexCommand } from './codex-runtime.mjs';
import { taskEventActivity } from './task-event-activity.mjs';
import {
  AppServerTransport,
  runtimeError,
  cancelledError,
  redact,
  deferred,
} from './codex-transport.mjs';
import {
  clientInfo,
  verifyExtractionProtocol,
  toml,
  prepareCodexSession,
  verifyEffectiveConfig,
  buildThreadParams,
  buildTurnParams,
  formatCollaborationEvent,
} from './codex-config.mjs';

export { codexCommand } from './codex-runtime.mjs';
export { AppServerTransport } from './codex-transport.mjs';
export { EXTRACTION_DISABLED_FEATURES } from './codex-config.mjs';

const execFileAsync = promisify(execFile);

export async function probeCodex({ command = codexCommand() } = {}) {
  try {
    const { stdout } = await execFileAsync(command, ['--version'], {
      timeout: 5000,
      maxBuffer: 16_384,
      windowsHide: true,
    });
    const version = stdout.trim();
    return version.startsWith('codex-cli ') ? { available: true, version } : { available: false };
  } catch {
    return { available: false };
  }
}

/**
 * One subprocess per active task. Reuse codexHome and threadId to resume explicitly.
 * Provider compatibility is not established by a successful local RPC handshake.
 */
export async function runCodex({
  workspace,
  settings,
  apiKey,
  prompt = '',
  images = [],
  threadId,
  onEvent = () => {},
  onApproval,
  signal,
  codexHome,
  approvalMode = 'ask',
  dynamicTools = [],
  onDynamicTool,
  allowSubagents = true,
  skills = [],
  skillReadRoots = [],
  skillEnvironment = {},
  extractOnly = false,
  outputSchema,
  verifyExtraction = verifyExtractionProtocol,
  transportFactory = options => new AppServerTransport(options),
  requestTimeoutMs = 20_000,
} = {}) {
  const session = await prepareCodexSession({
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
  });
  ({ workspace, codexHome, allowSubagents } = session);
  const { policy, imageInput, readRoots, secrets, config, env } = session;
  const transport = transportFactory({
    cwd: workspace,
    env,
    secret: secrets,
    requestTimeoutMs,
    args: Object.entries(config).flatMap(([key, value]) => ['-c', `${key}=${toml(value)}`]),
  });
  const done = deferred(),
    stopped = deferred();
  const messages = new Map(),
    items = new Map(),
    childThreads = new Set();
  const declaredTools = new Set(dynamicTools.map(tool => tool.name)),
    handledToolCalls = new Set();
  let currentThread = threadId,
    currentTurn,
    turnFinished = false,
    wasCancelled = false,
    finishing = false,
    stopError,
    eventQueue = Promise.resolve();
  const stop = error => {
    stopError ||= error;
    stopped.reject(stopError);
  };
  const emit = event => {
    const { activity, ...fields } = event;
    const lifecycle = taskEventActivity(activity, value => redact(value, secrets));
    const safe = {
      ...fields,
      label: redact(event.label, secrets),
      ...(event.detail === undefined ? {} : { detail: redact(event.detail, secrets) }),
      ...(lifecycle ? { activity: lifecycle } : {}),
    };
    eventQueue = eventQueue.then(() => onEvent(safe));
    eventQueue.catch(stop);
    return eventQueue;
  };
  const request = (method, params) =>
    stopError
      ? Promise.reject(stopError)
      : Promise.race([transport.request(method, params), stopped.promise]);
  const abort = () => {
    wasCancelled = true;
    stop(cancelledError());
  };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  transport.on('failure', error => {
    if (!finishing) stop(error);
  });
  transport.on('notification', ({ method, params = {} }) => {
    // Native Codex delegation is runtime evidence. Preserve its bounded IDs and
    // states before the root-turn filter, without treating child replies as the
    // root result or silently granting child tool requests new permissions.
    const nativeItem = params.item;
    if (
      extractOnly &&
      ['item/started', 'item/completed'].includes(method) &&
      nativeItem &&
      !['agentMessage', 'userMessage', 'reasoning'].includes(nativeItem.type)
    ) {
      stop(
        runtimeError(
          '材料抽取运行时尝试了未授权的工具或委派，已停止本轮。',
          'CODEX_EXTRACTION_TOOL_DENIED',
        ),
      );
      return;
    }
    if (
      ['item/started', 'item/completed'].includes(method) &&
      nativeItem &&
      ['collabAgentToolCall', 'subAgentActivity'].includes(nativeItem.type) &&
      (!params.threadId || params.threadId === currentThread || childThreads.has(params.threadId))
    ) {
      emit(formatCollaborationEvent(method, nativeItem, childThreads));
    }
    if (params.threadId && currentThread && params.threadId !== currentThread) return;
    if (params.turnId && currentTurn && params.turnId !== currentTurn) return;
    if (method === 'turn/started') currentTurn = params.turn?.id;
    if (
      method === 'item/autoApprovalReview/started' ||
      method === 'item/autoApprovalReview/completed'
    ) {
      const review = params.review;
      if (
        review &&
        ['inProgress', 'approved', 'denied', 'timedOut', 'aborted'].includes(review.status)
      ) {
        emit({
          type: 'runtime.auto_review',
          label: {
            inProgress: '正在自动审查操作',
            approved: '自动审查已批准',
            denied: '自动审查已拒绝',
            timedOut: '自动审查超时',
            aborted: '自动审查已中止',
          }[review.status],
          detail: JSON.stringify({
            reviewId: params.reviewId,
            status: review.status,
            riskLevel: review.riskLevel ?? null,
            rationale: review.rationale ?? null,
          }),
        });
      }
    }
    if (method === 'thread/tokenUsage/updated') {
      const usage = contextUsageFromRuntime(params.tokenUsage);
      if (usage) emit({ type: 'runtime.usage', label: '运行时用量已更新', usage });
    }
    if (method === 'turn/plan/updated' && Array.isArray(params.plan)) {
      emit({
        type: 'runtime.plan',
        label: params.plan.find(step => step.status === 'inProgress')?.step || '任务计划',
        detail: JSON.stringify({ explanation: params.explanation ?? null, plan: params.plan }),
      });
    }
    if (method === 'item/agentMessage/delta') {
      const existing = messages.get(params.itemId) || { text: '', phase: null };
      messages.set(params.itemId, { ...existing, text: existing.text + (params.delta || '') });
    }
    if (method === 'item/started' || method === 'item/completed') {
      const item = params.item;
      if (!item) return;
      items.set(item.id, item);
      const completed = method === 'item/completed';
      // A resumed task can reuse a native item ID in a later turn. Pair only
      // within this thread/turn, without moving command arguments into metadata.
      const callId =
        typeof item.id === 'string' && item.id
          ? `${currentThread || ''}/${params.turnId || currentTurn || ''}/${item.id}`
          : undefined;
      if (item.type === 'agentMessage' && completed) {
        messages.set(item.id, item);
        emit({
          type: 'runtime.message',
          label: 'Agent 已回复',
          detail: item.text,
          activity: {
            kind: 'message',
            phase: 'completed',
            callId,
            ...(['commentary', 'final_answer'].includes(item.phase)
              ? { messagePhase: item.phase }
              : {}),
          },
        });
      } else if (item.type === 'reasoning' && completed && Array.isArray(item.summary)) {
        const summary = item.summary
          .map(part =>
            typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '',
          )
          .filter(part => part.trim())
          .join('\n\n');
        if (summary)
          emit({ type: 'runtime.reasoning_summary', label: '思考摘要', detail: summary });
      } else if (
        ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(item.type)
      ) {
        const labels = {
          commandExecution: '本机命令',
          fileChange: '文件修改',
          mcpToolCall: '工具调用',
          webSearch: '网页检索',
        };
        const kinds = {
          commandExecution: 'command',
          fileChange: 'file_change',
          mcpToolCall: 'tool',
          webSearch: 'web_search',
        };
        const failed =
          ['failed', 'declined'].includes(item.status) ||
          (item.exitCode != null && item.exitCode !== 0);
        emit({
          type: failed ? 'runtime.action_failed' : 'runtime.action',
          label: `${labels[item.type]}${completed ? (failed ? '未成功' : '已结束') : '开始'}`,
          detail:
            item.type === 'commandExecution'
              ? `${item.command}\n${item.aggregatedOutput || ''}`
              : JSON.stringify(item),
          activity: {
            kind: kinds[item.type],
            phase:
              item.status === 'declined'
                ? 'rejected'
                : failed
                  ? 'failed'
                  : completed
                    ? 'completed'
                    : 'running',
            callId,
            ...(item.type === 'mcpToolCall' && typeof item.tool === 'string'
              ? {
                  name: [item.server, item.tool]
                    .filter(part => typeof part === 'string' && part)
                    .join(' / '),
                }
              : {}),
          },
        });
      }
    }
    if (method === 'error') {
      emit({
        type: 'runtime.error',
        label: params.willRetry ? '运行时报告重试' : '运行时报告错误',
        detail: params.error?.message || '未知错误',
      });
      if (!params.willRetry)
        done.reject(runtimeError(params.error?.message || 'Codex 执行失败。', 'CODEX_TURN_FAILED'));
    }
    if (method === 'turn/completed') {
      if (currentTurn && params.turn?.id !== currentTurn) return;
      turnFinished = true;
      for (const item of params.turn?.items || [])
        if (item.type === 'agentMessage') messages.set(item.id, item);
      if (params.turn?.status === 'completed') done.resolve();
      else if (params.turn?.status === 'interrupted') done.reject(cancelledError());
      else
        done.reject(
          runtimeError(
            params.turn?.error?.message ||
              `Codex 轮次未成功完成：${params.turn?.status || '未知状态'}`,
            'CODEX_TURN_FAILED',
          ),
        );
    }
  });
  transport.on('request', message => {
    const handle = async () => {
      const { id, method, params = {} } = message;
      if (
        wasCancelled ||
        (params.threadId && params.threadId !== currentThread) ||
        (currentTurn && params.turnId && params.turnId !== currentTurn)
      ) {
        transport.rejectRequest(id, 'This request no longer belongs to the active turn.');
        return;
      }
      if (extractOnly) {
        if (method === 'item/tool/requestUserInput') transport.respond(id, { answers: {} });
        else if (method === 'item/tool/call')
          transport.respond(id, {
            success: false,
            contentItems: [
              { type: 'inputText', text: 'Material extraction does not permit tool calls.' },
            ],
          });
        else if (method === 'item/permissions/requestApproval')
          transport.respond(id, { permissions: {}, scope: 'turn' });
        else if (
          ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(
            method,
          )
        )
          transport.respond(id, { decision: 'decline' });
        else
          transport.rejectRequest(id, 'Material extraction does not permit tools or delegation.');
        stop(
          runtimeError(
            '材料抽取请求了工具、授权或补充输入，已拒绝并停止本轮。',
            'CODEX_EXTRACTION_TOOL_DENIED',
          ),
        );
        return;
      }
      if (method === 'item/tool/call') {
        // Only tools declared for this exact thread are callable. Never replay a
        // dynamic call, including while its approval is still pending.
        if (
          finishing ||
          turnFinished ||
          typeof params.callId !== 'string' ||
          !params.callId ||
          params.namespace != null ||
          !declaredTools.has(params.tool) ||
          handledToolCalls.has(params.callId) ||
          !onDynamicTool
        ) {
          transport.respond(id, {
            success: false,
            contentItems: [
              {
                type: 'inputText',
                text: 'This tool call is unavailable or has already been handled.',
              },
            ],
          });
          return;
        }
        handledToolCalls.add(params.callId);
        const result = await Promise.race([
          Promise.resolve().then(() => onDynamicTool(params)),
          stopped.promise,
        ]);
        if (!wasCancelled && !finishing && !turnFinished) transport.respond(id, result);
        return;
      }
      if (method === 'item/permissions/requestApproval') {
        transport.respond(id, { permissions: {}, scope: 'turn' });
        await emit({
          type: 'runtime.approval_rejected',
          label: '已拒绝扩大本轮权限',
          detail: '请由 Agent 对具体操作逐次申请审批。',
        });
        return;
      }
      if (method === 'item/tool/requestUserInput') {
        transport.respond(id, { answers: {} });
        const questions = (params.questions || []).map(question => question.question).join('\n');
        stop(
          runtimeError(
            `Agent 需要补充信息，请在任务中回复后继续。${questions ? `\n${questions}` : ''}`,
            'INPUT_REQUIRED',
          ),
        );
        return;
      }
      const command = method === 'item/commandExecution/requestApproval',
        fileChange = method === 'item/fileChange/requestApproval';
      if (!command && !fileChange) {
        transport.rejectRequest(
          id,
          `SecondU does not support ${method}. No permission was granted.`,
        );
        await emit({ type: 'runtime.unsupported', label: '运行时请求尚不支持', detail: method });
        return;
      }
      const item = items.get(params.itemId);
      const details = command
        ? JSON.stringify(
            {
              command: params.command,
              cwd: params.cwd,
              kind: params.kind || 'command',
              network: params.networkApprovalContext,
            },
            null,
            2,
          )
        : JSON.stringify(item?.changes, null, 2);
      // A grantRoot widens the session; an incomplete or enormous request cannot be reviewed faithfully.
      const reviewable =
        !params.grantRoot &&
        details &&
        details.length <= 65_536 &&
        (command ? !!params.command : !!item?.changes?.length);
      let decision = 'reject';
      if (reviewable && onApproval && approvalMode !== 'full') {
        await emit({
          type: 'runtime.approval',
          label: '等待本次操作审批',
          detail: params.reason || (command ? '本机命令需要确认。' : '文件修改需要确认。'),
        });
        decision = await Promise.race([
          Promise.resolve().then(() =>
            onApproval({
              id: `codex-${currentThread}-${params.turnId || currentTurn}-${String(id)}`,
              title: command ? '批准这一次本机命令' : '批准这一次文件修改',
              description: redact(params.reason || '审批仅适用于列出的这一次操作。', secrets),
              details: redact(details, secrets),
            }),
          ),
          stopped.promise,
        ]);
      }
      if (wasCancelled) return;
      transport.respond(id, { decision: decision === 'approve' ? 'accept' : 'decline' });
      await emit({
        type: 'runtime.approval_resolved',
        label: decision === 'approve' ? '本次操作已批准' : '本次操作已拒绝',
      });
    };
    handle().catch(stop);
  });
  try {
    await emit({ type: 'runtime.connecting', label: '正在连接本机运行时' });
    await request('initialize', {
      clientInfo,
      capabilities: {
        experimentalApi:
          extractOnly || skills.length > 0 || dynamicTools.length > 0 || approvalMode === 'auto',
      },
    });
    transport.notify('initialized');
    const effective = (await request('config/read', { includeLayers: false })).config;
    verifyEffectiveConfig({
      effective,
      extractOnly,
      allowSubagents,
      approvalMode,
      policy,
      workspace,
      readRoots,
    });
    if (skills.length) {
      const discovered = await request('skills/list', { cwds: [workspace], forceReload: true });
      const available = (discovered.data ?? []).flatMap(item => item.skills ?? []);
      if (
        skills.some(
          skill =>
            !available.some(
              item =>
                item.name === skill.name && item.path === skill.path && item.enabled !== false,
            ),
        )
      ) {
        throw runtimeError(
          '执行器未确认加载所选技能，未启动模型。请检查技能格式与运行时版本。',
          'CODEX_SKILLS_UNAVAILABLE',
        );
      }
      await emit({
        type: 'capability.skills_loaded',
        label: '执行器已加载本轮专业技能',
        detail: JSON.stringify(skills.map(({ name, path }) => ({ name, path }))),
      });
    }
    // Dynamic tool definitions are persisted by app-server and restored on resume.
    // ThreadResumeParams deliberately has no dynamicTools field in this schema.
    const response = await request(
      threadId ? 'thread/resume' : 'thread/start',
      buildThreadParams({
        workspace,
        settings,
        policy,
        extractOnly,
        approvalMode,
        threadId,
        dynamicTools,
      }),
    );
    currentThread = response.thread?.id;
    if (!currentThread) throw runtimeError('Codex 未返回会话标识。', 'CODEX_PROTOCOL_ERROR');
    await emit({
      type: 'runtime.thread',
      label: threadId ? '已恢复任务会话' : '已创建任务会话',
      detail: currentThread,
    });
    const turn = await request(
      'turn/start',
      buildTurnParams({
        threadId: currentThread,
        workspace,
        prompt,
        imageInput,
        skills,
        settings,
        policy,
        extractOnly,
        outputSchema,
        approvalMode,
      }),
    );
    currentTurn = turn.turn?.id || currentTurn;
    if (!currentTurn) throw runtimeError('Codex 未返回执行轮次标识。', 'CODEX_PROTOCOL_ERROR');
    await Promise.race([done.promise, stopped.promise]);
    await eventQueue;
    const all = [...messages.values()];
    const final = all.filter(item => item.phase === 'final_answer');
    const text = (final.length ? final : all.slice(-1)).map(item => item.text).join('\n\n');
    await emit({ type: 'runtime.completed', label: '运行时已完成本轮任务' });
    return { text: redact(text, secrets), threadId: currentThread };
  } catch (error) {
    if (!(error instanceof Error)) error = runtimeError(String(error));
    error.message = redact(error.message, secrets);
    if (currentThread) error.threadId = currentThread;
    throw error;
  } finally {
    finishing = true;
    signal?.removeEventListener('abort', abort);
    // Even an unsupported input request or callback failure must stop any active tool loop.
    if (currentThread && currentTurn && !turnFinished && !transport.closed) {
      try {
        await transport.request(
          'turn/interrupt',
          { threadId: currentThread, turnId: currentTurn },
          1500,
        );
      } catch {
        /* Process shutdown remains the final stop. */
      }
    }
    await transport.close();
  }
}
