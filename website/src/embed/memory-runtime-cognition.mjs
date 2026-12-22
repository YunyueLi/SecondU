import { artifactFormat, embeddedFile } from '../../../src/artifacts/format.mjs';
import { clone, fail, id, pick, stamp, string, unavailable } from './memory-runtime-shared.mjs';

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
