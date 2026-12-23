import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HttpError, atomicWrite } from '../store.mjs';
import { readJson, respond } from '../http-utils.mjs';

const EMPTY_CAPABILITIES = Object.freeze({
  profile: false,
  todos: false,
  people: false,
  conversations: false,
  voiceTimeline: false,
  timeline: false,
  documents: false,
  photos: false,
  search: false,
  todoWriteBack: false,
  voiceAnnotationWriteBack: false,
});

const EMPTY_STATS = Object.freeze({
  documents: 0,
  people: 0,
  conversations: 0,
  voiceEpisodes: 0,
  voicePending: 0,
  dailyActivities: 0,
  photos: 0,
  moments: 0,
  todosOpen: 0,
  todosDone: 0,
});

function readJsonFile(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  atomicWrite(filePath, JSON.stringify(value, null, 2) + '\n', 0o600);
}

/**
 * Generic, open-source Local Twin Vault mount service.
 * Loads a user-configured local adapter module (configured strictly in local runtime data,
 * never hardcoded in source) and exposes read-only projections + allowlisted write-back APIs.
 */
export class TwinVaultService {
  constructor(store, { executionPolicy, routePrefix = '/api/twin-vault' } = {}) {
    this.store = store;
    this.executionPolicy = executionPolicy;
    this.routePrefix = routePrefix;
    this.configFile = path.join(store.directory, 'twin-vault.json');
    this._loaded = { path: '', mtimeMs: 0, adapter: null, error: '' };
  }

  isDemoSpace() {
    const profile = this.store.meta('profile');
    return Boolean(profile?.demo || this.executionPolicy === 'showcase');
  }

  readConfig() {
    if (this.isDemoSpace()) {
      return { adapterPath: '', vaultRoot: '', env: {} };
    }
    const saved = readJsonFile(this.configFile, {});
    const envAdapter = String(process.env.SECONDU_TWIN_VAULT_ADAPTER || '').trim();
    const adapterPath =
      typeof saved.adapterPath === 'string' && saved.adapterPath.trim()
        ? saved.adapterPath.trim()
        : envAdapter;
    const vaultRoot =
      typeof saved.vaultRoot === 'string' && saved.vaultRoot.trim()
        ? saved.vaultRoot.trim()
        : adapterPath
          ? path.dirname(path.dirname(adapterPath))
          : '';
    const env =
      saved.env && typeof saved.env === 'object' && !Array.isArray(saved.env) ? saved.env : {};
    return { adapterPath, vaultRoot, env };
  }

  photoUrl(id, size = 'thumbnail') {
    const search = new URLSearchParams({
      id: String(id),
      size: size === 'preview' ? 'preview' : 'thumbnail',
    });
    return `${this.routePrefix}/photo?${search.toString()}`;
  }

  async loadAdapter() {
    if (this.isDemoSpace()) return null;
    const cfg = this.readConfig();
    if (!cfg.adapterPath) {
      this._loaded = { path: '', mtimeMs: 0, adapter: null, error: '' };
      return null;
    }
    const resolved = path.resolve(cfg.adapterPath);
    if (!existsSync(resolved)) {
      this._loaded = {
        path: resolved,
        mtimeMs: 0,
        adapter: null,
        error: '未找到本地分身库适配器文件，请检查路径配置。',
      };
      return null;
    }
    const st = statSync(resolved);
    if (
      this._loaded.adapter &&
      this._loaded.path === resolved &&
      this._loaded.mtimeMs === st.mtimeMs
    ) {
      return this._loaded.adapter;
    }
    try {
      const url = `${pathToFileURL(resolved).href}?t=${Math.trunc(st.mtimeMs)}`;
      const mod = await import(url);
      const factory =
        typeof mod.createTwinVaultAdapter === 'function'
          ? mod.createTwinVaultAdapter
          : typeof mod.default === 'function'
            ? mod.default
            : null;
      const adapter = factory
        ? await factory({
            vaultRoot: cfg.vaultRoot,
            env: { ...process.env, ...cfg.env },
            routePrefix: this.routePrefix,
            photoUrlBuilder: (id, size) => this.photoUrl(id, size),
          })
        : mod.adapter || mod;
      if (!adapter || typeof adapter !== 'object') {
        throw new Error('适配器未导出有效对象');
      }
      this._loaded = { path: resolved, mtimeMs: st.mtimeMs, adapter, error: '' };
      if (typeof adapter.warmCaches === 'function') {
        const timer = setTimeout(() => {
          void Promise.resolve(adapter.warmCaches()).catch(() => {});
        }, 60);
        if (typeof timer.unref === 'function') timer.unref();
      }
      return adapter;
    } catch (error) {
      this._loaded = {
        path: resolved,
        mtimeMs: st.mtimeMs,
        adapter: null,
        error: error instanceof Error ? error.message : '适配器加载失败',
      };
      return null;
    }
  }

  async status() {
    const cfg = this.readConfig();
    if (this.isDemoSpace() || !cfg.adapterPath) {
      return {
        connected: false,
        name: '',
        adapterPath: cfg.adapterPath,
        vaultRoot: cfg.vaultRoot,
        capabilities: { ...EMPTY_CAPABILITIES },
        stats: { ...EMPTY_STATS },
      };
    }
    const adapter = await this.loadAdapter();
    if (!adapter) {
      return {
        connected: false,
        name: '',
        adapterPath: cfg.adapterPath,
        vaultRoot: cfg.vaultRoot,
        capabilities: { ...EMPTY_CAPABILITIES },
        stats: { ...EMPTY_STATS },
        error: this._loaded.error || '未能连接到本地分身库',
      };
    }
    const raw = typeof adapter.getStatus === 'function' ? await adapter.getStatus() : {};
    return {
      connected: true,
      name: String(raw.name || path.basename(cfg.vaultRoot || path.dirname(cfg.adapterPath))),
      adapterPath: cfg.adapterPath,
      vaultRoot: String(raw.vaultRoot || cfg.vaultRoot),
      capabilities: { ...EMPTY_CAPABILITIES, ...(raw.capabilities || {}) },
      stats: { ...EMPTY_STATS, ...(raw.stats || {}) },
      ...(raw.lastUpdatedAt ? { lastUpdatedAt: raw.lastUpdatedAt } : {}),
    };
  }

  async updateConfig(body) {
    if (this.isDemoSpace()) {
      throw new HttpError(
        403,
        '示例空间不支持挂载本机分身库，请切换到个人空间。',
        'showcase_read_only',
      );
    }
    const current = readJsonFile(this.configFile, {});
    const next = { ...current };
    if ('adapterPath' in (body || {})) {
      const raw = typeof body.adapterPath === 'string' ? body.adapterPath.trim() : '';
      if (raw) {
        const resolved = path.resolve(raw);
        if (!existsSync(resolved)) {
          throw new HttpError(400, '未找到指定的本地适配器文件。', 'vault_adapter_not_found');
        }
        next.adapterPath = resolved;
      } else {
        delete next.adapterPath;
      }
    }
    if ('vaultRoot' in (body || {})) {
      const rawRoot = typeof body.vaultRoot === 'string' ? body.vaultRoot.trim() : '';
      if (rawRoot) next.vaultRoot = path.resolve(rawRoot);
      else delete next.vaultRoot;
    }
    if (body?.env && typeof body.env === 'object' && !Array.isArray(body.env)) {
      next.env = { ...(current.env || {}), ...body.env };
    }
    writeJsonAtomic(this.configFile, next);
    this._loaded = { path: '', mtimeMs: 0, adapter: null, error: '' };
    return this.status();
  }

  async requireAdapter(methodName) {
    const adapter = await this.loadAdapter();
    if (!adapter) {
      throw new HttpError(404, '尚未挂载本地数字分身库。', 'vault_not_connected');
    }
    if (methodName && typeof adapter[methodName] !== 'function') {
      throw new HttpError(
        501,
        `当前本地分身库不支持 ${methodName} 能力。`,
        'vault_capability_missing',
      );
    }
    return adapter;
  }

  async queryForAssistant({ query, budgetChars = 14000 } = {}) {
    if (this.isDemoSpace()) return null;
    const adapter = await this.loadAdapter();
    if (!adapter || typeof adapter.queryForAssistant !== 'function') return null;
    try {
      return await adapter.queryForAssistant({ query: String(query || '').trim(), budgetChars });
    } catch {
      return null;
    }
  }

  async handle(req, res, url, routePath, body) {
    const method = req.method || 'GET';

    if (routePath === '/twin-vault/status' && method === 'GET') {
      respond(res, 200, await this.status());
      return true;
    }
    if (routePath === '/twin-vault/config' && method === 'PUT') {
      respond(res, 200, await this.updateConfig(body));
      return true;
    }
    if (routePath === '/twin-vault/profile' && method === 'GET') {
      const adapter = await this.requireAdapter('getProfile');
      respond(res, 200, await adapter.getProfile());
      return true;
    }
    if (routePath === '/twin-vault/todos' && method === 'GET') {
      const adapter = await this.requireAdapter('getTodos');
      respond(res, 200, await adapter.getTodos());
      return true;
    }
    if (routePath === '/twin-vault/todos/toggle' && method === 'POST') {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间为只读模式。', 'showcase_read_only');
      }
      const adapter = await this.requireAdapter('toggleTodo');
      respond(res, 200, await adapter.toggleTodo(body));
      return true;
    }
    if (routePath === '/twin-vault/todos/add' && method === 'POST') {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间为只读模式。', 'showcase_read_only');
      }
      const adapter = await this.requireAdapter('addTodo');
      respond(res, 200, await adapter.addTodo(body));
      return true;
    }
    if (routePath === '/twin-vault/people' && method === 'GET') {
      const adapter = await this.requireAdapter('getPeopleGraph');
      respond(
        res,
        200,
        await adapter.getPeopleGraph({
          query: url.searchParams.get('q') || '',
          circle: url.searchParams.get('circle') || '',
        }),
      );
      return true;
    }
    if (routePath.startsWith('/twin-vault/people/') && method === 'GET') {
      const name = decodeURIComponent(routePath.slice('/twin-vault/people/'.length));
      const adapter = await this.requireAdapter('getPersonDetail');
      respond(res, 200, await adapter.getPersonDetail(name));
      return true;
    }
    if (routePath === '/twin-vault/conversations' && method === 'GET') {
      const adapter = await this.requireAdapter('listConversations');
      respond(
        res,
        200,
        await adapter.listConversations({
          query: url.searchParams.get('q') || '',
          kind: url.searchParams.get('kind') || 'all',
          limit: Number(url.searchParams.get('limit') || 60),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/conversations/thread' && method === 'GET') {
      const adapter = await this.requireAdapter('getConversationThread');
      respond(
        res,
        200,
        await adapter.getConversationThread({
          person: url.searchParams.get('person') || '',
          conversationId: url.searchParams.get('conversationId') || '',
          scope: url.searchParams.get('scope') || 'all',
          query: url.searchParams.get('q') || '',
          limit: Number(url.searchParams.get('limit') || 80),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/moments' && method === 'GET') {
      const adapter = await this.requireAdapter('listMoments');
      respond(
        res,
        200,
        await adapter.listMoments({
          query: url.searchParams.get('q') || '',
          scope: url.searchParams.get('scope') === 'all' ? 'all' : 'self',
          month: url.searchParams.get('month') || '',
          limit: Number(url.searchParams.get('limit') || 50),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/moment-media' && method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const idx = Number(url.searchParams.get('idx') || 0);
      const size = url.searchParams.get('size') === 'full' ? 'full' : 'thumb';
      if (!id) throw new HttpError(400, '缺少朋友圈编号。', 'missing_moment_id');
      const adapter = await this.requireAdapter('fetchMomentMedia');
      const media = await adapter.fetchMomentMedia({ id, idx, size });
      if (!media?.buffer) {
        throw new HttpError(404, '未找到朋友圈图片。', 'moment_media_not_found');
      }
      res.writeHead(200, {
        'Content-Type': media.contentType || 'image/jpeg',
        'Content-Length': media.buffer.length,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(media.buffer);
      return true;
    }
    if (routePath === '/twin-vault/timeline' && method === 'GET') {
      const adapter = await this.requireAdapter('getTimelineFeed');
      respond(
        res,
        200,
        await adapter.getTimelineFeed({
          year: url.searchParams.get('year') || '',
          kind: url.searchParams.get('kind') || 'all',
          query: url.searchParams.get('q') || '',
          includePrivate: url.searchParams.get('includePrivate') === '1',
          limit: Number(url.searchParams.get('limit') || 20),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/search' && method === 'GET') {
      const adapter = await this.requireAdapter('searchAll');
      respond(
        res,
        200,
        await adapter.searchAll({
          query: url.searchParams.get('q') || '',
          includePrivate: url.searchParams.get('includePrivate') === '1',
          limit: Number(url.searchParams.get('limit') || 12),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/documents' && method === 'GET') {
      const adapter = await this.requireAdapter('listDocuments');
      respond(
        res,
        200,
        await adapter.listDocuments({
          category: url.searchParams.get('category') || '',
          query: url.searchParams.get('q') || '',
          limit: Number(url.searchParams.get('limit') || 60),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/document' && method === 'GET') {
      const adapter = await this.requireAdapter('readDocument');
      respond(
        res,
        200,
        await adapter.readDocument({
          path: url.searchParams.get('path') || '',
          offset: Number(url.searchParams.get('offset') || 0),
          limit: Number(url.searchParams.get('limit') || 400),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/photos/overview' && method === 'GET') {
      const adapter = await this.requireAdapter('getPhotoOverview');
      respond(res, 200, await adapter.getPhotoOverview());
      return true;
    }
    if (routePath === '/twin-vault/photos' && method === 'GET') {
      const adapter = await this.requireAdapter('searchPhotos');
      respond(
        res,
        200,
        await adapter.searchPhotos({
          query: url.searchParams.get('q') || '',
          person: url.searchParams.get('person') || '',
          personId: url.searchParams.get('personId') || '',
          city: url.searchParams.get('city') || '',
          state: url.searchParams.get('state') || '',
          country: url.searchParams.get('country') || '',
          year: url.searchParams.get('year') || '',
          month: url.searchParams.get('month') || '',
          favorites: url.searchParams.get('favorites') === '1',
          date: url.searchParams.get('date') || '',
          limit: Number(url.searchParams.get('limit') || 48),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
      );
      return true;
    }
    if (routePath === '/twin-vault/avatar' && method === 'GET') {
      const adapter = await this.requireAdapter('fetchPersonAvatar');
      const name = url.searchParams.get('name') || '';
      if (!name) throw new HttpError(400, '缺少人物姓名。', 'missing_person_name');
      const result = await adapter.fetchPersonAvatar({ name });
      if (!result || !result.buffer) {
        throw new HttpError(404, '未找到人物头像。', 'avatar_not_found');
      }
      res.writeHead(200, {
        'Content-Type': result.contentType || 'image/jpeg',
        'Content-Length': String(result.buffer.length),
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(result.buffer);
      return true;
    }
    if (routePath === '/twin-vault/photo-person' && method === 'GET') {
      const adapter = await this.requireAdapter('fetchPersonThumbnail');
      const personId = url.searchParams.get('id') || '';
      if (!personId) throw new HttpError(400, '缺少人物编号。', 'missing_person_id');
      const result = await adapter.fetchPersonThumbnail({ id: personId });
      if (!result || !result.buffer) {
        throw new HttpError(404, '未找到人物头像。', 'person_avatar_not_found');
      }
      res.writeHead(200, {
        'Content-Type': result.contentType || 'image/jpeg',
        'Content-Length': String(result.buffer.length),
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(result.buffer);
      return true;
    }
    if (routePath === '/twin-vault/photo' && method === 'GET') {
      const adapter = await this.requireAdapter('fetchPhotoBinary');
      const photoId = url.searchParams.get('id') || '';
      const size = url.searchParams.get('size') === 'preview' ? 'preview' : 'thumbnail';
      if (!photoId) throw new HttpError(400, '缺少照片编号。', 'missing_photo_id');
      const result = await adapter.fetchPhotoBinary({ id: photoId, size });
      if (!result || !result.buffer) {
        throw new HttpError(404, '未找到照片或相册服务不可用。', 'photo_not_found');
      }
      res.writeHead(200, {
        'Content-Type': result.contentType || 'image/jpeg',
        'Content-Length': String(result.buffer.length),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(result.buffer);
      return true;
    }
    if (
      (routePath === '/twin-vault/photo-video' || routePath === '/twin-vault/photo-original') &&
      method === 'GET'
    ) {
      const adapter = await this.requireAdapter('fetchPhotoStream');
      const photoId = url.searchParams.get('id') || '';
      if (!photoId) throw new HttpError(400, '缺少照片编号。', 'missing_photo_id');
      const kind = routePath.endsWith('photo-video') ? 'video' : 'original';
      const result = await adapter.fetchPhotoStream({
        id: photoId,
        kind,
        range: typeof req.headers.range === 'string' ? req.headers.range : '',
      });
      if (!result || !result.stream) {
        throw new HttpError(404, '未找到对应的视频或原图文件。', 'photo_stream_not_found');
      }
      const outHeaders = {
        'Content-Type': result.contentType || 'application/octet-stream',
        'Accept-Ranges': result.acceptRanges || 'bytes',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      };
      if (result.contentLength) outHeaders['Content-Length'] = result.contentLength;
      if (result.contentRange) outHeaders['Content-Range'] = result.contentRange;
      if (kind === 'original' && result.contentDisposition) {
        outHeaders['Content-Disposition'] = result.contentDisposition;
      }
      res.writeHead(result.status || 200, outHeaders);
      const { Readable } = await import('node:stream');
      const nodeStream = Readable.fromWeb(result.stream);
      const cleanup = () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
        if (typeof result.abort === 'function') {
          try {
            result.abort();
          } catch {
            /* ignore */
          }
        }
      };
      nodeStream.on('error', () => {
        if (!res.destroyed) res.destroy();
      });
      res.on('close', cleanup);
      nodeStream.pipe(res);
      return true;
    }
    if (routePath === '/twin-vault/photo-reveal' && method === 'POST') {
      const adapter = await this.requireAdapter('revealPhotoOriginal');
      const body = await readJson(req);
      const photoId = String(body?.id || '').trim();
      if (!photoId) throw new HttpError(400, '缺少照片编号。', 'missing_photo_id');
      respond(res, 200, await adapter.revealPhotoOriginal({ id: photoId }));
      return true;
    }
    if (routePath === '/twin-vault/media' && method === 'GET') {
      const adapter = await this.requireAdapter('resolveMediaFile');
      const ref = url.searchParams.get('ref') || '';
      if (!ref) throw new HttpError(400, '缺少媒体编号。', 'missing_media_ref');
      const resolved = await adapter.resolveMediaFile({ ref });
      if (!resolved?.filePath || !existsSync(resolved.filePath)) {
        throw new HttpError(404, '未找到对应的本地媒体文件。', 'media_not_found');
      }
      const stat = statSync(resolved.filePath);
      const total = stat.size;
      const contentType = resolved.mime || 'application/octet-stream';
      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
        const [startStr, endStr] = rangeHeader.replace(/^bytes=/i, '').split('-');
        const start = startStr ? Math.min(total - 1, Math.max(0, Number(startStr))) : 0;
        const end = endStr ? Math.min(total - 1, Number(endStr)) : total - 1;
        res.writeHead(206, {
          'Content-Type': contentType,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
        createReadStream(resolved.filePath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(total),
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
        createReadStream(resolved.filePath).pipe(res);
      }
      return true;
    }
    if (routePath === '/twin-vault/voice/search' && method === 'GET') {
      const adapter = await this.requireAdapter('searchVoiceTranscripts');
      respond(
        res,
        200,
        await adapter.searchVoiceTranscripts({
          query: url.searchParams.get('q') || '',
          includePrivate: url.searchParams.get('includePrivate') === '1',
          limit: Number(url.searchParams.get('limit') || 30),
        }),
      );
      return true;
    }

    return false;
  }
}
