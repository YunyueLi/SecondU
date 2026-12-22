import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../server/store.mjs';
import { validLifeDate } from '../server/life-date.mjs';
import { createEntity } from '../server/domain.mjs';
test('life dates preserve partial precision and reject impossible dates', () => {
  for (const d of ['2016', '2020-06', '2024-02-29']) assert.equal(validLifeDate(d), true);
  for (const d of ['2023-02-29', '2024-02-30', '2020-13', '0000', '2024-2', 'tomorrow'])
    assert.equal(validLifeDate(d), false);
});
test('timeline demo migration is idempotent, evidence-backed, and excludes formal workspaces', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hither-life-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let s = new Store(dir);
  const count = s.list('events').length;
  assert.ok(s.list('events').some(e => e.date === '2016-09' && e.endDate === '2020-06'));
  assert.equal(s.require('events', 'event-chat').scope, 'note');
  for (const e of s.list('events'))
    for (const source of e.sourceIds) assert.ok(s.get('sources', source));
  const event = createEntity(s, 'events', {
    date: '2024',
    endDate: '2025-01',
    title: 'Life',
    category: 'life',
  });
  assert.equal(event.date, '2024');
  assert.throws(() => createEntity(s, 'events', { date: '2025', endDate: '2024', title: 'Life' }));
  s.close();
  s = new Store(dir);
  assert.equal(s.list('events').length, count);
  s.close();
  const formalDir = mkdtempSync(path.join(os.tmpdir(), 'hither-life-formal-'));
  t.after(() => rmSync(formalDir, { recursive: true, force: true }));
  s = new Store(formalDir, { seed: false });
  assert.equal(s.list('events').length, 0);
  s.close();
});
