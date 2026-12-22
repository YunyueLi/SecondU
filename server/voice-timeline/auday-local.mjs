import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const CLOCK_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const CLOCK_SECONDS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const SESSION_GAP_MS = 45 * 60 * 1000;

export function defaultAudayLocalRoot({ userHome = os.homedir(), environment = process.env } = {}) {
  const configured = String(environment.SECONDU_AUDAY_LOCAL_ROOT || '').trim();
  if (configured) return path.resolve(configured);
  return path.join(userHome, 'Library', 'Application Support', 'Auday Local', 'transcripts');
}

export function resolveAudayLocalPaths(localRoot) {
  const root = path.resolve(String(localRoot || defaultAudayLocalRoot()));
  return {
    root,
    db: path.join(root, 'transcripts.sqlite'),
    audioDir: path.join(root, 'audio'),
    hoursDir: path.join(root, 'hours'),
    dailyDir: path.join(root, 'daily'),
  };
}

export function isAudayLocalAvailable(localRoot) {
  if (!localRoot) return false;
  try {
    return existsSync(resolveAudayLocalPaths(localRoot).db);
  } catch {
    return false;
  }
}

function cleanText(value, limit = 240) {
  const text = String(value || '')
    .replace(/\s+/gu, ' ')
    .trim();
  return text.length > limit ? `${text.slice(0, limit).trim()}…` : text;
}

export function formatDurationLabel(totalSeconds, locale = 'zh-CN') {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rem = seconds % 60;
  if (locale === 'en') {
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes > 0) return `${minutes}m`;
    return `${Math.max(1, rem)}s`;
  }
  if (hours > 0) return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  if (minutes > 0) return `${minutes} 分钟`;
  return `${Math.max(1, rem)} 秒`;
}

function dayFromMs(ms) {
  return DAY_FORMATTER.format(new Date(ms));
}

function clockFromMs(ms) {
  return CLOCK_FORMATTER.format(new Date(ms));
}

function clockWithSecondsFromMs(ms) {
  return CLOCK_SECONDS_FORMATTER.format(new Date(ms));
}

export function resolveAudayAudioFile(fileName, localRoot) {
  const name = String(fileName || '').trim();
  if (!/^[A-Za-z0-9._-]+\.(?:caf|m4a|wav|mp3|aif|aiff)$/u.test(name)) return null;
  const audioDir = resolveAudayLocalPaths(localRoot).audioDir;
  if (!existsSync(audioDir)) return null;
  try {
    const realDir = realpathSync(audioDir);
    const full = path.resolve(realDir, name);
    if (!full.startsWith(`${realDir}${path.sep}`) || !existsSync(full)) return null;
    return full;
  } catch {
    return null;
  }
}

function loadHourlyInsights(hoursDir) {
  const highlights = [];
  const overviews = [];
  let fileCount = 0;
  if (!existsSync(hoursDir)) return { highlights, overviews, fileCount };

  for (const name of readdirSync(hoursDir).sort()) {
    if (!name.endsWith('.json') || name.startsWith('.')) continue;
    let doc;
    try {
      doc = JSON.parse(readFileSync(path.join(hoursDir, name), 'utf8'));
    } catch {
      continue;
    }
    fileCount += 1;
    for (const hour of Array.isArray(doc?.hours) ? doc.hours : []) {
      const startSec = Number(hour?.start);
      if (!Number.isFinite(startSec)) continue;
      const startMs = Math.round(startSec * 1000);
      const summary = cleanText(hour.summary || hour.shortNote || '', 320);
      if (summary) {
        overviews.push({
          startMs,
          endMs: startMs + 3_600_000,
          text: summary,
        });
      }
      for (const hl of Array.isArray(hour.highlights) ? hour.highlights : []) {
        const hlStartSec = Number(hl?.start);
        if (!Number.isFinite(hlStartSec)) continue;
        const hlEndSec = Number.isFinite(Number(hl?.end)) ? Number(hl.end) : hlStartSec;
        const startMsVal = Math.round(hlStartSec * 1000);
        const endMsVal = Math.max(startMsVal, Math.round(hlEndSec * 1000));
        highlights.push({
          id: String(hl.id || `hl-${hlStartSec}`),
          start: clockFromMs(startMsVal),
          end: clockFromMs(endMsVal),
          startMs: startMsVal,
          endMs: endMsVal,
          title: cleanText(hl.title || '', 120) || '话题片段',
          summary: cleanText(hl.summary || '', 240),
        });
      }
    }
  }
  highlights.sort((a, b) => (a.startMs || 0) - (b.startMs || 0));
  return { highlights, overviews, fileCount };
}

function loadDailySummaries(dailyDir) {
  const summaries = {};
  if (!existsSync(dailyDir)) return summaries;
  for (const name of readdirSync(dailyDir).sort()) {
    if (!name.endsWith('.json') || name.startsWith('.')) continue;
    let doc;
    try {
      doc = JSON.parse(readFileSync(path.join(dailyDir, name), 'utf8'));
    } catch {
      continue;
    }
    const day =
      typeof doc?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(doc.date)
        ? doc.date
        : name.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) continue;
    const text = cleanText(doc?.summary || doc?.overview || doc?.reflection || '', 300);
    if (text) summaries[day] = text;
  }
  return summaries;
}

function loadAudioSegmentsBySession(db, audioDir, audioUrlBuilder) {
  const bySession = new Map();
  let audioFileCount = 0;
  try {
    if (existsSync(audioDir)) {
      audioFileCount = readdirSync(audioDir).filter(name => !name.startsWith('.')).length;
    }
  } catch {
    audioFileCount = 0;
  }

  let tableExists = false;
  try {
    const check = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workflow_audio'")
      .get();
    tableExists = Boolean(check?.name);
  } catch {
    tableExists = false;
  }
  if (!tableExists) return { bySession, audioFileCount };

  const rows = db
    .prepare(
      `SELECT UPPER(t.recording_id) AS sid,
              w.file AS file,
              MIN(t.recorded_at - (CAST(w.first_frame AS REAL) / NULLIF(w.sample_rate, 0))) AS startSec,
              MAX(CAST(w.total_frames AS REAL) / NULLIF(w.sample_rate, 0)) AS durSec
         FROM transcripts t
         JOIN workflow_audio w ON w.chunk = t.id
        WHERE t.recording_id IS NOT NULL AND t.recorded_at IS NOT NULL AND w.sample_rate > 0
        GROUP BY UPPER(t.recording_id), w.file
        ORDER BY startSec`,
    )
    .all();

  for (const row of rows) {
    const startSec = Number(row.startSec);
    if (!Number.isFinite(startSec)) continue;
    const durSec = Math.max(1, Math.round(Number(row.durSec) || 0));
    const startMs = Math.round(startSec * 1000);
    const endMs = startMs + durSec * 1000;
    const fileName = String(row.file || '');
    const full = resolveAudayAudioFile(fileName, path.dirname(audioDir));
    if (!full) continue;
    const sid = String(row.sid || '').toUpperCase();
    if (!bySession.has(sid)) bySession.set(sid, []);
    bySession.get(sid).push({
      id: fileName,
      fileName,
      startMs,
      endMs,
      startClock: clockFromMs(startMs),
      endClock: clockFromMs(endMs),
      durationSeconds: durSec,
      url: audioUrlBuilder(fileName),
    });
  }
  return { bySession, audioFileCount };
}

function splitSessionChunks(lines) {
  if (!lines.length) return [];
  const groups = [[lines[0]]];
  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1];
    const current = lines[i];
    const gap = (current.startMs || 0) - (prev.endMs || prev.startMs || 0);
    if (gap > SESSION_GAP_MS) {
      groups.push([current]);
    } else {
      groups[groups.length - 1].push(current);
    }
  }
  return groups;
}

/**
 * Read-only loader for a local Auday Desktop transcripts library.
 * Never mutates the external SQLite database or audio directory.
 */
export function loadAudayLocalLibrary(localRoot, { audioUrlBuilder, locale = 'zh-CN' }) {
  const paths = resolveAudayLocalPaths(localRoot);
  if (!existsSync(paths.db)) return null;

  const bySession = new Map();
  let audioBySession = new Map();
  let audioFileCount = 0;

  const db = new DatabaseSync(paths.db, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA query_only=ON;');
    const rows = db
      .prepare(
        `SELECT id, recording_id, recorded_at, duration, text, segments
           FROM transcripts
          WHERE recorded_at IS NOT NULL
          ORDER BY recorded_at, id`,
      )
      .all();

    for (const row of rows) {
      const recSec = Number(row.recorded_at);
      if (!Number.isFinite(recSec)) continue;
      const durSec = Math.max(0, Number(row.duration) || 0);
      const rawRid = String(row.recording_id || '').trim();
      const sid = rawRid ? rawRid.toUpperCase() : `CHUNK-${row.id}`;

      let parsedSegments = [];
      if (typeof row.segments === 'string' && row.segments && row.segments !== '[]') {
        try {
          const parsed = JSON.parse(row.segments);
          if (Array.isArray(parsed)) parsedSegments = parsed;
        } catch {
          parsedSegments = [];
        }
      }

      if (!bySession.has(sid)) bySession.set(sid, []);
      const bucket = bySession.get(sid);

      if (parsedSegments.length > 0) {
        for (let i = 0; i < parsedSegments.length; i += 1) {
          const seg = parsedSegments[i];
          const text = String(seg?.text || '').trim();
          if (!text) continue;
          const relStart = Number(seg?.start);
          const relEnd = Number(seg?.end);
          const startSec = Number.isFinite(relStart) ? recSec + relStart : recSec;
          const endSec = Number.isFinite(relEnd) ? Math.max(startSec, recSec + relEnd) : startSec;
          const startMs = Math.round(startSec * 1000);
          const endMs = Math.round(endSec * 1000);
          bucket.push({
            id: String(seg?.workflowRecordID || `auday-${row.id}-${i}`),
            clock: clockWithSecondsFromMs(startMs),
            startMs,
            endMs,
            speaker:
              typeof seg?.speaker === 'string' && seg.speaker.trim()
                ? seg.speaker.trim()
                : undefined,
            text,
          });
        }
      } else {
        const text = String(row.text || '').trim();
        if (!text) continue;
        const startMs = Math.round(recSec * 1000);
        const endMs = Math.round((recSec + durSec) * 1000);
        bucket.push({
          id: `auday-${row.id}`,
          clock: clockWithSecondsFromMs(startMs),
          startMs,
          endMs,
          text,
        });
      }
    }

    const audioResult = loadAudioSegmentsBySession(db, paths.audioDir, audioUrlBuilder);
    audioBySession = audioResult.bySession;
    audioFileCount = audioResult.audioFileCount;
  } finally {
    db.close();
  }

  const {
    highlights: allHighlights,
    overviews,
    fileCount: hourlyInsights,
  } = loadHourlyInsights(paths.hoursDir);
  const dailySummaries = loadDailySummaries(paths.dailyDir);

  const episodes = [];
  const days = new Set();

  for (const [sid, rawLines] of bySession.entries()) {
    if (!rawLines.length) continue;
    rawLines.sort((a, b) => (a.startMs || 0) - (b.startMs || 0));
    const chunks = splitSessionChunks(rawLines);
    const sessionAudio = audioBySession.get(sid) || [];

    chunks.forEach((lines, chunkIdx) => {
      const firstMs = lines[0].startMs || 0;
      const lastMs = lines[lines.length - 1].endMs || lines[lines.length - 1].startMs || firstMs;
      const date = dayFromMs(firstMs);
      days.add(date);
      const startClock = clockFromMs(firstMs);
      const endClock = clockFromMs(lastMs);
      const timeRange = startClock === endClock ? startClock : `${startClock}–${endClock}`;
      const durationSeconds = Math.max(1, Math.round((lastMs - firstMs) / 1000));

      const matchedHighlights = allHighlights.filter(
        hl =>
          (hl.endMs || hl.startMs || 0) >= firstMs - 60_000 && (hl.startMs || 0) <= lastMs + 60_000,
      );
      const matchedOverview = overviews.find(ov => ov.endMs >= firstMs && ov.startMs <= lastMs);
      const matchedAudio = sessionAudio.filter(
        seg =>
          (seg.endMs || seg.startMs || 0) >= firstMs - 120_000 &&
          (seg.startMs || 0) <= lastMs + 120_000,
      );

      const charCount = lines.reduce((sum, item) => sum + item.text.length, 0);
      const fallbackTitle = cleanText(lines[0].text, 48) || `${date} ${startClock}`;
      let title = fallbackTitle;
      if (matchedHighlights.length === 1 && matchedHighlights[0].title) {
        title = cleanText(matchedHighlights[0].title, 64);
      } else if (matchedHighlights.length > 1) {
        const picked = matchedHighlights
          .filter(h => h.title)
          .slice(0, 2)
          .map(h => h.title.replace(/[：:].*$/u, '').trim())
          .filter(Boolean);
        title = picked.length ? cleanText(picked.join('；'), 72) : matchedHighlights[0].title;
      } else if (matchedOverview?.text) {
        const firstSentence = matchedOverview.text.split(/[。！？]/u)[0]?.trim();
        if (firstSentence) title = cleanText(firstSentence, 64);
      }
      const summary =
        matchedOverview?.text ||
        matchedHighlights
          .slice(0, 2)
          .map(hl => hl.summary || hl.title)
          .filter(Boolean)
          .join(' ') ||
        cleanText(
          lines
            .slice(0, 3)
            .map(l => l.text)
            .join(' '),
          180,
        );

      const episodeId = chunks.length === 1 ? `auday:${sid}` : `auday:${sid}:${chunkIdx + 1}`;
      const compatId = chunks.length === 1 ? `auday-ep:${sid}` : `auday-ep:${sid}:${chunkIdx + 1}`;
      episodes.push({
        id: episodeId,
        compatId,
        source: 'auday',
        sessionId: sid,
        date,
        timeRange,
        durationSeconds,
        durationLabel: formatDurationLabel(durationSeconds, locale),
        title,
        summary,
        highlights: matchedHighlights,
        lines,
        audioSegments: matchedAudio,
        highlightCount: matchedHighlights.length,
        lineCount: lines.length,
        charCount,
        hasAudio: matchedAudio.length > 0,
        dailySummary: dailySummaries[date],
      });
    });
  }

  episodes.sort(
    (a, b) =>
      b.date.localeCompare(a.date) || (b.lines[0]?.startMs || 0) - (a.lines[0]?.startMs || 0),
  );

  return {
    episodes,
    dailySummaries,
    stats: {
      sessions: episodes.length,
      days: days.size,
      audioFiles: audioFileCount,
      dailySummaries: Object.keys(dailySummaries).length,
      hourlyInsights,
    },
  };
}

export function statAudaySignature(localRoot) {
  const p = resolveAudayLocalPaths(localRoot);
  if (!existsSync(p.db)) return '';
  const sigOf = target => {
    try {
      const st = statSync(target);
      return `${st.ino}:${st.size}:${Math.trunc(st.mtimeMs)}`;
    } catch {
      return '0';
    }
  };
  return `${sigOf(p.db)}|${sigOf(`${p.db}-wal`)}`;
}
