import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { HttpError, atomicWrite } from '../store.mjs';
import {
  defaultAudayLocalRoot,
  formatDurationLabel,
  isAudayLocalAvailable,
  loadAudayLocalLibrary,
  resolveAudayAudioFile,
  statAudaySignature,
} from './auday-local.mjs';
import {
  ensureWebPlayableAudio,
  streamAudioBuffer,
  streamAudioFile,
  synthesizeDemoVoiceWav,
} from './audio-stream.mjs';
import { buildDemoVoiceTimeline } from './demo-episodes.mjs';

const MAX_IMPORT_AUDIO_BYTES = 30 * 1024 * 1024;
const ALLOWED_AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.wav', '.caf', '.aac', '.ogg', '.webm']);

function readJsonFile(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  atomicWrite(filePath, JSON.stringify(value, null, 2) + '\n', 0o600);
}

function normalizeStringList(values, limit = 16) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of values) {
    const clean = String(raw || '')
      .replace(/\s+/gu, ' ')
      .trim()
      .slice(0, 64);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= limit) break;
  }
  return result;
}

function parseTimestampToSeconds(raw) {
  const match = String(raw || '')
    .trim()
    .match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?$/u);
  if (!match) return undefined;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  return hours * 3600 + minutes * 60 + seconds;
}

function formatOffsetClock(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0)
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Parses plain text, timestamped lines, SRT/VTT subtitles, or JSON transcript arrays
 * into structured VoiceTimelineLine records.
 */
export function parseImportedTranscript(rawText) {
  const source = String(rawText || '')
    .replace(/\r\n?/gu, '\n')
    .trim();
  if (!source) return [];

  if (source.startsWith('[') || source.startsWith('{')) {
    try {
      const parsed = JSON.parse(source);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.lines)
          ? parsed.lines
          : Array.isArray(parsed?.segments)
            ? parsed.segments
            : [];
      if (list.length > 0) {
        return list
          .map((item, idx) => {
            const text = String(item?.text || item?.content || '').trim();
            if (!text) return null;
            const offsetSec = Number.isFinite(Number(item?.start))
              ? Number(item.start)
              : Number.isFinite(Number(item?.offsetSec))
                ? Number(item.offsetSec)
                : idx * 6;
            return {
              id: `imp-${idx + 1}`,
              clock:
                typeof item?.clock === 'string' && item.clock
                  ? item.clock
                  : formatOffsetClock(offsetSec),
              offsetSec,
              speaker:
                typeof item?.speaker === 'string' && item.speaker.trim()
                  ? item.speaker.trim()
                  : undefined,
              text,
            };
          })
          .filter(Boolean);
      }
    } catch {
      /* Fall back to line-based parsing if not valid JSON. */
    }
  }

  // SRT / WebVTT cue detection
  if (/-->/u.test(source)) {
    const blocks = source.replace(/^WEBVTT[^\n]*\n+/u, '').split(/\n{2,}/u);
    const lines = [];
    for (const block of blocks) {
      const rows = block
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
      const timeIdx = rows.findIndex(line => line.includes('-->'));
      if (timeIdx < 0) continue;
      const startToken = rows[timeIdx].split('-->')[0].trim();
      const offsetSec = parseTimestampToSeconds(startToken) ?? lines.length * 6;
      const text = rows
        .slice(timeIdx + 1)
        .join(' ')
        .trim();
      if (!text) continue;
      lines.push({
        id: `imp-${lines.length + 1}`,
        clock: formatOffsetClock(offsetSec),
        offsetSec,
        text,
      });
    }
    if (lines.length > 0) return lines;
  }

  // Generic line-by-line parser supporting optional `[00:12] Speaker: text`
  const lines = [];
  for (const rawLine of source.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    let rest = trimmed;
    let offsetSec;
    let clock;
    const timeMatch = rest.match(/^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s+(.*)$/u);
    if (timeMatch) {
      offsetSec = parseTimestampToSeconds(timeMatch[1]);
      clock = timeMatch[1];
      rest = timeMatch[2].trim();
    }
    let speaker;
    const speakerMatch = rest.match(/^([^:：]{1,18})[:：]\s*(.+)$/u);
    if (speakerMatch) {
      speaker = speakerMatch[1].trim();
      rest = speakerMatch[2].trim();
    }
    if (!rest) continue;
    const finalOffset = offsetSec ?? lines.length * 8;
    lines.push({
      id: `imp-${lines.length + 1}`,
      clock: clock || formatOffsetClock(finalOffset),
      offsetSec: finalOffset,
      speaker,
      text: rest,
    });
  }
  return lines;
}

const VALID_PARTICIPANT_STATUSES = new Set(['confirmed', 'unconfirmed', 'solo', 'ambient']);

function normalizeSpeakerNames(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(raw)) {
    const key = String(rawKey || '')
      .replace(/\s+/gu, ' ')
      .trim()
      .slice(0, 48);
    const val = String(rawVal || '')
      .replace(/\s+/gu, ' ')
      .trim()
      .slice(0, 64);
    if (!key || !val) continue;
    result[key] = val;
    count += 1;
    if (count >= 32) break;
  }
  return result;
}

function normalizeOverrideEntry(entry) {
  const source =
    entry && typeof entry === 'object' && entry.annotation && typeof entry.annotation === 'object'
      ? entry.annotation
      : entry;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const peopleRaw = Array.isArray(source.participants)
    ? source.participants
    : Array.isArray(source.people)
      ? source.people
      : undefined;
  const people = peopleRaw ? normalizeStringList(peopleRaw, 40) : undefined;
  const speakerNames =
    source.speakerNames && typeof source.speakerNames === 'object'
      ? normalizeSpeakerNames(source.speakerNames)
      : undefined;
  const rawStatus = String(source.participantStatus || '').trim();
  const participantStatus = VALID_PARTICIPANT_STATUSES.has(rawStatus) ? rawStatus : undefined;
  const title =
    typeof source.title === 'string' && source.title.trim()
      ? source.title.trim().slice(0, 140)
      : undefined;
  const tags = Array.isArray(source.tags)
    ? normalizeStringList(source.tags, 16)
    : typeof source.tags === 'string' && source.tags.trim()
      ? normalizeStringList(source.tags.split(/[、,，]/u), 16)
      : undefined;
  const scene = typeof source.scene === 'string' ? source.scene.trim().slice(0, 80) : undefined;
  const note = typeof source.note === 'string' ? source.note.trim().slice(0, 500) : undefined;
  if (
    people === undefined &&
    speakerNames === undefined &&
    participantStatus === undefined &&
    title === undefined &&
    tags === undefined &&
    scene === undefined &&
    note === undefined
  ) {
    return null;
  }
  return {
    ...(people !== undefined ? { people } : {}),
    ...(speakerNames !== undefined ? { speakerNames } : {}),
    ...(participantStatus !== undefined ? { participantStatus } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(tags !== undefined ? { tags } : {}),
    ...(scene !== undefined ? { scene } : {}),
    ...(note !== undefined ? { note } : {}),
  };
}

function parseOverridesPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const map =
    raw.overrides && typeof raw.overrides === 'object' && !Array.isArray(raw.overrides)
      ? raw.overrides
      : raw;
  const result = {};
  for (const [key, value] of Object.entries(map)) {
    const cleanKey = String(key || '').trim();
    if (!cleanKey || cleanKey === 'schemaVersion' || cleanKey === 'history') continue;
    const normalized = normalizeOverrideEntry(value);
    if (normalized) result[cleanKey] = normalized;
  }
  return result;
}

function episodeLookupKeys(raw) {
  const keys = [];
  if (raw.id) keys.push(raw.id);
  if (raw.compatId) keys.push(raw.compatId);
  if (typeof raw.id === 'string') {
    if (raw.id.startsWith('auday:')) keys.push(`auday-ep:${raw.id.slice('auday:'.length)}`);
    if (raw.id.startsWith('auday-ep:')) keys.push(`auday:${raw.id.slice('auday-ep:'.length)}`);
  }
  if (raw.sessionId) {
    keys.push(`auday-ep:${raw.sessionId}`);
    keys.push(`auday:${raw.sessionId}`);
  }
  return [...new Set(keys)];
}

export class VoiceTimelineService {
  constructor(
    store,
    { executionPolicy, routePrefix = '/api/voice-timeline', audayDefaultRoot, twinVault } = {},
  ) {
    this.store = store;
    this.executionPolicy = executionPolicy;
    this.routePrefix = routePrefix;
    this.audayDefaultRoot = audayDefaultRoot;
    this.twinVault = twinVault || null;
    this.rootDir = path.join(store.directory, 'voice-timeline');
    this.configFile = path.join(this.rootDir, 'config.json');
    this.annotationsFile = path.join(this.rootDir, 'annotations.json');
    this.importsFile = path.join(this.rootDir, 'imports.json');
    this.uploadsDir = path.join(this.rootDir, 'uploads');
    this.audioCacheDir = path.join(this.rootDir, 'audio-cache');
    this._audayCache = { key: '', sig: '', data: null };
  }

  async vaultAdapter() {
    if (this.isDemoSpace() || !this.twinVault) return null;
    const adapter = await this.twinVault.loadAdapter();
    return adapter && typeof adapter.getVoiceTimelineSnapshot === 'function' ? adapter : null;
  }

  isDemoSpace() {
    const profile = this.store.meta('profile');
    return Boolean(profile?.demo || this.executionPolicy === 'showcase');
  }

  locale() {
    const profile = this.store.meta('profile');
    if (profile?.locale === 'en' || String(profile?.name || '').includes('Caspian')) return 'en';
    return 'zh-CN';
  }

  audioUrl(params) {
    const search = new URLSearchParams(params);
    return `${this.routePrefix}/audio?${search.toString()}`;
  }

  readConfig() {
    const saved = readJsonFile(this.configFile, {});
    const defaultRoot = this.audayDefaultRoot || defaultAudayLocalRoot();
    const detected = isAudayLocalAvailable(defaultRoot) ? defaultRoot : null;
    const configured = typeof saved.audayPath === 'string' ? saved.audayPath.trim() : '';
    const effective = this.isDemoSpace() ? '' : configured || detected || '';
    const envOverrides = String(process.env.SECONDU_AUDAY_OVERRIDES_PATH || '').trim();
    const savedOverrides =
      typeof saved.overridesPath === 'string' ? saved.overridesPath.trim() : '';
    const overridesPath = this.isDemoSpace() ? '' : savedOverrides || envOverrides || '';
    return { configured, detected, effective, overridesPath };
  }

  readExternalOverrides(overridesPath) {
    if (this.isDemoSpace() || !overridesPath) return {};
    try {
      const resolved = path.resolve(overridesPath);
      if (!existsSync(resolved)) return {};
      return parseOverridesPayload(readJsonFile(resolved, {}));
    } catch {
      return {};
    }
  }

  loadAudayData(config) {
    if (this.isDemoSpace()) return null;
    const { effective } = config ?? this.readConfig();
    if (!effective || !isAudayLocalAvailable(effective)) return null;
    const sig = statAudaySignature(effective);
    if (
      this._audayCache.key === effective &&
      this._audayCache.sig === sig &&
      this._audayCache.data
    ) {
      return this._audayCache.data;
    }
    const data = loadAudayLocalLibrary(effective, {
      locale: this.locale(),
      audioUrlBuilder: fileName => this.audioUrl({ auday: fileName }),
    });
    this._audayCache = { key: effective, sig, data };
    return data;
  }

  readAnnotations() {
    return readJsonFile(this.annotationsFile, {});
  }

  readImports() {
    const list = readJsonFile(this.importsFile, []);
    return Array.isArray(list) ? list : [];
  }

  knownPeopleRecords() {
    const people = this.store.list('people') || [];
    const profile = this.store.meta('profile');
    const selfId = profile?.selfPersonId || 'person-self';
    const byName = new Map();
    for (const person of people) {
      if (person.id === selfId || person.isSelf) continue;
      const name = String(person.name || '').trim();
      if (!name || byName.has(name)) continue;
      const aliases = normalizeStringList(
        [
          ...(Array.isArray(person.aliases) ? person.aliases : []),
          ...(typeof person.nickname === 'string' ? [person.nickname] : []),
        ].filter(item => item !== name),
        12,
      );
      const hint = String(person.role || person.relationship || person.circle || '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 60);
      byName.set(name, { name, aliases, hint });
    }
    return [...byName.values()];
  }

  suggestPeopleFor(ep, knownRecords) {
    const hay = `${ep.title || ''} ${ep.summary || ''} ${(ep.lines || [])
      .slice(0, 20)
      .map(l => `${l.speaker || ''} ${l.text || ''}`)
      .join(' ')}`;
    const suggested = new Set(ep.suggestedPeople || []);
    for (const record of knownRecords) {
      const needles = [record.name, ...record.aliases].filter(n => n.length >= 2);
      if (needles.some(needle => hay.includes(needle))) {
        suggested.add(record.name);
      }
      if (suggested.size >= 6) break;
    }
    return [...suggested];
  }

  hydrateEpisode(raw, localAnnotations, externalOverrides, knownRecords) {
    const keys = episodeLookupKeys(raw);
    let ext = null;
    for (const k of keys) {
      if (externalOverrides[k]) {
        ext = externalOverrides[k];
        break;
      }
    }
    let local = null;
    for (const k of keys) {
      if (localAnnotations[k]) {
        local = localAnnotations[k];
        break;
      }
    }
    const ann = { ...(ext || {}), ...(local || {}) };
    const speakerNames = normalizeSpeakerNames(ann.speakerNames ?? raw.speakerNames ?? {});
    const rawSpecial =
      ann.participantStatus === 'solo' || ann.participantStatus === 'ambient'
        ? ann.participantStatus
        : null;
    const basePeople = Array.isArray(ann.people)
      ? ann.people
      : Array.isArray(ann.participants)
        ? ann.participants
        : raw.people || [];
    const people = rawSpecial
      ? []
      : normalizeStringList([...basePeople, ...Object.values(speakerNames)], 40);
    const participantStatus = rawSpecial
      ? rawSpecial
      : people.length > 0
        ? 'confirmed'
        : 'unconfirmed';
    const hasCustomTitle = typeof ann.title === 'string' && Boolean(ann.title.trim());
    const title = hasCustomTitle ? ann.title.trim() : raw.title;
    const tags = Array.isArray(ann.tags)
      ? normalizeStringList(ann.tags, 16)
      : Array.isArray(raw.tags)
        ? normalizeStringList(raw.tags, 16)
        : [];
    const scene = typeof ann.scene === 'string' ? ann.scene : raw.scene;
    const note = typeof ann.note === 'string' ? ann.note : raw.note;
    const suggestedPeople = this.suggestPeopleFor(raw, knownRecords).filter(
      name => !people.includes(name),
    );
    const { compatId: _compatId, ...restRaw } = raw;
    return {
      ...restRaw,
      title,
      titleSource: hasCustomTitle ? 'user_confirmed' : raw.titleSource || 'auday_draft',
      people,
      suggestedPeople,
      participantStatus,
      status: participantStatus === 'unconfirmed' ? 'pending' : 'tagged',
      speakerNames,
      tags,
      scene,
      note,
      _matchedExternalOverride: Boolean(ext),
    };
  }

  allFullEpisodes({ config, audayData } = {}) {
    const locale = this.locale();
    const effectiveConfig = config ?? this.readConfig();
    const localAnnotations = this.readAnnotations();
    const externalOverrides = this.readExternalOverrides(effectiveConfig.overridesPath);
    const knownRecords = this.knownPeopleRecords();
    const dailySummaries = {};
    const combined = [];

    if (this.isDemoSpace()) {
      const demo = buildDemoVoiceTimeline(locale, params => this.audioUrl(params));
      Object.assign(dailySummaries, demo.dailySummaries);
      combined.push(...demo.episodes);
    } else {
      const auday = audayData !== undefined ? audayData : this.loadAudayData(effectiveConfig);
      if (auday) {
        Object.assign(dailySummaries, auday.dailySummaries);
        combined.push(...auday.episodes);
      }
    }

    for (const item of this.readImports()) {
      const audioSegments = item.audioFileName
        ? [
            {
              id: item.audioFileName,
              fileName: item.audioFileName,
              startClock: item.timeRange?.split('–')[0] || '',
              durationSeconds: item.durationSeconds || 0,
              url: this.audioUrl({ imported: item.audioFileName }),
            },
          ]
        : [];
      const lines = Array.isArray(item.lines) ? item.lines : [];
      const charCount = lines.reduce((sum, l) => sum + String(l.text || '').length, 0);
      combined.push({
        id: item.id,
        source: 'import',
        date: item.date,
        timeRange: item.timeRange || '',
        durationSeconds: item.durationSeconds || 0,
        durationLabel: formatDurationLabel(item.durationSeconds || 0, locale),
        title: item.title,
        summary: item.summary || lines[0]?.text?.slice(0, 140) || '',
        people: item.people || [],
        suggestedPeople: [],
        tags: Array.isArray(item.tags) ? item.tags : [],
        scene: item.scene || '',
        note: item.note || '',
        highlights: [],
        lines,
        audioSegments,
        highlightCount: 0,
        lineCount: lines.length,
        charCount,
        hasAudio: audioSegments.length > 0,
        dailySummary: dailySummaries[item.date],
      });
    }

    let overridesMatchedCount = 0;
    const hydrated = combined.map(ep => {
      const next = this.hydrateEpisode(ep, localAnnotations, externalOverrides, knownRecords);
      if (next._matchedExternalOverride) overridesMatchedCount += 1;
      const { _matchedExternalOverride, ...clean } = next;
      return clean;
    });
    hydrated.sort((a, b) => b.date.localeCompare(a.date) || b.timeRange.localeCompare(a.timeRange));
    return { episodes: hydrated, dailySummaries, knownRecords, overridesMatchedCount };
  }

  async snapshot({ includePrivate = false } = {}) {
    const vault = await this.vaultAdapter();
    if (vault) {
      return vault.getVoiceTimelineSnapshot({
        includePrivate,
        audioUrlBuilder: params => this.audioUrl(params),
      });
    }
    const isDemo = this.isDemoSpace();
    const config = this.readConfig();
    const audayData = isDemo ? null : this.loadAudayData(config);
    const { episodes, dailySummaries, knownRecords, overridesMatchedCount } = this.allFullEpisodes({
      config,
      audayData,
    });
    const { configured, detected, effective, overridesPath } = config;

    const peopleCounts = new Map();
    const yearsSet = new Set();
    const summaries = episodes.map(
      ({ lines: _lines, audioSegments: _segs, dailySummary: _ds, ...summary }) => {
        for (const p of summary.people) {
          peopleCounts.set(p, (peopleCounts.get(p) || 0) + 1);
        }
        if (/^\d{4}-/u.test(summary.date)) yearsSet.add(summary.date.slice(0, 4));
        return summary;
      },
    );

    const optionsMap = new Map(
      knownRecords.map(rec => [rec.name, { ...rec, count: peopleCounts.get(rec.name) || 0 }]),
    );
    for (const [name, count] of peopleCounts.entries()) {
      if (!optionsMap.has(name)) {
        optionsMap.set(name, { name, aliases: [], hint: '', count });
      }
    }
    const peopleOptions = [...optionsMap.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'),
    );
    const quickPeople = peopleOptions
      .filter(item => item.count > 0)
      .slice(0, 7)
      .map(item => item.name);

    return {
      config: {
        audayPath: configured || effective,
        audayDetectedPath: this.isDemoSpace() ? null : detected,
        audayAvailable: Boolean(audayData),
        audayStats: audayData?.stats || null,
        readOnlyAuday: true,
        overridesPath,
        overridesMatchedCount,
      },
      episodes: summaries,
      dailySummaries,
      peopleCatalog: peopleOptions.map(item => item.name),
      peopleOptions,
      quickPeople,
      years: [...yearsSet].sort((a, b) => b.localeCompare(a)),
    };
  }

  async getEpisode(id) {
    const vault = await this.vaultAdapter();
    if (
      vault &&
      typeof vault.getVoiceEpisode === 'function' &&
      !String(id || '').startsWith('import:')
    ) {
      const found = await vault.getVoiceEpisode(id, {
        audioUrlBuilder: params => this.audioUrl(params),
      });
      if (found) return found;
    }
    const { episodes } = this.allFullEpisodes();
    const found = episodes.find(ep => ep.id === id);
    if (!found) throw new HttpError(404, '未找到这条语音记录。', 'voice_episode_not_found');
    return found;
  }

  async searchTranscripts(query, limit = 30, { includePrivate = false } = {}) {
    const clean = String(query || '').trim();
    if (!clean) return { query: '', hits: [] };
    const vault = await this.vaultAdapter();
    if (vault && typeof vault.searchVoiceTranscripts === 'function') {
      return vault.searchVoiceTranscripts({ query: clean, limit, includePrivate });
    }
    const q = clean.toLowerCase();
    const { episodes } = this.allFullEpisodes();
    const hits = [];
    for (const ep of episodes) {
      for (const line of ep.lines || []) {
        const text = String(line.text || '');
        if (text.toLowerCase().includes(q)) {
          hits.push({
            episodeId: ep.id,
            date: ep.date,
            timeRange: ep.timeRange,
            title: ep.title,
            clock: line.clock,
            offsetSec: line.offsetSec,
            speaker: line.speaker,
            snippet: text.slice(0, 180),
            source: ep.source,
          });
          if (hits.length >= limit) return { query: clean, hits };
        }
      }
    }
    return { query: clean, hits };
  }

  async annotate(id, body) {
    const vault = await this.vaultAdapter();
    if (
      vault &&
      typeof vault.updateVoiceAnnotation === 'function' &&
      !String(id || '').startsWith('import:')
    ) {
      const updated = await vault.updateVoiceAnnotation(id, body, {
        audioUrlBuilder: params => this.audioUrl(params),
      });
      if (updated) return updated;
    }
    const episode = await this.getEpisode(id);
    const annotations = this.readAnnotations();
    const next = { ...(annotations[id] || {}) };
    const specialStatus =
      body?.participantStatus === 'solo' || body?.participantStatus === 'ambient'
        ? body.participantStatus
        : null;

    if (specialStatus) {
      next.people = [];
      next.speakerNames = {};
      next.participantStatus = specialStatus;
    } else {
      if (body && 'speakerNames' in body) {
        next.speakerNames = normalizeSpeakerNames(body.speakerNames);
      }
      if (body && 'people' in body) {
        next.people = normalizeStringList(
          [
            ...(Array.isArray(body.people) ? body.people : []),
            ...Object.values(next.speakerNames || {}),
          ],
          40,
        );
      } else if (body && 'speakerNames' in body) {
        next.people = normalizeStringList(
          [
            ...(Array.isArray(next.people) ? next.people : episode.people),
            ...Object.values(next.speakerNames || {}),
          ],
          40,
        );
      }
      next.participantStatus =
        (next.people || episode.people).length > 0 ? 'confirmed' : 'unconfirmed';
    }

    if (typeof body?.title === 'string') {
      const title = body.title.trim().slice(0, 140);
      if (title) next.title = title;
      else delete next.title;
    }
    if (body && 'tags' in body) {
      next.tags = Array.isArray(body.tags)
        ? normalizeStringList(body.tags, 16)
        : normalizeStringList(String(body.tags || '').split(/[、,，]/u), 16);
    }
    if (typeof body?.scene === 'string') next.scene = body.scene.trim().slice(0, 80);
    if (typeof body?.note === 'string') next.note = body.note.trim().slice(0, 500);
    next.updatedAt = new Date().toISOString();
    annotations[id] = next;
    writeJsonAtomic(this.annotationsFile, annotations);
    return this.getEpisode(episode.id);
  }

  async importAnnotations(body) {
    const parsed =
      typeof body?.jsonText === 'string'
        ? (() => {
            try {
              return JSON.parse(body.jsonText);
            } catch {
              throw new HttpError(
                400,
                '标注 JSON 格式无效，请检查文件内容。',
                'invalid_annotations_json',
              );
            }
          })()
        : body?.data;
    const incoming = parseOverridesPayload(parsed);
    const keys = Object.keys(incoming);
    if (keys.length === 0) {
      throw new HttpError(400, '文件中未发现可导入的场次标注记录。', 'empty_annotations_import');
    }
    const existing = this.readAnnotations();
    const nowIso = new Date().toISOString();
    for (const [key, entry] of Object.entries(incoming)) {
      const normalizedKey = key.startsWith('auday-ep:')
        ? `auday:${key.slice('auday-ep:'.length)}`
        : key;
      const mergedPeopleCount =
        (Array.isArray(entry.people) ? entry.people.length : 0) +
        Object.keys(entry.speakerNames || {}).length;
      const inferredStatus =
        entry.participantStatus ?? (mergedPeopleCount > 0 ? 'confirmed' : undefined);
      existing[normalizedKey] = {
        ...(existing[normalizedKey] || {}),
        ...entry,
        ...(inferredStatus ? { participantStatus: inferredStatus } : {}),
        updatedAt: nowIso,
      };
    }
    writeJsonAtomic(this.annotationsFile, existing);
    const snap = await this.snapshot();
    return {
      importedCount: keys.length,
      snapshot: snap,
    };
  }

  async updateConfig(body) {
    if (this.isDemoSpace()) {
      throw new HttpError(
        403,
        '示例空间不读取本机 Auday 目录。请切换到个人空间后再连接。',
        'showcase_read_only',
      );
    }
    const currentSaved = readJsonFile(this.configFile, {});
    const nextConfig = { ...currentSaved };

    if ('audayPath' in (body || {})) {
      const rawPath = typeof body?.audayPath === 'string' ? body.audayPath.trim() : '';
      if (rawPath) {
        const resolved = path.resolve(rawPath);
        if (!isAudayLocalAvailable(resolved)) {
          throw new HttpError(
            400,
            '该目录下未找到 Auday 的 transcripts.sqlite 数据库文件，请确认选择了 Auday Local/transcripts 目录。',
            'auday_path_invalid',
          );
        }
        nextConfig.audayPath = resolved;
      } else {
        nextConfig.audayPath = '';
      }
    }

    if ('overridesPath' in (body || {})) {
      const rawOverrides = typeof body?.overridesPath === 'string' ? body.overridesPath.trim() : '';
      if (rawOverrides) {
        const resolved = path.resolve(rawOverrides);
        if (!existsSync(resolved)) {
          throw new HttpError(
            400,
            '未找到该标注 JSON 文件，请确认路径正确。',
            'overrides_path_invalid',
          );
        }
        try {
          const parsed = JSON.parse(readFileSync(resolved, 'utf8'));
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error();
          }
        } catch {
          throw new HttpError(
            400,
            '标注文件不是有效的 JSON 对象，请检查文件格式。',
            'overrides_json_invalid',
          );
        }
        nextConfig.overridesPath = resolved;
      } else {
        nextConfig.overridesPath = '';
      }
    }

    writeJsonAtomic(this.configFile, nextConfig);
    this._audayCache = { key: '', sig: '', data: null };
    return this.snapshot();
  }

  importEpisode(body) {
    const title = String(body?.title || '')
      .trim()
      .slice(0, 120);
    const date = String(body?.date || new Date().toISOString().slice(0, 10)).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) {
      throw new HttpError(400, '日期格式无效，应为 YYYY-MM-DD。', 'invalid_date');
    }
    const timeRange = String(body?.timeRange || '')
      .trim()
      .slice(0, 32);
    const transcriptText = String(body?.transcriptText || '');
    const lines = parseImportedTranscript(transcriptText);

    let audioFileName = '';
    if (typeof body?.audioBase64 === 'string' && body.audioBase64.trim()) {
      const rawName = String(body.audioFileName || 'recording.m4a');
      const ext = path.extname(rawName).toLowerCase();
      if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
        throw new HttpError(
          400,
          '仅支持导入 m4a、mp3、wav、caf、aac、ogg 或 webm 格式的音频文件。',
          'unsupported_audio_format',
        );
      }
      const cleaned = body.audioBase64.includes(',')
        ? body.audioBase64.slice(body.audioBase64.indexOf(',') + 1)
        : body.audioBase64;
      const bytes = Buffer.from(cleaned, 'base64');
      if (!bytes.length || bytes.length > MAX_IMPORT_AUDIO_BYTES) {
        throw new HttpError(413, '音频文件不能超过 30 MB。', 'audio_too_large');
      }
      mkdirSync(this.uploadsDir, { recursive: true, mode: 0o700 });
      audioFileName = `imp-${randomUUID().slice(0, 12)}${ext}`;
      writeFileSync(path.join(this.uploadsDir, audioFileName), bytes, { mode: 0o600 });
    }

    if (!lines.length && !audioFileName) {
      throw new HttpError(400, '请至少提供音频文件或转写文本。', 'empty_voice_import');
    }

    const durationSeconds = Math.max(
      0,
      Math.round(
        Number(body?.durationSeconds) ||
          (lines.length ? (lines[lines.length - 1].offsetSec || 0) + 8 : 0),
      ),
    );
    const id = `import:${randomUUID().slice(0, 12)}`;
    const record = {
      id,
      title: title || lines[0]?.text?.slice(0, 32) || `${date} 语音记录`,
      date,
      timeRange,
      durationSeconds,
      people: normalizeStringList(body?.people, 20),
      scene: String(body?.scene || '')
        .trim()
        .slice(0, 80),
      note: String(body?.note || '')
        .trim()
        .slice(0, 500),
      summary: String(body?.summary || '')
        .trim()
        .slice(0, 320),
      audioFileName,
      lines,
      createdAt: new Date().toISOString(),
    };

    const imports = this.readImports();
    imports.unshift(record);
    writeJsonAtomic(this.importsFile, imports);
    return this.getEpisode(id);
  }

  deleteImported(id) {
    if (!String(id || '').startsWith('import:')) {
      throw new HttpError(
        400,
        '仅支持删除手动导入的语音记录；本机 Auday 库保持只读。',
        'cannot_delete_readonly',
      );
    }
    const imports = this.readImports();
    const target = imports.find(item => item.id === id);
    if (!target) throw new HttpError(404, '未找到要删除的语音记录。', 'voice_episode_not_found');
    const remaining = imports.filter(item => item.id !== id);
    writeJsonAtomic(this.importsFile, remaining);
    if (target.audioFileName) {
      const audioPath = path.join(this.uploadsDir, path.basename(target.audioFileName));
      try {
        if (existsSync(audioPath)) unlinkSync(audioPath);
      } catch {
        /* Ignore cleanup errors if audio file was already removed. */
      }
    }
    const annotations = this.readAnnotations();
    if (annotations[id]) {
      delete annotations[id];
      writeJsonAtomic(this.annotationsFile, annotations);
    }
    return { deleted: id };
  }

  async streamAudio(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, '方法不支持');
    }
    const demoParam = url.searchParams.get('demo');
    if (demoParam) {
      const [epId, segId] = demoParam.split(':');
      const demo = buildDemoVoiceTimeline(this.locale(), params => this.audioUrl(params));
      const ep = demo.episodes.find(item => item.id === epId);
      const seg = ep?.audioSegments.find(item => item.id === segId);
      if (!seg) throw new HttpError(404, '未找到示例音频。', 'audio_not_found');
      const wav = synthesizeDemoVoiceWav(seg.durationSeconds, seg.variant || 0);
      streamAudioBuffer(req, res, wav, 'audio/wav');
      return;
    }

    const importedName = url.searchParams.get('imported');
    if (importedName) {
      if (!/^[A-Za-z0-9._-]+\.(?:m4a|mp3|wav|caf|aac|ogg|webm)$/u.test(importedName)) {
        throw new HttpError(400, '音频文件名无效。', 'invalid_audio_name');
      }
      if (!existsSync(this.uploadsDir)) {
        throw new HttpError(404, '音频文件不存在。', 'audio_not_found');
      }
      const realDir = realpathSync(this.uploadsDir);
      const full = path.resolve(realDir, importedName);
      if (!full.startsWith(`${realDir}${path.sep}`) || !existsSync(full)) {
        throw new HttpError(404, '音频文件不存在。', 'audio_not_found');
      }
      const playable = await ensureWebPlayableAudio(full, this.audioCacheDir);
      streamAudioFile(req, res, playable);
      return;
    }

    const vaultAudio = url.searchParams.get('vaultAudio');
    if (vaultAudio) {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间不访问本机音频目录。', 'showcase_read_only');
      }
      const vault = await this.vaultAdapter();
      if (!vault || typeof vault.resolveVoiceAudioFile !== 'function') {
        throw new HttpError(404, '当前本地分身库不支持音频流读取。', 'audio_not_found');
      }
      const full = await vault.resolveVoiceAudioFile(vaultAudio);
      if (!full || !existsSync(full)) {
        throw new HttpError(404, '未找到对应的本地音频文件。', 'audio_not_found');
      }
      const playable = await ensureWebPlayableAudio(full, this.audioCacheDir);
      streamAudioFile(req, res, playable);
      return;
    }

    const audayFile = url.searchParams.get('auday');
    if (audayFile) {
      if (this.isDemoSpace()) {
        throw new HttpError(403, '示例空间不访问本机音频目录。', 'showcase_read_only');
      }
      const { effective } = this.readConfig();
      const full = effective ? resolveAudayAudioFile(audayFile, effective) : null;
      if (!full) throw new HttpError(404, '未找到对应的 Auday 音频文件。', 'audio_not_found');
      const playable = await ensureWebPlayableAudio(full, this.audioCacheDir);
      streamAudioFile(req, res, playable);
      return;
    }

    throw new HttpError(400, '缺少音频参数。', 'audio_param_missing');
  }
}
