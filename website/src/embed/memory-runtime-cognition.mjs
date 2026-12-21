import { personalContextFor } from '../../../server/personal-context.mjs';
import { artifactFormat, embeddedFile } from '../../../src/artifacts/format.mjs';
import {
  clone,
  digest,
  fail,
  id,
  pick,
  stamp,
  string,
  unavailable,
} from './memory-runtime-shared.mjs';

export function feedbackRecord(runtime, key) {
  const record = runtime.require('taskFeedback', key),
    fact = runtime.get('facts', record.factId);
  return clone({
    ...record,
    factStatus: fact?.status || 'missing',
    factVersion: fact?.version || null,
  });
}

export function saveFeedback(runtime, taskId, body) {
  string(body.requestId, 'requestId', 160);
  const receipt = `${taskId}:${body.requestId}`,
    fingerprint = JSON.stringify(body),
    prior = runtime.feedbackRequests.get(receipt);
  if (prior) {
    if (prior.fingerprint !== fingerprint)
      fail('本次反馈已保存，请刷新后再修改。', 409, 'feedback_request_conflict');
    return prior.promise.then(key => runtime.feedbackRecord(key));
  }
  const task = runtime.require('tasks', taskId);
  if (['running', 'queued', 'awaiting_approval'].includes(task.status))
    fail('请等本轮结束后再记录反馈。', 409, 'feedback_task_active');
  string(body.feedback, 'feedback', 30000);
  string(body.statement, 'statement', 10000);
  const kind = body.kind || 'preference';
  if (!['preference', 'value', 'capability', 'constraint', 'identity', 'decision'].includes(kind))
    fail('理解类型无效。');
  const selected = body.messageId
    ? task.messages.find(message => message.id === body.messageId && message.role === 'assistant')
    : [...task.messages].reverse().find(message => message.role === 'assistant');
  if ((body.messageId && !selected) || (!selected && !body.artifact))
    fail('请选择当前任务的答复或成果。', 400, 'feedback_message_scope');
  const artifactSnapshot = async ref => {
    const artifact = runtime.require('artifacts', ref.id),
      revision = artifact.versions.find(item => item.version === ref.version);
    if (artifact.taskId !== taskId || !revision)
      fail('请选择当前任务中的成果版本。', 400, 'feedback_artifact_scope');
    return {
      id: artifact.id,
      name: artifact.name,
      version: revision.version,
      content: revision.content,
      sha256: await digest(revision.content),
      createdAt: revision.createdAt,
      author: revision.author,
    };
  };
  const promise = (async () => {
    const at = stamp(),
      context = personalContextFor(runtime, task),
      scope = body.scope || { domain: context.domain, purpose: context.purpose };
    if (
      !['personal', 'project', 'any'].includes(scope.domain) ||
      (scope.projectId && (scope.projectId !== task.projectId || scope.domain !== 'project'))
    )
      fail('反馈适用范围无效。', 400, 'invalid_feedback_scope');
    const original = {};
    if (selected)
      original.message = {
        ...pick(selected, ['id', 'role', 'content', 'createdAt', 'agentId']),
        sha256: await digest(selected.content),
      };
    if (body.artifact) original.artifact = await artifactSnapshot(body.artifact);
    const record = {
      schema: 'secondu.task-feedback.v1',
      id: id('feedback'),
      taskId,
      requestId: body.requestId,
      createdAt: at,
      context: {
        taskTitle: task.title,
        ...pick(task, ['projectId']),
        userMessage: clone(task.messages.filter(message => message.role === 'user').at(-1)),
        personalContext: { status: 'unavailable' },
        facts: { status: 'unavailable' },
        evidence: { status: 'unavailable' },
      },
      original,
      correction: {
        text: body.feedback,
        statement: body.statement,
        kind,
        ...pick(body, ['preferenceDomain']),
      },
      scope,
    };
    for (const [field, type] of [
      ['personalContext', 'personal_context'],
      ['facts', 'context'],
      ['evidence', 'evidence'],
    ]) {
      const event = [...task.events]
        .reverse()
        .find(event => event.type === type && (!selected || event.createdAt <= selected.createdAt));
      if (event)
        try {
          record.context[field] = {
            status: 'recorded',
            eventId: event.id,
            recordedAt: event.createdAt,
            value: JSON.parse(event.detail),
          };
        } catch {
          /* Keep missing historical context explicit. */
        }
    }
    if (body.adoption) {
      if (body.adoption.confirmed !== true || !!body.adoption.text === !!body.adoption.artifact)
        fail('请明确确认采纳内容。', 400, 'invalid_feedback_adoption');
      record.adoption = {
        confirmedBy: 'user',
        recordedAt: at,
        ...(body.adoption.artifact
          ? { artifact: await artifactSnapshot(body.adoption.artifact) }
          : { text: string(body.adoption.text, 'adoption', 30000) }),
      };
    }
    if (body.outcome)
      record.outcome = {
        status: 'user_reported',
        text: string(body.outcome.text, 'outcome', 10000),
        recordedAt: at,
      };
    const source = runtime.saveEntity('sources', undefined, {
      title: `任务反馈：${task.title}`,
      kind: 'feedback',
      text: JSON.stringify(record, null, 2),
    });
    const fact = runtime.saveEntity('facts', undefined, {
      statement: body.statement,
      kind,
      status: 'candidate',
      sourceIds: [source.id],
      reason: '由任务反馈保存，等待本人确认。',
      ...pick(body, ['preferenceDomain']),
    });
    record.sourceId = source.id;
    record.factId = fact.id;
    runtime.put('taskFeedback', record);
    return record.id;
  })();
  runtime.feedbackRequests.set(receipt, { fingerprint, promise });
  return promise.then(
    key => runtime.feedbackRecord(key),
    error => {
      runtime.feedbackRequests.delete(receipt);
      throw error;
    },
  );
}

export function saveEntity(runtime, collection, key, body) {
  const old = key ? runtime.require(collection, key) : undefined;
  if (collection === 'sources' && old) fail('来源原文不可覆盖。', 405, 'immutable_source');
  const next = {
    ...clone(old || {}),
    ...clone(body),
    id: old?.id || id(collection),
    updatedAt: stamp(),
  };
  delete next.baseVersion;
  delete next.apiKey;
  delete next.clearKey;
  if (next.sourceIds) next.sourceIds = runtime.refs(next.sourceIds, 'sources');
  if (next.agentIds) next.agentIds = runtime.refs(next.agentIds, 'agents');
  if (collection === 'facts') {
    string(next.statement, 'statement');
    if (old && body.baseVersion !== old.version)
      fail('认知已有更新，请刷新。', 409, 'version_conflict');
    next.kind ||= 'preference';
    next.status ||= 'candidate';
    next.sourceIds ||= [];
    next.version = (old?.version || 0) + 1;
    next.history = [
      ...(old?.history || []),
      {
        ...pick(next, ['version', 'kind', 'statement', 'status', 'sourceIds', 'preferenceDomain']),
        reason: body.reason || '本页编辑',
        recordedAt: next.updatedAt,
      },
    ];
  }
  if (collection === 'goals') {
    string(next.title, 'title', 300);
    next.description ||= '';
    next.status ||= 'active';
    next.listId ||= 'goal-list-inbox';
    runtime.require('goalLists', next.listId);
    next.sourceIds ||= [];
    next.flagged ||= false;
    if (next.status === 'done') next.completedAt = next.updatedAt;
  }
  if (collection === 'goalLists') {
    string(next.name, 'name', 100);
    next.color ||= 'blue';
  }
  if (collection === 'people') {
    string(next.name, 'name', 200);
    next.role ||= '';
    next.description ||= '';
    next.sourceIds ||= [];
  }
  if (collection === 'relationships') {
    runtime.require('people', next.from);
    runtime.require('people', next.to);
    if (next.from === next.to) fail('请选择不同的人物。');
    string(next.label, 'label', 200);
  }
  if (collection === 'agents') {
    string(next.name, 'name', 200);
    next.role ||= '';
    next.instructions ||= '';
    next.avatarStyle ||= runtime.data.defaultAgentAvatarStyle;
    if (next.connectionId) runtime.require('modelConnections', next.connectionId);
  }
  if (collection === 'sources') {
    string(next.title, 'title', 300);
    string(next.text, 'text', 200000);
    next.kind ||= 'note';
    next.demo = true;
  }
  if (collection === 'automations') {
    if (body.enabled === true) unavailable();
    string(next.title, 'title', 300);
    string(next.prompt, 'prompt', 30000);
    next.enabled = false;
    next.mode = 'demo';
    next.agentIds ||= [];
  }
  if (collection === 'projects') {
    if (!old || (body.path && body.path !== old.path) || (body.kind && body.kind !== old.kind))
      unavailable();
    string(next.name, 'name', 100);
  }
  if (collection === 'modelConnections') {
    next.hasKey = false;
    next.revision = (old?.revision || 0) + 1;
    if (!old) next.name ||= next.model;
    if (!next.model || !next.provider || !next.baseUrl) fail('模型配置不完整。');
  }
  next.createdAt ||= stamp();
  runtime.put(collection, next);
  if (collection === 'modelConnections' && next.id === runtime.data.defaultConnectionId)
    runtime.data.settings = clone(next);
  return clone(next);
}

export function removeEntity(runtime, collection, key) {
  runtime.require(collection, key);
  if (
    collection === 'projects' ||
    (collection === 'goalLists' && key === 'goal-list-inbox') ||
    (collection === 'people' && key === runtime.data.profile.selfPersonId) ||
    (collection === 'modelConnections' && key === runtime.data.defaultConnectionId)
  )
    fail('这条记录需要保留。', 409, 'record_in_use');
  if (
    ['sources', 'facts', 'agents', 'people', 'goalLists', 'modelConnections'].includes(collection)
  ) {
    const fields = {
      sources: ['sourceIds'],
      facts: ['contextFactIds'],
      agents: ['agentIds'],
      people: ['personIds', 'from', 'to'],
      goalLists: ['listId'],
      modelConnections: ['connectionId'],
    }[collection];
    if (
      Object.values(runtime.data).some(
        rows =>
          Array.isArray(rows) &&
          rows.some(item =>
            fields.some(
              field =>
                item[field] === key || (Array.isArray(item[field]) && item[field].includes(key)),
            ),
          ),
      )
    )
      fail('记录仍被引用。', 409, 'record_in_use');
  }
  runtime.data[collection] = runtime.list(collection).filter(item => item.id !== key);
  return { deleted: true };
}

export function downloadArtifact(runtime, artifactId, version) {
  const artifact = runtime.require('artifacts', artifactId);
  if (!Number.isSafeInteger(version) || version < 1)
    fail('版本无效。', 400, 'invalid_artifact_version');
  const selected = artifact.versions.find(item => item.version === version);
  if (!selected) fail('版本不存在。', 404, 'artifact_version_missing');
  const format = artifactFormat(artifact),
    mime = selected.mime || artifact.mime || format.mime;
  const bytes =
    selected.encoding === 'data-url' || artifact.encoding === 'data-url'
      ? embeddedFile(selected.content, mime)
      : new TextEncoder().encode(selected.content);
  if (!bytes) fail('文件原始内容不可用。', 409, 'artifact_original_unavailable');
  return { name: artifact.name, mime, bytes, version };
}
