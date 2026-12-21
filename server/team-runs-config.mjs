import { randomUUID } from 'node:crypto';
import { normalizeProgram } from './workflow-program.mjs';
import { HttpError } from './http-error.mjs';

export const teamId = prefix => `${prefix}-${randomUUID()}`;
export const teamNow = () => new Date().toISOString();
export const ACTIVE_TEAM_STATUSES = new Set([
  'queued',
  'running',
  'awaiting_approval',
  'needs_input',
]);
export const TEAM_LIMITS = Object.freeze({ concurrency: 4, nodes: 8 });
export const TEAM_MAXIMUMS = Object.freeze({ members: 24, concurrency: 4, nodes: 72 });

export function teamLimits(configuration) {
  return {
    nodes: configuration?.maxNodes ?? TEAM_LIMITS.nodes,
    concurrency: configuration?.concurrency ?? TEAM_LIMITS.concurrency,
  };
}

export function teamConfiguration(value, agentIds, kind) {
  if (value == null) return undefined;
  if (
    kind !== 'group' ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some(
      key =>
        ![
          'leadAgentId',
          'maxNodes',
          'concurrency',
          'workflow',
          'defaultConnectionId',
          'reviewBeforeRun',
          'program',
        ].includes(key),
    ) ||
    typeof value.leadAgentId !== 'string' ||
    !agentIds.includes(value.leadAgentId)
  )
    throw new HttpError(
      400,
      '团队负责人必须是当前群聊中的一位成员。',
      'team_configuration_invalid',
    );
  const result = { leadAgentId: value.leadAgentId };
  if (value.program !== undefined) result.program = normalizeProgram(value.program);
  if (value.reviewBeforeRun !== undefined) {
    if (typeof value.reviewBeforeRun !== 'boolean')
      throw new HttpError(400, '工作流确认设置无效。', 'team_configuration_invalid');
    result.reviewBeforeRun = value.reviewBeforeRun;
  }
  if (value.defaultConnectionId !== undefined) {
    if (
      typeof value.defaultConnectionId !== 'string' ||
      !value.defaultConnectionId ||
      value.defaultConnectionId.length > 200
    )
      throw new HttpError(400, '工作流模型连接无效。', 'team_configuration_invalid');
    result.defaultConnectionId = value.defaultConnectionId;
  }
  for (const [key, min, max] of [
    ['maxNodes', 2, TEAM_MAXIMUMS.nodes],
    ['concurrency', 1, TEAM_MAXIMUMS.concurrency],
  ])
    if (value[key] !== undefined) {
      if (!Number.isSafeInteger(value[key]) || value[key] < min || value[key] > max)
        throw new HttpError(
          400,
          `团队 ${key} 须为 ${min}–${max} 之间的整数。`,
          'team_configuration_invalid',
        );
      result[key] = value[key];
    }
  if (value.workflow !== undefined) {
    if (!Array.isArray(value.workflow) || value.workflow.length > 20)
      throw new HttpError(400, '团队流程最多包含 20 个阶段。', 'team_workflow_invalid');
    const ids = new Set();
    result.workflow = value.workflow.map(stage => {
      if (
        !stage ||
        typeof stage !== 'object' ||
        typeof stage.id !== 'string' ||
        !/^[a-zA-Z0-9-]{1,80}$/.test(stage.id) ||
        ids.has(stage.id) ||
        typeof stage.title !== 'string' ||
        !stage.title.trim() ||
        stage.title.length > 200 ||
        typeof (stage.description ?? '') !== 'string' ||
        (stage.description ?? '').length > 6000 ||
        !Array.isArray(stage.agentIds) ||
        !stage.agentIds.length ||
        stage.agentIds.some(id => id === value.leadAgentId || !agentIds.includes(id)) ||
        !Array.isArray(stage.after ?? []) ||
        (stage.after ?? []).some(id => !ids.has(id)) ||
        (stage.required !== undefined && typeof stage.required !== 'boolean')
      )
        throw new HttpError(
          400,
          '流程阶段需要唯一名称、有效成员，以及位于此前的依赖阶段。',
          'team_workflow_invalid',
        );
      if (
        stage.expectedOutput !== undefined &&
        (typeof stage.expectedOutput !== 'string' || stage.expectedOutput.length > 2000)
      )
        throw new HttpError(400, '阶段成果说明无效。', 'team_workflow_invalid');
      if (
        stage.inputArtifactIds !== undefined &&
        (!Array.isArray(stage.inputArtifactIds) ||
          stage.inputArtifactIds.length > 12 ||
          stage.inputArtifactIds.some(id => typeof id !== 'string' || !id))
      )
        throw new HttpError(400, '阶段输入文件无效。', 'team_artifact_scope');
      if (
        stage.connectionIds !== undefined &&
        (!stage.connectionIds ||
          typeof stage.connectionIds !== 'object' ||
          Array.isArray(stage.connectionIds) ||
          Object.entries(stage.connectionIds).some(
            ([agentId, connectionId]) =>
              !stage.agentIds.includes(agentId) ||
              typeof connectionId !== 'string' ||
              !connectionId ||
              connectionId.length > 200,
          ))
      )
        throw new HttpError(400, '阶段模型需要对应有效成员。', 'team_workflow_invalid');
      ids.add(stage.id);
      return {
        ...(stage.inputArtifactIds?.length
          ? { inputArtifactIds: [...new Set(stage.inputArtifactIds)] }
          : {}),
        ...(stage.expectedOutput ? { expectedOutput: stage.expectedOutput.trim() } : {}),
        ...(stage.connectionIds ? { connectionIds: { ...stage.connectionIds } } : {}),
        id: stage.id,
        title: stage.title.trim(),
        description: (stage.description ?? '').trim(),
        agentIds: [...new Set(stage.agentIds)],
        after: [...new Set(stage.after ?? [])],
        required: stage.required !== false,
      };
    });
    const minimum = 1 + result.workflow.reduce((sum, stage) => sum + stage.agentIds.length, 0);
    if (minimum > teamLimits(result).nodes)
      throw new HttpError(
        400,
        `完整运行当前流程至少需要 ${minimum} 个任务节点，请提高上限或减少阶段。`,
        'team_workflow_limit',
      );
  }
  return result;
}

export function assertTeamProvider(settings) {
  if (!['responses', 'chat_completions', 'messages'].includes(settings?.api))
    throw new HttpError(
      409,
      '当前连接协议没有团队工具适配，请为负责人和受派专家选择受支持的模型连接。',
      'team_provider_unsupported',
    );
}

export function interruptTeamRuns(task, reason = '运行进程已结束，未自动重新执行。') {
  for (const plan of task.workflowPlans ?? [])
    if (plan.status === 'pending') plan.status = 'interrupted';
  for (const run of task.teamRuns ?? []) {
    if (ACTIVE_TEAM_STATUSES.has(run.status)) {
      run.status = 'interrupted';
      run.finishedAt = teamNow();
    }
    for (const node of run.nodes)
      if (ACTIVE_TEAM_STATUSES.has(node.status)) {
        node.status = 'interrupted';
        node.error = reason;
        node.finishedAt = teamNow();
      }
  }
}

const tool = (name, description, properties = {}, required = []) => ({
  type: 'function',
  name,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
});

export const TEAM_TOOLS = Object.freeze([
  tool(
    'team_plan',
    'Propose a staged workflow for user review before delegating. Waits for the user to confirm, reject, or request changes. After confirmation the runtime automatically dispatches every approved assignment, enforces dependencies and concurrency, passes predecessor files, and returns actual results. Do not delegate the confirmed stages again. Use for multi-step work. Define sequential dependencies with after; independent stages may run in parallel. A stage may assign several configured specialists. Never delegate a rejected plan.',
    {
      title: { type: 'string', minLength: 1, maxLength: 200 },
      defaultConnectionId: { type: 'string' },
      program: {
        type: 'object',
        description:
          'Optional reusable JavaScript orchestration: source, parameters [{name,label,type:string|number|boolean,required,default?,description?}], args. Read args.name, await workflow.run(stageId,{key?:uniqueStableKey,input?:string}); returns {nodes,artifacts,results}. Promise.all runs independent stages in parallel. Loops and conditions are supported; every run call needs a stable unique key. No imports, filesystem, network, Date or randomness. Keep variable material in args, never hardcode previous conclusions.',
      },
      stages: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            expectedOutput: { type: 'string' },
            inputArtifactIds: { type: 'array', items: { type: 'string' }, maxItems: 12 },
            connectionIds: { type: 'object', additionalProperties: { type: 'string' } },
            agentIds: { type: 'array', items: { type: 'string' } },
            after: { type: 'array', items: { type: 'string' } },
            required: { type: 'boolean' },
          },
          required: ['id', 'title', 'description', 'agentIds', 'after', 'required'],
          additionalProperties: false,
        },
      },
    },
    ['title', 'stages'],
  ),
  tool(
    'team_delegate',
    'Assign a bounded task to one configured specialist. When a workflow is configured, supply its stageId and finish all prerequisite stages first. Returns a run node ID immediately. Use team_wait to collect the result before your final answer.',
    {
      agentId: { type: 'string' },
      task: { type: 'string', minLength: 1, maxLength: 12000 },
      stageId: { type: 'string' },
      artifactIds: { type: 'array', items: { type: 'string' }, maxItems: 12 },
    },
    ['agentId', 'task'],
  ),
  tool('team_status', 'Inspect the actual current team run and results.'),
  tool(
    'team_wait',
    'Wait for explicitly listed worker node IDs in this run and return their recorded results. resultTruncated means only the first 16000 characters are available; do not treat an excerpt as a complete result. Ask a specialist for a focused summary when necessary.',
    { nodeIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 71 } },
    ['nodeIds'],
  ),
]);

export const teamResponse = (value, success = true) => ({
  success,
  contentItems: [{ type: 'inputText', text: JSON.stringify(value) }],
});
