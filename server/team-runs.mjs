import { programHash } from './workflow-program.mjs';
import { latestWorkflowNode, workflowAssignmentNodes } from '../shared/workflow-state.mjs';
import { HttpError } from './http-error.mjs';
import {
  ACTIVE_TEAM_STATUSES,
  TEAM_LIMITS,
  TEAM_MAXIMUMS,
  TEAM_TOOLS,
  assertTeamProvider,
  interruptTeamRuns,
  teamConfiguration,
  teamId,
  teamLimits,
  teamNow,
  teamResponse,
} from './team-runs-config.mjs';
import {
  drainCoordinatorReplay,
  executeApprovedRun,
  executeWorkflowDag,
  finishTeamRun,
  handleTeamPlanCall,
  runProgramStep,
  withCoordinatorSlot,
} from './team-runs-execution.mjs';

export {
  TEAM_LIMITS,
  TEAM_MAXIMUMS,
  TEAM_TOOLS,
  assertTeamProvider,
  interruptTeamRuns,
  teamConfiguration,
  teamLimits,
};

export class TeamCoordinator {
  constructor({
    taskId,
    lead,
    agents,
    signal,
    mutate,
    read,
    runWorker,
    cleanError,
    artifactLookup,
    requestPlan,
    resumeRunId,
  }) {
    this.taskId = taskId;
    this.agents = agents;
    this.signal = signal;
    this.mutate = mutate;
    this.read = read;
    this.runWorker = runWorker;
    this.cleanError = cleanError;
    this.work = new Map();
    this.collected = new Set();
    this.closed = false;
    this.limits = teamLimits(read().team);
    this.artifactLookup = artifactLookup;
    this.requestPlan = requestPlan;
    if (resumeRunId) {
      const prior = read().teamRuns.find(run => run.id === resumeRunId);
      this.runId = prior.id;
      this.leadNodeId = prior.nodes.find(node => node.kind === 'lead').id;
      this.managed = true;
      for (const node of prior.nodes)
        if (node.status === 'completed') {
          this.collected.add(node.id);
          this.work.set(node.id, Promise.resolve());
        }
      this.update(task => {
        const run = task.teamRuns.find(run => run.id === resumeRunId);
        run.status = 'running';
        delete run.finishedAt;
        run.resumptions ??= [];
        run.resumptions.push(teamNow());
        const lead = run.nodes.find(node => node.kind === 'lead');
        lead.status = 'running';
        delete lead.error;
        delete lead.finishedAt;
      });
      return;
    }
    const stamp = teamNow();
    this.runId = teamId('team-run');
    this.leadNodeId = teamId('team-node');
    this.update(task => {
      task.teamRuns ??= [];
      task.teamRuns.push({
        id: this.runId,
        leadAgentId: lead.id,
        limits: this.limits,
        workflow: structuredClone(task.team?.workflow ?? []),
        defaultConnectionId: task.team?.defaultConnectionId,
        status: 'running',
        startedAt: stamp,
        nodes: [
          {
            id: this.leadNodeId,
            kind: 'lead',
            agentId: lead.id,
            name: lead.name,
            role: lead.role,
            objective: task.messages.filter(m => m.role === 'user').at(-1)?.content ?? task.prompt,
            status: 'running',
            createdAt: stamp,
            startedAt: stamp,
          },
        ],
      });
    });
  }
  update(fn) {
    return this.mutate(this.taskId, fn);
  }
  snapshot() {
    return this.read().teamRuns.find(run => run.id === this.runId);
  }
  stageComplete(stage) {
    return stage.agentIds.every(agentId => {
      const nodes = workflowAssignmentNodes(this.snapshot(), stage.id, agentId);
      return (
        nodes.length &&
        nodes.every(node => node.status === 'completed' && this.collected.has(node.id))
      );
    });
  }
  result(value) {
    const content = this.cleanError(String(value ?? ''), Infinity);
    return {
      result: content.slice(0, 16000),
      resultTruncated: content.length > 16000,
      resultOriginalChars: content.length,
    };
  }
  node(nodeId, patch) {
    this.update(task => {
      const run = task.teamRuns.find(run => run.id === this.runId),
        node = run.nodes.find(node => node.id === nodeId);
      if (node && ACTIVE_TEAM_STATUSES.has(node.status)) Object.assign(node, patch);
      if (ACTIVE_TEAM_STATUSES.has(run.status))
        run.status = run.nodes.some(item => item.status === 'awaiting_approval')
          ? 'awaiting_approval'
          : 'running';
    });
  }
  async call({ tool, arguments: args }, { scheduled = false, stepKey } = {}) {
    try {
      if (this.closed || this.signal.aborted)
        throw new HttpError(409, '本轮团队任务已经停止。', 'team_stopped');
      if (!args || typeof args !== 'object' || Array.isArray(args))
        throw new HttpError(400, '团队工具参数无效。', 'team_arguments');
      if (tool === 'team_plan') return await handleTeamPlanCall(this, args);
      if (tool === 'team_status') {
        if (Object.keys(args).length) throw new HttpError(400, '团队状态查询不接受参数。');
        return teamResponse(this.snapshot());
      }
      if (tool === 'team_wait') {
        if (
          Object.keys(args).some(key => key !== 'nodeIds') ||
          !Array.isArray(args.nodeIds) ||
          !args.nodeIds.length ||
          args.nodeIds.length >= this.limits.nodes ||
          args.nodeIds.some(key => typeof key !== 'string' || !this.work.has(key))
        )
          throw new HttpError(400, '只能等待当前团队中已派发的任务。', 'team_node_not_found');
        await Promise.all([...new Set(args.nodeIds)].map(key => this.work.get(key)));
        for (const nodeId of args.nodeIds) this.collected.add(nodeId);
        return teamResponse({
          nodes: this.snapshot().nodes.filter(node => args.nodeIds.includes(node.id)),
        });
      }
      if (
        tool !== 'team_delegate' ||
        Object.keys(args).some(
          key => !['agentId', 'task', 'stageId', 'artifactIds'].includes(key),
        ) ||
        typeof args.task !== 'string' ||
        !args.task.trim() ||
        args.task.length > 12000 ||
        (args.stageId !== undefined && typeof args.stageId !== 'string')
      )
        throw new HttpError(400, '团队任务参数无效。', 'team_arguments');
      if (
        args.artifactIds !== undefined &&
        (!Array.isArray(args.artifactIds) ||
          args.artifactIds.length > 12 ||
          args.artifactIds.some(
            id => typeof id !== 'string' || this.artifactLookup?.(id)?.taskId !== this.taskId,
          ))
      )
        throw new HttpError(403, '只能交接当前任务已收录的成果。', 'team_artifact_scope');
      if (
        this.read().team?.reviewBeforeRun &&
        !this.read().workflowPlans?.some(
          plan => plan.runId === this.runId && plan.status === 'confirmed',
        )
      )
        throw new HttpError(409, '请先提交并确认本次工作流。', 'workflow_not_confirmed');
      if (
        this.read().workflowPlans?.some(
          plan =>
            plan.runId === this.runId &&
            ['pending', 'rejected', 'revision_requested'].includes(plan.status),
        ) &&
        !this.read().workflowPlans?.some(
          plan => plan.runId === this.runId && plan.status === 'confirmed',
        )
      )
        throw new HttpError(409, '工作流尚未确认，请根据反馈调整方案。', 'workflow_not_confirmed');
      const run = this.snapshot(),
        agent = this.agents.find(
          agent => agent.id === args.agentId && agent.id !== run.leadAgentId,
        );
      if (!agent)
        throw new HttpError(400, '只能派发给团队中已选择的其他专家。', 'team_agent_invalid');
      const workflow = this.read().team?.workflow ?? [],
        stage = workflow.find(item => item.id === args.stageId);
      if (workflow.length && (!stage || !stage.agentIds.includes(agent.id)))
        throw new HttpError(400, '请指定此成员所属的流程阶段。', 'team_stage_invalid');
      if (this.managed && !scheduled) {
        const existing = latestWorkflowNode(run, stage?.id, agent.id);
        if (existing)
          return teamResponse({
            nodeId: existing.id,
            status: existing.status,
            alreadyAssigned: true,
          });
        throw new HttpError(
          409,
          '确认后的阶段由运行系统派发，当前阶段尚未满足依赖。',
          'workflow_managed',
        );
      }
      if (stage?.after.some(id => !this.stageComplete(workflow.find(item => item.id === id))))
        throw new HttpError(
          409,
          '先完成并收齐前置阶段的成果，再派发当前阶段。',
          'team_stage_pending',
        );
      if (
        stage &&
        run.nodes.some(
          node =>
            node.stageId === stage.id &&
            node.agentId === agent.id &&
            (!stepKey || node.stepKey === stepKey) &&
            ACTIVE_TEAM_STATUSES.has(node.status),
        )
      )
        throw new HttpError(409, '这项分工正在执行，请等待当前结果。', 'team_assignment_active');
      if (
        run.nodes.length >= this.limits.nodes &&
        !run.nodes.some(
          node =>
            scheduled &&
            node.stageId === stage?.id &&
            node.agentId === agent.id &&
            node.stepKey === stepKey &&
            ['interrupted', 'failed'].includes(node.status),
        )
      )
        throw new HttpError(
          409,
          `本轮团队已达到 ${this.limits.nodes} 个执行节点上限。`,
          'team_node_limit',
        );
      if (
        run.nodes.filter(node => node.kind === 'worker' && ACTIVE_TEAM_STATUSES.has(node.status))
          .length >= this.limits.concurrency
      )
        throw new HttpError(
          409,
          `已有 ${this.limits.concurrency} 位专家在执行，请先等待其中一项结束。`,
          'team_concurrency_limit',
        );
      const previous = scheduled
        ? run.nodes.find(
            node =>
              node.kind === 'worker' &&
              node.stageId === stage?.id &&
              node.agentId === agent.id &&
              node.stepKey === stepKey &&
              ['interrupted', 'failed'].includes(node.status),
          )
        : undefined;
      const node = {
        ...(previous
          ? {
              attempts: [
                ...(previous.attempts ?? []),
                {
                  status: previous.status,
                  startedAt: previous.startedAt,
                  finishedAt: previous.finishedAt,
                  error: previous.error,
                },
              ],
            }
          : {}),
        id: previous?.id ?? teamId('team-node'),
        ...(stepKey ? { stepKey } : {}),
        parentId: this.leadNodeId,
        kind: 'worker',
        agentId: agent.id,
        name: agent.name,
        role: agent.role,
        objective: args.task.trim(),
        ...(stage ? { stageId: stage.id } : {}),
        ...(args.artifactIds?.length ? { inputArtifactIds: [...new Set(args.artifactIds)] } : {}),
        status: 'queued',
        createdAt: teamNow(),
      };
      this.update(task => {
        const nodes = task.teamRuns.find(run => run.id === this.runId).nodes;
        if (previous) {
          const index = nodes.findIndex(item => item.id === previous.id);
          nodes[index] = {
            ...node,
            attempts: [
              ...(previous.attempts ?? []),
              {
                status: previous.status,
                startedAt: previous.startedAt,
                finishedAt: previous.finishedAt,
                error: previous.error,
              },
            ],
          };
        } else nodes.push(node);
      });
      const promise = Promise.resolve()
        .then(async () => {
          if (this.signal.aborted)
            throw Object.assign(new Error('团队任务已停止。'), { name: 'AbortError' });
          this.node(node.id, { status: 'running', startedAt: teamNow() });
          const result = await this.runWorker(agent, node, status =>
            this.node(node.id, { status }),
          );
          if (this.signal.aborted)
            throw Object.assign(new Error('团队任务已停止。'), { name: 'AbortError' });
          this.node(node.id, {
            status: 'completed',
            ...this.result(result.text),
            ...(result.handoff
              ? {
                  artifacts: result.handoff.artifacts.map(file => ({
                    ...file,
                    contentHash: programHash(this.artifactLookup?.(file.id)?.content),
                  })),
                  handoffSkipped: result.handoff.skipped,
                }
              : {}),
            finishedAt: teamNow(),
          });
        })
        .catch(error =>
          this.node(node.id, {
            status: this.signal.aborted || error.name === 'AbortError' ? 'interrupted' : 'failed',
            error: this.cleanError(error.message),
            finishedAt: teamNow(),
          }),
        );
      this.work.set(node.id, promise);
      return teamResponse({ nodeId: node.id, status: 'queued' });
    } catch (error) {
      return teamResponse(
        { error: this.cleanError(error.message), code: error.code ?? 'team_error' },
        false,
      );
    }
  }
  executeApproved() {
    return executeApprovedRun(this);
  }
  programStep(request) {
    return runProgramStep(this, request);
  }
  drainReplay() {
    return drainCoordinatorReplay(this);
  }
  withSlot(fn) {
    return withCoordinatorSlot(this, fn);
  }
  executeWorkflow() {
    return executeWorkflowDag(this);
  }
  finish(result) {
    return finishTeamRun(this, result);
  }
  async stop(status, error) {
    this.closed = true;
    await Promise.allSettled([...this.work.values()]);
    this.update(task => {
      const run = task.teamRuns.find(run => run.id === this.runId);
      if (!run || !ACTIVE_TEAM_STATUSES.has(run.status)) return;
      run.status = status;
      run.finishedAt = teamNow();
      for (const node of run.nodes)
        if (ACTIVE_TEAM_STATUSES.has(node.status))
          Object.assign(node, { status, error: this.cleanError(error), finishedAt: teamNow() });
    });
  }
}
