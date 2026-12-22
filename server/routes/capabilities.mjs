import { createReadStream } from 'node:fs';
import { HttpError } from '../store.mjs';
import { createEntity, createTask, assertDeletable, text, choice } from '../domain.mjs';
import { createRoom } from '../rooms.mjs';
import { previewCapabilityDraft } from '../capabilities/authoring.mjs';
import { saveAgentAvatar, getAvatar, batchAvatarStyle } from '../avatars.mjs';
import { saveAttachment, verifyAttachment, attachmentResponse } from '../attachments.mjs';
import { respond, etagMatches } from '../http-utils.mjs';

export async function handleCapabilitiesRoutes(
  ctx,
  { req, res, url, parts, resource, key, action, method, body },
) {
  const { store, runner, policy, capabilities, resources } = ctx;
  if (resource === 'capabilities') {
    if (method === 'GET' && !key) {
      respond(res, 200, capabilities.snapshot());
      return true;
    }
    if (method === 'GET' && key === 'drafts') {
      respond(
        res,
        200,
        store
          .list('tasks')
          .filter(task => task.capabilityAuthoring)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 30)
          .map(task => {
            const draft = store.get('capabilityDrafts', task.id);
            return {
              taskId: task.id,
              title: task.title,
              status: task.status,
              ...(draft
                ? {
                    draft: {
                      name: draft.package.name,
                      summary: draft.summary,
                      digest: draft.digest,
                      versions: draft.versions.length,
                      updatedAt: draft.updatedAt,
                    },
                  }
                : {}),
            };
          }),
      );
      return true;
    }
    if (method === 'POST' && key === 'drafts' && action) {
      respond(res, 200, previewCapabilityDraft(capabilities, action));
      return true;
    }
    if (method === 'POST' && key === 'author') {
      const kind = choice(body.kind, ['expert', 'team', 'skill'], '能力类型'),
        prompt = text(body.prompt, '需求描述', 6000);
      let baseFiles;
      if (body.base) {
        const result = capabilities.exportDefinition({ kind: body.base.kind, id: body.base.id });
        baseFiles = Object.fromEntries(
          Object.entries(result.files).map(([name, bytes]) => [name, bytes.toString('utf8')]),
        );
      }
      const task = createTask(store, {
        title: prompt.slice(0, 60),
        prompt,
        mode: 'live',
        agentIds: [],
        contextFactIds: [],
        digitalTwinEnabled: false,
        connectorIds: [],
        connectionId: body.connectionId,
        approvalMode: 'ask',
      });
      store.put('tasks', {
        ...task,
        capabilityAuthoring: { kind, ...(baseFiles ? { baseFiles } : {}) },
      });
      try {
        runner.start(task.id);
      } catch (error) {
        store.put('tasks', {
          ...store.require('tasks', task.id),
          status: 'needs_input',
          error: runner.cleanError(error.message),
        });
      }
      respond(res, 201, store.require('tasks', task.id));
      return true;
    }
    if (method === 'POST' && key === 'export-definition') {
      const result = capabilities.exportDefinition(body);
      respond(
        res,
        200,
        body.download
          ? { filename: result.preview.filename, data: result.bytes().toString('base64') }
          : result.preview,
      );
      return true;
    }
    if (method === 'POST' && key === 'preview') {
      respond(
        res,
        200,
        body.url ? await capabilities.previewGitHub(body) : capabilities.preview(body),
      );
      return true;
    }
    if (method === 'GET' && key === 'preview' && action) {
      respond(res, 200, capabilities.readFile(undefined, url.searchParams.get('path'), action));
      return true;
    }
    if (method === 'GET' && key && action === 'file') {
      respond(res, 200, capabilities.readFile(key, url.searchParams.get('path')));
      return true;
    }
    if (method === 'POST' && key === 'install') {
      respond(res, 201, capabilities.install(body));
      return true;
    }
    if (method === 'POST' && key && action === 'create-expert') {
      respond(
        res,
        201,
        store.put('agents', createEntity(store, 'agents', capabilities.expertDraft(key, body))),
      );
      return true;
    }
    if (method === 'POST' && key && action === 'create-team') {
      const plan = capabilities.teamDraft(key, body);
      const result = store.transaction(() => {
        const agents = plan.members.map(member =>
          store.put('agents', createEntity(store, 'agents', member.draft)),
        );
        const memberId = definitionId =>
          agents[plan.members.findIndex(member => member.definitionId === definitionId)].id;
        const workflow = plan.definition.workflow?.map(stage => ({
          id: stage.id,
          title: stage.title[body.locale === 'en' ? 'en' : 'zh'],
          description: stage.description[body.locale === 'en' ? 'en' : 'zh'],
          agentIds: stage.memberExpertIds.map(memberId),
          after: stage.after,
          required: stage.required,
        }));
        const room = createRoom(store, {
          title: plan.name,
          kind: 'group',
          agentIds: agents.map(agent => agent.id),
          mode: policy === 'showcase' ? 'demo' : 'live',
          team: {
            leadAgentId: agents[0].id,
            maxNodes: Math.max(8, agents.length * 3),
            ...(workflow ? { workflow } : {}),
          },
        });
        return { agents, room };
      });
      respond(res, 201, result);
      return true;
    }
    if (method === 'DELETE' && key === 'preview' && action) {
      respond(res, 200, capabilities.discard(action));
      return true;
    }
    if (key && action === 'export' && method === 'GET') {
      const bytes = capabilities.export(key);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': bytes.length,
        'Content-Disposition': `attachment; filename="${capabilities.record(key).id}.zip"`,
        'Cache-Control': 'no-store',
      });
      res.end(bytes);
      return true;
    }
    if (key && action === 'environment' && method === 'PUT') {
      respond(res, 200, capabilities.saveEnvironment(key, body));
      return true;
    }
    if (key && action === 'restore' && method === 'POST') {
      respond(res, 200, capabilities.restore(key));
      return true;
    }
    if (key && action === 'rollback' && method === 'POST') {
      respond(res, 200, capabilities.rollback(key, body));
      return true;
    }
    if (key && !action && method === 'PUT') {
      respond(res, 200, capabilities.configure(key, body));
      return true;
    }
    if (key && !action && method === 'DELETE') {
      respond(res, 200, capabilities.remove(key));
      return true;
    }
    throw new HttpError(405, '能力包不支持该操作。');
  }
  if (resource === 'attachments') {
    if (!key && parts.length === 2 && method === 'POST') {
      respond(res, 201, saveAttachment(store, body));
      return true;
    }
    if (key && parts.length === 3 && ['GET', 'HEAD'].includes(method)) {
      const verified = verifyAttachment(store, key);
      const response = attachmentResponse(verified, {
        range: req.headers.range,
        method,
      });
      res.writeHead(response.status, response.headers);
      if (
        method === 'HEAD' ||
        response.status === 416 ||
        response.headers['Content-Length'] === 0
      ) {
        res.end();
        return true;
      }
      await new Promise(resolve => {
        const stream = createReadStream(
          verified.file,
          response.status === 206 ? { start: response.start, end: response.end } : undefined,
        );
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        res.once('close', () => {
          if (!stream.destroyed) stream.destroy();
          finish();
        });
        res.once('finish', finish);
        stream.once('error', () => {
          if (!res.writableEnded) res.end();
          finish();
        });
        stream.pipe(res);
      });
      return true;
    }
    throw new HttpError(405, '附件仅支持本地添加和读取。', 'attachment_method_not_allowed');
  }
  if (resource === 'avatars' && key && ['GET', 'HEAD'].includes(method)) {
    const image = getAvatar(store, key);
    const etag = `"avatar-${key}"`;
    if (etagMatches(req.headers['if-none-match'], etag)) {
      res.writeHead(304, {
        ETag: etag,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end();
      return true;
    }
    res.writeHead(200, {
      'Content-Type': image.mime,
      'Content-Length': image.bytes,
      ETag: etag,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(method === 'HEAD' ? undefined : image.data);
    return true;
  }
  if (resource === 'agents' && action === 'avatar' && method === 'POST') {
    respond(res, 200, saveAgentAvatar(store, key, body));
    return true;
  }
  if (resource === 'agents' && key === 'avatar-style' && method === 'PUT') {
    respond(res, 200, batchAvatarStyle(store, body));
    return true;
  }
  if (resource === 'goal-lists') {
    if (method === 'GET' && !action) {
      respond(res, 200, key ? store.require('goalLists', key) : store.list('goalLists'));
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, store.put('goalLists', createEntity(store, 'goalLists', body)));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      respond(
        res,
        200,
        store.put(
          'goalLists',
          createEntity(store, 'goalLists', body, store.require('goalLists', key)),
        ),
      );
      return true;
    }
    if (method === 'DELETE' && key && !action) {
      assertDeletable(store, 'goalLists', key);
      store.delete('goalLists', key);
      respond(res, 200, { deleted: true });
      return true;
    }
    throw new HttpError(405, '清单不支持该操作。');
  }
  if (resource === 'agent-resources') {
    if (method === 'GET' && !key) {
      respond(res, 200, resources.list(url.searchParams.get('agentId') ?? undefined));
      return true;
    }
    if (method === 'GET' && key && !action) {
      respond(res, 200, resources.get(key));
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, resources.save(body));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      respond(res, 200, resources.save(body, key));
      return true;
    }
    if (method === 'POST' && key && action === 'probe') {
      respond(res, 200, await resources.probe(key));
      return true;
    }
    if (method === 'POST' && key && action === 'enabled') {
      respond(res, 200, resources.setEnabled(key, body));
      return true;
    }
    if (method === 'POST' && key && action === 'check-permission') {
      respond(res, 200, resources.checkPermission(key, body));
      return true;
    }
    throw new HttpError(405, '身份资源不支持该操作。');
  }
  return false;
}
