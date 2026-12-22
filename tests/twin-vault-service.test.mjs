import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TwinVaultService } from '../server/twin-vault/service.mjs';

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'secondu-twin-vault-test-'));
}

function createMockStore(dir, { demo = false } = {}) {
  return {
    directory: dir,
    meta(key) {
      if (key === 'profile') return demo ? { demo: true } : { demo: false };
      return null;
    },
  };
}

function createMockRes() {
  const state = { status: 0, headers: {}, body: '' };
  return {
    req: { headers: {} },
    destroyed: false,
    writeHead(status, headers) {
      state.status = status;
      state.headers = headers || {};
    },
    end(chunk) {
      if (chunk !== undefined) {
        state.body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
    },
    destroy() {
      this.destroyed = true;
    },
    on() {},
    get json() {
      return JSON.parse(state.body || '{}');
    },
    state,
  };
}

test('TwinVaultService stays disconnected in demo spaces and reports missing adapter cleanly', async () => {
  const dir = createTempDir();
  try {
    const demoSvc = new TwinVaultService(createMockStore(dir, { demo: true }), {
      executionPolicy: 'showcase',
    });
    const demoStatus = await demoSvc.status();
    assert.equal(demoStatus.connected, false);
    assert.equal(demoStatus.stats.people, 0);

    const personalSvc = new TwinVaultService(createMockStore(dir));
    const missing = await personalSvc.status();
    assert.equal(missing.connected, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TwinVaultService loads a pluggable local adapter and routes core read/write endpoints', async () => {
  const dir = createTempDir();
  const adapterPath = path.join(dir, 'mock-adapter.mjs');
  fs.writeFileSync(
    adapterPath,
    `export async function createTwinVaultAdapter() {
      const todos = [{ id: 't1', title: 'Review architecture', status: 'open', group: 'Work', line: 1 }];
      return {
        async warmCaches() {},
        async getStatus() {
          return {
            connected: true,
            name: 'Synthetic Vault',
            stats: { documents: 2, people: 1, conversations: 10, voiceEpisodes: 3, voicePending: 1, dailyActivities: 4, photos: 5, moments: 2, todosOpen: todos.length, todosDone: 0 },
            capabilities: { profile: true, todos: true, people: true, conversations: true, moments: true, timeline: true, photos: true, voice: true, search: true },
          };
        },
        async getTodos() { return { writable: true, sourcePath: 'todos.md', groups: ['Work'], items: todos }; },
        async revealPhotoOriginal({ id }) { return { revealed: false, fallbackUrl: '/photo-original?id=' + id }; },
      };
    }`,
    'utf8',
  );

  try {
    fs.writeFileSync(
      path.join(dir, 'twin-vault.json'),
      JSON.stringify({ adapterPath, vaultRoot: dir }),
      'utf8',
    );
    const svc = new TwinVaultService(createMockStore(dir), { routePrefix: '/api/twin-vault' });

    const status = await svc.status();
    assert.equal(status.connected, true);
    assert.equal(status.name, 'Synthetic Vault');
    assert.equal(status.stats.photos, 5);

    const reqGet = { method: 'GET', headers: {} };
    const resTodos = createMockRes();
    const handled = await svc.handle(
      reqGet,
      resTodos,
      new URL('http://127.0.0.1/api/twin-vault/todos'),
      '/twin-vault/todos',
    );
    assert.equal(handled, true);
    assert.equal(resTodos.state.status, 200);
    assert.equal(resTodos.json.items.length, 1);

    const resReveal = createMockRes();
    const reqReveal = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({ id: 'asset-42' }));
      },
    };
    const revealHandled = await svc.handle(
      reqReveal,
      resReveal,
      new URL('http://127.0.0.1/api/twin-vault/photo-reveal'),
      '/twin-vault/photo-reveal',
    );
    assert.equal(revealHandled, true);
    assert.equal(resReveal.state.status, 200);
    assert.equal(resReveal.json.fallbackUrl, '/photo-original?id=asset-42');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
