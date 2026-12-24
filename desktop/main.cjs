const {
  app,
  BrowserWindow,
  dialog,
  shell,
  Menu,
  Tray,
  nativeImage,
  ipcMain,
  desktopCapturer,
  systemPreferences,
  nativeTheme,
  screen,
} = require('electron');
const { installScreenShare } = require('./screen-share.cjs');
const { installDirectoryPicker } = require('./directory-picker.cjs');
const { installWindowState } = require('./window-state.cjs');
const { installNativeGlass } = require('../desktop/native-glass.cjs');
const { installTrayPopover } = require('../desktop/tray-popover.cjs');
const { createAppUpdater } = require('./updater.cjs');
const { createQuitCoordinator, QuitBlocked } = require('./quit-coordinator.cjs');
const {
  writeStartupDocument,
  initialWindowBounds,
  readStartupAppearance,
  backendIdentityMatches,
  selectBackendPort,
  RETRY_URL,
} = require('./startup.cjs');
// Resolve stateless helpers via ../desktop/ so both Electron main and the tests/ VM fixture find them.
const {
  safeOrigin,
  quitDialogOptions,
  buildApplicationMenuTemplate,
  checkRendererReadiness,
  registerMainIpcHandlers,
} = require('../desktop/quit-ui.cjs');
const {
  probeBackendHealth,
  spawnBackendChild,
  waitForBackendReady,
} = require('../desktop/backend-manager.cjs');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const brand = require('../shared/brand.json');

app.setName(brand.name);
const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const packaged = manifest.hitherPackaged === true;
// The visible name must not move existing tasks, browser drafts or credentials.
const userData = process.env.HITHER_USER_DATA_DIR
  ? path.resolve(process.env.HITHER_USER_DATA_DIR)
  : path.join(app.getPath('appData'), brand.compatibility.userDataDirectory);
fs.mkdirSync(userData, { recursive: true, mode: 0o700 });
app.setPath('userData', userData);
let port = 58645;
let origin = `http://127.0.0.1:${port}`;
let backend;
let mainWindow;
let nativeGlass;
let trayPopover;
let screenShare;
let backendReady = false;
let quitting = false;
let startupUrl = '';
let startupAttempt;
let nativeLanguage = 'zh-CN';
let observeWindowState = () => {};
let updater;
let allowQuit = false;
let expectedBackendExit = false;
let quitAttempt;
let pendingRelaunchToken;
let fatalQuitError;
let updateChecksScheduled = false;
const nt = (zh, en) => (nativeLanguage === 'en' ? en : zh);
function isTrustedFrame(event) {
  try {
    return (
      !!mainWindow &&
      !mainWindow.isDestroyed() &&
      event.sender === mainWindow.webContents &&
      event.senderFrame === mainWindow.webContents.mainFrame &&
      safeOrigin(event.senderFrame.url) === origin
    );
  } catch {
    return false;
  }
}
function sendToRenderer(channel, value) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const contents = mainWindow.webContents;
  if (!contents.isDestroyed() && safeOrigin(contents.getURL()) === origin)
    contents.send(channel, value);
}
const checkRendererForQuit = ({ discardUnsaved = false } = {}) =>
  checkRendererReadiness({
    mainWindow,
    origin,
    isTrustedFrame,
    ipcMain,
    randomUUID,
    QuitBlocked,
    setTimeoutImpl: setTimeout,
    clearTimeoutImpl: clearTimeout,
    discardUnsaved,
  });
const quitCoordinator = createQuitCoordinator({
  checkRenderer: checkRendererForQuit,
  getBackend: () => backend,
  isBackendReused: () => backendReady && !backend && !expectedBackendExit,
  cancelRenderer: () => sendToRenderer('hither:quit-cancelled'),
  onCommitting: () => {
    expectedBackendExit = true;
  },
});
function requestQuit({ token } = {}) {
  if (token) {
    if (!updater.isRelaunchPending(token)) return Promise.resolve();
    pendingRelaunchToken = token;
  }
  if (quitAttempt) return quitAttempt;
  quitAttempt = (async () => {
    let discardUnsaved = false;
    try {
      for (;;) {
        try {
          if (fatalQuitError) throw fatalQuitError;
          if (startupAttempt) await startupAttempt;
          const expectedToken = pendingRelaunchToken;
          await quitCoordinator.prepare({
            discardUnsaved,
            updating:
              !!expectedToken ||
              ['ready', 'awaiting-relaunch', 'installing'].includes(updater?.getState().phase),
            mayCommit: () => !expectedToken || updater.isRelaunchPending(expectedToken),
          });
          if (expectedToken && !updater.isRelaunchPending(expectedToken)) {
            fatalQuitError = new QuitBlocked('relaunch_failed', { recoverable: false });
            throw fatalQuitError;
          }
          allowQuit = true;
          quitting = true;
          if (expectedToken) {
            pendingRelaunchToken = undefined;
            try {
              updater.resumeRelaunch(expectedToken);
            } catch {
              fatalQuitError = new QuitBlocked('relaunch_failed', { recoverable: false });
              throw fatalQuitError;
            }
          } else app.quit();
          return;
        } catch (error) {
          allowQuit = false;
          quitting = false;
          if (error.recoverable === false) fatalQuitError = error;
          else expectedBackendExit = false;
          const { canDiscard, options } = quitDialogOptions(error, nt);
          const result =
            mainWindow && !mainWindow.isDestroyed()
              ? await dialog.showMessageBox(mainWindow, options)
              : await dialog.showMessageBox(options);
          if (canDiscard && result.response === 1) {
            discardUnsaved = true;
            continue;
          }
          return;
        }
      }
    } finally {
      quitAttempt = undefined;
    }
  })();
  return quitAttempt;
}
function scheduleUpdateChecks() {
  if (updateChecksScheduled || !updater?.getState().supported) return;
  updateChecksScheduled = true;
  const check = () => {
    if (quitAttempt || quitting || fatalQuitError) return;
    const state = updater.getState();
    // Discovery never presents a modal, downloads a package or interrupts
    // work. Preserve a known update until the user opens its native window.
    if (
      !state.sessionInProgress &&
      ['idle', 'up-to-date', 'error', 'no-update'].includes(state.phase)
    )
      updater.checkInBackground();
  };
  setTimeout(check, 10000).unref();
  setInterval(check, 6 * 60 * 60 * 1000).unref();
}
let cachedStartupAppearance;
function startupAppearance({ refresh = false } = {}) {
  if (!refresh && cachedStartupAppearance) return cachedStartupAppearance;
  cachedStartupAppearance = readStartupAppearance(
    process.env.HITHER_DATA_DIR ||
      (packaged ? path.join(userData, 'data') : path.join(ROOT, '.hither')),
  );
  return cachedStartupAppearance;
}
function setApplicationLanguage(language) {
  nativeLanguage = language === 'en' ? 'en' : 'zh-CN';
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(buildApplicationMenuTemplate({ brand, updater, nt })),
  );
}
const health = (candidatePort = port) =>
  probeBackendHealth(candidatePort, { fetchImpl: fetch, AbortSignalImpl: AbortSignal });
async function reuseOwnedBackend(expected) {
  const owned = backend;
  if (!owned || owned.exitCode !== null) return false;
  const state = await health();
  if (backend !== owned || owned.exitCode !== null) return false;
  if (backendIdentityMatches(state.value, expected)) {
    backendReady = true;
    return true;
  }
  throw new Error(
    nt(
      '本机服务进程仍在运行，但尚未返回匹配的就绪状态。为保留现有任务，未启动另一个服务；请稍后重试或安全退出应用。',
      'The owned local service is still running but has not reported a matching ready state. To preserve existing tasks, another service was not started. Retry later or safely quit the app.',
    ),
  );
}
async function ensureBackend() {
  const dataDir =
    process.env.HITHER_DATA_DIR ||
    (packaged ? path.join(userData, 'data') : path.join(ROOT, '.hither'));
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const spaceId = createHash('sha256').update(fs.realpathSync(dataDir)).digest('hex').slice(0, 24);
  const { runtimeRevision } = await import(
    pathToFileURL(path.join(ROOT, 'server/runtime-revision.mjs')).href
  );
  const expected = {
    application: brand.compatibility.applicationId,
    version: manifest.version,
    spaceId,
    revision: runtimeRevision,
  };
  if (await reuseOwnedBackend(expected)) return;
  const selected = await selectBackendPort([58645, 58646, 58647, 58648, 58649], health, expected);
  if (!selected)
    throw new Error(
      nt(
        `本机应用端口 58645–58649 已被占用，请关闭不再使用的 ${brand.name} 实例后重试。`,
        `Local ports 58645–58649 are in use. Close unused ${brand.name} windows and try again.`,
      ),
    );
  port = selected.port;
  origin = `http://127.0.0.1:${port}`;
  if (selected.reuse) {
    backendReady = true;
    return;
  }
  const child = spawnBackendChild({
    root: ROOT,
    dataDir,
    port,
    spawn,
    fs,
    path,
    processObj: process,
  });
  backend = child;
  child.once('exit', () => {
    if (backend !== child) return;
    backend = undefined;
    if (backendReady && !quitting && !expectedBackendExit)
      dialog.showErrorBox(
        nt('本机服务已停止', 'Local service stopped'),
        nt(
          `已经保存的资料仍在本机。请退出并重新打开 ${brand.name}。正在执行的任务会在下次启动时标记为中断。`,
          `Saved data remains on this computer. Quit and reopen ${brand.name}. Running tasks will be marked as interrupted.`,
        ),
      );
  });
  if (
    await waitForBackendReady({
      getBackend: () => backend,
      health,
      expected,
      backendIdentityMatches,
      port,
      nt,
      setTimeoutImpl: setTimeout,
    })
  ) {
    backendReady = true;
    return;
  }
  if (backend === child && child.exitCode === null) {
    expectedBackendExit = true;
    try {
      child.kill('SIGTERM');
    } catch {
      /* Child process may have already exited. */
    }
    backend = undefined;
  }
  throw new Error(
    nt(
      `本机服务启动超时。运行日志保存在 ${brand.name} 本地资料目录。`,
      `The local service took too long to start. Logs are in the ${brand.name} local data directory.`,
    ),
  );
}
function openWindow() {
  if (quitAttempt || quitting || fatalQuitError) return;
  const initialAppearance = startupAppearance().appearance;
  const initialTheme = initialAppearance.theme;
  const initialGlassOptions = nativeGlass
    ? nativeGlass.mainWindowCreationOptions(initialAppearance)
    : {
        backgroundColor:
          initialTheme === 'dark' || (initialTheme !== 'light' && nativeTheme.shouldUseDarkColors)
            ? '#07070c'
            : '#ffffff',
      };
  mainWindow = new BrowserWindow({
    ...initialWindowBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea),
    title: brand.name,
    icon: path.join(__dirname, 'assets', brand.desktop.iconImage),
    ...initialGlassOptions,
    // 14px native buttons centre at y=28, matching the 56px workspace toolbar.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 21 } }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  observeWindowState(mainWindow);
  nativeGlass?.applyToMainWindow(mainWindow);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url === RETRY_URL && mainWindow.webContents.getURL() === startupUrl) {
      event.preventDefault();
      void startWindow();
      return;
    }
    if (safeOrigin(url) !== origin) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && url.startsWith(origin + '/')) void showStartup(description);
  });
  mainWindow.on('closed', () => {
    mainWindow = undefined;
    startupUrl = '';
  });
  mainWindow.on('close', event => {
    if (allowQuit) return;
    if (quitAttempt || fatalQuitError) {
      event.preventDefault();
      return;
    }
    if (process.platform === 'darwin') {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}
function restoreMainWindow() {
  if (quitAttempt || quitting || fatalQuitError || !mainWindow || mainWindow.isDestroyed())
    return false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  return true;
}
async function showStartup(error = '') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const document = writeStartupDocument(ROOT, userData, { ...startupAppearance(), error });
  startupUrl = document.url;
  await mainWindow.loadFile(document.file);
}
function startWindow() {
  if (startupAttempt) return startupAttempt;
  if (quitAttempt || quitting || fatalQuitError) return Promise.resolve();
  startupAttempt = (async () => {
    try {
      await showStartup();
      await ensureBackend();
      if (!mainWindow || mainWindow.isDestroyed()) return;
      screenShare = installScreenShare(mainWindow, {
        origin,
        BrowserWindow,
        ipcMain,
        desktopCapturer,
        systemPreferences,
        getLanguage: () => nativeLanguage,
      });
      await mainWindow.loadURL(`${origin}/?desktop=1`);
      cachedStartupAppearance = undefined;
      scheduleUpdateChecks();
    } catch (error) {
      await showStartup(error.message || String(error));
    } finally {
      startupAttempt = undefined;
    }
  })();
  return startupAttempt;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', restoreMainWindow);
  app.whenReady().then(async () => {
    try {
      updater = createAppUpdater({
        packaged,
        platform: process.platform,
        version: app.getVersion(),
        onChange: state => {
          if (state.phase !== 'awaiting-relaunch') pendingRelaunchToken = undefined;
          sendToRenderer('hither:updates-changed', state);
          setApplicationLanguage(nativeLanguage);
        },
        onPrepareRelaunch: token => requestQuit({ token }),
      });
      updater.start();
      setApplicationLanguage(startupAppearance().appearance.language);
      registerMainIpcHandlers({
        ipcMain,
        isTrustedFrame,
        updater,
        setApplicationLanguage,
        getScreenShare: () => screenShare,
      });
      observeWindowState = installWindowState({
        ipcMain,
        getWindow: () => mainWindow,
        getOrigin: () => origin,
      });
      nativeGlass = installNativeGlass({
        ipcMain,
        nativeTheme,
        getWindow: () => mainWindow,
        isTrustedFrame,
        sendToRenderer,
        rootDir: ROOT,
        initialAppearance: startupAppearance().appearance,
      });
      installDirectoryPicker({
        ipcMain,
        dialog,
        getWindow: () => mainWindow,
        getOrigin: () => origin,
        getLanguage: () => nativeLanguage,
      });
      openWindow();
      void startWindow();
      trayPopover = installTrayPopover({
        Tray,
        BrowserWindow,
        nativeImage,
        nativeTheme,
        ipcMain,
        screen,
        nativeGlass,
        getOrigin: () => origin,
        openMainView: hash => {
          if (!restoreMainWindow() && !quitAttempt && !quitting && !fatalQuitError) {
            openWindow();
            void startWindow();
          }
          if (hash && mainWindow && !mainWindow.isDestroyed()) {
            const safeHash = String(hash).replace(/^#/, '');
            mainWindow.webContents
              .executeJavaScript(`location.hash = ${JSON.stringify(safeHash)};`)
              .catch(() => {});
          }
        },
        requestQuit,
      });
      app.on('activate', () => {
        if (
          !quitAttempt &&
          !quitting &&
          !fatalQuitError &&
          !restoreMainWindow() &&
          BrowserWindow.getAllWindows().length === 0
        ) {
          openWindow();
          void startWindow();
        }
      });
    } catch (error) {
      console.error('[secondu] desktop startup failed:', error);
      app.quit();
    }
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', event => {
    if (allowQuit) {
      quitting = true;
      trayPopover?.destroy?.();
      trayPopover = undefined;
      nativeGlass?.destroy?.();
      nativeGlass = undefined;
      return;
    }
    event.preventDefault();
    void requestQuit();
  });
}
