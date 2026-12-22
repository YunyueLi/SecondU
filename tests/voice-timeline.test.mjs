import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/index.mjs';
import {
  loadAudayLocalLibrary,
  resolveAudayAudioFile,
} from '../server/voice-timeline/auday-local.mjs';
import { synthesizeDemoVoiceWav } from '../server/voice-timeline/audio-stream.mjs';
import { parseImportedTranscript } from '../server/voice-timeline/service.mjs';

function makeTempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createSyntheticAudayRoot(rootDir) {
  mkdirSync(path.join(rootDir, 'audio'), { recursive: true });
  mkdirSync(path.join(rootDir, 'hours'), { recursive: true });
  mkdirSync(path.join(rootDir, 'daily'), { recursive: true });

  const dbPath = path.join(rootDir, 'transcripts.sqlite');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE transcripts (
        id INTEGER PRIMARY KEY,
        recording_id TEXT,
        recorded_at REAL,
        duration REAL,
        text TEXT,
        segments TEXT
      );
      CREATE TABLE workflow_audio (
        chunk INTEGER,
        file TEXT,
        first_frame INTEGER,
        total_frames INTEGER,
        sample_rate INTEGER
      );
    `);

    const baseSec = Math.floor(Date.parse('2026-05-10T02:00:00Z') / 1000);
    const segs = JSON.stringify([
      {
        workflowRecordID: 'wf-1',
        start: 0,
        end: 8,
        speaker: 'Alex',
        text: 'Let us confirm the voice timeline rollout plan.',
      },
      {
        workflowRecordID: 'wf-2',
        start: 9,
        end: 18,
        speaker: 'Sam',
        text: 'Local Auday playback should stay strictly read-only.',
      },
    ]);
    db.prepare(
      'INSERT INTO transcripts (id, recording_id, recorded_at, duration, text, segments) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(1, 'rec-alpha', baseSec, 20, 'Voice timeline rollout', segs);
    db.prepare(
      'INSERT INTO workflow_audio (chunk, file, first_frame, total_frames, sample_rate) VALUES (?, ?, ?, ?, ?)',
    ).run(1, 'rec-alpha-01.wav', 0, 160000, 8000);
  } finally {
    db.close();
  }

  writeFileSync(path.join(rootDir, 'audio', 'rec-alpha-01.wav'), synthesizeDemoVoiceWav(6, 0));
  const hourStartSec = Math.floor(Date.parse('2026-05-10T02:00:00Z') / 1000);
  writeFileSync(
    path.join(rootDir, 'hours', '2026-05-10.json'),
    JSON.stringify({
      hours: [
        {
          start: hourStartSec,
          summary: 'Aligned on the read-only local Auday integration.',
          highlights: [
            {
              id: 'hl-1',
              start: hourStartSec,
              end: hourStartSec + 18,
              title: 'Read-only boundary',
              summary: 'Auday SQLite and audio stay read-only.',
            },
          ],
        },
      ],
    }),
  );
  writeFileSync(
    path.join(rootDir, 'daily', '2026-05-10.json'),
    JSON.stringify({ summary: 'Productive morning reviewing voice timeline design.' }),
  );
}

test('parseImportedTranscript supports plain text, timestamps, SRT/VTT, and JSON', () => {
  const plain = parseImportedTranscript('[00:05] 林溪: 先核对范围\n[00:18] 陈墨: 好的');
  assert.equal(plain.length, 2);
  assert.equal(plain[0].speaker, '林溪');
  assert.equal(plain[0].offsetSec, 5);
  assert.equal(plain[1].text, '好的');

  const srt = parseImportedTranscript(
    '1\n00:00:02,000 --> 00:00:06,000\nFirst subtitle line\n\n2\n00:00:10,500 --> 00:00:15,000\nSecond subtitle line',
  );
  assert.equal(srt.length, 2);
  assert.equal(srt[0].offsetSec, 2);
  assert.equal(srt[1].text, 'Second subtitle line');

  const json = parseImportedTranscript(
    JSON.stringify([{ start: 12, speaker: 'Host', text: 'Welcome back.' }]),
  );
  assert.equal(json.length, 1);
  assert.equal(json[0].offsetSec, 12);
  assert.equal(json[0].speaker, 'Host');
});

test('loadAudayLocalLibrary reads synthetic Auday SQLite read-only and blocks path traversal', () => {
  const audayRoot = makeTempDir('secondu-auday-');
  try {
    createSyntheticAudayRoot(audayRoot);
    const loaded = loadAudayLocalLibrary(audayRoot, {
      audioUrlBuilder: file => `/api/voice-timeline/audio?auday=${encodeURIComponent(file)}`,
      locale: 'en',
    });
    assert.ok(loaded);
    assert.equal(loaded.episodes.length, 1);
    assert.equal(loaded.episodes[0].lines.length, 2);
    assert.equal(loaded.episodes[0].audioSegments.length, 1);
    assert.equal(loaded.episodes[0].highlights.length, 1);
    assert.equal(
      loaded.dailySummaries['2026-05-10'],
      'Productive morning reviewing voice timeline design.',
    );

    assert.ok(resolveAudayAudioFile('rec-alpha-01.wav', audayRoot));
    assert.equal(resolveAudayAudioFile('../transcripts.sqlite', audayRoot), null);
    assert.equal(resolveAudayAudioFile('nested/rec-alpha-01.wav', audayRoot), null);
  } finally {
    rmSync(audayRoot, { recursive: true, force: true });
  }
});

test('voice timeline HTTP routes support showcase isolation, annotations, import/delete, and Range audio', async () => {
  const dataDir = makeTempDir('secondu-vt-demo-');
  const app = createApp({ dataDir, seed: true, executionPolicy: 'showcase', scheduler: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const snapRes = await fetch(`${base}/api/voice-timeline`);
    assert.equal(snapRes.status, 200);
    const snap = await snapRes.json();
    assert.ok(snap.episodes.length >= 3);
    assert.equal(snap.config.audayAvailable, false);

    // Showcase space must block configuring external local Auday path
    const blockedConfig = await fetch(`${base}/api/voice-timeline/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audayPath: '/tmp' }),
    });
    assert.equal(blockedConfig.status, 403);

    // Fetch episode detail and stream Range audio (206 Partial Content)
    const firstId = snap.episodes[0].id;
    const detailRes = await fetch(
      `${base}/api/voice-timeline/episodes/${encodeURIComponent(firstId)}`,
    );
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.ok(detail.lines.length > 0);
    assert.ok(detail.audioSegments.length > 0);

    const audioUrl = `${base}${detail.audioSegments[0].url}`;
    const fullAudio = await fetch(audioUrl);
    assert.equal(fullAudio.status, 200);
    assert.equal(fullAudio.headers.get('accept-ranges'), 'bytes');

    const rangeAudio = await fetch(audioUrl, { headers: { Range: 'bytes=0-1023' } });
    assert.equal(rangeAudio.status, 206);
    assert.match(rangeAudio.headers.get('content-range') || '', /^bytes 0-1023\//);
    const chunk = new Uint8Array(await rangeAudio.arrayBuffer());
    assert.equal(chunk.length, 1024);

    // Save participant annotation and verify persistence
    const tagRes = await fetch(
      `${base}/api/voice-timeline/episodes/${encodeURIComponent(firstId)}/annotation`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          people: ['林溪', '周明'],
          scene: '线上评审',
          note: '已确认时间线范围',
        }),
      },
    );
    assert.equal(tagRes.status, 200);
    const tagged = await tagRes.json();
    assert.deepEqual(tagged.people, ['林溪', '周明']);
    assert.equal(tagged.status, 'tagged');
    assert.equal(tagged.scene, '线上评审');

    // Import recording with audio + transcript, verify playback, then delete it
    const wavB64 = synthesizeDemoVoiceWav(4, 1).toString('base64');
    const impRes = await fetch(`${base}/api/voice-timeline/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '临时测试录音',
        date: '2026-05-15',
        timeRange: '11:00–11:05',
        people: ['沈安'],
        transcriptText: '[00:00] 沈安: 测试语音时间线导入和播放。',
        audioFileName: 'sample.wav',
        audioBase64: `data:audio/wav;base64,${wavB64}`,
        durationSeconds: 4,
      }),
    });
    assert.equal(impRes.status, 201);
    const imported = await impRes.json();
    assert.equal(imported.source, 'import');
    assert.equal(imported.audioSegments.length, 1);

    const impAudio = await fetch(`${base}${imported.audioSegments[0].url}`, {
      headers: { Range: 'bytes=0-511' },
    });
    assert.equal(impAudio.status, 206);

    const delRes = await fetch(
      `${base}/api/voice-timeline/episodes/${encodeURIComponent(imported.id)}`,
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
    );
    assert.equal(delRes.status, 200);
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('personal space connects to a local Auday directory and streams its audio', async () => {
  const dataDir = makeTempDir('secondu-vt-personal-');
  const audayRoot = makeTempDir('secondu-auday-personal-');
  createSyntheticAudayRoot(audayRoot);
  const app = createApp({ dataDir, seed: false, executionPolicy: 'personal', scheduler: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const cfgRes = await fetch(`${base}/api/voice-timeline/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audayPath: audayRoot }),
    });
    assert.equal(cfgRes.status, 200);
    const snap = await cfgRes.json();
    assert.equal(snap.config.audayAvailable, true);
    assert.equal(snap.episodes.length, 1);
    assert.equal(snap.episodes[0].source, 'auday');

    const detailRes = await fetch(
      `${base}/api/voice-timeline/episodes/${encodeURIComponent(snap.episodes[0].id)}`,
    );
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.audioSegments.length, 1);

    const audioRes = await fetch(`${base}${detail.audioSegments[0].url}`, {
      headers: { Range: 'bytes=0-255' },
    });
    assert.equal(audioRes.status, 206);

    // Link an external episode-overrides.json using legacy auday-ep: key
    const overridesFile = path.join(audayRoot, 'episode-overrides.json');
    writeFileSync(
      overridesFile,
      JSON.stringify({
        schemaVersion: 1,
        overrides: {
          'auday-ep:REC-ALPHA': {
            participants: ['林溪', '周明'],
            participantStatus: 'confirmed',
            title: '语音时间线架构核对',
            tags: ['产品', '架构'],
            speakerNames: { Alex: '林溪', Sam: '周明' },
          },
        },
      }),
    );
    const linkRes = await fetch(`${base}/api/voice-timeline/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ overridesPath: overridesFile }),
    });
    assert.equal(linkRes.status, 200);
    const linked = await linkRes.json();
    assert.equal(linked.config.overridesMatchedCount, 1);
    assert.equal(linked.episodes[0].title, '语音时间线架构核对');
    assert.deepEqual(linked.episodes[0].people, ['林溪', '周明']);
    assert.deepEqual(linked.episodes[0].speakerNames, { Alex: '林溪', Sam: '周明' });
    assert.equal(linked.episodes[0].status, 'tagged');

    // Mark as solo -> clears pending state and people
    const soloRes = await fetch(
      `${base}/api/voice-timeline/episodes/${encodeURIComponent(linked.episodes[0].id)}/annotation`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participantStatus: 'solo' }),
      },
    );
    assert.equal(soloRes.status, 200);
    const soloEp = await soloRes.json();
    assert.equal(soloEp.participantStatus, 'solo');
    assert.equal(soloEp.status, 'tagged');
    assert.deepEqual(soloEp.people, []);

    // Import annotations JSON directly
    const importAnnRes = await fetch(`${base}/api/voice-timeline/import-annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonText: JSON.stringify({
          overrides: {
            'auday-ep:REC-ALPHA': {
              participants: ['沈安'],
              speakerNames: { Alex: '沈安' },
              tags: ['复盘'],
            },
          },
        }),
      }),
    });
    assert.equal(importAnnRes.status, 200);
    const impAnn = await importAnnRes.json();
    assert.equal(impAnn.importedCount, 1);
    assert.deepEqual(impAnn.snapshot.episodes[0].people, ['沈安']);
    assert.deepEqual(impAnn.snapshot.episodes[0].speakerNames, { Alex: '沈安' });
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(audayRoot, { recursive: true, force: true });
  }
});
