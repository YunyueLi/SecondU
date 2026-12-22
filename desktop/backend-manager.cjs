async function probeBackendHealth(candidatePort, { fetchImpl, AbortSignalImpl }) {
  try {
    const response = await fetchImpl(`http://127.0.0.1:${candidatePort}/api/health`, {
      signal: AbortSignalImpl.timeout(800),
    });
    const value = await response.json();
    return { occupied: true, value };
  } catch (error) {
    return { occupied: error.cause?.code !== 'ECONNREFUSED' };
  }
}

const MAX_LOG_BYTES = 5 * 1024 * 1024;

function spawnBackendChild({ root, dataDir, port, spawn, fs, path, processObj }) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const logFile = path.join(dataDir, 'desktop.log');
  try {
    if (fs.statSync?.(logFile).size > MAX_LOG_BYTES) {
      fs.renameSync(logFile, `${logFile}.1`);
    }
  } catch {
    /* Log file does not exist yet or cannot be rotated. */
  }
  const log = fs.openSync(logFile, 'a', 0o600);
  try {
    return spawn(processObj.execPath, [path.join(root, 'server/index.mjs')], {
      cwd: root,
      env: {
        ...processObj.env,
        ELECTRON_RUN_AS_NODE: '1',
        HITHER_DATA_DIR: dataDir,
        PORT: String(port),
      },
      stdio: ['ignore', log, log, 'ipc'],
    });
  } finally {
    fs.closeSync(log);
  }
}

async function waitForBackendReady({
  getBackend,
  health,
  expected,
  backendIdentityMatches,
  port,
  nt,
  setTimeoutImpl,
}) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const state = await health();
    if (backendIdentityMatches(state.value, expected)) return true;
    const current = getBackend();
    if (!current || current.exitCode !== null) {
      throw new Error(
        nt(
          `本机服务无法启动。请检查端口 ${port} 是否被其他程序占用。`,
          `The local service could not start. Check whether another application is using port ${port}.`,
        ),
      );
    }
    await new Promise(resolve => setTimeoutImpl(resolve, 150));
  }
  return false;
}

module.exports = { probeBackendHealth, spawnBackendChild, waitForBackendReady };
