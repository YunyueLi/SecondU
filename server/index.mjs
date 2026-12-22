import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { executionSettings } from './execution-settings.mjs';
import { createDevelopmentReader } from './development-review.mjs';
import { ensureUSDemoFiles } from './demo-us.mjs';
import { ensureDemoShowcase } from './demo-showcase.mjs';
import { ensureDecisionExample } from './demo-decision.mjs';
import { resolveExecutionPolicy, guardExecutionRoute } from './execution-policy.mjs';
import { ImCliService } from './im-cli.mjs';
import { ImSetupService } from './im-setup.mjs';
import { AgentResourcesService } from './agent-resources.mjs';
import { capabilityService } from './capabilities/service.mjs';
import { ConnectorService } from './connectors.mjs';
import { Store, HttpError, collections, now } from './store.mjs';
import { publicProject } from './projects.mjs';
import { chooseProjectDirectory } from './directory-picker.mjs';
import { TaskRunner } from './runner.mjs';
import { TwinBuildingService } from './twin-building.mjs';
import { createOfficePreviewer } from './office-preview.mjs';
import { codexCommand } from './codex.mjs';
import { DelegationService } from './delegation.mjs';
import { RemoteComputerService } from './remote/service.mjs';
import { RemoteTaskBridge } from './remote/task-bridge.mjs';
import { dailyActivity } from './daily-activity.mjs';
import { defaultAgentAvatarStyle } from './avatars.mjs';
import {
  ENGINEER_SPACE,
  LEGACY_ENGINEER_SPACE,
  US_SPACE,
  isExampleSpace,
  PERSONAL_SPACE,
  localSpaceDirectory,
} from './demo-space.mjs';
import { publicAttachment } from './attachments.mjs';
import { UpdateLifecycle, installQuitIpc } from './update-lifecycle.mjs';
import { FinanceService } from './finance/service.mjs';
import { VoiceTimelineService } from './voice-timeline/service.mjs';
import { TwinVaultService } from './twin-vault/service.mjs';
import {
  respond,
  readJson,
  createRequestGuard,
  serveStaticDist,
  requestBodyLimit,
} from './http-utils.mjs';
import { handleCapabilitiesRoutes } from './routes/capabilities.mjs';
import { handleSettingsAndModelsRoutes } from './routes/settings-and-models.mjs';
import { handleFinanceCallback, handleIntegrationsRoutes } from './routes/integrations.mjs';
import { handleTasksRoutes } from './routes/tasks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(here, '..');
export const VERSION = JSON.parse(readFileSync(path.join(PROJECT, 'package.json'), 'utf8')).version;

const execFileAsync = promisify(execFile);
const codexVersionInfo = output => {
  const version = typeof output === 'string' ? output.trim() : '';
  return /^codex-cli [^\r\n]{1,200}$/.test(version)
    ? { codexAvailable: true, codexVersion: version }
    : { codexAvailable: false };
};
export async function probeLocalComputer(run = execFileAsync) {
  try {
    return codexVersionInfo(
      (
        await run(codexCommand(), ['--version'], {
          encoding: 'utf8',
          timeout: 5000,
          maxBuffer: 16 * 1024,
          killSignal: 'SIGKILL',
          windowsHide: true,
        })
      ).stdout,
    );
  } catch {
    return { codexAvailable: false };
  }
}
function createComputerRuntime(computerInfo, probeComputer) {
  let current, pending;
  const result = value => {
    let checkedAt = now();
    if (current?.checkedAt && checkedAt <= current.checkedAt) {
      checkedAt = new Date(Date.parse(current.checkedAt) + 1).toISOString();
    }
    return {
      codexAvailable: value?.codexAvailable === true,
      ...(value?.codexAvailable === true &&
      typeof value.codexVersion === 'string' &&
      value.codexVersion.trim()
        ? { codexVersion: value.codexVersion.trim() }
        : {}),
      checkedAt,
    };
  };
  // Injected fixtures must never fall through to the host's installed runtime.
  current = result(computerInfo ?? { codexAvailable: false });
  const check = probeComputer ?? (computerInfo ? () => computerInfo : probeLocalComputer);
  const runtime = {
    snapshot: () => ({ ...current }),
    probe() {
      if (!pending)
        pending = Promise.resolve()
          .then(() => check())
          .then(
            value => {
              current = result(value);
            },
            () => {
              current = result({ codexAvailable: false });
            },
          )
          .finally(() => {
            pending = undefined;
          });
      return pending;
    },
  };
  if (!computerInfo && !probeComputer) void runtime.probe();
  return runtime;
}

export function createApp({
  dataDir = process.env.HITHER_DATA_DIR ?? path.join(PROJECT, '.hither'),
  seed = true,
  seedLocale = 'zh-CN',
  runCodex,
  runImCli,
  runResourceCli,
  scheduler = true,
  computerInfo,
  probeComputer,
  chooseDirectory = chooseProjectDirectory,
  distDir = path.join(PROJECT, 'dist'),
  executionPolicy,
  modelFetch = fetch,
  remoteTransport,
  developmentRoot = PROJECT,
  officePreviewOptions,
  imSetupOptions,
  financeOptions,
  _allowDemoSpace = true,
  _parentPort,
  _protectedDataDirectory,
  _updateLifecycle,
  _computerRuntime,
  _spaceKey = 'main',
} = {}) {
  const updateLifecycle = _updateLifecycle ?? new UpdateLifecycle();
  const store = new Store(dataDir, {
    seed,
    seedLocale,
    protectedDataDirectory: _protectedDataDirectory,
  });
  const policy = resolveExecutionPolicy(executionPolicy, store.meta('profile'));
  if (policy === 'showcase') {
    if (store.meta('profile').demoLocale === 'en') ensureUSDemoFiles(store);
    else ensureDemoShowcase(store);
    ensureDecisionExample(store);
  }
  const spaceId = createHash('sha256')
    .update(path.resolve(store.directory))
    .digest('hex')
    .slice(0, 24);
  let server;
  const connectors = new ConnectorService(store, {
    blockedPorts: () => [58644, 58645, server?.address()?.port, _parentPort?.()],
    oauth: { requestGate: (req, work) => updateLifecycle.runRequest(req, work) },
  });
  const im = new ImCliService(store, { runCli: runImCli });
  const imSetup = new ImSetupService(store, { im, executionPolicy: policy, ...imSetupOptions });
  const resources = new AgentResourcesService(store, { im, runCli: runResourceCli });
  const capabilities = capabilityService(store);
  const twinVault = new TwinVaultService(store, {
    executionPolicy: policy,
    routePrefix: _spaceKey === 'main' ? '/api/twin-vault' : `/api/spaces/${_spaceKey}/twin-vault`,
  });
  let twinBuilding;
  const runner = new TaskRunner(store, {
    runCodex,
    scheduler,
    connectors,
    twinVault,
    executionPolicy: policy,
    canSchedule: () => updateLifecycle.accepting,
    onSourcesChanged: () => twinBuilding?.syncSources(),
  });
  twinBuilding = new TwinBuildingService(store, { runner, executionPolicy: policy });
  const delegations = new DelegationService(store, {
    executionPolicy: policy,
    requestGate: (req, work) => updateLifecycle.runRequest(req, work),
  });
  const remoteTasks = new RemoteTaskBridge(store);
  const remoteComputers = new RemoteComputerService(store, {
    executionPolicy: policy,
    ...(remoteTransport ? { transport: remoteTransport } : {}),
    onRunChanged: run => remoteTasks.sync(run),
  });
  updateLifecycle.register({ store, runner, delegations, remoteComputers, imSetup, connectors });
  const development = createDevelopmentReader({ projectRoot: developmentRoot });
  const previewOffice = createOfficePreviewer(store, officePreviewOptions);
  remoteTasks.connect(remoteComputers);
  const computerRuntime = _computerRuntime ?? createComputerRuntime(computerInfo, probeComputer);
  const computer = () => ({
    id: 'local',
    name: os.hostname(),
    platform: process.platform,
    status: 'online',
    workspace: store.workspace,
    ...computerRuntime.snapshot(),
  });
  const bootstrap = () => ({
    version: VERSION,
    executionSettings: executionSettings(store),
    ...(policy ? { executionPolicy: policy } : {}),
    capabilities: capabilities.snapshot(),
    connectors: connectors.list(),
    attachments: store.list('attachments').map(publicAttachment),
    defaultAgentAvatarStyle: defaultAgentAvatarStyle(store),
    dailyActivities: dailyActivity(store),
    twinBuilding: twinBuilding.snapshot(),
    profile: store.meta('profile'),
    ...Object.fromEntries(
      collections.map(c => [
        c,
        c === 'projects'
          ? store.list(c).map(project => publicProject(project, store.protectedDataDirectory))
          : store.list(c),
      ]),
    ),
    settings: store.settings(),
    modelConnections: store.connectionList(),
    defaultConnectionId: store.defaultConnectionId(),
    computer: computer(),
  });
  let bootstrapCache = null;
  const bootstrapSerialized = () => {
    const checkedAt = computerRuntime.snapshot().checkedAt;
    const keyBefore = `${store.revision}:${checkedAt}:${policy ?? ''}`;
    if (bootstrapCache?.key === keyBefore) return bootstrapCache;
    const payload = bootstrap();
    const finalCheckedAt = payload.computer?.checkedAt ?? checkedAt;
    const revision = store.revision;
    const key = `${revision}:${finalCheckedAt}:${policy ?? ''}`;
    const etag = `"b-${revision}-${finalCheckedAt}"`;
    const json = Buffer.from(JSON.stringify(payload), 'utf8');
    bootstrapCache = { key, etag, json, gzip: null };
    return bootstrapCache;
  };
  const finance = new FinanceService(store, {
    ...financeOptions,
    executionPolicy: policy,
    space: _spaceKey,
    origin: () => `http://127.0.0.1:${server?.address()?.port ?? _parentPort?.()}`,
    routePrefix: _spaceKey === 'main' ? '/api/finance' : `/api/spaces/${_spaceKey}/finance`,
  });
  const voiceTimeline = new VoiceTimelineService(store, {
    executionPolicy: policy,
    twinVault,
    routePrefix:
      _spaceKey === 'main' ? '/api/voice-timeline' : `/api/spaces/${_spaceKey}/voice-timeline`,
  });
  const childApps = new Map();
  function localApp(space, create = false) {
    if (childApps.has(space)) return childApps.get(space);
    const directory = localSpaceDirectory(store.directory, space, { create });
    if (!directory || (!create && !existsSync(path.join(directory, 'hither.sqlite'))))
      throw new HttpError(404, '尚未创建此空间，请从设置进入。', 'space_missing');
    const app = createApp({
      dataDir: directory,
      seed: isExampleSpace(space),
      seedLocale: space === US_SPACE ? 'en' : 'zh-CN',
      executionPolicy: isExampleSpace(space) ? 'showcase' : 'personal',
      runCodex,
      runImCli,
      runResourceCli,
      scheduler,
      chooseDirectory,
      distDir,
      modelFetch,
      remoteTransport,
      developmentRoot,
      officePreviewOptions,
      imSetupOptions,
      financeOptions,
      _allowDemoSpace: false,
      _parentPort: () => server.address()?.port,
      _protectedDataDirectory: store.protectedDataDirectory,
      _updateLifecycle: updateLifecycle,
      _computerRuntime: computerRuntime,
      _spaceKey: space,
    });
    childApps.set(space, app);
    return app;
  }
  const guard = createRequestGuard({
    getPort: () => server.address()?.port,
    getParentPort: _parentPort,
  });
  const routeContext = {
    VERSION,
    spaceId,
    policy,
    store,
    runner,
    twinBuilding,
    connectors,
    im,
    imSetup,
    resources,
    capabilities,
    finance,
    voiceTimeline,
    twinVault,
    delegations,
    remoteComputers,
    remoteTasks,
    computerRuntime,
    computer,
    bootstrap,
    bootstrapSerialized,
    chooseDirectory,
    modelFetch,
    previewOffice,
    _spaceKey,
  };
  async function route(req, res) {
    guard(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    let parts;
    try {
      parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new HttpError(400, '路径格式无效');
    }
    if (parts[0] === 'api' && parts[1] === 'spaces') {
      if (!_allowDemoSpace) throw new HttpError(404, '接口不存在', 'not_found');
      if (parts.length === 2 && req.method === 'GET')
        return respond(res, 200, {
          spaces: [
            { id: 'main', name: store.meta('profile').name, kind: 'original' },
            ...[
              { id: PERSONAL_SPACE, name: '我的真实空间', kind: 'personal' },
              { id: ENGINEER_SPACE, name: '万叶的工作与生活', kind: 'fictional' },
              { id: US_SPACE, name: 'Caspian’s work and life', kind: 'fictional' },
              { id: LEGACY_ENGINEER_SPACE, name: '旧版中文示例', kind: 'legacy' },
            ].map(space => {
              const dir = localSpaceDirectory(store.directory, space.id);
              return { ...space, exists: !!dir && existsSync(path.join(dir, 'hither.sqlite')) };
            }),
          ],
        });
      if (![ENGINEER_SPACE, US_SPACE, LEGACY_ENGINEER_SPACE, PERSONAL_SPACE].includes(parts[2]))
        throw new HttpError(404, '空间不存在', 'space_not_found');
      if (parts.length === 3 && req.method === 'POST') {
        await readJson(req);
        const app = localApp(parts[2], true);
        return respond(res, 200, {
          id: parts[2],
          name:
            parts[2] === PERSONAL_SPACE
              ? '我的真实空间'
              : parts[2] === US_SPACE
                ? 'Caspian’s work and life'
                : parts[2] === LEGACY_ENGINEER_SPACE
                  ? '旧版中文示例'
                  : '万叶的工作与生活',
          href: `/?space=${parts[2]}`,
          profile: app.store.meta('profile'),
        });
      }
      if (parts.length >= 4) {
        const app = localApp(parts[2]);
        req.url = '/api/' + parts.slice(3).map(encodeURIComponent).join('/') + url.search;
        return app.handleRequest(req, res);
      }
      throw new HttpError(405, '空间不支持该操作');
    }
    if (parts[0] !== 'api') return serveStaticDist(req, res, url, distDir);
    const [, resource, key, action] = parts,
      method = req.method;
    if (
      resource === 'finance' &&
      /^connections\/(?:moomoo|truelayer)\/callback$/.test(parts.slice(2).join('/'))
    )
      return handleFinanceCallback(routeContext, { req, res, url, parts, method });
    if (resource === 'development') {
      if (method !== 'GET')
        throw new HttpError(405, '构建记录仅支持本机读取。', 'development_read_only');
      if (parts.length === 3 && key === 'review') return respond(res, 200, development.review());
      if (parts.length === 3 && key === 'documents')
        return respond(res, 200, development.document(url.searchParams.get('path')));
      throw new HttpError(404, '构建记录接口不存在。', 'not_found');
    }
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
      ? await readJson(req, requestBodyLimit({ resource, key, action, parts, method }))
      : {};
    if (
      resource === 'profile' &&
      method === 'PUT' &&
      !Object.hasOwn(body, 'avatarDataUrl') &&
      Buffer.byteLength(JSON.stringify(body)) > 2 * 1024 * 1024
    )
      throw new HttpError(413, '请求内容过大', 'body_too_large');
    guardExecutionRoute(
      policy,
      { resource, key, action, operation: parts[4], method, body },
      store,
    );
    const reqCtx = { req, res, url, parts, resource, key, action, method, body };
    if (await handleCapabilitiesRoutes(routeContext, reqCtx)) return;
    if (await handleSettingsAndModelsRoutes(routeContext, reqCtx)) return;
    if (await handleIntegrationsRoutes(routeContext, reqCtx)) return;
    if (await handleTasksRoutes(routeContext, reqCtx)) return;
    throw new HttpError(404, '接口不存在', 'not_found');
  }
  const requestError = (error, res) => {
    if (!res.headersSent)
      respond(res, error.status ?? 500, {
        error:
          error.code === 'app_quit_pending'
            ? error.message
            : runner.cleanError(
                error.status ? error.message : '本机服务遇到错误，请检查运行日志。',
              ),
        code: error.code ?? 'internal_error',
      });
    if (!error.status) console.error('[secondu]', runner.cleanError(error.stack ?? error.message));
  };
  const handleRequest = (req, res) =>
    updateLifecycle
      .runRequest(req, () => route(req, res).catch(error => requestError(error, res)))
      .catch(error => requestError(error, res));
  server = http.createServer(handleRequest);
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  let closing;
  return {
    server,
    store,
    runner,
    twinBuilding,
    connectors,
    finance,
    voiceTimeline,
    twinVault,
    delegations,
    remoteComputers,
    remoteTasks,
    bootstrap,
    handleRequest,
    updateLifecycle,
    close() {
      return (closing ??= (async () => {
        await finance.close();
        for (const app of childApps.values()) await app.close();
        await connectors.close();
        await imSetup.close();
        remoteComputers.close();
        await runner.close();
        await twinBuilding.settled();
        await delegations.close();
        if (server.listening) {
          server.closeIdleConnections?.();
          await new Promise((resolve, reject) =>
            server.close(error => (error ? reject(error) : resolve())),
          );
        }
        store.close();
        if (!_updateLifecycle) updateLifecycle.dispose();
      })());
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createApp({ executionPolicy: 'auto' });
  const port = Number(process.env.PORT ?? 58645);
  installQuitIpc(app);
  app.server.listen(port, '127.0.0.1', () =>
    console.log(`SecondU ${VERSION} listening on http://127.0.0.1:${port}`),
  );
  app.server.on('error', error => {
    console.error(`SecondU startup failed: ${error.code ?? error.message}`);
    process.exitCode = 1;
    app.close().catch(() => {});
  });
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      app.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
}
