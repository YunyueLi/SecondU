import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HttpError, atomicWrite } from '../store.mjs';
import { readJson, respond } from '../http-utils.mjs';
import { TwinVaultCurationStore } from './curation-store.mjs';
import { TwinVaultRedactor, createRedactedImageSvg, isRedactRequested } from './redact.mjs';
import { createAppleLocalAdapter } from './apple-local/index.mjs';
import { runApplePrivacyAudit } from './apple-local/audit.mjs';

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
  appleAudit: true,
  curation: true,
  redact: true,
  calendar: false,
  calls: false,
  music: false,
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
 * Supports:
 * - Built-in zero-config macOS read-only local snapshot (`mode: 'apple-local'`)
 * - User-configured pluggable local adapter (`mode: 'custom'`)
 * - Local Privacy Exposure Self-Audit (`/apple/audit`)
 * - Local Provenance/Curation persistence in `.hither/` (`/curation`)
 * - Deterministic server-side Redact mode (`?redact=1`) across ALL endpoints
 */
export class TwinVaultService {
  constructor(
    store,
    { executionPolicy, routePrefix = '/api/twin-vault', applePathOverrides = {} } = {},
  ) {
    this.store = store;
    this.executionPolicy = executionPolicy;
    this.routePrefix = routePrefix;
    this.applePathOverrides = applePathOverrides;
    this.configFile = path.join(store.directory, 'twin-vault.json');
    this.curation = new TwinVaultCurationStore(store.directory);
    this.redactor = new TwinVaultRedactor();
    this._loaded = { mode: 'none', path: '', mtimeMs: 0, adapter: null, error: '' };
    this._lexiconSeededFor = null;
    this._lexiconSeededAt = 0;
  }

  isDemoSpace() {
    const profile = this.store.meta('profile');
    return Boolean(profile?.demo || this.executionPolicy === 'showcase');
  }

  readConfig() {
    if (this.isDemoSpace()) {
      return { mode: 'none', adapterPath: '', vaultRoot: '', env: {} };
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

    let mode = 'none';
    if (saved.mode === 'apple-local') {
      mode = 'apple-local';
    } else if (saved.mode === 'none') {
      mode = 'none';
    } else if (saved.mode === 'custom' || adapterPath) {
      mode = adapterPath ? 'custom' : 'none';
    }

    return {
      mode,
      adapterPath: mode === 'custom' ? adapterPath : '',
      vaultRoot: mode === 'apple-local' ? 'apple-local' : vaultRoot,
      env,
    };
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

    if (cfg.mode === 'apple-local') {
      if (this._loaded.adapter && this._loaded.mode === 'apple-local') {
        return this._loaded.adapter;
      }
      const adapter = createAppleLocalAdapter({
        routePrefix: this.routePrefix,
        photoUrlBuilder: (id, size) => this.photoUrl(id, size),
        pathOverrides: this.applePathOverrides,
      });
      this._loaded = { mode: 'apple-local', path: 'apple-local', mtimeMs: 0, adapter, error: '' };
      return adapter;
    }

    if (cfg.mode !== 'custom' || !cfg.adapterPath) {
      this._loaded = { mode: 'none', path: '', mtimeMs: 0, adapter: null, error: '' };
      return null;
    }

    const resolved = path.resolve(cfg.adapterPath);
    if (!existsSync(resolved)) {
      this._loaded = {
        mode: 'custom',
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
      this._loaded.mode === 'custom' &&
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
      this._loaded = { mode: 'custom', path: resolved, mtimeMs: st.mtimeMs, adapter, error: '' };
      if (typeof adapter.warmCaches === 'function') {
        const timer = setTimeout(() => {
          void Promise.resolve(adapter.warmCaches()).catch(() => {});
        }, 60);
        if (typeof timer.unref === 'function') timer.unref();
      }
      return adapter;
    } catch (error) {
      this._loaded = {
        mode: 'custom',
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
    const curationCounts = this.isDemoSpace()
      ? { confirmed: 0, dismissed: 0, overridden: 0 }
      : this.curation.counts();

    if (this.isDemoSpace() || cfg.mode === 'none') {
      return {
        connected: false,
        mode: 'none',
        readOnly: false,
        name: '',
        adapterPath: '',
        vaultRoot: '',
        appleLocalAvailable:
          !this.isDemoSpace() &&
          (process.platform === 'darwin' || Object.keys(this.applePathOverrides).length > 0),
        curationCounts,
        capabilities: { ...EMPTY_CAPABILITIES },
        stats: { ...EMPTY_STATS },
      };
    }

    const adapter = await this.loadAdapter();
    if (!adapter) {
      return {
        connected: false,
        mode: cfg.mode,
        readOnly: cfg.mode === 'apple-local',
        name: '',
        adapterPath: cfg.adapterPath,
        vaultRoot: cfg.vaultRoot,
        appleLocalAvailable:
          process.platform === 'darwin' || Object.keys(this.applePathOverrides).length > 0,
        curationCounts,
        capabilities: { ...EMPTY_CAPABILITIES },
        stats: { ...EMPTY_STATS },
        error: this._loaded.error || '未能连接到本地分身库',
      };
    }

    const raw = typeof adapter.getStatus === 'function' ? await adapter.getStatus() : {};
    return {
      connected: true,
      mode: cfg.mode,
      readOnly: Boolean(raw.readOnly ?? cfg.mode === 'apple-local'),
      name: String(
        raw.name ||
          (cfg.mode === 'apple-local'
            ? 'Mac Local Snapshot'
            : path.basename(cfg.vaultRoot || path.dirname(cfg.adapterPath))),
      ),
      adapterPath: cfg.adapterPath,
      vaultRoot: String(raw.vaultRoot || cfg.vaultRoot),
      appleLocalAvailable:
        raw.appleLocalAvailable ??
        (process.platform === 'darwin' || Object.keys(this.applePathOverrides).length > 0),
      ...(typeof raw.appleStoresReady === 'number'
        ? { appleStoresReady: raw.appleStoresReady }
        : {}),
      ...(typeof raw.appleStoresTotal === 'number'
        ? { appleStoresTotal: raw.appleStoresTotal }
        : {}),
      curationCounts,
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

    if ('mode' in (body || {})) {
      const requestedMode = String(body.mode || '').trim();
      if (!['none', 'custom', 'apple-local'].includes(requestedMode)) {
        throw new HttpError(
          400,
          '无效的分身库模式，仅支持 none / custom / apple-local。',
          'invalid_vault_mode',
        );
      }
      next.mode = requestedMode;
    }

    if ('adapterPath' in (body || {})) {
      const raw = typeof body.adapterPath === 'string' ? body.adapterPath.trim() : '';
      if (raw) {
        const resolved = path.resolve(raw);
        if (!existsSync(resolved)) {
          throw new HttpError(400, '未找到指定的本地适配器文件。', 'vault_adapter_not_found');
        }
        next.adapterPath = resolved;
        if (!('mode' in (body || {}))) next.mode = 'custom';
      } else {
        delete next.adapterPath;
        if (!('mode' in (body || {}))) next.mode = 'none';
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
    this._loaded = { mode: 'none', path: '', mtimeMs: 0, adapter: null, error: '' };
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

  async ensureRedactLexicon(adapter = null) {
    const resolvedAdapter = adapter || (await this.loadAdapter());
    const now = Date.now();
    if (this._lexiconSeededFor === resolvedAdapter && now - this._lexiconSeededAt < 60_000) {
      return;
    }

    // Seed space owner profile name if configured
    const profileMeta = this.store.meta('profile');
    if (profileMeta && typeof profileMeta === 'object') {
      for (const candidate of [profileMeta.name, profileMeta.ownerName, profileMeta.displayName]) {
        if (typeof candidate === 'string' && candidate.trim() && candidate.trim().length <= 32) {
          this.redactor.register('owner', candidate.trim());
        }
      }
    }

    if (resolvedAdapter) {
      if (typeof resolvedAdapter.getRedactLexicon === 'function') {
        try {
          const lex = await resolvedAdapter.getRedactLexicon();
          if (lex) this.redactor.ingestLexicon(lex);
        } catch {
          /* ignore */
        }
      }
      if (typeof resolvedAdapter.getPeopleGraph === 'function') {
        try {
          const graph = await resolvedAdapter.getPeopleGraph({});
          if (graph) {
            if (typeof graph.selfName === 'string' && graph.selfName.trim()) {
              this.redactor.register('owner', graph.selfName);
            }
            for (const node of graph.nodes || []) {
              if (node?.name) this.redactor.register('person', node.name);
              for (const alias of node?.aliases || []) {
                if (alias) this.redactor.register('person', alias);
              }
              if (node?.circle) this.redactor.register('circle', node.circle);
              if (node?.macroCircle) this.redactor.register('circle', node.macroCircle);
              if (node?.group) this.redactor.register('circle', node.group);
              if (node?.subGroup) this.redactor.register('circle', node.subGroup);
              if (node?.relation) this.redactor.register('relation', node.relation);
              if (node?.organization) this.redactor.register('org', node.organization);
              if (node?.company) this.redactor.register('org', node.company);
              if (node?.school) this.redactor.register('org', node.school);
              for (const ks of node?.kinshipScores || []) {
                if (ks?.label) this.redactor.register('relation', ks.label);
              }
            }
            for (const c of graph.circles || []) {
              if (c?.name) this.redactor.register('circle', c.name);
              if (c?.macroCircle) this.redactor.register('circle', c.macroCircle);
            }
            for (const m of graph.macroCircles || []) {
              if (m?.name) this.redactor.register('circle', m.name);
              for (const g of m?.groups || []) {
                if (g) this.redactor.register('circle', g);
              }
            }
          }
        } catch {
          /* ignore */
        }
      }
      if (typeof resolvedAdapter.getProfile === 'function') {
        try {
          const prof = await resolvedAdapter.getProfile();
          if (
            prof &&
            typeof prof.title === 'string' &&
            prof.title.trim() &&
            prof.title.trim().length <= 24 &&
            !/[：:|—\-\n]/.test(prof.title)
          ) {
            this.redactor.register('owner', prof.title.trim());
          }
        } catch {
          /* ignore */
        }
      }
    }

    this._lexiconSeededFor = resolvedAdapter;
    this._lexiconSeededAt = now;
  }

  async redactPayload(payload, adapter = null) {
    await this.ensureRedactLexicon(adapter);
    return this.redactor.scrubPayload(payload);
  }

  async _sendJson(res, url, payload, adapter = null) {
    if (isRedactRequested(url)) {
      const scrubbed = await this.redactPayload(payload, adapter);
      respond(res, 200, scrubbed, { 'X-SecondU-Redacted': '1' });
      return;
    }
    respond(res, 200, payload);
  }

  _sendRedactedImageIfRequested(res, url, kind = 'photo') {
    if (!isRedactRequested(url)) return false;
    const svg = createRedactedImageSvg(kind);
    res.writeHead(200, {
      'Content-Type': svg.contentType,
      'Content-Length': String(svg.buffer.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-SecondU-Redacted': '1',
    });
    res.end(svg.buffer);
    return true;
  }

  _resolveQueryPerson(url, rawValue) {
    if (!rawValue) return '';
    return isRedactRequested(url) ? this.redactor.resolveStandIn(rawValue) : rawValue;
  }

  async handle(req, res, url, routePath, body) {
    const method = req.method || 'GET';

    if (routePath === '/twin-vault/status' && method === 'GET') {
      const adapter = await this.loadAdapter();
      await this._sendJson(res, url, await this.status(), adapter);
      return true;
    }
    if (routePath === '/twin-vault/config' && method === 'PUT') {
      const status = await this.updateConfig(body);
      const adapter = await this.loadAdapter();
      this._lexiconSeededFor = null;
      await this._sendJson(res, url, status, adapter);
      return true;
    }
    if (routePath === '/twin-vault/apple/audit' && method === 'GET') {
      if (this.isDemoSpace()) {
        throw new HttpError(
          403,
          '示例空间不支持读取本机隐私审计，请切换到个人空间。',
          'showcase_read_only',
        );
      }
      const adapter = await this.loadAdapter();
      const report = runApplePrivacyAudit(this.applePathOverrides);
      await this._sendJson(res, url, report, adapter);
      return true;
    }
    if (routePath === '/twin-vault/curation' && method === 'GET') {
      const adapter = await this.loadAdapter();
      const snap = this.isDemoSpace()
        ? {
            ok: true,
            record: null,
            counts: { confirmed: 0, dismissed: 0, overridden: 0 },
            records: {},
          }
        : this.curation.snapshot();
      await this._sendJson(res, url, snap, adapter);
      return true;
    }
    if (routePath === '/twin-vault/curation' && method === 'POST') {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间为只读模式。', 'showcase_read_only');
      }
      const payload = body !== undefined ? body : await readJson(req);
      const resolvedKey =
        isRedactRequested(url) && payload?.entityKey
          ? this.redactor.resolveStandIn(payload.entityKey)
          : payload?.entityKey;
      const result = this.curation.mutate({ ...payload, entityKey: resolvedKey });
      const adapter = await this.loadAdapter();
      await this._sendJson(res, url, result, adapter);
      return true;
    }
    if (routePath === '/twin-vault/overview' && method === 'GET') {
      const adapter = await this.requireAdapter();
      let overview;
      if (typeof adapter.getOverview === 'function') {
        overview = await adapter.getOverview();
        overview = { ...overview, curationCounts: this.curation.counts() };
      } else {
        const status = await this.status();
        const graph =
          typeof adapter.getPeopleGraph === 'function' ? await adapter.getPeopleGraph({}) : null;
        overview = {
          mode: status.mode,
          ownerName: graph?.selfName || status.name || 'Me',
          generatedAt: new Date().toISOString(),
          stats: status.stats,
          curationCounts: this.curation.counts(),
          topCircles: (graph?.circles || [])
            .slice(0, 8)
            .map(c => ({ name: c.name, count: c.count })),
          recentHistoryChanges: [],
        };
      }
      await this._sendJson(res, url, overview, adapter);
      return true;
    }
    if (routePath === '/twin-vault/profile' && method === 'GET') {
      const adapter = await this.requireAdapter('getProfile');
      await this._sendJson(res, url, await adapter.getProfile(), adapter);
      return true;
    }
    if (routePath === '/twin-vault/todos' && method === 'GET') {
      const adapter = await this.requireAdapter('getTodos');
      await this._sendJson(res, url, await adapter.getTodos(), adapter);
      return true;
    }
    if (routePath === '/twin-vault/todos/toggle' && method === 'POST') {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间为只读模式。', 'showcase_read_only');
      }
      const adapter = await this.requireAdapter('toggleTodo');
      await this._sendJson(res, url, await adapter.toggleTodo(body), adapter);
      return true;
    }
    if (routePath === '/twin-vault/todos/add' && method === 'POST') {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间为只读模式。', 'showcase_read_only');
      }
      const adapter = await this.requireAdapter('addTodo');
      await this._sendJson(res, url, await adapter.addTodo(body), adapter);
      return true;
    }
    if (
      (routePath === '/twin-vault/people' || routePath === '/twin-vault/graph') &&
      method === 'GET'
    ) {
      const adapter = await this.requireAdapter('getPeopleGraph');
      if (isRedactRequested(url)) await this.ensureRedactLexicon(adapter);
      const raw = await adapter.getPeopleGraph({
        query: this._resolveQueryPerson(url, url.searchParams.get('q') || ''),
        circle: this._resolveQueryPerson(url, url.searchParams.get('circle') || ''),
      });
      const includeDismissed = url.searchParams.get('includeDismissed') === '1';
      const curated = this.curation.applyToPeopleGraph(raw, { includeDismissed });
      await this._sendJson(res, url, curated, adapter);
      return true;
    }
    if (routePath.startsWith('/twin-vault/people/') && method === 'GET') {
      const rawName = decodeURIComponent(routePath.slice('/twin-vault/people/'.length));
      const name = this._resolveQueryPerson(url, rawName);
      const adapter = await this.requireAdapter('getPersonDetail');
      const detail = await adapter.getPersonDetail(name);
      const curated = this.curation.applyToPersonDetail(detail);
      await this._sendJson(res, url, curated, adapter);
      return true;
    }
    if (routePath === '/twin-vault/conversations' && method === 'GET') {
      const adapter = await this.requireAdapter('listConversations');
      await this._sendJson(
        res,
        url,
        await adapter.listConversations({
          query: this._resolveQueryPerson(url, url.searchParams.get('q') || ''),
          kind: url.searchParams.get('kind') || 'all',
          limit: Number(url.searchParams.get('limit') || 60),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/conversations/thread' && method === 'GET') {
      const adapter = await this.requireAdapter('getConversationThread');
      await this._sendJson(
        res,
        url,
        await adapter.getConversationThread({
          person: this._resolveQueryPerson(url, url.searchParams.get('person') || ''),
          conversationId: url.searchParams.get('conversationId') || '',
          scope: url.searchParams.get('scope') || 'all',
          query: url.searchParams.get('q') || '',
          limit: Number(url.searchParams.get('limit') || 80),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/moments' && method === 'GET') {
      const adapter = await this.requireAdapter('listMoments');
      await this._sendJson(
        res,
        url,
        await adapter.listMoments({
          query: url.searchParams.get('q') || '',
          scope: url.searchParams.get('scope') === 'all' ? 'all' : 'self',
          month: url.searchParams.get('month') || '',
          limit: Number(url.searchParams.get('limit') || 50),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/moment-media' && method === 'GET') {
      if (this._sendRedactedImageIfRequested(res, url, 'photo')) return true;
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
      await this._sendJson(
        res,
        url,
        await adapter.getTimelineFeed({
          year: url.searchParams.get('year') || '',
          kind: url.searchParams.get('kind') || 'all',
          query: url.searchParams.get('q') || '',
          includePrivate: url.searchParams.get('includePrivate') === '1',
          limit: Number(url.searchParams.get('limit') || 20),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/search' && method === 'GET') {
      const adapter = await this.requireAdapter('searchAll');
      await this._sendJson(
        res,
        url,
        await adapter.searchAll({
          query: isRedactRequested(url)
            ? this.redactor.resolveStandInsInText(url.searchParams.get('q') || '')
            : url.searchParams.get('q') || '',
          includePrivate: url.searchParams.get('includePrivate') === '1',
          limit: Number(url.searchParams.get('limit') || 12),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/documents' && method === 'GET') {
      const adapter = await this.requireAdapter('listDocuments');
      await this._sendJson(
        res,
        url,
        await adapter.listDocuments({
          category: url.searchParams.get('category') || '',
          query: isRedactRequested(url)
            ? this.redactor.resolveStandInsInText(url.searchParams.get('q') || '')
            : url.searchParams.get('q') || '',
          limit: Number(url.searchParams.get('limit') || 60),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/document' && method === 'GET') {
      const adapter = await this.requireAdapter('readDocument');
      const rawPath = url.searchParams.get('path') || '';
      const resolvedPath = isRedactRequested(url)
        ? this.redactor.resolveStandInsInText(rawPath)
        : rawPath;
      await this._sendJson(
        res,
        url,
        await adapter.readDocument({
          path: resolvedPath,
          offset: Number(url.searchParams.get('offset') || 0),
          limit: Number(url.searchParams.get('limit') || 400),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/photos/overview' && method === 'GET') {
      const adapter = await this.requireAdapter('getPhotoOverview');
      await this._sendJson(res, url, await adapter.getPhotoOverview(), adapter);
      return true;
    }
    if (routePath === '/twin-vault/photos/places' && method === 'GET') {
      const adapter = await this.requireAdapter();
      const payload =
        typeof adapter.getPhotoPlaces === 'function'
          ? await adapter.getPhotoPlaces()
          : await (async () => {
              const ov =
                typeof adapter.getPhotoOverview === 'function'
                  ? await adapter.getPhotoOverview()
                  : { available: false, places: [], placeSpots: [] };
              return {
                available: Boolean(ov.available),
                places: ov.places || [],
                placeSpots: ov.placeSpots || [],
              };
            })();
      await this._sendJson(res, url, payload, adapter);
      return true;
    }
    if (routePath === '/twin-vault/photos/faces' && method === 'GET') {
      const adapter = await this.requireAdapter();
      const payload =
        typeof adapter.getPhotoFaces === 'function'
          ? await adapter.getPhotoFaces()
          : await (async () => {
              const ov =
                typeof adapter.getPhotoOverview === 'function'
                  ? await adapter.getPhotoOverview()
                  : { available: false, people: [] };
              return {
                available: Boolean(ov.available),
                faces: ov.people || [],
                coOccurrenceCount: 0,
              };
            })();
      await this._sendJson(res, url, payload, adapter);
      return true;
    }
    if (routePath === '/twin-vault/photos' && method === 'GET') {
      const adapter = await this.requireAdapter('searchPhotos');
      if (isRedactRequested(url)) await this.ensureRedactLexicon(adapter);
      await this._sendJson(
        res,
        url,
        await adapter.searchPhotos({
          query: url.searchParams.get('q') || '',
          person: this._resolveQueryPerson(url, url.searchParams.get('person') || ''),
          personId: url.searchParams.get('personId') || '',
          city: this._resolveQueryPerson(url, url.searchParams.get('city') || ''),
          state: this._resolveQueryPerson(url, url.searchParams.get('state') || ''),
          country: this._resolveQueryPerson(url, url.searchParams.get('country') || ''),
          year: url.searchParams.get('year') || '',
          month: url.searchParams.get('month') || '',
          favorites: url.searchParams.get('favorites') === '1',
          date: url.searchParams.get('date') || '',
          limit: Number(url.searchParams.get('limit') || 48),
          offset: Number(url.searchParams.get('offset') || 0),
        }),
        adapter,
      );
      return true;
    }
    if (routePath === '/twin-vault/avatar' && method === 'GET') {
      if (this._sendRedactedImageIfRequested(res, url, 'avatar')) return true;
      const adapter = await this.requireAdapter('fetchPersonAvatar');
      const name = this._resolveQueryPerson(url, url.searchParams.get('name') || '');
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
      if (this._sendRedactedImageIfRequested(res, url, 'avatar')) return true;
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
      if (this._sendRedactedImageIfRequested(res, url, 'photo')) return true;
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
      if (this._sendRedactedImageIfRequested(res, url, 'photo')) return true;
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
      const payload = body !== undefined ? body : await readJson(req);
      const photoId = String(payload?.id || '').trim();
      if (!photoId) throw new HttpError(400, '缺少照片编号。', 'missing_photo_id');
      await this._sendJson(res, url, await adapter.revealPhotoOriginal({ id: photoId }), adapter);
      return true;
    }
    if (routePath === '/twin-vault/media' && method === 'GET') {
      if (this._sendRedactedImageIfRequested(res, url, 'photo')) return true;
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
        const end = endStr ? Math.min(total - 1, Math.max(0, Number(endStr))) : total - 1;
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
      await this._sendJson(
        res,
        url,
        await adapter.searchVoiceTranscripts({
          query: isRedactRequested(url)
            ? this.redactor.resolveStandInsInText(url.searchParams.get('q') || '')
            : url.searchParams.get('q') || '',
          includePrivate: url.searchParams.get('includePrivate') === '1',
          limit: Number(url.searchParams.get('limit') || 30),
        }),
        adapter,
      );
      return true;
    }

    return false;
  }
}
