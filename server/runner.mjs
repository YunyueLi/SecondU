import { prepareResume } from './workflow-resume.mjs';
import { ConnectorService, connectorSelection } from './connectors.mjs';
import { requestWorkflowReview, controlWorkflow } from './workflow-review.mjs';
import { capabilityService } from './capabilities/service.mjs';
import { prepareCapabilities } from './capabilities/runtime.mjs';
import {
  AUTHORING_TOOL,
  authoringContext,
  submitCapabilityDraft,
} from './capabilities/authoring.mjs';
import {
  TeamCoordinator,
  TEAM_TOOLS,
  assertTeamProvider,
  interruptTeamRuns,
} from './team-runs.mjs';
import { resolveApprovalMode, runtimePolicy, measuredContextUsage } from './execution-settings.mjs';
import { assertTaskExecution } from './execution-policy.mjs';
import brand from '../shared/brand.json' with { type: 'json' };
import path from 'node:path';
import { HttpError, id, now } from './store.mjs';
import { addEvent } from './domain.mjs';
import { demoDocument } from './demo.mjs';
import { activeRoomTask, syncRoomTask } from './rooms.mjs';
import { planTurn } from './turn-policy.mjs';
import { workspaceFiles } from './workspace-files.mjs';
import { getAppearance } from './local-appearance.mjs';
import { messageInput, taskAttachmentInput } from './attachments.mjs';
import { personalContextFor, contextSourceRecords } from './personal-context.mjs';
import { taskEventActivity } from './task-event-activity.mjs';
import {
  runAutomationTask,
  triggerSourceImportAutomations,
  tickScheduledAutomations,
} from './runner-automations.mjs';
import {
  contextFor,
  evidenceFor,
  buildPrompt,
  buildTeamContext,
  buildApprovedWorkflowContext,
  buildAttachmentContext,
  buildConnectorContext,
} from './task-prompt.mjs';
import { saveArtifact, collectWorkspace } from './workspace-artifacts.mjs';
import { executeTeamWorker } from './team-worker.mjs';

export { contextFor, evidenceFor, buildPrompt } from './task-prompt.mjs';

class Stopped extends Error {
  constructor(message = '任务已中断') {
    super(message);
    this.name = 'AbortError';
  }
}

export class TaskRunner {
  constructor(
    store,
    {
      runCodex,
      scheduler = true,
      intervalMs = 15000,
      connectors = new ConnectorService(store),
      twinVault = null,
      executionPolicy,
      canSchedule = () => true,
      onSourcesChanged = () => {},
    } = {},
  ) {
    this.store = store;
    this.executionPolicy = executionPolicy;
    this.active = new Map();
    this.live = runCodex;
    this.closed = false;
    this.connectors = connectors;
    this.twinVault = twinVault;
    this.canSchedule = canSchedule;
    this.onSourcesChanged = onSourcesChanged;
    for (const task of store.list('tasks'))
      if (!task.remoteExecution && ['running', 'awaiting_approval'].includes(task.status)) {
        interruptTeamRuns(task);
        task.status = 'interrupted';
        task.error = '上次执行进程已结束，请检查产物和操作结果后继续。';
        for (const a of task.approvals) if (a.status === 'pending') a.status = 'rejected';
        addEvent(task, 'interrupted', '执行进程中断', '重启不会自动重放工具动作；旧审批已失效。');
        store.transaction(() => {
          store.put('tasks', task);
          syncRoomTask(store, task);
        });
      }
    if (scheduler && executionPolicy !== 'showcase') {
      this.timer = setInterval(() => this.tick(), intervalMs);
      this.timer.unref();
    }
  }
  mutate(taskId, fn) {
    return this.store.transaction(() => {
      const task = this.store.require('tasks', taskId);
      fn(task);
      task.updatedAt = now();
      this.store.put('tasks', task);
      syncRoomTask(this.store, task);
      return task;
    });
  }
  event(taskId, type, label, detail, agentId, activity, teamNodeId) {
    const lifecycle = taskEventActivity(activity, value => this.cleanError(value, 4096));
    if (teamNodeId && lifecycle?.callId) lifecycle.callId = teamNodeId + ':' + lifecycle.callId;
    return this.mutate(taskId, t => {
      addEvent(t, type, label, detail, agentId, lifecycle);
      if (teamNodeId) t.events.at(-1).teamNodeId = teamNodeId;
    });
  }
  start(taskId, { resumeRunId, directWorkflow = false } = {}) {
    if (this.closed) throw new HttpError(503, '服务正在停止');
    if (this.active.has(taskId)) throw new HttpError(409, '任务正在执行', 'task_active');
    const task = this.store.require('tasks', taskId);
    if (task.financeWeekly)
      throw new HttpError(
        409,
        '这是本机生成的财务摘要，请从自动化重新生成。',
        'finance_report_read_only',
      );
    if (task.proactive && !task.messages.some(message => message.role === 'user'))
      throw new HttpError(409, '回复这条提示后，再一起继续。', 'proactive_reply_required');
    assertTaskExecution(this.executionPolicy, task);
    if (task.forkedFrom && task.mode !== 'live')
      throw new HttpError(409, '示例编辑分支仅供预览，不能执行。', 'revision_demo_read_only');
    if (task.remoteExecution)
      throw new HttpError(
        409,
        '这项任务在远端电脑执行，请从远端任务页查看或发起新任务。',
        'remote_task_separate',
      );
    if (task.roomId) {
      const room = this.store.require('agentRooms', task.roomId),
        other = activeRoomTask(this.store, room);
      if (other && other.id !== task.id)
        throw new HttpError(409, '此会话已有另一项待处理任务，请先完成或停止它。', 'room_busy');
    }
    const resume = resumeRunId ? prepareResume(this.store, task, resumeRunId) : undefined;
    if (resume) task.team = structuredClone(resume.configuration);
    this.ensureProjectReady(task);
    if (task.mode === 'live') connectorSelection(this.store, task.connectorIds ?? []);
    if (task.mode === 'live' && task.connectionId) this.store.connection(task.connectionId);
    const availableAgents =
      resume?.agentSnapshots ??
      (task.agentIds.length
        ? task.agentIds.map(key => this.store.require('agents', key))
        : [
            {
              id: 'hither',
              name: `${brand.name}`,
              role: '任务伙伴',
              instructions: '先完成当前明确任务。',
            },
          ]);
    if (task.team && task.mode !== 'live')
      throw new HttpError(
        409,
        '团队调度需要真实模型连接，示例不会伪造执行。',
        'team_live_required',
      );
    const lead = task.team
      ? availableAgents.find(agent => agent.id === task.team.leadAgentId)
      : undefined;
    if (task.team && !lead)
      throw new HttpError(400, '团队负责人不在本次成员名单中。', 'team_configuration_invalid');
    const turn = task.team
        ? {
            kind: 'team',
            reason: 'explicit-team-lead',
            agents: [lead],
            conversationOnly: false,
            useContext: task.digitalTwinEnabled !== false,
          }
        : planTurn(task, availableAgents),
      agents = turn.agents;
    const models =
      task.mode === 'live'
        ? (task.team ? availableAgents : agents).map(agent => {
            const settings = this.store.connection(
              resume?.memberModels?.[agent.id]?.connectionId ??
                agent.connectionId ??
                task.connectionId,
            );
            return { agent, settings, apiKey: this.store.getKey(settings) };
          })
        : [];
    if (task.team) assertTeamProvider(models.find(model => model.agent.id === lead.id).settings);
    const missing = models.filter(
      model => !model.apiKey && (!task.team || model.agent.id === lead.id),
    );
    if (missing.length)
      return this.mutate(taskId, t => {
        t.status = 'needs_input';
        t.error = `以下 Agent 的模型连接尚未配置 API 密钥：${missing.map(model => model.agent.name + '（' + model.settings.name + '）').join('、')}。请在设置中填写自己的密钥后重试；没有运行模型。`;
        addEvent(t, 'configuration_required', '需要模型配置', t.error);
      });
    const record = {
      resumeRunId,
      directWorkflow,
      approvalMode: resolveApprovalMode(this.store, task),
      controller: new AbortController(),
      approvals: new Map(),
      restart: false,
      models,
      agents,
      availableAgents,
      turn,
    };
    this.active.set(taskId, record);
    this.mutate(taskId, t => {
      t.status = 'running';
      if (resume) t.team = structuredClone(resume.configuration);
      delete t.error;
      delete t.contextUsage;
      t.resolvedApprovalMode = record.approvalMode;
      const settings = models.find(model => model.agent.id === agents[0]?.id)?.settings;
      addEvent(
        t,
        'started',
        t.mode === 'demo' ? '开始本地流程演示（不调用模型）' : '开始真实模型执行',
        JSON.stringify({
          approvalMode: record.approvalMode,
          permissions:
            t.twinExtraction || t.proactiveEvaluation
              ? { approvalPolicy: 'never', approvalsReviewer: 'user', access: 'read-only' }
              : runtimePolicy(record.approvalMode),
          adapter: t.mode === 'demo' ? 'local-demo' : 'codex-app-server',
          executionNode: 'current-computer',
          ...(t.mode === 'live'
            ? {
                provider: settings.provider,
                model: settings.model,
                api: settings.api,
                connections: models.map(({ agent, settings }) => ({
                  agentId: agent.id,
                  connectionId: settings.id,
                  provider: settings.provider,
                  model: settings.model,
                  api: settings.api,
                })),
              }
            : { model: null }),
        }),
      );
    });
    record.promise = this.execute(taskId, record)
      .catch(async error => {
        const cancelled = record.controller.signal.aborted || error.name === 'AbortError';
        if (record.teamCoordinator) {
          record.controller.abort();
          for (const resolve of record.approvals.values()) resolve('reject');
          await record.teamCoordinator.stop(cancelled ? 'interrupted' : 'failed', error.message);
        }
        this.mutate(taskId, t => {
          if (t.status !== 'cancelled')
            t.status = cancelled
              ? 'interrupted'
              : error.code === 'INPUT_REQUIRED'
                ? 'needs_input'
                : 'failed';
          t.error = cancelled ? undefined : this.cleanError(error.message);
          addEvent(
            t,
            cancelled ? 'interrupted' : t.status,
            cancelled ? '本轮执行已停止' : t.status === 'needs_input' ? '等待用户补充' : '执行失败',
            t.error,
          );
        });
        // runCodex settles only after its finally block has stopped the tool process group.
        if (task.mode === 'live' && record.artifactVersions) {
          try {
            this.collectWorkspace(taskId, record.artifactVersions, {
              pending: true,
              baseline: record.workspaceBaseline,
            });
          } catch (collectionError) {
            this.event(
              taskId,
              'artifact_collection_warning',
              '部分文件尚未收录',
              this.cleanError(collectionError.message),
            );
          }
        }
      })
      .finally(() => {
        for (const resolve of record.approvals.values()) resolve('reject');
        this.mutate(taskId, t => {
          for (const a of t.approvals) if (a.status === 'pending') a.status = 'rejected';
        });
        this.active.delete(taskId);
        if (record.restart && !this.closed) {
          try {
            this.start(taskId);
          } catch (restartError) {
            this.mutate(taskId, t => {
              t.status = 'failed';
              t.error = this.cleanError(restartError.message);
              addEvent(t, 'failed', '重启任务失败', t.error);
            });
          }
        }
      });
    return this.store.require('tasks', taskId);
  }
  controlWorkflow(taskId, body) {
    return controlWorkflow(this, taskId, body);
  }
  ensureProjectReady(task) {
    if (!task.projectId) return;
    const workspace = this.store.taskWorkspace(task.id);
    const overlaps = [...this.active.keys()].some(id => {
      if (id === task.id) return false;
      const other = this.store.taskWorkspace(id);
      return (
        workspace === other ||
        workspace.startsWith(other + path.sep) ||
        other.startsWith(workspace + path.sep)
      );
    });
    if (overlaps)
      throw new HttpError(
        409,
        '这个项目或重叠目录已有任务正在执行，请先结束或中断，避免同时修改相同文件。',
        'project_active',
      );
  }
  cleanError(message, limit = 4000) {
    let result = String(message ?? '未知执行错误');
    const keys = [
      ...Object.values(this.store.getKeys()),
      ...[...this.active.values()].flatMap(record =>
        (record.models ?? []).map(model => model.apiKey),
      ),
    ];
    for (const key of keys) if (key) result = result.split(key).join('[redacted]');
    return result.slice(0, limit);
  }
  async approval(taskId, record, request, agentId) {
    if (record.controller.signal.aborted) throw new Stopped();
    const approvalId = id('approval');
    this.mutate(taskId, t => {
      t.status = 'awaiting_approval';
      t.approvals.push({
        id: approvalId,
        title: request.title,
        description: request.description,
        details: request.details,
        status: 'pending',
      });
      addEvent(t, 'approval_requested', '等待用户批准', request.title, agentId);
    });
    return new Promise(resolve => record.approvals.set(approvalId, resolve));
  }
  nodeApproval(taskId, record, agentId, onStatus) {
    let waiting = 0;
    return async request => {
      waiting++;
      onStatus('awaiting_approval');
      try {
        return await this.approval(taskId, record, request, agentId);
      } finally {
        waiting--;
        if (!record.controller.signal.aborted) onStatus(waiting ? 'awaiting_approval' : 'running');
      }
    };
  }
  decide(taskId, approvalId, decision) {
    if (!['approve', 'reject'].includes(decision)) throw new HttpError(400, '审批决定无效');
    const record = this.active.get(taskId),
      task = this.store.require('tasks', taskId),
      approval = task.approvals.find(a => a.id === approvalId);
    if (!record || !approval || approval.status !== 'pending' || !record.approvals.has(approvalId))
      throw new HttpError(409, '审批已结束或执行进程已中断', 'approval_expired');
    const resolve = record.approvals.get(approvalId);
    record.approvals.delete(approvalId);
    const result = this.mutate(taskId, t => {
      t.approvals.find(a => a.id === approvalId).status =
        decision === 'approve' ? 'approved' : 'rejected';
      t.status = t.approvals.some(item => item.status === 'pending')
        ? 'awaiting_approval'
        : 'running';
      addEvent(
        t,
        'approval_decided',
        decision === 'approve' ? '已批准这一次操作' : '已拒绝这一次操作',
        approval.title,
      );
    });
    resolve(decision);
    return result;
  }
  async cancel(taskId) {
    const task = this.store.require('tasks', taskId);
    if (task.status === 'completed')
      throw new HttpError(409, '任务已完成，不能将已发生的操作改写为取消');
    const record = this.active.get(taskId);
    if (record) {
      record.restart = false;
      this.event(taskId, 'cancel_requested', '正在中断当前执行');
      record.controller.abort();
      for (const resolve of record.approvals.values()) resolve('reject');
      await record.promise;
    }
    return this.mutate(taskId, t => {
      t.status = 'cancelled';
      delete t.error;
      for (const a of t.approvals) if (a.status === 'pending') a.status = 'rejected';
      addEvent(
        t,
        'cancelled',
        '用户已取消任务',
        '不会自动重新执行。请核对取消前已完成的产物和动作。',
      );
    });
  }
  message(taskId, content, ids) {
    if (this.store.require('tasks', taskId).financeWeekly)
      throw new HttpError(
        409,
        '这是本机生成的财务摘要，请从自动化重新生成。',
        'finance_report_read_only',
      );
    const input = messageInput(this.store, content, ids);
    content = input.content;
    const task = this.store.require('tasks', taskId);
    if (task.remoteExecution)
      throw new HttpError(
        409,
        '远端新任务需要重新确认执行电脑与模型使用。',
        'remote_task_separate',
      );
    if (task.roomId) {
      const other = activeRoomTask(this.store, this.store.require('agentRooms', task.roomId));
      if (other && other.id !== taskId)
        throw new HttpError(409, '会话已有另一项待处理任务，请在那项任务中继续。', 'room_busy');
    }
    if (this.closed) throw new HttpError(503, '服务正在停止');
    this.ensureProjectReady(task);
    if (task.mode === 'live') {
      if (task.connectionId) this.store.connection(task.connectionId);
      const agents = task.agentIds.map(key => this.store.require('agents', key));
      if (!agents.length) this.store.connection(task.connectionId);
      for (const agent of agents) this.store.connection(agent.connectionId ?? task.connectionId);
    }
    this.mutate(taskId, t => {
      t.messages.push({
        id: id('message'),
        role: 'user',
        content,
        ...(input.attachmentIds.length ? { attachmentIds: input.attachmentIds } : {}),
        createdAt: now(),
      });
      addEvent(t, 'correction', '收到补充或纠正', '下一轮将重新读取所选认知的当前版本。');
    });
    const record = this.active.get(taskId);
    if (record) {
      record.restart = true;
      record.controller.abort();
      for (const resolve of record.approvals.values()) resolve('reject');
      return this.store.require('tasks', taskId);
    }
    return this.start(taskId);
  }
  saveArtifact(taskId, name, content, author = `${brand.name}`, expectedVersion, options) {
    return saveArtifact(this, taskId, name, content, author, expectedVersion, options);
  }
  collectWorkspace(taskId, versions, options) {
    return collectWorkspace(this, taskId, versions, options);
  }
  async execute(taskId, record) {
    const task = this.store.require('tasks', taskId),
      conversationOnly = task.mode === 'demo' && record.turn.conversationOnly;
    const extraction = task.twinExtraction ?? task.proactiveEvaluation;
    if (
      extraction &&
      (task.mode !== 'live' ||
        task.team ||
        task.projectId ||
        task.agentIds.length ||
        task.connectorIds?.length ||
        task.digitalTwinEnabled !== false)
    )
      throw new HttpError(
        400,
        '材料抽取不能启用项目、个人上下文、连接器或团队。',
        'invalid_extraction_scope',
      );
    const personalContext =
      task.digitalTwinEnabled === true && record.turn.useContext
        ? personalContextFor(this.store, task)
        : undefined;
    const facts =
      personalContext?.facts ?? (record.turn.useContext ? contextFor(this.store, task) : []);
    const proactiveSources = task.proactive ? [{ sourceIds: [task.proactive.sourceId] }] : [];
    const evidence = personalContext
        ? evidenceFor(this.store, [...proactiveSources, ...contextSourceRecords(personalContext)], {
            budgetChars: personalContext.budget.evidenceMaxChars,
            bounded: true,
          })
        : evidenceFor(
            this.store,
            [...proactiveSources, ...facts],
            proactiveSources.length
              ? { budgetChars: 14000, maxSourceChars: 12000, bounded: true }
              : {},
          ),
      workspace = this.store.taskWorkspace(taskId);
    if (task.digitalTwinEnabled === true && record.turn.useContext && this.twinVault) {
      const promptText =
        task.messages.filter(m => m.role === 'user').at(-1)?.content || task.prompt || '';
      const vaultCtx = await this.twinVault.queryForAssistant({
        query: promptText,
        budgetChars: 14000,
      });
      if (vaultCtx && Array.isArray(vaultCtx.sources) && vaultCtx.sources.length) {
        for (const src of vaultCtx.sources) {
          if (!src?.excerpt) continue;
          evidence.sources.push({
            id: String(src.id || `vault:${evidence.sources.length + 1}`),
            title: String(src.title || '本地分身资料'),
            kind: String(src.kind || 'document'),
            demo: false,
            excerpt: String(src.excerpt).slice(0, 3000),
            sha256: String(src.sha256 || ''),
            truncated: Boolean(src.truncated),
          });
          evidence.totalExcerptChars += Math.min(3000, String(src.excerpt).length);
        }
      }
    }
    const attachments = taskAttachmentInput(this.store, task);
    if (
      task.mode === 'demo' &&
      task.messages.filter(message => message.role === 'user').at(-1)?.attachmentIds?.length
    ) {
      this.mutate(taskId, t => {
        t.messages.push({
          id: id('message'),
          role: 'assistant',
          content:
            '附件原件已保存在当前本地空间。本地流程演示没有调用模型，也没有分析图片或文件内容。请在真实模型模式的新对话中添加附件后继续。',
          createdAt: now(),
        });
        t.status = 'completed';
        addEvent(t, 'completed', '附件已本地保存', '未调用模型，未生成分析或产物。');
      });
      return;
    }
    const artifactVersions = new Map(
      (task.artifactIds ?? [])
        .map(aid => this.store.get('artifacts', aid))
        .filter(a => a && a.taskId === taskId)
        .map(a => [a.name, a.version]),
    );
    record.artifactVersions = artifactVersions;
    if (task.projectId) record.workspaceBaseline = workspaceFiles(workspace, { recursive: true });
    const agents = record.agents;
    this.event(
      taskId,
      'turn_plan',
      '已确定本轮回应方式',
      JSON.stringify({
        kind: record.turn.kind,
        reason: record.turn.reason,
        agentIds: agents.map(agent => agent.id),
        conversationOnly: record.turn.conversationOnly,
      }),
    );
    if (personalContext)
      this.event(
        taskId,
        'personal_context',
        '已检索本轮个人上下文',
        JSON.stringify(personalContext),
      );
    this.event(taskId, 'context', '已读取本轮认知', JSON.stringify(facts));
    this.event(taskId, 'evidence', '已读取所选认知的关联证据', JSON.stringify(evidence));
    const snapshotEvents = this.store.require('tasks', taskId).events;
    const contextEventIds = Object.fromEntries(
      ['context', 'evidence', 'personal_context']
        .map(type => [type, [...snapshotEvents].reverse().find(event => event.type === type)?.id])
        .filter(([, id]) => id),
    );
    const outputs = [];
    let needsInput = false;
    if (task.team)
      record.teamCoordinator = new TeamCoordinator({
        taskId,
        resumeRunId: record.resumeRunId,
        lead: agents[0],
        agents: record.availableAgents,
        signal: record.controller.signal,
        mutate: (...args) => this.mutate(...args),
        read: () => this.store.require('tasks', taskId),
        artifactLookup: id => this.store.get('artifacts', id),
        cleanError: (message, limit = 16000) => this.cleanError(message, limit),
        requestPlan: plan => requestWorkflowReview(this, taskId, record, plan),
        runWorker: (agent, node, onStatus) =>
          this.executeTeamWorker(
            taskId,
            record,
            agent,
            node,
            { facts, evidence, personalContext, attachments },
            onStatus,
          ),
      });
    const team = record.teamCoordinator;
    let teamContext = team
      ? buildTeamContext({
          store: this.store,
          taskId,
          task,
          availableAgents: record.availableAgents,
        })
      : '';
    if (record.teamCoordinator && !record.resumeRunId)
      this.mutate(taskId, current => {
        current.teamRuns.find(run => run.id === record.teamCoordinator.runId).memberModels =
          Object.fromEntries(
            record.models.map(({ agent, settings }) => [
              agent.id,
              {
                connectionId: settings.id,
                name: settings.name,
                model: settings.model,
                provider: settings.provider,
                baseUrl: settings.baseUrl,
                revision: settings.revision,
                source: agent.connectionId
                  ? 'agent'
                  : task.connectionId
                    ? 'conversation'
                    : 'default',
              },
            ]),
          );
      });
    if (team && (record.resumeRunId || record.directWorkflow)) {
      if (record.directWorkflow) {
        const decision = await requestWorkflowReview(this, taskId, record, {
          title: task.title,
          team: task.team,
          runId: team.runId,
        });
        if (decision.status !== 'confirmed') throw new Stopped('这次流程没有运行。');
        team.managed = true;
        this.mutate(taskId, t => {
          t.teamRuns.find(r => r.id === team.runId).execution = 'scheduled';
        });
      }
      this.event(
        taskId,
        record.resumeRunId ? 'workflow.resumed' : 'workflow.started',
        record.resumeRunId ? '继续原工作流' : '开始已保存流程',
        JSON.stringify({ runId: team.runId }),
      );
      const execution = await team.executeApproved();
      teamContext = buildApprovedWorkflowContext(team.runId, execution);
    }
    if (task.mode === 'demo' && task.connectorIds?.length)
      this.event(
        taskId,
        'connector.not_executed',
        '本地演示未调用连接器',
        '已保留所选连接；切换真实模型后才会提供资源工具。',
      );
    for (const agent of agents) {
      if (record.controller.signal.aborted) throw new Stopped();
      this.event(
        taskId,
        'agent_started',
        `${agent.name} 开始${task.mode === 'demo' ? '本地流程演示' : '工作'}`,
        agent.role,
        agent.id,
      );
      let result;
      if (task.mode === 'demo') {
        result = {
          text: demoDocument({ task, facts, agent, previous: outputs, turn: record.turn }),
        };
      } else {
        const run = this.live ?? (await import('./chat-bridge.mjs')).runConfiguredCodex;
        const { settings, apiKey } = record.models.find(model => model.agent.id === agent.id);
        const outputSchema =
          extraction && settings.api === 'responses' ? extraction.outputSchema : undefined;
        if (extraction)
          this.event(
            taskId,
            'extraction_mode',
            task.proactiveEvaluation ? '只读主动联系评估' : '只读材料整理',
            JSON.stringify({
              mode: outputSchema ? 'native_output_schema' : 'text_json_validation',
              protocol: settings.api,
              environmentAccess: false,
              delegation: false,
              toolRequests: 'reject_and_fail',
              reason: outputSchema
                ? '使用 Codex 原生 outputSchema，并保留来源与业务校验。'
                : '当前协议预先选择文本 JSON 与来源校验；没有失败后降级或自动重试。',
            }),
            agent.id,
          );
        const requestApproval = team
          ? this.nodeApproval(taskId, record, agent.id, status =>
              team.node(team.leadNodeId, { status }),
            )
          : request => this.approval(taskId, record, request, agent.id);
        const baseHome = path.join(
          this.store.directory,
          'runtime',
          taskId,
          agent.id,
          settings.id,
          String(settings.revision ?? 1),
        );
        const capabilities = extraction
          ? undefined
          : prepareCapabilities(capabilityService(this.store), agent, task, {
              codexHome: baseHome,
              onEvent: event =>
                this.event(
                  taskId,
                  event.type,
                  event.label,
                  this.cleanError(event.detail ?? ''),
                  agent.id,
                ),
            });
        const authoring = task.capabilityAuthoring
          ? authoringContext(capabilityService(this.store), task)
          : '';
        const submitDraft = async params => {
          try {
            record.controller.signal.throwIfAborted();
            const result = submitCapabilityDraft(
              capabilityService(this.store),
              task,
              params.arguments,
            );
            this.event(
              taskId,
              'capability.draft',
              '已生成待审能力草稿',
              JSON.stringify(result),
              agent.id,
            );
            return {
              success: true,
              contentItems: [{ type: 'inputText', text: JSON.stringify(result) }],
            };
          } catch (error) {
            return {
              success: false,
              contentItems: [
                {
                  type: 'inputText',
                  text: JSON.stringify({
                    error: this.cleanError(error.message),
                    code: error.code ?? 'capability_draft_failed',
                  }),
                },
              ],
            };
          }
        };
        if (capabilities)
          this.event(
            taskId,
            'capability.snapshot',
            '已固定本轮专家能力与资料版本',
            JSON.stringify(capabilities.snapshot),
            agent.id,
          );
        const connectors = await this.connectors.prepare(capabilities?.connectorIds ?? [], {
          signal: record.controller.signal,
          onApproval: requestApproval,
          onEvent: event =>
            this.event(
              taskId,
              event.type,
              event.label,
              this.cleanError(
                event.detail ?? '',
                event.type.startsWith('runtime.collab') ||
                  event.type === 'runtime.subagent_activity'
                  ? 16000
                  : 4000,
              ),
              agent.id,
              event.activity,
            ),
        });
        if (connectors.summary.length)
          this.event(
            taskId,
            'connector.available',
            '本轮已启用所选连接器',
            JSON.stringify(connectors.summary),
            agent.id,
          );
        const binding = JSON.stringify({
          id: settings.id,
          provider: settings.provider,
          model: settings.model,
          baseUrl: settings.baseUrl,
          api: settings.api,
          revision: settings.revision,
          digitalTwinEnabled: task.digitalTwinEnabled,
          contextRequest: task.contextRequest,
          approvalMode: record.approvalMode,
          team: task.team ?? null,
          connectors: connectors.binding,
          capabilities: capabilities?.signature,
        });
        const previousState = this.store.get('runtime', `${taskId}:${agent.id}`),
          state = previousState?.binding === binding ? previousState : undefined;
        this.event(
          taskId,
          'agent_model',
          '本轮使用的模型连接',
          JSON.stringify({
            connectionId: settings.id,
            name: settings.name,
            provider: settings.provider,
            model: settings.model,
            api: settings.api,
          }),
          agent.id,
        );
        this.mutate(taskId, t => {
          delete t.contextUsage;
        });
        result = await run({
          workspace,
          settings,
          apiKey,
          approvalMode: record.approvalMode,
          ...(extraction ? { extractOnly: true, ...(outputSchema ? { outputSchema } : {}) } : {}),
          prompt:
            buildPrompt(
              task,
              facts,
              agent,
              outputs,
              evidence,
              record.turn,
              getAppearance(this.store)?.language,
              personalContext?.profile,
              personalContext,
            ) +
            buildAttachmentContext(attachments) +
            buildConnectorContext(connectors) +
            teamContext +
            (authoring ? '\n\n' + authoring : '') +
            (capabilities?.context ? '\n\n' + capabilities.context : ''),
          images: attachments.input,
          threadId: extraction ? undefined : state?.threadId,
          signal: record.controller.signal,
          allowSubagents: !team && !extraction,
          dynamicTools: [
            ...connectors.definitions,
            ...(capabilities?.definitions ?? []),
            ...(team ? TEAM_TOOLS : []),
            ...(authoring ? [AUTHORING_TOOL] : []),
          ],
          onDynamicTool: params =>
            authoring && params.tool === AUTHORING_TOOL.name
              ? submitDraft(params)
              : team && TEAM_TOOLS.some(tool => tool.name === params.tool)
                ? team.call(params)
                : capabilities?.definitions.some(tool => tool.name === params.tool)
                  ? capabilities.call(params)
                  : connectors.call(params),
          codexHome: capabilities?.runtimeHome ?? baseHome,
          skills: capabilities?.entries,
          skillReadRoots: capabilities?.readRoots,
          skillEnvironment: capabilities?.environment,
          onEvent: event => {
            if (event.type === 'runtime.usage') {
              const usage = measuredContextUsage(event.usage);
              if (usage && !record.controller.signal.aborted)
                this.mutate(taskId, t => {
                  t.contextUsage = {
                    ...usage,
                    agentId: agent.id,
                    model: settings.model,
                    ...(t.threadId ? { threadId: t.threadId } : {}),
                  };
                });
              return;
            }
            if (event.type === 'runtime.thread' && event.detail) {
              this.store.put('runtime', {
                id: `${taskId}:${agent.id}`,
                threadId: event.detail,
                binding,
              });
              this.mutate(taskId, t => {
                t.threadId = event.detail;
              });
            }
            return this.event(
              taskId,
              event.type,
              event.label,
              this.cleanError(
                event.detail ?? '',
                event.type.startsWith('runtime.collab') ||
                  event.type === 'runtime.subagent_activity'
                  ? 16000
                  : 4000,
              ),
              agent.id,
              event.activity,
            );
          },
          onApproval: requestApproval,
        });
        if (result.threadId) {
          this.store.put('runtime', {
            id: `${taskId}:${agent.id}`,
            threadId: result.threadId,
            binding,
          });
          this.mutate(taskId, t => {
            t.threadId = result.threadId;
          });
        }
      }
      if (record.controller.signal.aborted) throw new Stopped();
      outputs.push({ agent: agent.name, text: result.text });
      this.mutate(taskId, t => {
        t.messages.push({
          id: id('message'),
          role: 'assistant',
          contextEventIds,
          agentId: agent.id,
          content: result.text || '执行结束，但模型未返回文本；请检查活动记录。',
          createdAt: now(),
        });
        addEvent(
          t,
          'agent_completed',
          `${agent.name} ${task.mode === 'demo' ? '演示分工已完成' : '本轮已结束'}`,
          undefined,
          agent.id,
        );
      });
      if (team) needsInput = team.finish(result.text ?? '')?.needsInput ?? false;
    }
    if (conversationOnly) {
      this.mutate(taskId, t => {
        t.status = 'completed';
        delete t.error;
        addEvent(
          t,
          'completed',
          '本地演示回复完成',
          '未调用模型；这次对话没有创建文稿或请求文件审批。',
        );
      });
      return;
    }
    if (task.mode === 'demo') {
      const decision = await this.approval(taskId, record, {
        title: '写入本地演示文稿',
        description: `将在当前任务工作目录中保存 ${outputs.length} 份可编辑 Markdown 文件。这是本地演示动作，不会联系他人或调用模型。`,
        details: workspace,
      });
      if (record.controller.signal.aborted) throw new Stopped();
      if (decision !== 'approve') {
        this.mutate(taskId, t => {
          t.status = 'cancelled';
          addEvent(t, 'write_rejected', '没有写入演示文稿');
        });
        return;
      }
    }
    if (record.controller.signal.aborted) throw new Stopped();
    if (task.mode === 'demo') {
      for (let i = 0; i < outputs.length; i++) {
        const name = task.projectId
          ? `hither-demo-${taskId.slice(-12)}-${i + 1}.md`
          : `result-${i + 1}.md`;
        this.saveArtifact(
          taskId,
          name,
          outputs[i].text,
          `${outputs[i].agent}（本地演示）`,
          artifactVersions.get(name) ?? 0,
          { origin: 'demo' },
        );
      }
    } else {
      // A model reply is a message, not a file. Collect only files actually written
      // in this task's workspace, including any model-chosen result-N.md filename.
      const collected = this.collectWorkspace(taskId, artifactVersions, {
        baseline: record.workspaceBaseline,
      });
      if (team && collected.artifactIds?.length)
        this.mutate(taskId, current => {
          current.teamRuns.find(run => run.id === team.runId).outputArtifactIds =
            collected.artifactIds;
        });
    }
    if (needsInput) {
      this.mutate(taskId, t => {
        t.status = 'needs_input';
        delete t.error;
        addEvent(
          t,
          'needs_input',
          '等待补充本次任务信息',
          '尚未提交或执行工作流，可在原会话继续。',
        );
      });
      return;
    }
    this.mutate(taskId, t => {
      t.status = 'completed';
      delete t.error;
      addEvent(
        t,
        'completed',
        task.mode === 'demo' ? '本地流程演示完成' : '本轮任务完成',
        task.mode === 'demo'
          ? '已创建真实可编辑文件；未调用模型。'
          : '已保存本轮回复；实际创建的工作区文件会单独收录。模型返回不等于外部动作已验收。',
      );
    });
  }
  executeTeamWorker(taskId, record, agent, node, context, onStatus) {
    return executeTeamWorker(this, taskId, record, agent, node, context, onStatus);
  }
  runAutomation(automationId, options) {
    return runAutomationTask(this, automationId, options);
  }
  sourceImported(source) {
    return triggerSourceImportAutomations(this, source);
  }
  tick(at = new Date()) {
    return tickScheduledAutomations(this, at);
  }
  async close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const record of this.active.values()) {
      record.controller.abort();
      for (const resolve of record.approvals.values()) resolve('reject');
    }
    await Promise.all([...this.active.values()].map(r => r.promise));
  }
}
