import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import {
  ArrowLeft,
  Chat,
  ChevronLeft,
  ChevronRight,
  CloseBold,
  EyeOff,
  FileUpload,
  Filter,
  Lock,
  PlayTriangle,
  Reload,
  Search,
  SettingsSlider,
  ShieldLock,
  Trash,
} from '@openai/apps-sdk-ui/components/Icon';
import type {
  Bootstrap,
  VoiceTimelineAudioSegment,
  VoiceTimelineEpisodeDetail,
  VoiceTimelineEpisodeSummary,
  VoiceTimelineHighlight,
  VoiceTimelineLine,
  VoiceTimelineSnapshot,
} from '../../../shared/contracts';
import { api, messageOf, write } from '../../api';
import { Busy, Empty, ErrorNotice, PageNavigation } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { getLocale, t } from '../../i18n';
import { matchesZhQuery } from '../vault/zhSearch';
import {
  VoiceAudioPlayer,
  type VoicePlaybackState,
  type VoiceSeekTarget,
} from './VoiceAudioPlayer';
import { VoiceParticipantEditor, type VoiceAnnotationPatch } from './VoiceParticipantEditor';
import { AudayConfigDialog, VoiceImportDialog } from './VoiceTimelineDialogs';
import {
  readHashParam,
  twinVaultApi,
  usePrivateUnlock,
  useTwinVaultStatus,
} from '../vault/useTwinVault';
import { VaultRedactToggle, useVaultRedact } from '../vault/VaultRedactContext';
import './voice-timeline.css';

type FilterTab = 'all' | 'pending' | 'auday' | 'import';
type DetailTab = 'overview' | 'transcript';

function formatDayHeading(dateStr: string): string {
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const locale = getLocale();
  const datePart = parsed.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const weekdayPart = parsed.toLocaleDateString(locale, { weekday: 'short' });
  return `${datePart} ${weekdayPart}`;
}

function sourceLabel(source: VoiceTimelineEpisodeSummary['source']): string {
  if (source === 'auday') return 'Auday';
  if (source === 'memo') return t('语音备忘录', 'Voice Memo');
  if (source === 'import') return t('导入', 'Import');
  return t('示例', 'Sample');
}

function isPlaceholderSpeakerLabel(label: string): boolean {
  return /^(?:说话人待确认|待确认|未知说话人|speaker\s*\d*|说话人\s*\d*|unknown)$/iu.test(
    label.trim(),
  );
}

function formatSpeakerPillText(label: string): string {
  const trimmed = label.trim();
  if (trimmed === '说话人待确认' || trimmed === '未知说话人') {
    return t('待确认', 'Unassigned');
  }
  return trimmed;
}

const GENERIC_OWNER_NAMES = new Set([
  '我的 secondu',
  'my secondu',
  'secondu',
  'hither',
  '本人',
  '我',
  'me',
  'self',
  'local',
]);

function isConcreteOwnerName(name?: string | null): name is string {
  const clean = String(name || '').trim();
  return clean.length > 0 && !GENERIC_OWNER_NAMES.has(clean.toLocaleLowerCase());
}

const STALE_TRANSCRIBING_TAG_RE = /^(?:本机转写中|转写中|transcribing)$/iu;

function HighlightedText({ text, query }: { text: string; query: string }) {
  const term = query.trim();
  if (!term) return <>{text}</>;
  const lower = text.toLocaleLowerCase();
  const needle = term.toLocaleLowerCase();
  const parts: Array<{ value: string; match: boolean }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    const idx = lower.indexOf(needle, cursor);
    if (idx < 0) {
      parts.push({ value: text.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) parts.push({ value: text.slice(cursor, idx), match: false });
    parts.push({ value: text.slice(idx, idx + term.length), match: true });
    cursor = idx + term.length;
  }
  return (
    <>
      {parts.map((part, idx) =>
        part.match ? <mark key={idx}>{part.value}</mark> : <span key={idx}>{part.value}</span>,
      )}
    </>
  );
}

function resolveSeekPosition(
  segments: VoiceTimelineAudioSegment[],
  target: { startMs?: number; offsetSec?: number },
): { segmentIndex: number; offsetSec: number } {
  if (!segments.length) return { segmentIndex: 0, offsetSec: 0 };
  if (Number.isFinite(target.startMs)) {
    const ms = Number(target.startMs);
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (
        Number.isFinite(seg.startMs) &&
        Number.isFinite(seg.endMs) &&
        ms >= Number(seg.startMs) - 2000 &&
        ms <= Number(seg.endMs) + 2000
      ) {
        return { segmentIndex: i, offsetSec: Math.max(0, (ms - Number(seg.startMs)) / 1000) };
      }
    }
    // Nearest segment by startMs
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < segments.length; i += 1) {
      const segStart = Number(segments[i].startMs);
      if (!Number.isFinite(segStart)) continue;
      const dist = Math.abs(ms - segStart);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const baseStart = Number(segments[bestIdx].startMs);
    if (Number.isFinite(baseStart)) {
      return { segmentIndex: bestIdx, offsetSec: Math.max(0, (ms - baseStart) / 1000) };
    }
  }
  if (Number.isFinite(target.offsetSec)) {
    let remaining = Math.max(0, Number(target.offsetSec));
    for (let i = 0; i < segments.length; i += 1) {
      const dur = segments[i].durationSeconds || 0;
      if (dur <= 0 || remaining <= dur || i === segments.length - 1) {
        return { segmentIndex: i, offsetSec: remaining };
      }
      remaining -= dur;
    }
  }
  return { segmentIndex: 0, offsetSec: 0 };
}

function findActiveLineId(
  lines: VoiceTimelineLine[],
  segments: VoiceTimelineAudioSegment[],
  playback: VoicePlaybackState | null,
): string | null {
  if (!playback || !lines.length || !segments.length) return null;
  const seg = segments[playback.segmentIndex];
  if (!seg) return null;
  if (Number.isFinite(seg.startMs)) {
    const currentMs = Number(seg.startMs) + playback.currentSec * 1000;
    let activeId: string | null = null;
    for (const line of lines) {
      if (Number.isFinite(line.startMs) && Number(line.startMs) <= currentMs + 250) {
        activeId = line.id;
      }
    }
    return activeId;
  }
  let elapsedBefore = 0;
  for (let i = 0; i < playback.segmentIndex; i += 1) {
    elapsedBefore += segments[i]?.durationSeconds || 0;
  }
  const totalSec = elapsedBefore + playback.currentSec;
  let activeId: string | null = null;
  for (const line of lines) {
    if (Number.isFinite(line.offsetSec) && Number(line.offsetSec) <= totalSec + 0.8) {
      activeId = line.id;
    }
  }
  return activeId;
}

export function VoiceTimeline({
  data,
  presentation = 'desktop',
  onMobileBack,
  onCreateTask,
}: {
  data: Bootstrap;
  presentation?: 'desktop' | 'mobile';
  onMobileBack?: () => void;
  onCreateTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
  ) => void | Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<VoiceTimelineSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [detail, setDetail] = useState<VoiceTimelineEpisodeDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // List filters
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [personFilter, setPersonFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);

  // Detail state
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [visibleLineLimit, setVisibleLineLimit] = useState(200);
  const [detailScrolled, setDetailScrolled] = useState(false);
  const [savingTag, setSavingTag] = useState(false);
  const [savedStamp, setSavedStamp] = useState(0);
  const [toastMessage, setToastMessage] = useState('');
  const [focusSpeaker, setFocusSpeaker] = useState<string | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Player & dialogs
  const [seekTarget, setSeekTarget] = useState<VoiceSeekTarget | null>(null);
  const [playback, setPlayback] = useState<VoicePlaybackState | null>(null);
  const [audayDialogOpen, setAudayDialogOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'list' | 'detail'>('list');

  const detailScrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const detailCacheRef = useRef<Map<string, VoiceTimelineEpisodeDetail>>(new Map());
  const seekSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const programmaticScrollUntilRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(''), 2400);
  }, []);

  const { unlocked: privateUnlocked, setUnlocked: setPrivateUnlocked } = usePrivateUnlock();
  const { redacted, toggleRedacted } = useVaultRedact();
  const { status: vaultStatus } = useTwinVaultStatus(!data.profile.demo);
  const [vaultOwnerName, setVaultOwnerName] = useState<string>('');
  const [ftsHitIds, setFtsHitIds] = useState<Set<string> | null>(null);
  const filterIndicator = useSlidingIndicator(filterTab);
  const detailIndicator = useSlidingIndicator(detailTab);

  useEffect(() => {
    if (data.profile.demo || !vaultStatus?.connected) {
      setVaultOwnerName('');
      return;
    }
    let active = true;
    twinVaultApi
      .getOverview(redacted)
      .then(res => {
        if (!active) return;
        const candidate = String(res?.ownerName || '').trim();
        setVaultOwnerName(isConcreteOwnerName(candidate) ? candidate : '');
      })
      .catch(() => {
        if (active) setVaultOwnerName('');
      });
    return () => {
      active = false;
    };
  }, [data.profile.demo, vaultStatus?.connected, redacted]);

  const ownerName = useMemo(() => {
    if (redacted) return t('用户', 'Owner');
    if (isConcreteOwnerName(vaultOwnerName)) return vaultOwnerName;
    const selfOption = snapshot?.peopleOptions?.find(opt =>
      /^(?:本人|我|self|owner|me)$/iu.test(String(opt.hint || '').trim()),
    );
    if (selfOption && isConcreteOwnerName(selfOption.name)) return selfOption.name;
    if (!data.profile.demo && isConcreteOwnerName(data.profile.name)) {
      return data.profile.name.trim();
    }
    return '';
  }, [redacted, vaultOwnerName, snapshot?.peopleOptions, data.profile.demo, data.profile.name]);

  useEffect(() => {
    detailCacheRef.current.clear();
  }, [redacted]);

  const loadSnapshot = useCallback(
    async (preferredId?: string) => {
      setError('');
      try {
        const sp = new URLSearchParams();
        if (privateUnlocked) sp.set('includePrivate', '1');
        if (redacted) sp.set('redact', '1');
        const query = sp.size ? `?${sp}` : '';
        const next = await api<VoiceTimelineSnapshot>(`/voice-timeline${query}`);
        setSnapshot(next);
        const hashEpisode = readHashParam('episode');
        const targetId = preferredId || hashEpisode;
        setSelectedId(current => {
          if (targetId && next.episodes.some(ep => ep.id === targetId)) return targetId;
          if (current && next.episodes.some(ep => ep.id === current)) return current;
          return next.episodes[0]?.id || '';
        });
      } catch (err) {
        setError(messageOf(err));
      } finally {
        setLoading(false);
      }
    },
    [privateUnlocked, redacted],
  );

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    const onHash = () => {
      const target = readHashParam('episode');
      if (target) setSelectedId(target);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) {
      setFtsHitIds(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void twinVaultApi
        .searchVoice(q, { limit: 40, includePrivate: privateUnlocked, redact: redacted })
        .then(res => {
          if (!active) return;
          setFtsHitIds(new Set((res.hits || []).map(h => h.episodeId)));
        })
        .catch(() => {
          if (active) setFtsHitIds(null);
        });
    }, 240);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, privateUnlocked, redacted]);

  // Fetch episode detail whenever selectedId or redact state changes
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const cacheKey = `${selectedId}::${redacted ? '1' : '0'}`;
    const cached = detailCacheRef.current.get(cacheKey);
    if (cached) {
      setDetail(cached);
    }
    let cancelled = false;
    setDetailLoading(!cached);
    setConfirmDelete(false);
    setTranscriptQuery('');
    setOnlyMatches(false);
    setVisibleLineLimit(200);
    setSeekTarget(null);
    setPlayback(null);
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
      setDetailScrolled(false);
    }
    const epQuery = redacted ? '?redact=1' : '';
    void api<VoiceTimelineEpisodeDetail>(
      `/voice-timeline/episodes/${encodeURIComponent(selectedId)}${epQuery}`,
    )
      .then(result => {
        if (cancelled) return;
        detailCacheRef.current.set(cacheKey, result);
        setDetail(result);
        setDetailTab(result.highlights.length > 0 || result.summary ? 'overview' : 'transcript');
      })
      .catch(err => {
        if (!cancelled) setError(messageOf(err));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, redacted]);

  const episodes = snapshot?.episodes ?? [];
  const hasMemoEpisodes = useMemo(() => episodes.some(ep => ep.source === 'memo'), [episodes]);
  const pendingCount = useMemo(
    () => episodes.filter(ep => ep.status === 'pending').length,
    [episodes],
  );

  const filteredEpisodes = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return episodes.filter(ep => {
      if (filterTab === 'pending' && ep.status !== 'pending') return false;
      if (filterTab === 'auday' && ep.source !== 'auday') return false;
      if (
        filterTab === 'import' &&
        (hasMemoEpisodes ? ep.source !== 'memo' : ep.source !== 'import')
      )
        return false;
      if (personFilter && !ep.people.includes(personFilter)) return false;
      if (yearFilter && !ep.date.startsWith(yearFilter)) return false;
      if (!q) return true;
      if (ftsHitIds?.has(ep.id)) return true;
      const haystack = [
        ep.title,
        ep.summary,
        ep.date,
        ep.timeRange,
        ep.scene || '',
        ep.note || '',
        ...ep.people,
        ...ep.highlights.map(h => `${h.title} ${h.summary}`),
      ]
        .join(' ')
        .toLocaleLowerCase();
      return haystack.includes(q) || matchesZhQuery(q, ep.people, ep.title);
    });
  }, [episodes, filterTab, hasMemoEpisodes, personFilter, yearFilter, search, ftsHitIds]);

  const groupedDays = useMemo(() => {
    const groups: Array<{ date: string; episodes: VoiceTimelineEpisodeSummary[] }> = [];
    const byDate = new Map<string, VoiceTimelineEpisodeSummary[]>();
    for (const ep of filteredEpisodes) {
      if (!byDate.has(ep.date)) {
        const list: VoiceTimelineEpisodeSummary[] = [];
        byDate.set(ep.date, list);
        groups.push({ date: ep.date, episodes: list });
      }
      byDate.get(ep.date)!.push(ep);
    }
    return groups;
  }, [filteredEpisodes]);

  const currentIdx = useMemo(
    () => filteredEpisodes.findIndex(ep => ep.id === selectedId),
    [filteredEpisodes, selectedId],
  );

  const selectEpisode = useCallback((id: string) => {
    setSelectedId(id);
    setMobilePane('detail');
  }, []);

  const stepEpisode = useCallback(
    (delta: number) => {
      if (!filteredEpisodes.length) return;
      const base = currentIdx >= 0 ? currentIdx : 0;
      const nextIdx = Math.max(0, Math.min(filteredEpisodes.length - 1, base + delta));
      const target = filteredEpisodes[nextIdx];
      if (target) selectEpisode(target.id);
    },
    [filteredEpisodes, currentIdx, selectEpisode],
  );

  const jumpNextPending = useCallback(() => {
    const pool = filteredEpisodes.length ? filteredEpisodes : episodes;
    const pendingList = pool.filter(ep => ep.status === 'pending');
    if (!pendingList.length) return;
    const idx = pendingList.findIndex(ep => ep.id === selectedId);
    const next = pendingList[(idx + 1) % pendingList.length];
    if (next) selectEpisode(next.id);
  }, [filteredEpisodes, episodes, selectedId, selectEpisode]);

  // ArrowUp / ArrowDown navigation when not typing in an input
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (audayDialogOpen || importDialogOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        stepEpisode(-1);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        stepEpisode(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audayDialogOpen, importDialogOpen, stepEpisode]);

  const handleSaveAnnotation = useCallback(
    async (patch: VoiceAnnotationPatch, options?: { advanceNext?: boolean }) => {
      if (!detail) return;
      const nextPendingId = options?.advanceNext
        ? (() => {
            const pool = filteredEpisodes.length ? filteredEpisodes : episodes;
            const pendingList = pool.filter(ep => ep.status === 'pending' && ep.id !== detail.id);
            return pendingList[0]?.id || null;
          })()
        : null;
      setSavingTag(true);
      setError('');
      try {
        const updated = await write<VoiceTimelineEpisodeDetail>(
          `/voice-timeline/episodes/${encodeURIComponent(detail.id)}/annotation`,
          patch,
          'PUT',
        );
        detailCacheRef.current.set(updated.id, updated);
        setDetail(updated);
        setSavedStamp(Date.now());
        setSnapshot(prev => {
          if (!prev) return prev;
          const nextPeopleCatalog = Array.from(
            new Set([...prev.peopleCatalog, ...updated.people]),
          ).sort((a, b) => a.localeCompare(b, getLocale()));
          const existingMap = new Map(prev.peopleOptions.map(item => [item.name, item]));
          for (const p of updated.people) {
            if (!existingMap.has(p)) {
              existingMap.set(p, { name: p, aliases: [], hint: '', count: 1 });
            }
          }
          const nextQuick = Array.from(new Set([...updated.people, ...prev.quickPeople])).slice(
            0,
            7,
          );
          return {
            ...prev,
            peopleCatalog: nextPeopleCatalog,
            peopleOptions: [...existingMap.values()],
            quickPeople: nextQuick,
            episodes: prev.episodes.map(item =>
              item.id === updated.id
                ? {
                    ...item,
                    title: updated.title,
                    titleSource: updated.titleSource,
                    people: updated.people,
                    status: updated.status,
                    participantStatus: updated.participantStatus,
                    speakerNames: updated.speakerNames,
                    tags: updated.tags,
                    scene: updated.scene,
                    note: updated.note,
                  }
                : item,
            ),
          };
        });
        showToast(
          updated.participantStatus === 'solo'
            ? t('已标为独白', 'Marked as solo')
            : updated.participantStatus === 'ambient'
              ? t('已标为环境音', 'Marked as ambient')
              : updated.people.length
                ? t(`已保存：${updated.people.join('、')}`, `Saved: ${updated.people.join(', ')}`)
                : t('已保存标注', 'Saved'),
        );
        if (options?.advanceNext && nextPendingId) {
          selectEpisode(nextPendingId);
        }
      } catch (err) {
        setError(messageOf(err));
      } finally {
        setSavingTag(false);
      }
    },
    [detail, episodes, filteredEpisodes, selectEpisode, showToast],
  );

  const handleDeleteImported = useCallback(async () => {
    if (!detail || detail.source !== 'import') return;
    setDeleting(true);
    setError('');
    try {
      await write(`/voice-timeline/episodes/${encodeURIComponent(detail.id)}`, {}, 'DELETE');
      detailCacheRef.current.delete(detail.id);
      setConfirmDelete(false);
      setMobilePane('list');
      await loadSnapshot();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setDeleting(false);
    }
  }, [detail, loadSnapshot]);

  const handlePlayFrom = useCallback(
    (target: { startMs?: number; offsetSec?: number }) => {
      if (!detail?.audioSegments.length) return;
      const pos = resolveSeekPosition(detail.audioSegments, target);
      seekSeqRef.current += 1;
      setSeekTarget({
        seq: seekSeqRef.current,
        segmentIndex: pos.segmentIndex,
        offsetSec: pos.offsetSec,
        autoplay: true,
      });
    },
    [detail],
  );

  const jumpToHighlightLine = useCallback(
    (highlight: VoiceTimelineHighlight) => {
      if (!detail) return;
      setDetailTab('transcript');
      setOnlyMatches(false);
      const matchIndex = detail.lines.findIndex(line => {
        if (Number.isFinite(highlight.startMs) && Number.isFinite(line.startMs)) {
          return Number(line.startMs) >= Number(highlight.startMs) - 3000;
        }
        if (Number.isFinite(highlight.offsetSec) && Number.isFinite(line.offsetSec)) {
          return Number(line.offsetSec) >= Number(highlight.offsetSec) - 2;
        }
        return line.clock === highlight.start;
      });
      const targetIdx = matchIndex >= 0 ? matchIndex : 0;
      const matchLine = detail.lines[targetIdx];
      if (targetIdx >= visibleLineLimit) {
        setVisibleLineLimit(Math.max(200, targetIdx + 80));
      }
      window.requestAnimationFrame(() => {
        if (matchLine) {
          lineRefs.current.get(matchLine.id)?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      });
    },
    [detail, visibleLineLimit],
  );

  const sendToAssistant = useCallback(() => {
    if (!detail) return;
    const peopleStr = detail.people.length ? detail.people.join('、') : t('未标注', 'Untagged');
    const excerpts = detail.highlights.length
      ? detail.highlights
          .slice(0, 5)
          .map(item => `- [${item.start}] ${item.title}：${item.summary}`)
          .join('\n')
      : detail.lines
          .slice(0, 10)
          .map(line => `- [${line.clock}] ${line.speaker ? `${line.speaker}：` : ''}${line.text}`)
          .join('\n');
    const prompt = t(
      `请基于下面这场语音记录帮我梳理关键结论、待办事项与后续跟进建议：\n\n标题：${detail.title}\n日期：${detail.date}${detail.timeRange ? ` ${detail.timeRange}` : ''}\n参与人：${peopleStr}${detail.summary ? `\n摘要：${detail.summary}` : ''}\n\n重点摘录：\n${excerpts}`,
      `Please summarize key decisions, action items, and follow-ups from this voice recording:\n\nTitle: ${detail.title}\nDate: ${detail.date}${detail.timeRange ? ` ${detail.timeRange}` : ''}\nParticipants: ${peopleStr}${detail.summary ? `\nSummary: ${detail.summary}` : ''}\n\nKey excerpts:\n${excerpts}`,
    );
    void onCreateTask(prompt, []);
  }, [detail, onCreateTask]);

  const activeLineId = useMemo(
    () => (detail ? findActiveLineId(detail.lines, detail.audioSegments, playback) : null),
    [detail, playback],
  );

  const activeLineClock = useMemo(() => {
    if (!detail || !activeLineId) return '';
    return detail.lines.find(item => item.id === activeLineId)?.clock || '';
  }, [detail, activeLineId]);

  const speakerLabels = useMemo(() => {
    if (!detail) return [];
    const found: string[] = [];
    const seen = new Set<string>();
    for (const line of detail.lines) {
      const label = (line.speaker || '').trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      found.push(label);
      if (found.length >= 16) break;
    }
    return found;
  }, [detail]);

  const transcriptClues = useMemo(() => {
    if (!detail || !snapshot?.peopleOptions?.length || !detail.lines.length) return [];
    const fullText = detail.lines.map(l => l.text).join('\n');
    const clues: Array<{ name: string; term: string; hits: number }> = [];
    for (const person of snapshot.peopleOptions) {
      const terms = [person.name, ...person.aliases].filter(term => term.length >= 2);
      let bestTerm = '';
      let totalHits = 0;
      for (const term of terms) {
        const parts = fullText.split(term);
        const count = parts.length - 1;
        if (count > 0) {
          totalHits += count;
          if (!bestTerm) bestTerm = term;
        }
      }
      if (totalHits > 0 && bestTerm) {
        clues.push({ name: person.name, term: bestTerm, hits: totalHits });
      }
    }
    clues.sort((a, b) => b.hits - a.hits);
    return clues.slice(0, 8);
  }, [detail, snapshot?.peopleOptions]);

  const scrollToActiveLine = useCallback((lineId: string | null, smooth = true) => {
    if (!lineId) return;
    const el = lineRefs.current.get(lineId);
    const container = detailScrollRef.current;
    if (!el || !container) return;
    const scRect = container.getBoundingClientRect();
    const rRect = el.getBoundingClientRect();
    const desiredOffset = Math.max(96, Math.round(scRect.height * 0.34));
    const nextTop = Math.max(0, container.scrollTop + (rRect.top - scRect.top) - desiredOffset);
    programmaticScrollUntilRef.current = Date.now() + 560;
    container.scrollTo({ top: nextTop, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Auto-follow active line inside transcript (both while playing and when scrubbing/switching segments)
  useEffect(() => {
    if (!activeLineId || detailTab !== 'transcript' || !autoFollow) return;
    const el = lineRefs.current.get(activeLineId);
    const container = detailScrollRef.current;
    if (!el || !container) return;
    const scRect = container.getBoundingClientRect();
    const rRect = el.getBoundingClientRect();
    const inComfortZone = rRect.top >= scRect.top + 76 && rRect.bottom <= scRect.bottom - 130;
    if (!inComfortZone) {
      scrollToActiveLine(activeLineId, true);
    }
  }, [activeLineId, autoFollow, detailTab, playback?.playing, scrollToActiveLine]);

  const transcriptMatchCount = useMemo(() => {
    const q = transcriptQuery.trim().toLocaleLowerCase();
    if (!q || !detail) return 0;
    return detail.lines.filter(line => {
      const displaySpeaker =
        (line.speaker && detail.speakerNames?.[line.speaker]) || line.speaker || '';
      return (
        line.text.toLocaleLowerCase().includes(q) ||
        displaySpeaker.toLocaleLowerCase().includes(q) ||
        (line.speaker || '').toLocaleLowerCase().includes(q)
      );
    }).length;
  }, [detail, transcriptQuery]);

  const visibleLines = useMemo(() => {
    if (!detail) return [];
    const q = transcriptQuery.trim().toLocaleLowerCase();
    if (!q || !onlyMatches) return detail.lines;
    return detail.lines.filter(line => {
      const displaySpeaker =
        (line.speaker && detail.speakerNames?.[line.speaker]) || line.speaker || '';
      return (
        line.text.toLocaleLowerCase().includes(q) ||
        displaySpeaker.toLocaleLowerCase().includes(q) ||
        (line.speaker || '').toLocaleLowerCase().includes(q)
      );
    });
  }, [detail, transcriptQuery, onlyMatches]);

  const sanitizedDetail = useMemo(() => {
    if (!detail) return null;
    if (!detail.lines.length || !detail.tags?.length) return detail;
    const filteredTags = detail.tags.filter(tag => !STALE_TRANSCRIBING_TAG_RE.test(tag.trim()));
    if (filteredTags.length === detail.tags.length) return detail;
    return { ...detail, tags: filteredTags };
  }, [detail]);

  const visibleSlice = useMemo(
    () => visibleLines.slice(0, visibleLineLimit),
    [visibleLines, visibleLineLimit],
  );

  const hasVisibleSpeakers = useMemo(
    () =>
      visibleSlice.some(line =>
        Boolean((line.speaker && detail?.speakerNames?.[line.speaker]) || line.speaker),
      ),
    [visibleSlice, detail?.speakerNames],
  );

  const namedSpeakerRank = useMemo(() => {
    const map = new Map<string, number>();
    let rank = 0;
    for (const line of visibleSlice) {
      const resolved = (
        (line.speaker && detail?.speakerNames?.[line.speaker]) ||
        line.speaker ||
        ''
      ).trim();
      if (!resolved || isPlaceholderSpeakerLabel(resolved)) continue;
      if (!map.has(resolved)) {
        map.set(resolved, rank);
        rank += 1;
      }
    }
    return map;
  }, [visibleSlice, detail?.speakerNames]);

  const hasActiveFacetFilter = Boolean(personFilter || yearFilter);

  if (loading && !snapshot) {
    return (
      <div className="vt-loading">
        <Busy label={t('正在读取语音时间线……', 'Loading voice timeline…')} />
      </div>
    );
  }

  return (
    <div
      className={`vt-workspace${presentation === 'mobile' ? ' is-mobile' : ''}`}
      data-mobile-view={mobilePane}
    >
      <aside className="vt-list-pane" aria-label={t('语音时间线列表', 'Voice timeline list')}>
        <header className="vt-list-header">
          <div className="vt-list-title">
            {presentation !== 'mobile' && mobilePane === 'list' && <PageNavigation />}
            {presentation === 'mobile' && onMobileBack && (
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                uniform
                aria-label={t('返回', 'Back')}
                onClick={onMobileBack}
              >
                <ArrowLeft />
              </Button>
            )}
            <h1>{t('语音时间线', 'Voice timeline')}</h1>
          </div>
          <div className="vt-list-tools">
            <button
              type="button"
              className={`vt-glass-icon-btn lg-surface${redacted ? ' is-active' : ''}`}
              aria-pressed={redacted}
              aria-label={
                redacted
                  ? t('关闭全局脱敏', 'Turn off Global Redact')
                  : t('开启全局脱敏', 'Turn on Global Redact')
              }
              title={
                redacted
                  ? t('全局脱敏已开启（点击关闭）', 'Global Redact on (click to turn off)')
                  : t('开启全局脱敏', 'Enable Global Redact')
              }
              onClick={toggleRedacted}
            >
              {redacted ? <ShieldLock aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={`vt-glass-icon-btn lg-surface${hasActiveFacetFilter || filterPopoverOpen ? ' is-active' : ''}`}
              aria-label={t('按人物与年份筛选', 'Filter by person and year')}
              aria-expanded={filterPopoverOpen}
              onClick={() => setFilterPopoverOpen(open => !open)}
            >
              <Filter />
              {hasActiveFacetFilter && <span className="vt-btn-dot" aria-hidden="true" />}
            </button>
            {(Boolean(snapshot?.config.hiddenPrivateCount) || privateUnlocked) && (
              <button
                type="button"
                className={`vt-glass-icon-btn lg-surface${privateUnlocked ? ' is-active' : ''}`}
                title={
                  privateUnlocked
                    ? t('私密片段已解锁（点击重新隐藏）', 'Private unlocked (click to lock)')
                    : t(
                        `已隐藏 ${snapshot?.config.hiddenPrivateCount ?? 0} 条私密片段（点击临时解锁）`,
                        `${snapshot?.config.hiddenPrivateCount ?? 0} private hidden (click to unlock)`,
                      )
                }
                aria-pressed={privateUnlocked}
                aria-label={
                  privateUnlocked
                    ? t('重新隐藏私密片段', 'Lock private recordings')
                    : t('解锁私密片段', 'Unlock private recordings')
                }
                onClick={() => setPrivateUnlocked(!privateUnlocked)}
              >
                <Lock aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="vt-glass-icon-btn lg-surface"
              aria-label={t('导入录音或转写', 'Import recording')}
              onClick={() => setImportDialogOpen(true)}
            >
              <FileUpload />
            </button>
            <button
              type="button"
              className="vt-glass-icon-btn lg-surface"
              aria-label={t('Auday 本地连接设置', 'Auday local settings')}
              onClick={() => setAudayDialogOpen(true)}
            >
              <SettingsSlider />
              {snapshot?.config.audayAvailable && (
                <span className="vt-btn-dot is-connected" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {filterPopoverOpen && (
          <div className="vt-filter-popover" role="region" aria-label={t('高级筛选', 'Filters')}>
            <div className="vt-filter-group">
              <span className="vt-filter-label">{t('按人物', 'Person')}</span>
              <div className="vt-filter-chips">
                <button
                  type="button"
                  className={`vt-filter-chip${!personFilter ? ' is-active' : ''}`}
                  onClick={() => setPersonFilter('')}
                >
                  {t('全部', 'All')}
                </button>
                {(snapshot?.peopleCatalog ?? []).slice(0, 14).map(name => (
                  <button
                    key={name}
                    type="button"
                    className={`vt-filter-chip${personFilter === name ? ' is-active' : ''}`}
                    onClick={() => setPersonFilter(current => (current === name ? '' : name))}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
            {(snapshot?.years.length ?? 0) > 0 && (
              <div className="vt-filter-group">
                <span className="vt-filter-label">{t('按年份', 'Year')}</span>
                <div className="vt-filter-chips">
                  <button
                    type="button"
                    className={`vt-filter-chip${!yearFilter ? ' is-active' : ''}`}
                    onClick={() => setYearFilter('')}
                  >
                    {t('全部', 'All')}
                  </button>
                  {snapshot?.years.map(year => (
                    <button
                      key={year}
                      type="button"
                      className={`vt-filter-chip${yearFilter === year ? ' is-active' : ''}`}
                      onClick={() => setYearFilter(current => (current === year ? '' : year))}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="vt-filter-footer">
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                disabled={!hasActiveFacetFilter}
                onClick={() => {
                  setPersonFilter('');
                  setYearFilter('');
                }}
              >
                {t('重置筛选', 'Reset')}
              </Button>
              <Button
                color="secondary"
                variant="soft"
                size="sm"
                onClick={() => setFilterPopoverOpen(false)}
              >
                {t('完成', 'Done')}
              </Button>
            </div>
          </div>
        )}

        <div className="vt-search-wrap">
          <Search className="vt-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="vt-search-input"
            value={search}
            placeholder={t('搜索标题、正文、人物…', 'Search titles, transcripts, people…')}
            aria-label={t('搜索语音时间线', 'Search voice timeline')}
            onChange={event => setSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              className="vt-search-clear"
              aria-label={t('清空搜索', 'Clear search')}
              onClick={() => setSearch('')}
            >
              <CloseBold />
            </button>
          )}
        </div>

        <div
          ref={filterIndicator.containerRef}
          className="vt-segmented"
          role="tablist"
          aria-label={t('记录来源筛选', 'Filter recordings')}
        >
          <span className="vt-segmented-indicator" {...filterIndicator.indicatorProps} />
          {(
            [
              { id: 'all', label: t('全部', 'All'), dot: false },
              {
                id: 'pending',
                label: t('待标', 'Untagged'),
                dot: pendingCount > 0,
                title: pendingCount
                  ? t(`待标 ${pendingCount} 场`, `${pendingCount} untagged`)
                  : undefined,
              },
              { id: 'auday', label: 'Auday', dot: false },
              {
                id: 'import',
                label: hasMemoEpisodes ? t('备忘录', 'Memos') : t('导入', 'Import'),
                dot: false,
              },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filterTab === tab.id}
              title={'title' in tab ? tab.title : undefined}
              className={`vt-segmented-tab${filterTab === tab.id ? ' is-active' : ''}`}
              onClick={() => setFilterTab(tab.id)}
            >
              {tab.dot && <span className="vt-seg-dot" aria-hidden="true" />}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {hasActiveFacetFilter && (
          <div className="vt-active-filters">
            {personFilter && (
              <button type="button" className="vt-active-chip" onClick={() => setPersonFilter('')}>
                <span>{personFilter}</span>
                <CloseBold aria-hidden="true" />
              </button>
            )}
            {yearFilter && (
              <button type="button" className="vt-active-chip" onClick={() => setYearFilter('')}>
                <span>{yearFilter}</span>
                <CloseBold aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="vt-reset-link"
              onClick={() => {
                setPersonFilter('');
                setYearFilter('');
              }}
            >
              {t('重置', 'Reset')}
            </button>
          </div>
        )}

        <ErrorNotice error={error} />

        <div className="vt-day-list">
          {groupedDays.length === 0 ? (
            <div className="vt-empty-list">
              <Empty
                title={
                  episodes.length
                    ? t('无匹配记录', 'No matching recordings')
                    : t('暂无语音记录', 'No voice recordings yet')
                }
                description={
                  episodes.length
                    ? t('请调整关键词或筛选条件。', 'Adjust keywords or clear filters.')
                    : t(
                        '连接本机 Auday 语音库，或直接导入录音与转写文件。',
                        'Connect your local Auday library or import audio and transcripts.',
                      )
                }
              />
              {episodes.length === 0 && (
                <div className="vt-empty-actions">
                  <Button color="primary" size="sm" onClick={() => setImportDialogOpen(true)}>
                    <FileUpload aria-hidden="true" />
                    {t('导入录音', 'Import recording')}
                  </Button>
                  <Button
                    color="secondary"
                    variant="outline"
                    size="sm"
                    onClick={() => setAudayDialogOpen(true)}
                  >
                    {t('连接 Auday', 'Connect Auday')}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            groupedDays.map(group => (
              <section key={group.date} className="vt-day-group">
                <div className="vt-day-heading">
                  <span className="vt-day-date">{formatDayHeading(group.date)}</span>
                </div>
                <div className="vt-episode-stack">
                  {group.episodes.map(ep => {
                    const active = ep.id === selectedId;
                    const startClock = (ep.timeRange || '').split(/[–—-]/u)[0]?.trim() || ep.date;
                    const whoLabel = ep.people.length
                      ? ep.people.join('、')
                      : ep.participantStatus === 'solo'
                        ? t('独白', 'Solo')
                        : ep.participantStatus === 'ambient'
                          ? t('环境音', 'Ambient')
                          : '';
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        className={`vt-episode-card${active ? ' is-active' : ''}`}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => selectEpisode(ep.id)}
                      >
                        <div className="vt-episode-title">{ep.title}</div>
                        <div className="vt-episode-footer">
                          <span className="vt-foot-left">
                            {ep.status === 'pending' && (
                              <span
                                className="vt-pending-dot"
                                title={t('待标注人物', 'Pending participant tags')}
                              />
                            )}
                            <span className="vt-foot-clock">{startClock}</span>
                            {whoLabel && <span className="vt-foot-who">{whoLabel}</span>}
                          </span>
                          {ep.durationLabel && (
                            <span className="vt-foot-dur">{ep.durationLabel}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </aside>

      <section className="vt-detail-pane" aria-label={t('语音记录详情', 'Recording details')}>
        {!detail ? (
          <div className="vt-detail-empty">
            {detailLoading ? (
              <Busy label={t('正在加载语音详情……', 'Loading recording…')} />
            ) : (
              <Empty
                title={t('选择一条语音记录', 'Select a voice recording')}
                description={t(
                  '从左侧选择任意场次，即可回听录音、标注人物、搜索转写或带入对话。',
                  'Pick an episode on the left to listen, tag participants, search transcripts, or send to chat.',
                )}
              />
            )}
          </div>
        ) : (
          <>
            <header className="vt-detail-topbar">
              <div className="vt-detail-topbar-left">
                <button
                  type="button"
                  className="vt-mobile-back vt-glass-icon-btn"
                  aria-label={t('返回列表', 'Back to list')}
                  onClick={() => setMobilePane('list')}
                >
                  <ArrowLeft />
                </button>
                <div className={`vt-meta-capsule lg-surface${detailScrolled ? ' is-tucked' : ''}`}>
                  <span className="vt-meta-text">
                    <span className="vt-meta-strong">{formatDayHeading(detail.date)}</span>
                    {detail.timeRange && <span className="vt-meta-muted">{detail.timeRange}</span>}
                    {detail.durationLabel && (
                      <span className="vt-meta-muted">{detail.durationLabel}</span>
                    )}
                    <span className="vt-meta-muted">{sourceLabel(detail.source)}</span>
                  </span>
                  <span className="vt-meta-tuck-sep" aria-hidden="true" />
                  <span className="vt-meta-tuck">{detail.title}</span>
                </div>
              </div>

              <div className="vt-detail-topbar-actions">
                <VaultRedactToggle
                  compact
                  useBasePillClass={false}
                  className="vt-glass-action lg-surface"
                />
                <button
                  type="button"
                  className="vt-glass-action lg-surface"
                  onClick={sendToAssistant}
                >
                  <Chat aria-hidden="true" />
                  <span>{t('带入对话', 'Send to chat')}</span>
                </button>
                {pendingCount > 0 && (
                  <button
                    type="button"
                    className="vt-glass-action vt-next-pending-btn lg-surface"
                    onClick={jumpNextPending}
                  >
                    {t('下一场待标', 'Next untagged')}
                  </button>
                )}
                <div
                  className="vt-stepper lg-surface"
                  role="group"
                  aria-label={t('切换场次', 'Step episodes')}
                >
                  <button
                    type="button"
                    className="vt-stepper-btn"
                    aria-label={t('上一场', 'Previous episode')}
                    disabled={currentIdx <= 0}
                    onClick={() => stepEpisode(-1)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    className="vt-stepper-btn"
                    aria-label={t('下一场', 'Next episode')}
                    disabled={currentIdx < 0 || currentIdx >= filteredEpisodes.length - 1}
                    onClick={() => stepEpisode(1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </div>
            </header>

            <div
              ref={detailScrollRef}
              className="vt-detail-scroll"
              onScroll={event => {
                const nextScrolled = event.currentTarget.scrollTop > 56;
                if (nextScrolled !== detailScrolled) setDetailScrolled(nextScrolled);
                if (
                  Date.now() >= programmaticScrollUntilRef.current &&
                  activeLineId &&
                  detailTab === 'transcript'
                ) {
                  const el = lineRefs.current.get(activeLineId);
                  if (el) {
                    const scRect = event.currentTarget.getBoundingClientRect();
                    const rRect = el.getBoundingClientRect();
                    const inZone =
                      rRect.top >= scRect.top + 76 && rRect.bottom <= scRect.bottom - 130;
                    if (!inZone && autoFollow) setAutoFollow(false);
                    else if (inZone && !autoFollow) setAutoFollow(true);
                  }
                }
              }}
            >
              <div key={detail.id} className="vt-detail-inner pane-stage-enter">
                <div className="vt-detail-heading">
                  <div className="vt-detail-title-row">
                    <h2>{detail.title}</h2>
                    {detail.source === 'import' && (
                      <div className="vt-delete-wrap">
                        {confirmDelete ? (
                          <>
                            <Button
                              color="danger"
                              variant="solid"
                              size="sm"
                              loading={deleting}
                              onClick={() => void handleDeleteImported()}
                            >
                              {t('确认删除', 'Confirm delete')}
                            </Button>
                            <Button
                              color="secondary"
                              variant="ghost"
                              size="sm"
                              disabled={deleting}
                              onClick={() => setConfirmDelete(false)}
                            >
                              {t('取消', 'Cancel')}
                            </Button>
                          </>
                        ) : (
                          <Button
                            color="secondary"
                            variant="ghost"
                            size="sm"
                            aria-label={t('删除导入记录', 'Delete imported recording')}
                            onClick={() => setConfirmDelete(true)}
                          >
                            <Trash aria-hidden="true" />
                            <span>{t('删除', 'Delete')}</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {sanitizedDetail && (
                  <VoiceParticipantEditor
                    episode={sanitizedDetail}
                    ownerName={ownerName}
                    peopleOptions={snapshot?.peopleOptions ?? []}
                    quickPeople={snapshot?.quickPeople ?? []}
                    speakerLabels={speakerLabels}
                    focusSpeaker={focusSpeaker}
                    hasNextPending={pendingCount > (detail.status === 'pending' ? 1 : 0)}
                    saving={savingTag}
                    savedStamp={savedStamp}
                    onClearFocusSpeaker={() => setFocusSpeaker(null)}
                    onFilterPerson={name => {
                      setPersonFilter(name);
                      setMobilePane('list');
                    }}
                    onSave={handleSaveAnnotation}
                  />
                )}

                <div className="vt-detail-tabs-row">
                  <div
                    ref={detailIndicator.containerRef}
                    className="vt-detail-tabs"
                    role="tablist"
                    aria-label={t('内容视图', 'Episode view')}
                  >
                    <span className="vt-detail-tab-indicator" {...detailIndicator.indicatorProps} />
                    <button
                      type="button"
                      role="tab"
                      aria-selected={detailTab === 'overview'}
                      className={`vt-detail-tab${detailTab === 'overview' ? ' is-active' : ''}`}
                      onClick={() => setDetailTab('overview')}
                    >
                      <span>{t('概览', 'Overview')}</span>
                      {detail.highlights.length > 0 && (
                        <span className="vt-tab-count">{detail.highlights.length}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={detailTab === 'transcript'}
                      className={`vt-detail-tab${detailTab === 'transcript' ? ' is-active' : ''}`}
                      onClick={() => setDetailTab('transcript')}
                    >
                      <span>{t('完整转写', 'Transcript')}</span>
                      <span className="vt-tab-count">{detail.lines.length}</span>
                    </button>
                  </div>
                  <Button
                    color="secondary"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      detailCacheRef.current.clear();
                      void loadSnapshot(detail.id);
                    }}
                  >
                    <Reload aria-hidden="true" />
                    <span>{t('刷新', 'Refresh')}</span>
                  </Button>
                </div>

                {detailTab === 'overview' ? (
                  <div className="vt-overview-panel">
                    {detail.summary && (
                      <section className="vt-summary-card">
                        <p>{detail.summary}</p>
                      </section>
                    )}

                    {detail.dailySummary && (
                      <section className="vt-daily-callout">
                        <span className="vt-daily-callout-label">
                          {t('当日语音回顾', 'Daily recap')}
                        </span>
                        <p>{detail.dailySummary}</p>
                      </section>
                    )}

                    {detail.highlights.length > 0 ? (
                      <section className="vt-highlights-section">
                        <h3>{t('话题章节', 'Topic chapters')}</h3>
                        <div className="vt-highlights-list">
                          {detail.highlights.map(item => (
                            <article key={item.id} className="vt-highlight-row">
                              <button
                                type="button"
                                className="vt-highlight-body"
                                onClick={() => jumpToHighlightLine(item)}
                              >
                                <span className="vt-highlight-clock">{item.start}</span>
                                <div className="vt-highlight-copy">
                                  <h4>{item.title}</h4>
                                  <p>{item.summary}</p>
                                </div>
                              </button>
                              <div className="vt-highlight-actions">
                                {detail.audioSegments.length > 0 && (
                                  <button
                                    type="button"
                                    className="vt-highlight-play"
                                    aria-label={t(
                                      `从 ${item.start} 开始播放`,
                                      `Play from ${item.start}`,
                                    )}
                                    onClick={() =>
                                      handlePlayFrom({
                                        startMs: item.startMs,
                                        offsetSec: item.offsetSec,
                                      })
                                    }
                                  >
                                    <PlayTriangle />
                                  </button>
                                )}
                                <span className="vt-highlight-chevron" aria-hidden="true">
                                  <ChevronRight />
                                </span>
                              </div>
                            </article>
                          ))}
                        </div>
                      </section>
                    ) : (
                      !detail.summary && (
                        <Empty
                          title={t('暂无结构化章节', 'No chapters yet')}
                          description={t(
                            '切换到「完整转写」查看逐句记录并点击任意时间戳回听。',
                            'Switch to Transcript to read line by line and jump to any timestamp.',
                          )}
                        />
                      )
                    )}
                  </div>
                ) : (
                  <div className="vt-transcript-panel">
                    <div className="vt-transcript-toolbar">
                      <div className="vt-transcript-search">
                        <Input
                          size="sm"
                          value={transcriptQuery}
                          placeholder={t('在转写中搜索关键词…', 'Search transcript…')}
                          onChange={event => {
                            setTranscriptQuery(event.target.value);
                            if (!event.target.value.trim()) setOnlyMatches(false);
                          }}
                        />
                      </div>
                      <div className="vt-transcript-actions">
                        <span className="vt-match-count">
                          {transcriptQuery.trim()
                            ? t(`${transcriptMatchCount} 处命中`, `${transcriptMatchCount} matches`)
                            : t(`${detail.charCount} 字`, `${detail.charCount} chars`)}
                        </span>
                        {transcriptQuery.trim() && (
                          <Button
                            color="secondary"
                            variant={onlyMatches ? 'soft' : 'outline'}
                            size="sm"
                            onClick={() => setOnlyMatches(v => !v)}
                          >
                            {t('仅看命中', 'Matches only')}
                          </Button>
                        )}
                        {activeLineId && (
                          <Button
                            color="secondary"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              lineRefs.current.get(activeLineId)?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'center',
                              })
                            }
                          >
                            {t('定位当前播放', 'Locate playing')}
                          </Button>
                        )}
                      </div>
                    </div>

                    {transcriptClues.length > 0 && (
                      <div
                        className="vt-clues-bar"
                        aria-label={t('文中提到的人物', 'Mentioned in transcript')}
                      >
                        <span className="vt-clues-label">{t('文中提到', 'Mentioned')}</span>
                        {transcriptClues.map(clue => {
                          const alreadyTagged = detail.people.includes(clue.name);
                          return (
                            <span key={clue.name} className="vt-clue-chip">
                              <button
                                type="button"
                                className="vt-clue-find"
                                onClick={() => {
                                  setTranscriptQuery(clue.term);
                                  setOnlyMatches(true);
                                }}
                              >
                                <span>{clue.name}</span>
                                <span className="vt-clue-hits">{clue.hits}</span>
                              </button>
                              {!alreadyTagged && (
                                <button
                                  type="button"
                                  className="vt-clue-add"
                                  title={t(`添加 ${clue.name} 为参与人`, `Tag ${clue.name}`)}
                                  aria-label={t(`添加 ${clue.name} 为参与人`, `Tag ${clue.name}`)}
                                  disabled={savingTag}
                                  onClick={() =>
                                    void handleSaveAnnotation({
                                      people: [...detail.people, clue.name],
                                      participantStatus: 'confirmed',
                                      speakerNames: detail.speakerNames,
                                      tags: detail.tags,
                                      scene: detail.scene,
                                      note: detail.note,
                                    })
                                  }
                                >
                                  +
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {visibleLines.length === 0 ? (
                      <Empty
                        title={
                          transcriptQuery.trim()
                            ? t('转写中未找到匹配内容', 'No matches in transcript')
                            : t('暂无转写文本', 'No transcript lines')
                        }
                      />
                    ) : (
                      <div
                        className={`vt-lines-list${hasVisibleSpeakers ? ' has-speakers' : ''}${activeLineId ? ' has-live' : ''}${playback?.playing ? ' is-audio-playing' : ''}`}
                      >
                        {visibleSlice.map((line, idx) => {
                          const isPlayingLine = activeLineId === line.id;
                          const displaySpeaker = (
                            (line.speaker && detail.speakerNames?.[line.speaker]) ||
                            line.speaker ||
                            ''
                          ).trim();
                          const prevLine = idx > 0 ? visibleSlice[idx - 1] : null;
                          const prevSpeaker = prevLine
                            ? (
                                (prevLine.speaker && detail.speakerNames?.[prevLine.speaker]) ||
                                prevLine.speaker ||
                                ''
                              ).trim()
                            : '';
                          const isNewTurn =
                            hasVisibleSpeakers && (idx === 0 || displaySpeaker !== prevSpeaker);
                          const isContinuation = hasVisibleSpeakers && !isNewTurn;
                          const unassigned =
                            Boolean(displaySpeaker) && isPlaceholderSpeakerLabel(displaySpeaker);
                          const pillText = displaySpeaker
                            ? formatSpeakerPillText(displaySpeaker)
                            : '';
                          const speakerTone = unassigned
                            ? 'is-unassigned'
                            : (namedSpeakerRank.get(displaySpeaker) ?? 1) === 0
                              ? 'is-primary'
                              : 'is-secondary';
                          return (
                            <div
                              key={line.id}
                              ref={node => {
                                if (node) lineRefs.current.set(line.id, node);
                                else lineRefs.current.delete(line.id);
                              }}
                              className={`vt-line-row${isNewTurn ? ' is-turn-start' : ''}${isContinuation ? ' is-turn-cont' : ''}${isPlayingLine ? ' is-playing' : ''}${detail.audioSegments.length ? ' is-playable' : ''}`}
                              onClick={() => {
                                const sel = window.getSelection?.();
                                if (sel && sel.toString().trim().length > 0) return;
                                if (detail.audioSegments.length) {
                                  setAutoFollow(true);
                                  handlePlayFrom({
                                    startMs: line.startMs,
                                    offsetSec: line.offsetSec,
                                  });
                                }
                              }}
                            >
                              <span className="vt-line-clock">
                                <span className="vt-tx-eq" aria-hidden="true">
                                  <i />
                                  <i />
                                  <i />
                                </span>
                                <span>{line.clock}</span>
                              </span>
                              {hasVisibleSpeakers && (
                                <span className="vt-line-speaker-cell">
                                  {line.speaker && pillText ? (
                                    <button
                                      type="button"
                                      className={`vt-line-speaker-pill ${speakerTone}${isContinuation ? ' is-continuation' : ''}`}
                                      title={
                                        unassigned
                                          ? t('点击标注说话人', 'Click to assign speaker')
                                          : t(
                                              `点击修改「${displaySpeaker}」的标注`,
                                              `Click to reassign ${displaySpeaker}`,
                                            )
                                      }
                                      onClick={event => {
                                        event.stopPropagation();
                                        setFocusSpeaker(line.speaker || null);
                                        detailScrollRef.current?.scrollTo({
                                          top: 0,
                                          behavior: 'smooth',
                                        });
                                      }}
                                    >
                                      {pillText}
                                    </button>
                                  ) : null}
                                </span>
                              )}
                              <div className="vt-line-content">
                                <p className="vt-line-text">
                                  <HighlightedText text={line.text} query={transcriptQuery} />
                                </p>
                              </div>
                            </div>
                          );
                        })}
                        {visibleLines.length > visibleLineLimit && (
                          <div className="vt-lines-more">
                            <Button
                              color="secondary"
                              variant="outline"
                              size="sm"
                              onClick={() => setVisibleLineLimit(n => n + 250)}
                            >
                              {t(
                                `加载更多（剩余 ${visibleLines.length - visibleLineLimit} 句）`,
                                `Load more (${visibleLines.length - visibleLineLimit} remaining)`,
                              )}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {detail.audioSegments.length > 0 && !redacted && (
              <>
                {((detailTab === 'overview' && playback?.playing) ||
                  (detailTab === 'transcript' && activeLineId && !autoFollow)) && (
                  <button
                    type="button"
                    className={`vt-sync-pill lg-surface${playback?.playing ? ' is-live' : ''}`}
                    onClick={() => {
                      setAutoFollow(true);
                      if (detailTab !== 'transcript') {
                        setDetailTab('transcript');
                        window.requestAnimationFrame(() => scrollToActiveLine(activeLineId, true));
                      } else {
                        scrollToActiveLine(activeLineId, true);
                      }
                    }}
                  >
                    <span className="vt-sync-dot" aria-hidden="true" />
                    <span>
                      {activeLineClock
                        ? t(`回到 ${activeLineClock}`, `Jump to ${activeLineClock}`)
                        : t('回到播放位置', 'Back to playing')}
                    </span>
                  </button>
                )}
                <VoiceAudioPlayer
                  episodeId={detail.id}
                  segments={detail.audioSegments}
                  seekTarget={seekTarget}
                  onPlaybackChange={setPlayback}
                />
              </>
            )}
            {detail.audioSegments.length > 0 && redacted && (
              <div className="vault-redact-audio-note" role="status">
                {t(
                  '全局脱敏已开启，音频播放已暂停',
                  'Audio playback paused while Redact is active',
                )}
              </div>
            )}
            {toastMessage && (
              <div className="vt-toast lg-surface" role="status" aria-live="polite">
                {toastMessage}
              </div>
            )}
          </>
        )}
      </section>

      {audayDialogOpen && snapshot && (
        <AudayConfigDialog
          config={snapshot.config}
          isDemo={Boolean(data.profile.demo)}
          onClose={() => setAudayDialogOpen(false)}
          onUpdated={next => {
            detailCacheRef.current.clear();
            setSnapshot(next);
            setSelectedId(next.episodes[0]?.id || '');
          }}
        />
      )}

      {importDialogOpen && (
        <VoiceImportDialog
          onClose={() => setImportDialogOpen(false)}
          onImported={async created => {
            detailCacheRef.current.set(created.id, created);
            await loadSnapshot(created.id);
            setDetail(created);
            setMobilePane('detail');
          }}
        />
      )}
    </div>
  );
}
