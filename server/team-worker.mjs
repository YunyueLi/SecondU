import path from 'node:path';
import { HttpError } from './store.mjs';
import { capabilityService } from './capabilities/service.mjs';
import { prepareCapabilities } from './capabilities/runtime.mjs';
import { assertTeamProvider } from './team-runs.mjs';
import { stageTeamInputs, collectTeamDeliverables } from './team-deliverables.mjs';
import { getAppearance } from './local-appearance.mjs';
import { buildPrompt, buildTeamWorkerSuffix } from './task-prompt.mjs';

export async function executeTeamWorker(
  runner,
  taskId,
  record,
  agent,
  node,
  { facts, evidence, personalContext, attachments },
  onStatus,
) {
  const emit = (type, label, detail, activity) =>
    runner.event(taskId, type, label, detail, agent.id, activity, node.id);
  const task = runner.store.require('tasks', taskId),
    stage = task.team?.workflow?.find(item => item.id === node.stageId);
  const connectionId = stage?.connectionIds?.[agent.id] ?? task.team?.defaultConnectionId;
  const { settings, apiKey } = connectionId
    ? (() => {
        const settings = runner.store.connection(connectionId);
        return { settings, apiKey: runner.store.getKey(settings) };
      })()
    : record.models.find(model => model.agent.id === agent.id);
  const expected = record.teamCoordinator.snapshot().modelBindings?.[settings.id];
  if (expected && Object.entries(expected).some(([key, value]) => settings[key] !== value))
    throw new HttpError(
      409,
      '已确认的模型连接发生变化，当前分工未派发。请检查连接后重新规划。',
      'workflow_model_changed',
    );
  record.teamCoordinator.node(node.id, {
    model: {
      connectionId: settings.id,
      name: settings.name,
      model: settings.model,
      provider: settings.provider,
    },
  });
  assertTeamProvider(settings);
  if (!apiKey)
    throw new HttpError(
      409,
      `${agent.name} 的模型连接尚未配置 API 密钥；未启动专家执行。`,
      'team_worker_configuration',
    );
  const workspace = path.join(
    runner.store.directory,
    'team-workspaces',
    taskId,
    record.teamCoordinator.runId,
    node.id,
    ...(node.attempts?.length ? [`attempt-${node.attempts.length + 1}`] : []),
  );
  const run = runner.live ?? (await import('./chat-bridge.mjs')).runConfiguredCodex;
  const requestApproval = runner.nodeApproval(taskId, record, agent.id, onStatus);
  const capabilities = prepareCapabilities(capabilityService(runner.store), agent, task, {
    codexHome: path.join(runner.store.directory, 'runtime', taskId, 'team', node.id),
    onEvent: event => emit(event.type, event.label, runner.cleanError(event.detail ?? '')),
  });
  emit(
    'capability.snapshot',
    '已固定受派专家能力与资料版本',
    JSON.stringify({ ...capabilities.snapshot, nodeId: node.id }),
  );
  const connectors = await runner.connectors.prepare(capabilities.connectorIds, {
    signal: record.controller.signal,
    onApproval: requestApproval,
    onEvent: event =>
      emit(
        event.type,
        event.label,
        runner.cleanError(
          event.detail ?? '',
          event.type.startsWith('runtime.collab') || event.type === 'runtime.subagent_activity'
            ? 16000
            : 4000,
        ),
        event.activity,
      ),
  });
  const workerTask = {
    ...task,
    projectId: undefined,
    prompt: node.objective,
    messages: [{ role: 'user', content: node.objective }],
    recipientIds: [agent.id],
    roomContext: [],
    replyContext: undefined,
  };
  const handoffInputs = stageTeamInputs(runner.store, taskId, node, workspace);
  record.teamCoordinator.node(node.id, { inputArtifacts: handoffInputs });
  emit(
    'team.worker_started',
    `${agent.name} 开始受派任务`,
    JSON.stringify({ runId: record.teamCoordinator.runId, nodeId: node.id }),
  );
  const result = await run({
    workspace,
    settings,
    apiKey,
    approvalMode: record.approvalMode,
    allowSubagents: false,
    prompt:
      buildPrompt(
        workerTask,
        facts,
        agent,
        [],
        evidence,
        { kind: 'team-worker', reason: 'lead-delegation' },
        getAppearance(runner.store)?.language,
        personalContext?.profile,
        personalContext,
      ) + buildTeamWorkerSuffix({ handoffInputs, attachments, connectors, capabilities }),
    images: attachments.input,
    signal: record.controller.signal,
    dynamicTools: [...connectors.definitions, ...capabilities.definitions],
    onDynamicTool: params =>
      capabilities.definitions.some(tool => tool.name === params.tool)
        ? capabilities.call(params)
        : connectors.call(params),
    codexHome: capabilities.runtimeHome,
    skills: capabilities.entries,
    skillReadRoots: capabilities.readRoots,
    skillEnvironment: capabilities.environment,
    onApproval: requestApproval,
    onEvent: event =>
      emit(
        event.type,
        event.label,
        runner.cleanError(
          event.detail ?? '',
          event.type.startsWith('runtime.collab') || event.type === 'runtime.subagent_activity'
            ? 16000
            : 4000,
        ),
        event.activity,
      ),
  });
  emit(
    'team.worker_finished',
    `${agent.name} 已返回结果`,
    JSON.stringify({ runId: record.teamCoordinator.runId, nodeId: node.id }),
  );
  const handoff = collectTeamDeliverables(runner.store, taskId, node, workspace, {
    runId: record.teamCoordinator.runId,
    saveArtifact: (...args) => runner.saveArtifact(...args),
  });
  if (handoff.skipped || !handoff.complete)
    emit(
      'team.handoff_partial',
      '部分成员文件未收录',
      JSON.stringify({ nodeId: node.id, skipped: handoff.skipped }),
    );
  return { ...result, handoff };
}
