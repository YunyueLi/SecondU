import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import { zipSync } from 'fflate';
import { createApp } from '../server/index.mjs';
import { publicConnectorAddress } from '../server/connector-http.mjs';
import { archiveFiles, PACKAGE_LIMITS } from '../server/capabilities/package.mjs';
import { runCodex } from '../server/codex.mjs';

const require = createRequire(import.meta.url);
const { installDirectoryPicker } = require('../desktop/directory-picker.cjs');

test('origin guard rejects implicit port-80 localhost requests', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'secondu-guard-'));
  const app = createApp({
    dataDir: dir,
    seed: false,
    scheduler: false,
    computerInfo: { codexAvailable: false },
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const port = app.server.address().port;
  const blocked = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, {
    headers: { Origin: 'http://127.0.0.1' },
  });
  assert.equal(blocked.status, 403);
  const allowed = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, {
    headers: { Origin: `http://127.0.0.1:${port}` },
  });
  assert.equal(allowed.status, 200);
});

test('IPv6 SSRF filter rejects compressed Teredo, ORCHIDv2, benchmarking, and private ranges', () => {
  for (const addr of [
    '2001::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '2001:20::1',
    '2001:21::1',
    '2001:2f:ffff::1',
    '2001:10::1',
    '2001:2::1',
    '2001:db8::1',
    '2002:7f00:1::1',
    'fc00::1',
    'fe80::1',
    '::1',
  ]) {
    assert.equal(publicConnectorAddress(addr), false, `expected ${addr} to be blocked`);
  }
  for (const addr of ['2606:4700:4700::1111', '2001:4860:4860::8888', '2a00:1450:4001:81f::200e']) {
    assert.equal(publicConnectorAddress(addr), true, `expected ${addr} to be allowed`);
  }
});

test('capability archive reader blocks ZIP bombs with spoofed uncompressed sizes', () => {
  const oversized = Buffer.alloc(PACKAGE_LIMITS.fileBytes + 64 * 1024, 0x41);
  const archive = Buffer.from(zipSync({ 'SKILL.md': oversized }, { level: 9 }));
  // Spoof uncompressed size in both local file header (offset 22) and central directory header.
  archive.writeUInt32LE(16, 22);
  const cdOffset = archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(cdOffset > 0);
  archive.writeUInt32LE(16, cdOffset + 24);
  assert.throws(
    () => archiveFiles(archive),
    err => err.status === 400,
  );
});

test('codex skill read roots reject symlinks pointing to a parent of workspace', async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'secondu-symlink-'));
  const workspace = path.join(root, 'nested', 'workspace');
  const codexHome = path.join(root, 'codex-home');
  const linkToParent = path.join(root, 'link-parent');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(codexHome, { recursive: true });
  symlinkSync(path.join(root, 'nested'), linkToParent);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await assert.rejects(
    runCodex({
      workspace,
      codexHome,
      settings: { api: 'responses', model: 'gpt-5', baseUrl: 'https://api.openai.com/v1' },
      apiKey: 'sk-test-123',
      prompt: 'check',
      skillReadRoots: [linkToParent],
    }),
    err => err.code === 'INVALID_SKILL_SCOPE',
  );
});

test('directory picker unlocks when window closes while native dialog is open', async () => {
  const handlers = new Map();
  let closed = false;
  const listeners = new Set();
  const webContents = {
    mainFrame: { url: 'http://127.0.0.1:58645/' },
    getURL: () => 'http://127.0.0.1:58645/',
    isDestroyed: () => closed,
    on: (_name, fn) => listeners.add(fn),
    removeListener: (_name, fn) => listeners.delete(fn),
  };
  let currentWindow = {
    isDestroyed: () => closed,
    get webContents() {
      if (closed) throw new Error('Object has been destroyed');
      return webContents;
    },
  };
  let calls = 0;
  installDirectoryPicker({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    dialog: {
      showOpenDialog: async () => {
        if (++calls === 1) {
          closed = true;
          return { canceled: false, filePaths: ['/tmp/a'] };
        }
        return { canceled: false, filePaths: ['/tmp/b'] };
      },
    },
    getWindow: () => currentWindow,
    getOrigin: () => 'http://127.0.0.1:58645',
  });
  const invoke = handlers.get('hither:choose-directory');
  const event1 = { sender: webContents, senderFrame: webContents.mainFrame };
  await assert.rejects(() => invoke(event1), /changed/);
  // Re-open window: picker must not remain permanently locked.
  closed = false;
  currentWindow = {
    isDestroyed: () => false,
    webContents,
  };
  const chosen = await invoke(event1);
  assert.equal(chosen, '/tmp/b');
});
