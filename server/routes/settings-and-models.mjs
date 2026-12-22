import { gzipSync } from 'node:zlib';
import { HttpError, now } from '../store.mjs';
import { executionSettings, saveExecutionSettings } from '../execution-settings.mjs';
import { saveProfile } from '../profile.mjs';
import { runtimeRevision } from '../runtime-revision.mjs';
import {
  saveConnection,
  setDefaultConnection,
  deleteConnection,
  testConnection,
} from '../connections.mjs';
import { catalogueSettings, discoverModels } from '../model-catalogue.mjs';
import { runtimeCapabilities } from '../runtime-observation.mjs';
import {
  getAppearance,
  saveAppearance,
  getArtwork,
  getArtworkInfo,
  saveArtwork,
} from '../local-appearance.mjs';
import { getNavigationPreferences, saveNavigationPreferences } from '../navigation-preferences.mjs';
import { respond, etagMatches } from '../http-utils.mjs';

export async function handleSettingsAndModelsRoutes(
  ctx,
  { req, res, parts, resource, key, action, method, body },
) {
  const {
    VERSION,
    spaceId,
    store,
    runner,
    twinBuilding,
    computerRuntime,
    computer,
    bootstrap,
    bootstrapSerialized,
    modelFetch,
  } = ctx;
  if (resource === 'computer') {
    if (key !== 'probe' || parts.length !== 3)
      throw new HttpError(404, '本机检测接口不存在。', 'not_found');
    if (method !== 'POST')
      throw new HttpError(405, '重新检测需要 POST 请求。', 'computer_probe_method_not_allowed');
    if (Object.keys(body).length)
      throw new HttpError(400, '本机检测不接受命令或其他参数。', 'computer_probe_invalid_request');
    // This only reads the fixed local CLI version; showcase spaces may also
    // refresh it. No model, remote connection or persistent data is changed.
    await computerRuntime.probe();
    respond(res, 200, computer());
    return true;
  }
  if (resource === 'model-catalogue' && parts.length === 2 && method === 'POST') {
    respond(
      res,
      200,
      await discoverModels(catalogueSettings(body), body.apiKey, { fetchImpl: modelFetch }),
    );
    return true;
  }
  if (resource === 'health' && method === 'GET') {
    respond(res, 200, {
      application: 'hither-desktop',
      version: VERSION,
      revision: runtimeRevision,
      status: 'ok',
      spaceId,
    });
    return true;
  }
  if (resource === 'bootstrap' && method === 'GET') {
    const entry = bootstrapSerialized();
    if (etagMatches(req.headers['if-none-match'], entry.etag)) {
      res.writeHead(304, {
        ETag: entry.etag,
        'Cache-Control': 'no-cache',
        Vary: 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end();
      return true;
    }
    const acceptsGzip = /\bgzip\b/i.test(req.headers['accept-encoding'] ?? '');
    if (acceptsGzip && entry.json.length > 4096) {
      entry.gzip ??= gzipSync(entry.json);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip',
        'Content-Length': entry.gzip.length,
        ETag: entry.etag,
        'Cache-Control': 'no-cache',
        Vary: 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(entry.gzip);
    } else {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': entry.json.length,
        ETag: entry.etag,
        'Cache-Control': 'no-cache',
        Vary: 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(entry.json);
    }
    return true;
  }
  if (resource === 'runtime' && key === 'capabilities' && method === 'GET') {
    respond(res, 200, runtimeCapabilities(store, computer()));
    return true;
  }
  if (resource === 'export' && method === 'GET') {
    const data = bootstrap();
    data.settings = { ...store.meta('settings'), hasKey: false };
    delete data.settings.keyHint;
    delete data.settings.lastTest;
    data.modelConnections = store
      .connectionList()
      .map(({ keyHint, lastTest, ...connection }) => ({ ...connection, hasKey: false }));
    data.connectors = data.connectors.map(({ lastTest, ...connector }) => ({
      ...connector,
      hasToken: false,
    }));
    delete data.computer;
    respond(
      res,
      200,
      { exportVersion: 1, exportedAt: now(), ...data, taskFeedback: store.list('taskFeedback') },
      { 'Content-Disposition': 'attachment; filename="hither-export.json"' },
    );
    return true;
  }
  if (resource === 'profile' && method === 'PUT') {
    respond(res, 200, saveProfile(store, body));
    return true;
  }
  if (resource === 'settings' && key === 'execution' && parts.length === 3) {
    if (method === 'GET') {
      respond(res, 200, executionSettings(store));
      return true;
    }
    if (method === 'PUT') {
      respond(res, 200, saveExecutionSettings(store, body));
      return true;
    }
    throw new HttpError(405, '执行设置不支持该操作');
  }
  if (resource === 'settings' && key === 'proactive' && parts.length === 3) {
    if (method === 'GET') {
      respond(res, 200, twinBuilding.proactiveSettings());
      return true;
    }
    if (method === 'PUT') {
      respond(res, 200, twinBuilding.saveProactiveSettings(body));
      return true;
    }
    throw new HttpError(405, '主动消息设置不支持该操作');
  }
  if (resource === 'settings' && key === 'appearance' && parts.length === 3) {
    if (method === 'GET') {
      respond(res, 200, getAppearance(store));
      return true;
    }
    if (method === 'PUT') {
      respond(res, 200, saveAppearance(store, body));
      return true;
    }
    throw new HttpError(405, '外观设置不支持该操作');
  }
  if (resource === 'settings' && key === 'navigation' && parts.length === 3) {
    if (method === 'GET') {
      respond(res, 200, getNavigationPreferences(store));
      return true;
    }
    if (method === 'PUT') {
      respond(res, 200, saveNavigationPreferences(store, body));
      return true;
    }
    throw new HttpError(405, '侧栏设置不支持该操作');
  }
  if (resource === 'settings' && key === 'artwork') {
    if (method === 'GET' && action === 'info' && parts.length === 4) {
      respond(res, 200, getArtworkInfo(store));
      return true;
    }
    if (parts.length !== 3) throw new HttpError(404, '接口不存在', 'not_found');
    if (method === 'PUT') {
      respond(res, 200, saveArtwork(store, body));
      return true;
    }
    if (method === 'GET') {
      const artwork = getArtwork(store);
      res.writeHead(200, {
        'Content-Type': artwork.mime,
        'Content-Length': artwork.bytes,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(artwork.data);
      return true;
    }
    throw new HttpError(405, '自定义图片不支持该操作');
  }
  if (resource === 'model-connections') {
    if (method === 'GET' && !action) {
      respond(
        res,
        200,
        key
          ? store.publicConnection(store.connection(key))
          : {
              connections: store.connectionList(),
              defaultConnectionId: store.defaultConnectionId(),
            },
      );
      return true;
    }
    if (method === 'POST' && !key) {
      respond(res, 201, saveConnection(store, body));
      return true;
    }
    if (method === 'PUT' && key && !action) {
      respond(res, 200, saveConnection(store, body, store.connection(key)));
      return true;
    }
    if (method === 'DELETE' && key && !action) {
      respond(res, 200, deleteConnection(store, key, runner));
      return true;
    }
    if (method === 'POST' && action === 'default') {
      respond(res, 200, setDefaultConnection(store, key));
      return true;
    }
    if (method === 'GET' && action === 'models') {
      const connection = store.connection(key),
        apiKey = store.getKey(connection);
      respond(res, 200, await discoverModels(connection, apiKey, { fetchImpl: modelFetch }));
      return true;
    }
    if (method === 'POST' && action === 'test') {
      const result = await testConnection(store, key, {
        cleanError: message => runner.cleanError(message),
        fetchImpl: modelFetch,
      });
      respond(res, result.status, result.value);
      return true;
    }
    throw new HttpError(405, '模型连接不支持该操作');
  }
  if (resource === 'settings' && key === 'provider') {
    if (method === 'GET' && !action) {
      respond(res, 200, store.settings());
      return true;
    }
    if (method === 'PUT' && !action) {
      respond(res, 200, saveConnection(store, body, store.connection()));
      return true;
    }
    if (action === 'test' && method === 'POST') {
      const defaultId = store.defaultConnectionId(),
        result = await testConnection(store, defaultId, {
          defaultId,
          cleanError: message => runner.cleanError(message),
          fetchImpl: modelFetch,
        });
      respond(res, result.status, result.value);
      return true;
    }
    throw new HttpError(405, '模型提供方设置不支持该操作');
  }
  return false;
}
