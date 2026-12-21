import {
  getNavigationPreferences,
  saveNavigationPreferences,
} from '../../../server/navigation-preferences.mjs';
import { personalContextFor, normalizeContextRequest } from '../../../server/personal-context.mjs';
import { taskTrace } from '../../../server/runtime-observation.mjs';
import { saveRoomReaction } from '../../../server/room-reactions.mjs';
import {
  previewMemoryImport,
  reviewMemoryImport,
  digitalTwinPackage,
  digitalTwinMarkdown,
} from '../../../server/memory-import.mjs';
import { artifactFormat } from '../../../src/artifacts/format.mjs';
import {
  aliases,
  clone,
  ExampleError,
  fail,
  mutable,
  pick,
  secrets,
  stamp,
  string,
  unavailable,
} from './memory-runtime-shared.mjs';
import { createTask, refreshActivity, reviseTask, saveRoom } from './memory-runtime-rooms.mjs';
import {
  downloadArtifact,
  feedbackRecord,
  removeEntity,
  saveEntity,
  saveFeedback,
} from './memory-runtime-cognition.mjs';

export { ExampleError };

/** A disposable store of the canonical public examples. No network or disk APIs. */
export class ExampleRuntime {
  constructor(example) {
    this.example = clone(example);
    this.data = this.example.bootstrap;
    this.receipts = new Map();
    this.extra = new Map();
    this.feedbackRequests = new Map();
    for (const route of ['agent-resources', 'im-connections', 'im-outbox'])
      this.extra.set(aliases[route], clone(this.example.responses[`/${route}`] || []));
    this.appearance = clone(this.example.responses['/settings/appearance']);
  }
  loadDevelopmentResponses(responses) {
    if (
      !responses ||
      typeof responses !== 'object' ||
      Array.isArray(responses) ||
      Object.keys(responses).some(route => !route.startsWith('/development/'))
    )
      fail('Invalid development example records.');
    Object.assign(this.example.responses, clone(responses));
  }
  list(collection) {
    return [...(this.data[collection] || this.extra.get(collection) || [])];
  }
  setMeta(key, value) {
    this.put('meta', { id: key, value: clone(value) });
    return clone(value);
  }
  get(collection, key) {
    return this.list(collection).find(item => item.id === key);
  }
  require(collection, key) {
    return this.get(collection, key) || fail('记录不存在。', 404, 'not_found');
  }
  put(collection, value) {
    const rows = this.list(collection),
      at = rows.findIndex(item => item.id === value.id);
    if (at >= 0) rows[at] = value;
    else rows.push(value);
    if (Array.isArray(this.data[collection])) this.data[collection] = rows;
    else this.extra.set(collection, rows);
    return value;
  }
  delete(collection, key) {
    const rows = this.list(collection).filter(value => value.id !== key);
    if (Array.isArray(this.data[collection])) this.data[collection] = rows;
    else this.extra.set(collection, rows);
  }
  meta(key) {
    return this.data[key];
  }
  transaction(fn) {
    const data = clone(this.data),
      extra = clone(this.extra);
    try {
      return fn();
    } catch (error) {
      this.data = data;
      this.example.bootstrap = data;
      this.extra = extra;
      throw error;
    }
  }
  refs(value, collection) {
    if (!Array.isArray(value) || value.length > 200 || value.some(key => typeof key !== 'string'))
      fail('关联记录无效。');
    const keys = [...new Set(value)];
    keys.forEach(key => this.require(collection, key));
    return keys;
  }
  chooseChat() {
    return (
      this.data.tasks.find(task => !task.roomId && task.artifactIds.length && !task.archived)?.id ||
      this.data.tasks[0]?.id
    );
  }
  response(pathname, method = 'GET', body = {}) {
    const url = new URL(pathname, 'https://website.example');
    if (
      url.origin !== 'https://website.example' ||
      !pathname.startsWith('/') ||
      pathname.startsWith('//')
    )
      fail('Invalid example route.');
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      JSON.stringify(body).length > 4 * 1024 * 1024
    )
      fail('Invalid example request.');
    if (secrets(body)) unavailable();
    const [resource, key, action] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const collection = aliases[resource] || resource;
    if (url.pathname === '/settings/navigation') {
      if (method === 'GET') return clone(getNavigationPreferences(this));
      if (method === 'PUT') return clone(saveNavigationPreferences(this, body));
      unavailable();
    }
    if (method === 'GET') {
      if (resource === 'digital-twin' && key === 'export') {
        const data = digitalTwinPackage(this);
        return url.searchParams.get('format') === 'markdown' ? digitalTwinMarkdown(data) : data;
      }
      if (resource === 'bootstrap') {
        this.refreshActivity();
        return clone(this.data);
      }
      if (resource === 'twin-building' && !key) return clone(this.data.twinBuilding);
      if (resource === 'settings' && key === 'proactive')
        return clone(this.data.twinBuilding.proactive);
      if (resource === 'daily-activity') {
        this.refreshActivity();
        return clone(this.data.dailyActivities);
      }
      if (resource === 'model-connections' && !key)
        return clone({
          connections: this.data.modelConnections,
          defaultConnectionId: this.data.defaultConnectionId,
        });
      if (resource === 'settings' && key === 'execution') return clone(this.data.executionSettings);
      if (resource === 'settings' && key === 'appearance') return clone(this.appearance);
      if (resource === 'spaces')
        return {
          spaces: [
            {
              id: this.example.space,
              name: this.data.profile.name,
              exists: true,
              kind: 'fictional',
            },
          ],
        };
      if (resource === 'tasks' && action === 'context')
        return clone(personalContextFor(this, this.require('tasks', key)));
      if (resource === 'tasks' && action === 'trace')
        return clone(taskTrace(this.require('tasks', key)));
      if (resource === 'tasks' && action === 'feedback')
        return this.list('taskFeedback')
          .filter(record => record.taskId === key)
          .map(record => this.feedbackRecord(record.id));
      if (resource === 'task-feedback' && key) return this.feedbackRecord(key);
      if (resource === 'projects' && action === 'files') {
        this.require('projects', key);
        const relative = url.searchParams.get('path') || '';
        if (
          relative.split('/').some(part => part === '.' || part === '..') ||
          relative.startsWith('/') ||
          relative.includes('\\')
        )
          fail('Invalid project path.');
        const value =
          this.example.responses[`/projects/${key}/files?path=${encodeURIComponent(relative)}`];
        if (!value) fail('示例目录不存在。', 404);
        const listing = clone(value);
        for (const file of listing.entries) {
          const artifact = this.data.artifacts.find(
            item => item.name === file.path && this.get('tasks', item.taskId)?.projectId === key,
          );
          if (artifact) {
            file.size = new TextEncoder().encode(artifact.content).length;
            file.modifiedAt = artifact.updatedAt;
          }
        }
        return listing;
      }
      if (['agent-resources', 'im-connections', 'im-outbox'].includes(resource) && !key)
        return clone(
          this.list(collection).filter(
            item =>
              !url.searchParams.get('agentId') || item.agentId === url.searchParams.get('agentId'),
          ),
        );
      if (resource === 'computers' && !key)
        return clone({
          ...this.example.responses['/computers'],
          connections: this.data.modelConnections,
        });
      const recorded =
        url.pathname +
        (url.search
          ? '?' +
            [...url.searchParams]
              .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
              .join('&')
          : '');
      if (Object.hasOwn(this.example.responses, recorded))
        return clone(this.example.responses[recorded]);
      if (!action && Array.isArray(this.data[collection]))
        return clone(key ? this.require(collection, key) : this.list(collection));
      fail('此示例记录不存在。', 404, 'not_found');
    }
    if (resource === 'imports' && key === 'memory' && method === 'POST') {
      if (action === 'preview') return clone(previewMemoryImport(this, body));
      if (action === 'review') return clone(reviewMemoryImport(this, body));
    }
    if (
      body.mode === 'live' ||
      (resource === 'projects' && key === 'choose-directory') ||
      [
        'computers',
        'delegations',
        'model-catalogue',
        'imports',
        'attachments',
        'avatars',
        'im-setup',
      ].includes(resource) ||
      [
        'run',
        'message',
        'messages',
        'approval',
        'test',
        'probe',
        'send',
        'prepare',
        'oauth',
      ].includes(action)
    )
      unavailable();
    if (resource === 'spaces') unavailable();
    if (resource === 'twin-building' || (resource === 'settings' && key === 'proactive'))
      unavailable();
    if (resource === 'settings' && key === 'appearance' && method === 'PUT') {
      this.appearance = { ...this.appearance, ...clone(body) };
      return clone(this.appearance);
    }
    if (resource === 'settings' && key === 'execution' && method === 'PUT') {
      if (!['ask', 'auto', 'full'].includes(body.approvalMode)) fail('Invalid permission setting.');
      this.data.executionSettings = { approvalMode: body.approvalMode };
      return clone(this.data.executionSettings);
    }
    if (resource === 'profile' && method === 'PUT') {
      const patch = pick(body, ['name', 'description']);
      if (patch.name !== undefined) string(patch.name, 'name', 200);
      if (body.avatarDataUrl !== undefined || body.clearAvatar) unavailable();
      Object.assign(this.data.profile, patch);
      return clone(this.data.profile);
    }
    if (resource === 'tasks' && action === 'revise' && method === 'POST')
      return this.revise(key, body);
    if (resource === 'tasks' && action === 'feedback' && method === 'POST')
      return this.saveFeedback(key, body);
    if (resource === 'tasks' && action === 'reaction' && method === 'PUT') {
      const task = clone(this.require('tasks', key)),
        message = task.messages.find(
          item => item.id === body.messageId && item.role === 'assistant',
        );
      if (!message || !['up', 'down', null].includes(body.value)) fail('答复评价无效。');
      if (body.value === null) delete message.reaction;
      else message.reaction = { ...pick(body, ['value', 'reason', 'comment']), updatedAt: stamp() };
      this.put('tasks', task);
      return clone(message);
    }
    if (resource === 'agent-rooms' && action === 'reactions' && method === 'PUT')
      return clone(saveRoomReaction(this, key, body));
    if (resource === 'agent-rooms' && !action && ['POST', 'PUT'].includes(method))
      return this.saveRoom(key, body);
    if (resource === 'tasks' && !action && method === 'POST' && !key) return this.createTask(body);
    if (resource === 'tasks' && !action && method === 'PUT' && key) {
      const task = clone(this.require('tasks', key));
      if (['running', 'awaiting_approval'].includes(task.status)) fail('请先停止任务。', 409);
      Object.assign(
        task,
        pick(body, [
          'title',
          'archived',
          'mode',
          'connectionId',
          'digitalTwinEnabled',
          'approvalMode',
        ]),
      );
      if (body.contextFactIds) task.contextFactIds = this.refs(body.contextFactIds, 'facts');
      if (body.agentIds) task.agentIds = this.refs(body.agentIds, 'agents');
      if (body.contextRequest) task.contextRequest = normalizeContextRequest(body.contextRequest);
      if (body.connectorIds) task.connectorIds = this.refs(body.connectorIds, 'connectors');
      task.updatedAt = stamp();
      return clone(this.put('tasks', task));
    }
    if (resource === 'tasks' && action === 'cancel' && method === 'POST') {
      const task = this.require('tasks', key);
      if (task.status === 'queued') {
        task.status = 'cancelled';
        task.updatedAt = stamp();
      }
      return clone(task);
    }
    if (resource === 'artifacts' && key && !action && method === 'PUT') {
      const old = this.require('artifacts', key);
      if (!artifactFormat(old).editable) fail('此文件只读。', 409, 'binary_artifact_read_only');
      if (body.baseVersion !== old.version)
        fail('文件已有更新，请刷新后再保存。', 409, 'version_conflict');
      string(body.content, 'content', 1024 * 1024, false);
      const next = {
        ...old,
        content: body.content,
        version: old.version + 1,
        updatedAt: stamp(),
        origin: { kind: 'user' },
        classification: 'artifact',
      };
      next.versions = [
        ...old.versions,
        { version: next.version, content: next.content, createdAt: next.updatedAt, author: '用户' },
      ];
      this.put('artifacts', next);
      return clone(next);
    }
    if (resource === 'agents' && key === 'avatar-style' && method === 'PUT') {
      const selected = body.agentIds
        ? this.refs(body.agentIds, 'agents')
        : this.data.agents.map(agent => agent.id);
      for (const agentId of selected)
        this.require('agents', agentId).avatarStyle = body.avatarStyle;
      this.data.defaultAgentAvatarStyle = body.avatarStyle;
      return { updated: selected.length, agentIds: selected, style: body.avatarStyle };
    }
    if (resource === 'model-connections' && action === 'default' && method === 'POST') {
      const connection = this.require('modelConnections', key);
      this.data.defaultConnectionId = key;
      this.data.settings = clone(connection);
      return { connection: clone(connection), defaultConnectionId: key };
    }
    if (mutable.has(collection) && !action && ['POST', 'PUT'].includes(method))
      return this.saveEntity(collection, key, body);
    if (mutable.has(collection) && key && !action && method === 'DELETE')
      return this.remove(collection, key);
    unavailable();
  }
  createTask(body) {
    return createTask(this, body);
  }
  refreshActivity() {
    return refreshActivity(this);
  }
  feedbackRecord(key) {
    return feedbackRecord(this, key);
  }
  saveFeedback(taskId, body) {
    return saveFeedback(this, taskId, body);
  }
  saveRoom(key, body) {
    return saveRoom(this, key, body);
  }
  revise(taskId, body) {
    return reviseTask(this, taskId, body);
  }
  saveEntity(collection, key, body) {
    return saveEntity(this, collection, key, body);
  }
  remove(collection, key) {
    return removeEntity(this, collection, key);
  }
  download(artifactId, version) {
    return downloadArtifact(this, artifactId, version);
  }
}
