import { readFileSync, existsSync, unlinkSync } from 'node:fs';
import { programArguments } from '../workflow-program.mjs';
import { reviseTaskMessage } from '../message-revisions.mjs';
import { approvalMode } from '../execution-settings.mjs';
import { normalizeContextRequest, personalContextFor } from '../personal-context.mjs';
import { feedbackRecord, taskFeedback, saveTaskFeedback } from '../task-learning.mjs';
import { connectorSelection } from '../connectors.mjs';
import { HttpError, collections, now } from '../store.mjs';
import { publicProject, listProjectFiles } from '../projects.mjs';
import { createEntity, createTask, assertDeletable, text, choice, bool, refs } from '../domain.mjs';
import { saveTaskReaction } from '../task-reactions.mjs';
import { saveRoomReaction } from '../room-reactions.mjs';
import {
  artifactBytes,
  artifactAtVersion,
  binaryArtifactMime,
  isBinaryArtifact,
  BINARY_ARTIFACT_JSON_LIMIT,
} from '../artifact-content.mjs';
import { createRoom, roomTask } from '../rooms.mjs';
import { taskTrace } from '../runtime-observation.mjs';
import { respond } from '../http-utils.mjs';

export async function handleTasksRoutes(
  ctx,
  { res, url, parts, resource, key, action, method, body },
) {
  const { store, runner, twinBuilding, remoteTasks, chooseDirectory, previewOffice } = ctx;
  if (resource === 'agent-rooms') {
    if (method === 'POST' && action === 'run-workflow') {
      const room = store.require('agentRooms', key);
      if (!room.team?.program)
        throw new HttpError(400, '此会话尚未保存参数化脚本。', 'workflow_program_missing');
      const args = programArguments(room.team.program, body.args ?? {}, { requireAll: true });
      const result = roomTask(store, runner, key, {
        prompt:
          '运行「' +
          room.title +
          '」\n\n' +
          room.team.program.parameters
            .map(
              p =>
                p.label +
                '：' +
                (typeof args[p.name] === 'boolean'
                  ? args[p.name]
                    ? '开启'
                    : '关闭'
                  : (args[p.name] ?? '未填写')),
            )
            .join('；'),
        run: false,
      });
      runner.mutate(result.task.id, task => {
        task.team.program.args = args;
        task.title = room.title;
      });
      const task = runner.start(result.task.id, { directWorkflow: true });
      respond(res, 201, { room: store.require('agentRooms', key), task });
      return true;
    }
    if (method === 'PUT' && key && action === 'reactions' && parts.length === 4) {
      respond(res, 200, saveRoomReaction(store, key, body));
      return true;
    }
    if (method === 'GET' && !action) {
      respond(res, 200, key ? store.require('agentRooms', key) : store.list('agentRooms'));
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, createRoom(store, body));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      respond(res, 200, createRoom(store, body, store.require('agentRooms', key)));
      return true;
    }
    if (method === 'POST' && ['messages', 'tasks'].includes(action)) {
      respond(res, 201, roomTask(store, runner, key, body, { send: action === 'messages' }));
      return true;
    }
    throw new HttpError(405, '会话历史保留，不支持该操作。');
  }
  if (resource === 'task-feedback' && key && method === 'GET') {
    respond(res, 200, feedbackRecord(store, key));
    return true;
  }
  if (resource === 'tasks') {
    if (key && store.get('tasks', key)?.remoteExecution) {
      if (method === 'GET' && action === 'remote') {
        respond(res, 200, { run: remoteTasks.runForTask(key) });
        return true;
      }
      if (method === 'POST' && ['approval', 'cancel', 'poll'].includes(action)) {
        respond(res, 200, await remoteTasks.control(key, action, body));
        return true;
      }
      if (
        method === 'PUT' &&
        !action &&
        Object.keys(body).some(field => !['title', 'archived'].includes(field))
      )
        throw new HttpError(
          409,
          '远端任务保留启动时的配置，请从电脑设置创建新任务。',
          'remote_task_config_fixed',
        );
    }
    if (method === 'GET' && action === 'context') {
      respond(res, 200, personalContextFor(store, store.require('tasks', key)));
      return true;
    }
    if (method === 'GET' && action === 'feedback') {
      respond(res, 200, taskFeedback(store, key));
      return true;
    }
    if (method === 'POST' && action === 'feedback') {
      respond(res, 201, saveTaskFeedback(store, key, body));
      return true;
    }
    if (method === 'PUT' && action === 'reaction') {
      respond(res, 200, saveTaskReaction(store, key, body));
      return true;
    }
    if (method === 'GET' && action === 'trace') {
      respond(res, 200, taskTrace(store.require('tasks', key)));
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, createTask(store, body));
      return true;
    }
    if (method === 'POST' && action === 'revise') {
      respond(res, 201, reviseTaskMessage(store, runner, key, body));
      return true;
    }
    if (method === 'POST' && action === 'resume-workflow') {
      if (
        typeof body.runId !== 'string' ||
        !body.runId ||
        Object.keys(body).some(k => k !== 'runId')
      )
        throw new HttpError(400, '请指定要继续的原运行。', 'workflow_run_required');
      respond(res, 200, runner.start(key, { resumeRunId: body.runId }));
      return true;
    }
    if (method === 'POST' && action === 'workflow') {
      respond(res, 200, runner.controlWorkflow(key, body));
      return true;
    }
    if (method === 'POST' && action === 'save-workflow') {
      const task = store.require('tasks', key),
        run = task.teamRuns?.find(item => item.id === body.runId);
      if (!run?.workflow?.length)
        throw new HttpError(400, '这轮还没有可保存的阶段流程。', 'workflow_unavailable');
      const room = createRoom(store, {
        title: body.title || run.title || task.title,
        kind: 'group',
        agentIds: task.agentIds,
        mode: task.mode,
        team: {
          leadAgentId: run.leadAgentId,
          maxNodes: run.limits?.nodes,
          concurrency: run.limits?.concurrency,
          workflow: run.configuration?.program
            ? run.workflow.map(({ inputArtifactIds, ...stage }) => stage)
            : run.workflow.map(({ id, title, agentIds, after, required, connectionIds }) => ({
                id,
                title,
                agentIds,
                after,
                required,
                connectionIds,
                description: '',
              })),
          ...(run.configuration?.program
            ? { program: { ...run.configuration.program, args: {} } }
            : {}),
          defaultConnectionId: run.defaultConnectionId,
          reviewBeforeRun: true,
        },
      });
      respond(res, 201, room);
      return true;
    }
    if (method === 'POST' && action === 'run') {
      respond(res, 200, runner.start(key));
      return true;
    }
    if (method === 'POST' && action === 'message') {
      respond(res, 200, runner.message(key, body.content, body.attachmentIds));
      return true;
    }
    if (method === 'POST' && action === 'cancel') {
      respond(res, 200, await runner.cancel(key));
      return true;
    }
    if (method === 'POST' && action === 'approval') {
      respond(res, 200, runner.decide(key, body.approvalId, body.decision));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      const task = store.require('tasks', key);
      if (runner.active.has(key) || ['running', 'awaiting_approval'].includes(task.status))
        throw new HttpError(409, '请先停止任务再编辑其配置', 'task_active');
      if (Object.hasOwn(body, 'projectId') && body.projectId !== task.projectId)
        throw new HttpError(
          409,
          '已有任务不能更换项目，请在目标项目新建对话。',
          'task_project_fixed',
        );
      const oldRuntimeConfig = JSON.stringify([
        task.mode,
        task.connectionId,
        task.digitalTwinEnabled,
        task.connectorIds ?? [],
        task.contextRequest,
        task.approvalMode,
      ]);
      if (Object.hasOwn(body, 'approvalMode'))
        task.approvalMode = approvalMode(body.approvalMode, { nullable: true });
      if (body.archived !== undefined) task.archived = bool(body.archived, 'archived');
      if (body.title !== undefined) task.title = text(body.title, 'title', 300);
      if (body.contextRequest !== undefined)
        task.contextRequest = normalizeContextRequest(body.contextRequest);
      if (body.contextFactIds !== undefined)
        task.contextFactIds = refs(store, body.contextFactIds, 'facts', 'contextFactIds');
      if (body.agentIds !== undefined)
        task.agentIds = refs(store, body.agentIds, 'agents', 'agentIds');
      if (body.mode !== undefined) task.mode = choice(body.mode, ['live', 'demo'], 'mode');
      if (Object.hasOwn(body, 'connectionId')) {
        if (body.connectionId === null || body.connectionId === '') delete task.connectionId;
        else {
          task.connectionId = text(body.connectionId, 'connectionId', 200);
          store.connection(task.connectionId);
        }
      }
      if (body.digitalTwinEnabled !== undefined)
        task.digitalTwinEnabled = bool(body.digitalTwinEnabled, 'digitalTwinEnabled');
      if (body.connectorIds !== undefined)
        task.connectorIds = connectorSelection(store, body.connectorIds);
      const runtimeChanged =
        oldRuntimeConfig !==
        JSON.stringify([
          task.mode,
          task.connectionId,
          task.digitalTwinEnabled,
          task.connectorIds ?? [],
          task.contextRequest,
          task.approvalMode,
        ]);
      task.updatedAt = now();
      store.transaction(() => {
        if (runtimeChanged) {
          delete task.threadId;
          delete task.contextUsage;
          for (const record of store.list('runtime'))
            if (record.id.startsWith(`${task.id}:`)) store.delete('runtime', record.id);
        }
        store.put('tasks', task);
      });
      respond(res, 200, task);
      return true;
    }
  }
  if (resource === 'projects') {
    if (key === 'choose-directory' && !action) {
      if (method !== 'POST') throw new HttpError(405, '方法不支持');
      if (Object.keys(body).length)
        throw new HttpError(400, '文件夹选择不接受路径或命令参数。', 'invalid_picker_request');
      const controller = new AbortController(),
        cancel = () => {
          if (!res.writableFinished) controller.abort();
        };
      res.once('close', cancel);
      try {
        respond(res, 200, { path: await chooseDirectory({ signal: controller.signal }) });
        return true;
      } finally {
        res.removeListener('close', cancel);
      }
    }
    if (method === 'GET' && key && action === 'files') {
      respond(res, 200, listProjectFiles(store, key, url.searchParams.get('path') ?? ''));
      return true;
    }
    if (action) throw new HttpError(404, '项目接口不存在', 'not_found');
    if (method === 'DELETE')
      throw new HttpError(405, '项目保留任务和文件引用，请使用归档而非删除。', 'archive_project');
    if (method === 'GET') {
      respond(
        res,
        200,
        key
          ? publicProject(store.require('projects', key), store.protectedDataDirectory)
          : store
              .list('projects')
              .map(project => publicProject(project, store.protectedDataDirectory)),
      );
      return true;
    }
    if (
      method === 'PUT' &&
      key &&
      [...runner.active.keys()].some(id => store.require('tasks', id).projectId === key)
    )
      throw new HttpError(409, '项目正在执行任务，请结束或中断后再修改项目。', 'project_active');
    if ((method === 'POST' && !key) || (method === 'PUT' && key)) {
      const project = createEntity(
        store,
        'projects',
        body,
        key ? store.require('projects', key) : undefined,
      );
      store.put('projects', project);
      respond(
        res,
        method === 'POST' ? 201 : 200,
        publicProject(project, store.protectedDataDirectory),
      );
      return true;
    }
  }
  if (resource === 'artifacts') {
    if (method === 'GET' && action === 'preview' && parts.length === 4) {
      const data = await previewOffice(key, url.searchParams.get('version'));
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': data.length,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      res.end(data);
      return true;
    }
    if (method === 'PUT' && key && !action) {
      const old = store.require('artifacts', key);
      if (isBinaryArtifact(old))
        throw new HttpError(
          409,
          '图片、PDF 和 Office 产物只读，请在原任务中生成新版本。',
          'binary_artifact_read_only',
        );
      if (runner.active.has(old.taskId) && store.require('tasks', old.taskId).mode === 'live')
        throw new HttpError(
          409,
          '请先中断模型执行，再编辑这份产物，避免模型同时写入。',
          'task_active',
        );
      if (body.baseVersion !== old.version)
        throw new HttpError(409, '文件已被更新，请刷新后再保存', 'version_conflict');
      if (store.require('tasks', old.taskId).projectId) {
        runner.ensureProjectReady(store.require('tasks', old.taskId));
        const file = store.artifactPath(old);
        if (!existsSync(file) || readFileSync(file, 'utf8') !== old.content)
          throw new HttpError(
            409,
            '项目文件已在其他位置修改，请先核对当前文件，不能覆盖。',
            'version_conflict',
          );
        if (
          [...runner.active.keys()].some(
            id =>
              store.require('tasks', id).projectId === store.require('tasks', old.taskId).projectId,
          )
        )
          throw new HttpError(409, '项目正在执行任务，请先中断后再编辑文件。', 'project_active');
      }
      text(body.content, 'content', 1024 * 1024, false);
      const content = body.content,
        version = old.version + 1,
        stamp = now();
      const artifact = {
        ...old,
        classification: 'artifact',
        origin: { kind: 'user' },
        content,
        version,
        updatedAt: stamp,
        versions: [...old.versions, { version, content, createdAt: stamp, author: '用户' }],
      };
      store.writeArtifact(artifact);
      runner.event(old.taskId, 'artifact_edited', `用户编辑了 ${old.name}`, `版本 ${version}`);
      respond(res, 200, artifact);
      return true;
    }
    if (method === 'POST' && !key) {
      const task = store.require('tasks', body.taskId);
      if (runner.active.has(task.id)) throw new HttpError(409, '执行中暂不能新增同名产物');
      runner.ensureProjectReady(task);
      const name = text(body.name, 'name', 200);
      text(
        body.content ?? '',
        'content',
        binaryArtifactMime(name) ? BINARY_ARTIFACT_JSON_LIMIT : 1024 * 1024,
        false,
      );
      const content = body.content ?? '';
      if (store.list('artifacts').some(a => a.taskId === task.id && a.name === name))
        throw new HttpError(409, '同名产物已存在');
      respond(res, 201, runner.saveArtifact(task.id, name, content, '用户'));
      return true;
    }
    if (method === 'GET' && action === 'download') {
      if (url.searchParams.getAll('version').length > 1)
        throw new HttpError(400, '请指定唯一产物版本。', 'invalid_artifact_version');
      const artifact = artifactAtVersion(
          store.require('artifacts', key),
          url.searchParams.get('version'),
        ),
        { data, mime } = artifactBytes(artifact);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': data.length,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(artifact.name)}`,
        'X-Artifact-Version': String(artifact.version),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      res.end(data);
      return true;
    }
  }
  if (resource === 'automations' && method === 'POST' && action === 'run') {
    respond(res, 200, runner.runAutomation(key));
    return true;
  }
  if (collections.includes(resource) && resource !== 'agentRooms' && !action) {
    if (resource === 'sources' && method === 'PUT')
      throw new HttpError(
        405,
        '来源原文不可覆盖。请导入一份新的反馈来源，并在认知修订中关联它。',
        'immutable_source',
      );
    if (
      resource === 'conversations' &&
      method === 'PUT' &&
      store.require('conversations', key).externalId
    )
      throw new HttpError(
        405,
        '导入的聊天记录不可改写，请保留原文件并导入新的反馈来源。',
        'immutable_import',
      );
    if (method === 'GET') {
      respond(res, 200, key ? store.require(resource, key) : store.list(resource));
      return true;
    }
    if (method === 'DELETE' && key) {
      if (
        resource === 'tasks' &&
        store.list('twinCaptures').some(capture => capture.taskIds.includes(key))
      )
        throw new HttpError(409, '材料整理仍引用这项任务，请保留处理记录。', 'record_in_use');
      if (
        resource === 'sources' &&
        store.list('dailyActivities').some(activity => activity.sourceIds.includes(key))
      )
        throw new HttpError(409, '日常活动仍引用这份原始来源，不能删除。', 'record_in_use');
      assertDeletable(store, resource, key);
      if (resource === 'tasks') {
        if (runner.active.has(key)) throw new HttpError(409, '请先停止运行中的任务');
        const task = store.require('tasks', key);
        for (const aid of task.artifactIds) {
          const a = store.get('artifacts', aid);
          if (a) {
            if (!task.projectId) {
              const file = store.artifactPath(a);
              if (existsSync(file)) unlinkSync(file);
            }
            store.delete('artifacts', aid);
          }
        }
      }
      if (resource === 'artifacts') {
        const a = store.require('artifacts', key);
        if (store.require('tasks', a.taskId).projectId)
          throw new HttpError(
            405,
            '项目原文件不会从资料库删除，请在项目目录中管理。',
            'project_file_retained',
          );
        if (runner.active.has(a.taskId)) throw new HttpError(409, '请先停止运行中的任务');
        const file = store.artifactPath(a);
        if (existsSync(file)) unlinkSync(file);
        runner.mutate(a.taskId, t => {
          t.artifactIds = t.artifactIds.filter(x => x !== key);
        });
      }
      store.delete(resource, key);
      respond(res, 200, { ok: true });
      return true;
    }
    if ((method === 'POST' && !key) || (method === 'PUT' && key)) {
      const entity = createEntity(
        store,
        resource,
        body,
        key ? store.require(resource, key) : undefined,
      );
      store.put(resource, entity);
      if (resource === 'sources') {
        if (method === 'POST') runner.sourceImported(entity);
        else twinBuilding.syncSources();
      }
      respond(res, method === 'POST' ? 201 : 200, entity);
      return true;
    }
  }
  return false;
}
