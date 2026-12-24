const path = require('node:path');
const fs = require('node:fs');

function installTrayPopover({
  Tray,
  BrowserWindow,
  nativeImage,
  nativeTheme,
  ipcMain,
  screen,
  nativeGlass,
  getOrigin,
  openMainView,
  requestQuit,
}) {
  if (process.platform !== 'darwin' || !Tray || !BrowserWindow || !nativeImage) {
    return { destroy: () => {} };
  }

  const iconPath = path.join(__dirname, 'assets', 'trayTemplate.png');
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();
  icon.setTemplateImage(true);

  const tray = new Tray(icon);
  tray.setToolTip('SecondU');

  let popover = null;
  let lastAppTheme = 'system';

  function resolveDarkTheme(appTheme) {
    if (appTheme === 'dark') return true;
    if (appTheme === 'light') return false;
    return Boolean(nativeTheme?.shouldUseDarkColors);
  }

  function ensurePopover() {
    if (popover && !popover.isDestroyed()) return popover;
    popover = new BrowserWindow({
      width: 344,
      height: 384,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      ...(nativeGlass
        ? nativeGlass.trayPopoverCreationOptions()
        : {
            transparent: true,
            vibrancy: 'popover',
            visualEffectState: 'active',
          }),
      roundedCorners: true,
      hasShadow: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'tray-popover-preload.cjs'),
      },
    });
    nativeGlass?.configureTrayPopover(popover, { theme: lastAppTheme });
    popover.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    const trayUrlQuery = {
      ...(nativeGlass?.isSupported?.() ? { nativeGlass: 'ns-glass' } : {}),
      theme: resolveDarkTheme(lastAppTheme) ? 'dark' : 'light',
    };
    popover
      .loadFile(path.join(__dirname, 'tray-popover.html'), { query: trayUrlQuery })
      .catch(() => {});
    popover.on('blur', () => {
      if (popover && !popover.isDestroyed() && popover.isVisible()) {
        popover.hide();
      }
    });
    popover.on('show', () => {
      if (popover && !popover.isDestroyed()) {
        popover.webContents.send('hither:tray-visible', true);
      }
    });
    popover.on('hide', () => {
      if (popover && !popover.isDestroyed()) {
        popover.webContents.send('hither:tray-visible', false);
      }
    });
    popover.on('closed', () => {
      popover = null;
    });
    return popover;
  }

  async function fetchSnapshot() {
    const base = getOrigin();
    if (!base) return null;
    try {
      const [statusRes, todosRes, timelineRes, bootstrapRes] = await Promise.all([
        fetch(`${base}/api/spaces/personal/twin-vault/status`, {
          signal: AbortSignal.timeout(2500),
        })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${base}/api/spaces/personal/twin-vault/todos`, {
          signal: AbortSignal.timeout(2500),
        })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${base}/api/spaces/personal/twin-vault/timeline?limit=1`, {
          signal: AbortSignal.timeout(2500),
        })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${base}/api/spaces/personal/bootstrap`, {
          signal: AbortSignal.timeout(2500),
        })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
      const latestDay = timelineRes?.days?.[0];
      let todayVoiceMinutes = 0;
      let latestVoiceTitle = '';
      if (latestDay?.voiceEpisodes?.length) {
        latestVoiceTitle = latestDay.voiceEpisodes[0].title || '';
        if (latestDay.date === todayStr) {
          for (const ep of latestDay.voiceEpisodes) {
            const m = String(ep.durationLabel || '').match(/(\d+)\s*小时/);
            const min = String(ep.durationLabel || '').match(/(\d+)\s*分钟/);
            todayVoiceMinutes += (m ? Number(m[1]) * 60 : 0) + (min ? Number(min[1]) : 0);
          }
        }
      }

      const openTodos = Array.isArray(todosRes?.items)
        ? todosRes.items.filter(item => item.status !== 'done')
        : [];
      const runningTasks = Array.isArray(bootstrapRes?.tasks)
        ? bootstrapRes.tasks.filter(task => task.status === 'running' || task.status === 'queued')
        : [];

      const appTheme = ['light', 'dark', 'system'].includes(bootstrapRes?.appearance?.theme)
        ? bootstrapRes.appearance.theme
        : 'system';
      lastAppTheme = appTheme;

      return {
        vaultConnected: Boolean(statusRes?.connected),
        vaultName: statusRes?.name || '',
        todosOpen: Number(statusRes?.stats?.todosOpen ?? openTodos.length),
        todosDone: Number(
          statusRes?.stats?.todosDone ??
            (Array.isArray(todosRes?.items)
              ? todosRes.items.filter(item => item.status === 'done').length
              : 0),
        ),
        topTodo: openTodos[0]?.title || '',
        voiceEpisodes: Number(statusRes?.stats?.voiceEpisodes || 0),
        voicePending: Number(statusRes?.stats?.voicePending || 0),
        photos: Number(statusRes?.stats?.photos || 0),
        dailyActivities: Number(statusRes?.stats?.dailyActivities || 0),
        conversations: Number(statusRes?.stats?.conversations || 0),
        todayVoiceMinutes,
        latestVoiceTitle,
        runningTasks: runningTasks.length,
        runningTaskTitle: runningTasks[0]?.title || runningTasks[0]?.prompt?.slice(0, 28) || '',
        dark: resolveDarkTheme(appTheme),
        nativeGlass: nativeGlass?.isSupported?.() ? 'ns-glass' : 'none',
      };
    } catch {
      return null;
    }
  }

  async function pushSnapshot(win) {
    const snap = await fetchSnapshot();
    if (snap && win && !win.isDestroyed()) {
      nativeGlass?.configureTrayPopover(win, { theme: lastAppTheme });
      win.webContents.send('hither:tray-snapshot', snap);
    }
  }

  function positionPopover(win, bounds) {
    const [w, h] = win.getSize();
    const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
    const work = display.workArea;
    const rawX = Math.round(bounds.x + bounds.width / 2 - w / 2);
    const x = Math.max(work.x + 8, Math.min(work.x + work.width - w - 8, rawX));
    const y = Math.round(bounds.y + bounds.height + 6);
    win.setBounds({ x, y, width: w, height: h }, false);
  }

  tray.on('click', (_event, bounds) => {
    const win = ensurePopover();
    if (win.isVisible()) {
      win.hide();
      return;
    }
    positionPopover(win, bounds);
    nativeGlass?.configureTrayPopover(win, { theme: lastAppTheme });
    win.show();
    win.focus();
    void pushSnapshot(win);
  });

  const onThemeUpdated = () => {
    if (popover && !popover.isDestroyed() && lastAppTheme === 'system') {
      nativeGlass?.configureTrayPopover(popover, { theme: lastAppTheme });
      popover.webContents.send(
        'hither:tray-theme',
        resolveDarkTheme(lastAppTheme) ? 'dark' : 'light',
      );
    }
  };
  if (nativeTheme && typeof nativeTheme.on === 'function') {
    nativeTheme.on('updated', onThemeUpdated);
  }

  ipcMain.handle('hither:tray-open-view', (_event, hash) => {
    if (popover && !popover.isDestroyed()) popover.hide();
    openMainView(String(hash || ''));
  });
  ipcMain.handle('hither:tray-open-main', () => {
    if (popover && !popover.isDestroyed()) popover.hide();
    openMainView('');
  });
  ipcMain.handle('hither:tray-quit', () => {
    if (popover && !popover.isDestroyed()) popover.hide();
    void requestQuit();
  });
  ipcMain.handle('hither:tray-refresh', async () => {
    const snap = await fetchSnapshot();
    if (snap && popover && !popover.isDestroyed()) {
      popover.webContents.send('hither:tray-snapshot', snap);
    }
    return snap;
  });

  return {
    destroy: () => {
      try {
        if (nativeTheme && typeof nativeTheme.removeListener === 'function') {
          nativeTheme.removeListener('updated', onThemeUpdated);
        }
        ipcMain.removeHandler('hither:tray-open-view');
        ipcMain.removeHandler('hither:tray-open-main');
        ipcMain.removeHandler('hither:tray-quit');
        ipcMain.removeHandler('hither:tray-refresh');
      } catch {
        /* ignore */
      }
      if (popover && !popover.isDestroyed()) popover.destroy();
      tray.destroy();
    },
  };
}

module.exports = { installTrayPopover };
