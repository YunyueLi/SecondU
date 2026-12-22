import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.mjs';

test('HTTP daily activity stays space-local, does not promote greetings into milestones, and retires legacy activity imports', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hither-daily-http-'));
  const app = createApp({
    dataDir: dir,
    seed: false,
    scheduler: false,
    computerInfo: { codexAvailable: false },
    runCodex: () => {
      throw Error('No model calls allowed');
    },
  });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const api = async (route, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${route}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await api('bootstrap')).data.dailyActivities.length, 0);
  assert.equal((await api('imports/activity/preview', { content: '{}' })).status, 404);
  const task = (await api('tasks', { prompt: '你好', mode: 'demo' })).data;
  await api(`tasks/${task.id}/run`, {});
  await app.runner.active.get(task.id)?.promise;
  const activities = (await api('daily-activity')).data;
  assert.equal(activities.length, 1);
  const row = activities.find(item => item.taskId === task.id);
  assert.equal(row.kind, 'task');
  assert.equal(row.status, 'completed');
  assert.equal(row.demo, true);
  assert.equal(app.store.require('tasks', task.id).artifactIds.length, 0);
  assert.equal(app.store.list('events').length, 0);
  await api('spaces/demo-engineer-v4', {});
  assert.ok(
    !(await api('spaces/demo-engineer-v4/daily-activity')).data.some(
      item => item.id === activities[0].id,
    ),
  );
  assert.equal(
    (await api('activity-capture/samples', { samples: [] })).status,
    404,
    'no native capture endpoint is registered',
  );
});
