function safeOrigin(url) {
  try {
    return new URL(url || 'about:blank').origin;
  } catch {
    return '';
  }
}

function quitProblem(error, nt) {
  if (error.reason === 'unsaved_changes')
    return nt(
      '还有未保存的修改或未发送的草稿。请先保存或处理后再退出。',
      'There are unsaved changes or unsent drafts. Save or resolve them before quitting.',
    );
  if (['active_tasks', 'activity_changed'].includes(error.reason))
    return nt(
      `还有 ${error.activeCount || ''} 项任务正在执行或等待授权。请完成或停止任务后再退出。`,
      'Tasks are running or waiting for approval. Finish or stop them before quitting.',
    );
  if (error.reason === 'pending_operations')
    return nt(
      '还有保存、上传或连接操作未完成。请等待它们结束后重试。',
      'A save, upload or connection operation is still in progress. Wait for it to finish and try again.',
    );
  if (error.reason === 'backend_reused')
    return nt(
      '当前窗口连接了另一个 SecondU 实例的服务。请关闭其他实例后重新打开，再安装更新。',
      'This window is connected to another SecondU instance. Close the other instance and reopen this app before updating.',
    );
  if (error.recoverable === false)
    return nt(
      '本机服务尚未确认安全退出，已暂停更新。请保留当前窗口；已经保存的资料仍在本机。',
      'The local service has not confirmed a safe shutdown. The update is paused. Keep this window open; saved data remains on this computer.',
    );
  return nt(
    '暂时无法确认退出是否安全，已保留当前工作。请稍后重试。',
    'It is not yet possible to confirm a safe shutdown. Your work has been kept open. Try again shortly.',
  );
}

function quitDialogOptions(error, nt) {
  const canDiscard = error.reason === 'unsaved_changes' && error.recoverable !== false;
  return {
    canDiscard,
    options: {
      type: canDiscard ? 'warning' : 'info',
      message: nt('暂未退出 SecondU', 'SecondU is still open'),
      detail: canDiscard
        ? nt(
            '还有未保存的修改或未发送的草稿。返回可继续处理；选择“不保存并退出”将放弃这些内容，已经保存的对话和资料会保留。',
            'There are unsaved changes or unsent drafts. Return to keep working, or choose “Quit Without Saving” to discard them. Saved conversations and files will be kept.',
          )
        : quitProblem(error, nt),
      buttons: canDiscard
        ? [nt('返回', 'Return'), nt('不保存并退出', 'Quit Without Saving')]
        : [nt('返回', 'Return')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    },
  };
}

function buildUpdateMenuItem(updater, nt) {
  const state = updater?.getState();
  const waiting = ['ready', 'awaiting-relaunch'].includes(state?.phase);
  return {
    label: waiting
      ? nt('重启并更新…', 'Restart and Update…')
      : state?.phase === 'downloading'
        ? nt('正在下载更新…', 'Downloading Update…')
        : state?.phase === 'checking'
          ? nt('正在检查更新…', 'Checking for Updates…')
          : nt('检查更新…', 'Check for Updates…'),
    enabled: !!state?.supported && (state.canShow || state.canCheckForUpdates),
    click: () => {
      if (state.canShow && state.phase !== 'idle' && state.phase !== 'up-to-date') updater.show();
      else updater.check();
    },
  };
}

function buildApplicationMenuTemplate({ brand, updater, nt }) {
  const item = (role, zh, en) => ({ role, label: nt(zh, en) });
  return [
    {
      label: brand.name,
      submenu: [
        item('about', `关于 ${brand.name}`, `About ${brand.name}`),
        buildUpdateMenuItem(updater, nt),
        { type: 'separator' },
        item('hide', `隐藏 ${brand.name}`, `Hide ${brand.name}`),
        item('hideOthers', '隐藏其他', 'Hide Others'),
        item('unhide', '全部显示', 'Show All'),
        { type: 'separator' },
        item('quit', `退出 ${brand.name}`, `Quit ${brand.name}`),
      ],
    },
    {
      label: nt('编辑', 'Edit'),
      submenu: [
        item('undo', '撤销', 'Undo'),
        item('redo', '重做', 'Redo'),
        { type: 'separator' },
        item('cut', '剪切', 'Cut'),
        item('copy', '复制', 'Copy'),
        item('paste', '粘贴', 'Paste'),
        item('selectAll', '全选', 'Select All'),
      ],
    },
    {
      label: nt('显示', 'View'),
      submenu: [
        item('reload', '重新载入', 'Reload'),
        item('resetZoom', '实际大小', 'Actual Size'),
        item('zoomIn', '放大', 'Zoom In'),
        item('zoomOut', '缩小', 'Zoom Out'),
        item('togglefullscreen', '切换全屏', 'Toggle Full Screen'),
      ],
    },
    {
      label: nt('窗口', 'Window'),
      submenu: [
        item('minimize', '最小化', 'Minimize'),
        item('zoom', '缩放', 'Zoom'),
        { type: 'separator' },
        item('close', '关闭窗口', 'Close Window'),
      ],
    },
  ];
}

function checkRendererReadiness({
  mainWindow,
  origin,
  isTrustedFrame,
  ipcMain,
  randomUUID,
  QuitBlocked,
  setTimeoutImpl,
  clearTimeoutImpl,
  discardUnsaved = false,
}) {
  if (!mainWindow || mainWindow.isDestroyed())
    return Promise.resolve({ unsaved: false, busy: false });
  const contents = mainWindow.webContents;
  // Startup/error documents have no editor; only a loaded app window reports readiness.
  if (safeOrigin(contents.getURL()) !== origin)
    return Promise.resolve({ unsaved: false, busy: false });
  const requestId = randomUUID();
  return new Promise((resolve, reject) => {
    const finish = (error, state) => {
      clearTimeoutImpl(timer);
      ipcMain.off('hither:quit-readiness', reply);
      error ? reject(error) : resolve(state);
    };
    const reply = (event, value) => {
      if (!isTrustedFrame(event) || value?.requestId !== requestId) return;
      if (typeof value.unsaved !== 'boolean' || typeof value.busy !== 'boolean') return;
      finish(null, { unsaved: value.unsaved, busy: value.busy });
    };
    const timer = setTimeoutImpl(() => finish(new QuitBlocked('renderer_unavailable')), 5000);
    ipcMain.on('hither:quit-readiness', reply);
    contents.send('hither:prepare-to-quit', { requestId, discardUnsaved });
  });
}

function registerMainIpcHandlers({
  ipcMain,
  isTrustedFrame,
  updater,
  setApplicationLanguage,
  getScreenShare,
}) {
  for (const [channel, method] of [
    ['hither:updates-get', 'getState'],
    ['hither:updates-check', 'check'],
    ['hither:updates-show', 'show'],
  ]) {
    ipcMain.handle(channel, event => {
      if (!isTrustedFrame(event)) throw new Error('This frame cannot access application updates.');
      return updater[method]();
    });
  }
  ipcMain.handle('hither:set-language', (event, language) => {
    if (!isTrustedFrame(event))
      throw new Error('This frame cannot change the application language.');
    if (!['zh-CN', 'en'].includes(language)) throw new Error('Unsupported application language.');
    setApplicationLanguage(language);
  });
  ipcMain.handle('hither:screen-share-status', event => {
    if (!isTrustedFrame(event)) throw new Error('This frame cannot access screen-sharing status.');
    return getScreenShare()?.getStatus() ?? { available: false, remoteControl: false };
  });
}

module.exports = {
  safeOrigin,
  quitProblem,
  quitDialogOptions,
  buildUpdateMenuItem,
  buildApplicationMenuTemplate,
  checkRendererReadiness,
  registerMainIpcHandlers,
};
