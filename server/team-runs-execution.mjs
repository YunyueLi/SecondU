import { programArguments, programHash, runProgram } from './workflow-program.mjs';
import { latestWorkflowNode, workflowAssignmentNodes } from '../shared/workflow-state.mjs';
import { HttpError } from './http-error.mjs';
import {
  ACTIVE_TEAM_STATUSES,
  teamConfiguration,
  teamLimits,
  teamNow,
  teamResponse,
} from './team-runs-config.mjs';

export async function handleTeamPlanCall(coordinator, args) {
  if (
    Object.keys(args).some(
      key => !['title', 'stages', 'defaultConnectionId', 'program'].includes(key),
    ) ||
    typeof args.title !== 'string' ||
    !args.title.trim() ||
    args.title.length > 200 ||
    !Array.isArray(args.stages) ||
    !args.stages.length
  )
    throw new HttpError(400, '请提供工作流名称与阶段。', 'workflow_plan_invalid');
  if (!coordinator.requestPlan)
    throw new HttpError(409, '当前运行不支持工作流确认。', 'workflow_plan_unavailable');
  if (coordinator.snapshot().nodes.some(node => node.kind === 'worker'))
    throw new HttpError(
      409,
      '本轮已开始执行。请完成或停止后在原对话中追加要求。',
      'workflow_started',
    );
  const team = teamConfiguration(
    {
      ...coordinator.read().team,
      ...(args.defaultConnectionId === undefined
        ? {}
        : { defaultConnectionId: args.defaultConnectionId }),
      workflow: args.stages,
      program: args.program,
    },
    coordinator.agents.map(agent => agent.id),
    'group',
  );
  if (team.program)
    team.program.args = programArguments(team.program, team.program.args, {
      requireAll: true,
    });
  for (const artifactId of team.workflow.flatMap(stage => stage.inputArtifactIds ?? []))
    if (coordinator.artifactLookup?.(artifactId)?.taskId !== coordinator.taskId)
      throw new HttpError(403, '只能复用当前任务已收录的成果。', 'team_artifact_scope');
  const decision = await coordinator.requestPlan({
    title: args.title.trim(),
    team,
    runId: coordinator.runId,
  });
  coordinator.limits = teamLimits(coordinator.read().team);
  if (decision.status === 'confirmed') {
    coordinator.managed = true;
    coordinator.update(task => {
      task.teamRuns.find(run => run.id === coordinator.runId).execution = 'scheduled';
    });
    const execution = await coordinator.executeApproved();
    return teamResponse({
      ...decision,
      execution,
      instruction:
        '用户已经确认，运行系统已按确认的依赖、模型和并发执行。不要再次等待确认或重复派工。请检查实际结果和文件后汇总；若有失败，说明原因和未完成步骤。',
    });
  }
  return teamResponse(decision);
}

export function finishTeamRun(coordinator, result) {
  const run = coordinator.snapshot();
  if (
    run.nodes.some(
      node =>
        node.kind === 'worker' &&
        (ACTIVE_TEAM_STATUSES.has(node.status) || !coordinator.collected.has(node.id)),
    )
  )
    throw new HttpError(409, '负责人尚未收齐团队结果，本轮不能标记完成。', 'team_uncollected');
  // A saved workflow is a template, not an instruction to dispatch before
  // the lead has gathered this run's inputs and obtained confirmation.
  const template = coordinator.read().team?.program;
  const missingInputs = template?.parameters.some(
    parameter =>
      parameter.required && (template.args[parameter.name] ?? parameter.default) === undefined,
  );
  const conversation =
    missingInputs && !run.workflowPlanId && !run.nodes.some(node => node.kind === 'worker');
  if (conversation) {
    coordinator.closed = true;
    coordinator.node(coordinator.leadNodeId, {
      status: 'completed',
      ...coordinator.result(result),
      finishedAt: teamNow(),
    });
    coordinator.update(task =>
      Object.assign(
        task.teamRuns.find(item => item.id === coordinator.runId),
        { status: 'completed', execution: 'conversation', finishedAt: teamNow() },
      ),
    );
    return { needsInput: true };
  }
  const plan = coordinator.read().workflowPlans?.find(item => item.id === run.workflowPlanId),
    notRun =
      plan &&
      ['rejected', 'revision_requested'].includes(plan.status) &&
      !run.nodes.some(node => node.kind === 'worker');
  const incomplete = (notRun ? [] : (coordinator.read().team?.workflow ?? [])).filter(
    stage => stage.required && !coordinator.stageComplete(stage),
  );
  if (incomplete.length)
    throw new HttpError(
      409,
      `团队流程尚未完成：${incomplete.map(stage => stage.title).join('、')}。`,
      'team_workflow_incomplete',
    );
  coordinator.closed = true;
  coordinator.node(coordinator.leadNodeId, {
    status: 'completed',
    ...coordinator.result(result),
    finishedAt: teamNow(),
  });
  coordinator.update(task =>
    Object.assign(
      task.teamRuns.find(run => run.id === coordinator.runId),
      { status: 'completed', finishedAt: teamNow() },
    ),
  );
}

export async function executeApprovedRun(coordinator) {
  const program = coordinator.snapshot().configuration?.program ?? coordinator.read().team?.program;
  if (!program) return coordinator.executeWorkflow();
  coordinator.managed = true;
  coordinator.stepQueue = [];
  coordinator.stepRunning = 0;
  coordinator.replayOrder = (coordinator.snapshot().steps ?? [])
    .filter(s => s.status === 'completed')
    .sort((a, b) => a.order - b.order)
    .map(s => s.key);
  coordinator.replayWaiting = new Map();
  const result = await runProgram(program, {
    signal: coordinator.signal,
    onStep: request => coordinator.programStep(request),
  });
  await Promise.all([...coordinator.work.values()]);
  coordinator.signal.throwIfAborted();
  if (coordinator.stepQueue.length || coordinator.stepRunning || coordinator.replayOrder.length)
    throw new Error('流程脚本没有等待全部步骤，或恢复记录与脚本不一致。');
  coordinator.update(task => {
    task.teamRuns.find(r => r.id === coordinator.runId).programResult = result;
  });
  return {
    status: 'completed',
    result,
    nodes: coordinator.snapshot().nodes.filter(n => n.kind === 'worker'),
  };
}

export async function runProgramStep(coordinator, request) {
  coordinator.signal.throwIfAborted();
  if (
    !request ||
    Object.keys(request).some(k => !['stageId', 'key', 'input'].includes(k)) ||
    typeof request.stageId !== 'string' ||
    (request.input !== undefined &&
      (typeof request.input !== 'string' || request.input.length > 6000))
  )
    throw new Error('脚本步骤参数无效。');
  const stage = coordinator.read().team.workflow.find(s => s.id === request.stageId),
    key = request.key ?? request.stageId;
  if (!stage || typeof key !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(key))
    throw new Error('脚本步骤必须引用已确认阶段，并使用有效的唯一键。');
  coordinator.issuedKeys ??= new Set();
  if (coordinator.issuedKeys.has(key)) throw new Error('脚本重复使用步骤键：' + key);
  coordinator.issuedKeys.add(key);
  const hash = programHash({ stageId: stage.id, input: request.input ?? '' }),
    saved = coordinator.snapshot().steps?.find(s => s.key === key);
  if (saved && saved.hash !== hash) throw new Error('步骤输入与恢复记录不同：' + key);
  if (saved?.status === 'completed')
    return new Promise((resolve, reject) => {
      coordinator.replayWaiting.set(key, { resolve, reject, value: saved.value });
      coordinator.drainReplay();
    });
  if ((coordinator.snapshot().steps?.length ?? 0) >= 72 && !saved)
    throw new Error('流程步骤超过 72 项。');
  coordinator.update(task => {
    const run = task.teamRuns.find(r => r.id === coordinator.runId);
    run.steps ??= [];
    const step = run.steps.find(s => s.key === key);
    if (step) step.status = 'running';
    else run.steps.push({ key, stageId: stage.id, hash, status: 'running' });
  });
  const nodes = await Promise.all(
    stage.agentIds.map(agentId =>
      coordinator.withSlot(async () => {
        const prior = coordinator
          .snapshot()
          .nodes.find(n => n.stepKey === key && n.agentId === agentId && n.status === 'completed');
        if (prior) return prior;
        const prerequisites = stage.after.flatMap(id =>
          coordinator
            .read()
            .team.workflow.find(s => s.id === id)
            .agentIds.flatMap(a => workflowAssignmentNodes(coordinator.snapshot(), id, a)),
        );
        const artifactIds = [
          ...new Set([
            ...(stage.inputArtifactIds ?? []),
            ...prerequisites.flatMap(n => n?.artifacts?.map(f => f.id) ?? []),
          ]),
        ];
        const objective = [
          stage.description,
          stage.expectedOutput ? '预期成果：' + stage.expectedOutput : '',
          request.input ? '本次脚本输入：' + request.input : '',
          '流程参数：' + JSON.stringify(coordinator.read().team.program.args),
        ]
          .filter(Boolean)
          .join('\n\n');
        const reply = await coordinator.call(
          {
            tool: 'team_delegate',
            arguments: { stageId: stage.id, agentId, task: objective, artifactIds },
          },
          { scheduled: true, stepKey: key },
        );
        const value = JSON.parse(reply.contentItems[0].text);
        if (!reply.success) throw new Error(value.error);
        await coordinator.work.get(value.nodeId);
        coordinator.signal.throwIfAborted();
        coordinator.collected.add(value.nodeId);
        const node = coordinator.snapshot().nodes.find(n => n.id === value.nodeId);
        if (node.status !== 'completed') throw new Error(node.error || '成员任务未完成。');
        return node;
      }),
    ),
  );
  const value = {
    nodes: nodes.map(n => ({ id: n.id, name: n.name, result: n.result })),
    results: nodes.map(n => n.result),
    artifacts: nodes.flatMap(n => n.artifacts ?? []),
  };
  coordinator.update(task => {
    const run = task.teamRuns.find(r => r.id === coordinator.runId),
      step = run.steps.find(s => s.key === key);
    Object.assign(step, {
      status: 'completed',
      value,
      order: 1 + Math.max(0, ...run.steps.map(s => s.order ?? 0)),
    });
  });
  return value;
}

export function drainCoordinatorReplay(coordinator) {
  if (coordinator.replayDraining || !coordinator.replayWaiting.has(coordinator.replayOrder[0]))
    return;
  coordinator.replayDraining = true;
  const key = coordinator.replayOrder.shift(),
    entry = coordinator.replayWaiting.get(key);
  coordinator.replayWaiting.delete(key);
  entry.resolve(entry.value);
  // Separate deliveries across event-loop turns: async promise adoption must not
  // reorder cached results observed by Promise.race in the script cell.
  setImmediate(() => {
    coordinator.replayDraining = false;
    coordinator.drainReplay();
  });
}

export async function withCoordinatorSlot(coordinator, fn) {
  if (coordinator.stepRunning >= coordinator.limits.concurrency)
    await new Promise((resolve, reject) => {
      const abort = () => reject(Object.assign(new Error('流程已停止。'), { name: 'AbortError' }));
      coordinator.signal.addEventListener('abort', abort, { once: true });
      coordinator.stepQueue.push(() => {
        coordinator.signal.removeEventListener('abort', abort);
        resolve();
      });
    });
  coordinator.signal.throwIfAborted();
  coordinator.stepRunning++;
  try {
    return await fn();
  } finally {
    coordinator.stepRunning--;
    coordinator.stepQueue.shift()?.();
  }
}

/** Confirmation dispatches the approved DAG; no second model decision is required. */
export async function executeWorkflowDag(coordinator) {
  const pending = new Map(
    coordinator
      .read()
      .team.workflow.flatMap(stage =>
        stage.agentIds
          .filter(
            agentId =>
              latestWorkflowNode(coordinator.snapshot(), stage.id, agentId)?.status !== 'completed',
          )
          .map(agentId => [`${stage.id}:${agentId}`, { stageId: stage.id, agentId }]),
      ),
  );
  const running = new Map();
  while (pending.size || running.size) {
    coordinator.signal.throwIfAborted();
    const task = coordinator.read(),
      stages = task.team.workflow;
    for (const [key, assignment] of pending) {
      if (running.size >= coordinator.limits.concurrency) break;
      const stage = stages.find(item => item.id === assignment.stageId);
      if (stage.after.some(id => !coordinator.stageComplete(stages.find(item => item.id === id))))
        continue;
      const prerequisites = stage.after.flatMap(id =>
        stages
          .find(item => item.id === id)
          .agentIds.map(agentId => latestWorkflowNode(coordinator.snapshot(), id, agentId)),
      );
      const artifactIds = [
        ...new Set([
          ...(stage.inputArtifactIds ?? []),
          ...prerequisites.flatMap(node => node.artifacts?.map(file => file.id) ?? []),
        ]),
      ];
      if (artifactIds.length > 12)
        throw new HttpError(
          413,
          '这一阶段收到的前序文件超过 12 个，请拆分阶段。',
          'team_artifact_limit',
        );
      const clip = (text, limit) =>
        text.length > limit ? text.slice(0, limit) + '\n[内容节选，完整文件见交接输入]' : text;
      const recent = task.messages.filter(item => item.role === 'user').at(-1)?.content ?? '';
      const objective = [
        `已确认的分工：${stage.title}`,
        stage.description,
        stage.expectedOutput ? `预期成果：${stage.expectedOutput}` : '',
        `原始任务与材料：\n${clip(task.prompt ?? '', 5000)}`,
        recent !== task.prompt ? `本轮补充要求：\n${clip(recent, 2000)}` : '',
        prerequisites.length
          ? '前序结果（文件以只读输入提供）：\n' +
            prerequisites.map(node => `${node.name}：${clip(node.result ?? '', 2000)}`).join('\n\n')
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      // The approved description and expected output stay complete; extra context is bounded.
      const result = await coordinator.call(
        {
          tool: 'team_delegate',
          arguments: {
            agentId: assignment.agentId,
            stageId: stage.id,
            task: clip(objective, 12000 - 28),
            artifactIds,
          },
        },
        { scheduled: true },
      );
      const value = JSON.parse(result.contentItems[0].text);
      if (!result.success) throw new HttpError(409, value.error, value.code);
      pending.delete(key);
      running.set(
        value.nodeId,
        coordinator.work.get(value.nodeId).then(() => value.nodeId),
      );
    }
    if (!running.size) break; // Remaining assignments are blocked by an actual failed prerequisite.
    const nodeId = await Promise.race(running.values());
    running.delete(nodeId);
    coordinator.collected.add(nodeId);
  }
  const run = coordinator.snapshot(),
    blocked = [...new Set([...pending.values()].map(item => item.stageId))];
  coordinator.update(task => {
    task.teamRuns.find(item => item.id === coordinator.runId).blockedStageIds = blocked;
  });
  return {
    status:
      blocked.length ||
      run.nodes.some(node => node.kind === 'worker' && node.status !== 'completed')
        ? 'incomplete'
        : 'completed',
    nodes: run.nodes.filter(node => node.kind === 'worker'),
    blockedStageIds: blocked,
  };
}
