import { createHash } from 'node:crypto';
import { HttpError } from '../store.mjs';
import { publicConnector, saveConnector, deleteConnector } from '../connectors.mjs';
import { previewChatImport, commitChatImport } from '../imports.mjs';
import {
  previewMemoryImport,
  commitMemoryImport,
  reviewMemoryImport,
  digitalTwinPackage,
  digitalTwinMarkdown,
  digitalTwinContext,
} from '../memory-import.mjs';
import { dailyActivity, previewActivityImport, commitActivityImport } from '../daily-activity.mjs';
import { respond } from '../http-utils.mjs';

export async function handleFinanceCallback(ctx, { req, res, url, parts, method }) {
  const { finance, _spaceKey } = ctx;
  if (method !== 'GET' || req.url.length > 5000)
    throw new HttpError(400, '授权回调格式无效。', 'finance_callback_invalid');
  await (
    parts[3] === 'moomoo'
      ? finance.completeCallback(url.searchParams)
      : finance.providers.callback(parts[3], url.searchParams)
  ).catch(error => {
    if (error.code === 'showcase_read_only' || error.code === 'finance_callback_invalid')
      throw error;
  });
  const destination =
    (_spaceKey === 'main' ? '/' : `/?space=${_spaceKey}`) + '#settings/connectors';
  const script = `location.replace(${JSON.stringify(destination)})`,
    hash = createHash('sha256').update(script).digest('base64');
  // Render a local completion document before navigating; unlike a redirect
  // chain, the new navigation is same-origin and needs no broad CSRF bypass.
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; frame-ancestors 'none'`,
  });
  res.end(
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>返回 SecondU</title><p>授权处理已结束，正在返回连接设置。</p><a href="${destination}">返回 SecondU</a><script>${script}</script></html>`,
  );
}

export async function handleIntegrationsRoutes(
  ctx,
  { req, res, url, parts, resource, key, action, method, body },
) {
  const {
    policy,
    store,
    runner,
    twinBuilding,
    connectors,
    im,
    imSetup,
    twinMcpGrants,
    finance,
    voiceTimeline,
    delegations,
    remoteComputers,
  } = ctx;
  if (resource === 'voice-timeline') {
    if (parts.length === 2 && method === 'GET') {
      respond(res, 200, voiceTimeline.snapshot());
      return true;
    }
    if (key === 'audio' && parts.length === 3 && (method === 'GET' || method === 'HEAD')) {
      await voiceTimeline.streamAudio(req, res, url);
      return true;
    }
    if (key === 'episodes' && parts.length === 4 && method === 'GET') {
      respond(res, 200, voiceTimeline.getEpisode(parts[3]));
      return true;
    }
    if (key === 'episodes' && parts.length === 5 && parts[4] === 'annotation' && method === 'PUT') {
      respond(res, 200, voiceTimeline.annotate(parts[3], body));
      return true;
    }
    if (key === 'episodes' && parts.length === 4 && method === 'DELETE') {
      respond(res, 200, voiceTimeline.deleteImported(parts[3]));
      return true;
    }
    if (key === 'import' && parts.length === 3 && method === 'POST') {
      respond(res, 201, voiceTimeline.importEpisode(body));
      return true;
    }
    if (key === 'import-annotations' && parts.length === 3 && method === 'POST') {
      respond(res, 200, voiceTimeline.importAnnotations(body));
      return true;
    }
    if (key === 'config' && parts.length === 3 && method === 'PUT') {
      respond(res, 200, voiceTimeline.updateConfig(body));
      return true;
    }
    throw new HttpError(404, '语音时间线接口不存在。', 'not_found');
  }
  if (resource === 'finance') {
    const route = parts.slice(2).join('/');
    if (route === 'events' && method === 'GET') {
      await finance.stream(req, res);
      return true;
    }
    const result = await finance.request(route, method, body);
    if (result.bytes) {
      res.writeHead(result.status, {
        'Content-Type': result.contentType,
        'Content-Length': result.bytes.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(result.bytes);
      return true;
    }
    respond(res, result.status, result.value);
    return true;
  }
  if (resource === 'computers') {
    respond(res, 200, await remoteComputers.owner(method, parts.slice(2), body));
    return true;
  }
  if (resource === 'delegations') {
    respond(res, 200, await delegations.owner(method, parts.slice(2), body));
    return true;
  }
  if (resource === 'twin-building') {
    if (parts.length === 2 && method === 'GET') {
      respond(res, 200, twinBuilding.snapshot());
      return true;
    }
    if (key === 'captures' && parts.length === 3 && method === 'POST') {
      respond(res, 201, twinBuilding.create(body));
      return true;
    }
    if (key === 'captures' && parts.length === 4 && method === 'GET') {
      respond(res, 200, twinBuilding.get(action));
      return true;
    }
    if (key === 'captures' && parts.length === 5 && method === 'POST') {
      if (parts[4] === 'process') {
        respond(res, 200, twinBuilding.process(action));
        return true;
      }
      if (parts[4] === 'retry') {
        respond(res, 200, twinBuilding.process(action, { retry: true }));
        return true;
      }
      if (parts[4] === 'review') {
        respond(res, 200, twinBuilding.review(action, body));
        return true;
      }
    }
    if (
      key === 'suggestions' &&
      parts.length === 5 &&
      parts[4] === 'respond' &&
      method === 'POST'
    ) {
      respond(res, 200, twinBuilding.respond(action, body));
      return true;
    }
    if (key === 'sources' && parts.length === 5 && parts[4] === 'explore' && method === 'POST') {
      respond(res, 200, twinBuilding.explore(action, body));
      return true;
    }
    throw new HttpError(404, '分身建设接口不存在。', 'not_found');
  }
  if (resource === 'daily-activity' && method === 'GET') {
    respond(res, 200, dailyActivity(store));
    return true;
  }
  if (resource === 'imports' && key === 'memory' && method === 'POST' && parts.length === 4) {
    if (action === 'preview') {
      respond(res, 200, previewMemoryImport(store, body));
      return true;
    }
    if (action === 'commit') {
      respond(res, 200, commitMemoryImport(store, body));
      return true;
    }
    if (action === 'review') {
      respond(res, 200, reviewMemoryImport(store, body));
      return true;
    }
  }
  if (resource === 'imports' && key === 'activity' && method === 'POST') {
    if (action === 'preview') {
      respond(res, 200, previewActivityImport(store, body));
      return true;
    }
    if (action === 'commit') {
      respond(res, 200, commitActivityImport(store, body.previewId));
      return true;
    }
  }
  if (resource === 'imports' && key === 'chat' && method === 'POST') {
    if (action === 'preview') {
      respond(res, 200, previewChatImport(store, body));
      return true;
    }
    if (action === 'commit') {
      const result = commitChatImport(store, body.previewId);
      if (!result.alreadyImported) runner.sourceImported(store.require('sources', result.sourceId));
      respond(res, 200, result);
      return true;
    }
  }
  if (resource === 'im-setup') {
    if (parts.length > 4) throw new HttpError(404, '接口不存在。', 'not_found');
    const result = await imSetup.handle({ method, key, action, body });
    respond(res, result.status, result.data);
    return true;
  }
  if (resource === 'digital-twin' && key === 'mcp-grants') {
    if (method === 'GET' && parts.length === 3) {
      respond(res, 200, policy === 'showcase' ? [] : twinMcpGrants.list());
      return true;
    }
    if (policy === 'showcase')
      throw new HttpError(403, '请在个人空间中创建外部 AI 授权。', 'showcase_read_only');
    if (method === 'POST' && parts.length === 3) {
      respond(res, 201, twinMcpGrants.create(body));
      return true;
    }
    if (method === 'PUT' && parts.length === 4) {
      respond(res, 200, twinMcpGrants.setEnabled(action, body));
      return true;
    }
    throw new HttpError(405, '授权不支持该操作。', 'mcp_grant_method');
  }
  if (resource === 'digital-twin' && parts.length === 3) {
    if (key === 'export' && method === 'GET') {
      const format = url.searchParams.get('format') ?? 'json';
      if (!['json', 'markdown'].includes(format))
        throw new HttpError(400, '导出格式须为 json 或 markdown。', 'memory_export_format');
      const data = digitalTwinPackage(store);
      respond(res, 200, format === 'markdown' ? digitalTwinMarkdown(data) : data, {
        'Content-Type':
          format === 'markdown'
            ? 'text/markdown; charset=utf-8'
            : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="secondu-digital-twin.${format === 'markdown' ? 'md' : 'json'}"`,
      });
      return true;
    }
    if (key === 'context' && method === 'POST') {
      respond(res, 200, digitalTwinContext(store, body));
      return true;
    }
  }
  if (resource === 'im-connections') {
    if (method === 'GET' && !key) {
      respond(res, 200, im.list());
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, im.save(body));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      respond(res, 200, im.save(body, store.require('imConnections', key)));
      return true;
    }
    if (method === 'POST' && key && action === 'probe') {
      respond(res, 200, await im.probe(key));
      return true;
    }
    if (method === 'POST' && key && action === 'preview') {
      respond(res, 200, await im.preview(key));
      return true;
    }
    if (method === 'POST' && key && action === 'commit') {
      respond(res, 200, im.commit(key, body.previewId));
      return true;
    }
    if (method === 'POST' && key && action === 'drafts') {
      respond(res, 201, im.draft(key, body));
      return true;
    }
    throw new HttpError(405, '通信连接不支持该操作。');
  }
  if (resource === 'im-outbox') {
    if (method === 'GET' && !key) {
      respond(res, 200, im.drafts(url.searchParams.get('connectionId')));
      return true;
    }
    if (method === 'POST' && key && action === 'prepare') {
      respond(res, 200, im.prepare(key));
      return true;
    }
    if (method === 'POST' && key && action === 'send') {
      respond(res, 200, await im.send(key, body));
      return true;
    }
    throw new HttpError(405, '发送记录不支持该操作。');
  }
  if (resource === 'connectors') {
    if (key && action === 'oauth' && parts.length === 5) {
      const operation = parts[4];
      if (method === 'POST' && operation === 'start') {
        respond(res, 200, await connectors.oauth.start(key));
        return true;
      }
      if (method === 'GET' && operation === 'status') {
        const result = connectors.oauth.status(key, url.searchParams.get('attemptId'));
        respond(res, 200, {
          ...result,
          ...(result.status === 'connected'
            ? { connector: publicConnector(store, store.require('connectors', key)) }
            : {}),
        });
        return true;
      }
      if (method === 'POST' && operation === 'disconnect') {
        connectors.oauth.disconnect(key);
        respond(res, 200, publicConnector(store, store.require('connectors', key)));
        return true;
      }
      if (method === 'POST' && operation === 'revoke') {
        await connectors.oauth.revoke(key);
        respond(res, 200, publicConnector(store, store.require('connectors', key)));
        return true;
      }
      if (method === 'POST' && operation === 'refresh') {
        await connectors.oauth.refresh(key);
        respond(res, 200, publicConnector(store, store.require('connectors', key)));
        return true;
      }
      throw new HttpError(405, 'OAuth 不支持该操作。');
    }
    if (method === 'GET' && !action) {
      respond(
        res,
        200,
        key ? publicConnector(store, store.require('connectors', key)) : connectors.list(),
      );
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, saveConnector(store, body));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      const result = saveConnector(store, body, store.require('connectors', key));
      connectors.oauth.invalidate(key);
      respond(res, 200, result);
      return true;
    }
    if (method === 'DELETE' && key && !action) {
      const result = deleteConnector(store, key);
      connectors.oauth.invalidate(key);
      respond(res, 200, result);
      return true;
    }
    if (method === 'POST' && key && action === 'test') {
      const controller = new AbortController(),
        cancel = () => {
          if (!res.writableFinished) controller.abort();
        };
      res.once('close', cancel);
      try {
        const result = await connectors.test(key, { signal: controller.signal });
        respond(res, result.stale ? 409 : 200, result);
        return true;
      } finally {
        res.off('close', cancel);
      }
    }
    throw new HttpError(405, '连接器不支持该操作。');
  }
  return false;
}
