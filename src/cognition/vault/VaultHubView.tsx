import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRotateCw,
  Chat,
  ChatCompose,
  Check,
  ChevronRight,
  Document,
  Images,
  Lock,
  Search,
  SettingsSlider,
  ShieldCheck,
  ShieldLock,
  Sparkles,
  Users,
  Voice5BarsSoundwave,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type {
  TwinVaultPhotoItem,
  TwinVaultSearchResponse,
  TwinVaultTodosResponse,
  TwinVaultTodoItem,
} from '../../../shared/contracts';
import type {
  TwinVaultStatusExtended,
  TwinVaultTimelineFeedEnriched,
} from '../../../shared/twin-vault-apple';
import { Busy, Dialog, Empty, ErrorNotice, when } from '../../components';
import { t, useLocale } from '../../i18n';
import { MaterialGallery, type MaterialGalleryItem } from '../MaterialGallery';
import { TwinPortrait } from '../TwinPortrait';
import '../twin-building.css';
import { ApplePrivacyAuditCard } from './ApplePrivacyAuditCard';
import {
  getVaultMode,
  navigateToVaultConversation,
  navigateToVaultPerson,
  navigateToVaultVoiceEpisode,
  twinVaultApi,
  usePrivateUnlock,
} from './useTwinVault';
import { VaultDocumentModal } from './VaultDocumentModal';
import { VaultPhotoGrid, VaultPhotoLightbox } from './VaultPhotoLightbox';
import {
  VaultRedactToggle,
  localizeRedactedLabel,
  redactPhotoItems,
  useVaultRedact,
} from './VaultRedactContext';
import { VaultSettingsCard } from './VaultSettingsCard';
import './VaultStyles.css';

interface LightboxState {
  photos: TwinVaultPhotoItem[];
  index: number;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 10_000).toFixed(0)}万`;
  if (n >= 100_000) return `${(n / 10_000).toFixed(1)}万`;
  return n.toLocaleString();
}

export function VaultHubView({
  status,
  onRefreshStatus,
  onCreateTask,
}: {
  status: TwinVaultStatusExtended;
  onRefreshStatus: () => void;
  onCreateTask?: (prompt: string) => void | Promise<void>;
}) {
  useLocale();
  const { unlocked, setUnlocked } = usePrivateUnlock();
  const { redacted } = useVaultRedact();
  const redactPhotos = useCallback(
    (items: TwinVaultPhotoItem[]) => redactPhotoItems(items, redacted),
    [redacted],
  );
  const vaultMode = getVaultMode(status);
  const isAppleLocal = vaultMode === 'apple-local';

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [activeDocPath, setActiveDocPath] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  // Spotlight search state
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TwinVaultSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchSeqRef = useRef(0);

  // Bento state
  const [todos, setTodos] = useState<TwinVaultTodosResponse | null>(null);
  const [timeline, setTimeline] = useState<TwinVaultTimelineFeedEnriched | null>(null);
  const [recentPhotos, setRecentPhotos] = useState<TwinVaultPhotoItem[]>([]);
  const [bentoLoading, setBentoLoading] = useState(true);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const [bentoError, setBentoError] = useState('');

  const loadBento = useCallback(async () => {
    setBentoLoading(true);
    setBentoError('');
    try {
      const [todosRes, timelineRes, photosRes] = await Promise.all([
        status.capabilities.todos
          ? twinVaultApi.getTodos(redacted).catch(() => null)
          : Promise.resolve(null),
        status.capabilities.timeline
          ? twinVaultApi
              .getTimeline({ limit: 3, includePrivate: unlocked, redact: redacted })
              .catch(() => null)
          : Promise.resolve(null),
        status.capabilities.photos
          ? twinVaultApi.searchPhotos({ limit: 8, redact: redacted }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setTodos(todosRes);
      setTimeline(timelineRes);
      setRecentPhotos(photosRes?.items || []);
    } catch (err) {
      setBentoError(
        err instanceof Error ? err.message : t('近况加载失败', 'Failed to load recent highlights'),
      );
    } finally {
      setBentoLoading(false);
    }
  }, [
    redacted,
    status.capabilities.photos,
    status.capabilities.timeline,
    status.capabilities.todos,
    unlocked,
  ]);

  useEffect(() => {
    void loadBento();
  }, [loadBento]);

  // Debounced global spotlight search (220ms)
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSearchResults(null);
      setSearching(false);
      setSearchError('');
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    setSearchError('');
    const timer = window.setTimeout(() => {
      twinVaultApi
        .searchAll(trimmed, { limit: 8, includePrivate: unlocked, redact: redacted })
        .then(res => {
          if (searchSeqRef.current !== seq) return;
          setSearchResults(res);
        })
        .catch(err => {
          if (searchSeqRef.current !== seq) return;
          setSearchError(err instanceof Error ? err.message : t('检索失败', 'Search failed'));
        })
        .finally(() => {
          if (searchSeqRef.current === seq) setSearching(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, redacted, unlocked]);

  const openTodos = useMemo(
    () => (todos?.items || []).filter(item => item.status === 'open').slice(0, 8),
    [todos],
  );

  const recentVoices = useMemo(() => {
    if (!timeline?.days) return [];
    const list: Array<{
      id: string;
      date: string;
      timeRange: string;
      title: string;
      summary: string;
      durationLabel: string;
      people: string[];
    }> = [];
    for (const day of timeline.days) {
      for (const ep of day.voiceEpisodes) {
        list.push({ ...ep, date: day.date });
        if (list.length >= 6) return list;
      }
    }
    return list;
  }, [timeline]);

  const latestActivityDay = useMemo(
    () => timeline?.days.find(day => Boolean(day.computerActivity)) || null,
    [timeline],
  );

  async function handleToggleTodo(item: TwinVaultTodoItem) {
    if (!todos?.writable || togglingIds.has(item.id)) return;
    const nextStatus = item.status === 'done' ? 'open' : 'done';
    const snapshot = todos;
    setTogglingIds(prev => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    setTodos(prev =>
      prev
        ? {
            ...prev,
            items: prev.items.map(tItem =>
              tItem.id === item.id ? { ...tItem, status: nextStatus } : tItem,
            ),
          }
        : prev,
    );
    try {
      const updated = await twinVaultApi.toggleTodo({
        id: item.id,
        line: item.line,
        status: nextStatus,
      });
      setTodos(updated);
      onRefreshStatus();
    } catch (err) {
      setTodos(snapshot);
      setBentoError(
        err instanceof Error ? err.message : t('更新待办失败', 'Failed to update todo'),
      );
    } finally {
      setTogglingIds(prev => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }

  // Real twin completeness driven by connected memory pillars
  const portraitMetrics = useMemo(() => {
    const { stats } = status;
    const pillars = [
      stats.documents > 0,
      stats.people > 0,
      stats.conversations > 0,
      stats.voiceEpisodes > 0,
      stats.dailyActivities > 0,
      stats.photos > 0,
      stats.moments > 0,
      stats.todosOpen + stats.todosDone > 0,
    ];
    const activePillars = pillars.filter(Boolean).length;
    const depthBonus = Math.min(
      0.18,
      Math.log1p(stats.documents + stats.voiceEpisodes + stats.people) * 0.018,
    );
    const formation = Math.min(0.98, 0.24 + (activePillars / pillars.length) * 0.56 + depthBonus);
    const percent = Math.round(formation * 100);
    return { activePillars, totalPillars: pillars.length, formation, percent };
  }, [status]);

  const arcItems = useMemo<MaterialGalleryItem[]>(() => {
    const { stats } = status;
    return [
      {
        id: 'self',
        title: t('个人文档', 'Documents'),
        description: t(
          '完整个人档案、长期笔记与年度复盘，构成数字分身的核心认知底座。',
          'Your personal dossier, long-term notes, and annual reflections.',
        ),
        kind: 'text',
        availability: stats.documents > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.documents),
        metricUnit: t('份文档', 'docs'),
        actionLabel: t('阅读个人画像', 'Open profile'),
      },
      {
        id: 'voice-timeline',
        title: t('语音时间线', 'Voice timeline'),
        description: t(
          '统一归档 Auday 录音与语音备忘录，支持逐字稿全文搜索与说话人标注直写。',
          'Unified Auday recordings and Voice Memos with transcript search and speaker labels.',
        ),
        kind: 'voice',
        availability: stats.voiceEpisodes > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.voiceEpisodes),
        metricUnit: t('场录音', 'sessions'),
        badge:
          stats.voicePending > 0
            ? t(`待标 ${stats.voicePending}`, `${stats.voicePending} pending`)
            : undefined,
        actionLabel: t('进入语音时间线', 'Open voice timeline'),
      },
      {
        id: 'conversations',
        title: t('微信聊天', 'WeChat'),
        description: t(
          '按联系人浏览一对一私聊、群内发言与整群语境，还原真实互动脉络。',
          'Direct messages, authored group lines, and full group context by person.',
        ),
        kind: 'conversation',
        availability: stats.conversations > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.conversations),
        metricUnit: t('条消息', 'msgs'),
        actionLabel: t('查看聊天记录', 'Open conversations'),
      },
      {
        id: 'relationships',
        title: t('人物关系', 'Relationships'),
        description: t(
          '交互式关系星图与人物档案，一键查看与每个人的对话、语音与合照。',
          'Interactive constellation graph and unified dossiers across chat, voice, and photos.',
        ),
        kind: 'people',
        availability: stats.people > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.people),
        metricUnit: t('位人物', 'people'),
        actionLabel: t('展开关系图谱', 'Open relationship graph'),
      },
      {
        id: 'photos',
        title: t('视觉记忆', 'Photos'),
        description: t(
          '按时间、人物、地点与画面语义浏览个人相册，私密目录物理隔离。',
          'Explore your photo library by timeline, people, places, and semantic search.',
        ),
        kind: 'media',
        availability: stats.photos > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.photos),
        metricUnit: t('张照片', 'photos'),
        actionLabel: t('进入视觉记忆', 'Open photos'),
      },
      {
        id: 'timeline-activity',
        title: t('电脑活动', 'Computer activity'),
        description: t(
          '每日工作流与屏幕记录摘要，串联每天专注的项目与研究轨迹。',
          'Daily desktop activity summaries capturing your focus and workflows.',
        ),
        kind: 'activity',
        availability: stats.dailyActivities > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.dailyActivities),
        metricUnit: t('天记录', 'days'),
        actionLabel: t('查看全景时间轴', 'Open timeline'),
      },
      {
        id: 'moments',
        title: t('朋友圈', 'Moments'),
        description: t(
          '保留完整图文动态、分享链接以及好友点赞与评论互动记录。',
          'Published Moments with photos, links, likes, and friend comments.',
        ),
        kind: 'moments',
        availability: stats.moments > 0 ? 'connected' : undefined,
        metric: formatCompactCount(stats.moments),
        metricUnit: t('条动态', 'posts'),
        actionLabel: t('查看朋友圈', 'Open Moments'),
      },
      {
        id: 'life',
        title: t('待办与近况', 'Todos'),
        description: t(
          '直接读取并原子回写本地待办清单，勾选与新增即时同步。',
          'Live read and atomic write-back directly to your local todo list.',
        ),
        kind: 'todos',
        availability: stats.todosOpen + stats.todosDone > 0 ? 'connected' : undefined,
        metric: String(stats.todosOpen),
        metricUnit: t('项进行中', 'open'),
        badge:
          stats.todosDone > 0
            ? t(`已完成 ${stats.todosDone}`, `${stats.todosDone} done`)
            : undefined,
        actionLabel: t('打开待办清单', 'Open todos'),
      },
      {
        id: 'vault-settings',
        title: t('数据源与隐私', 'Sources & privacy'),
        description: t(
          '管理本地记忆库连接路径、状态检测与私密内容可见范围。',
          'Manage local vault adapter path, health check, and privacy settings.',
        ),
        kind: 'settings',
        availability: 'connected',
        actionLabel: t('管理记忆库设置', 'Open vault settings'),
      },
    ];
  }, [status]);

  function handleOpenArcCard(id: string) {
    if (id === 'vault-settings') {
      setSettingsOpen(true);
      return;
    }
    if (id === 'timeline-activity') {
      location.hash = 'timeline';
      return;
    }
    if (id === 'moments') {
      location.hash = 'conversations';
      return;
    }
    location.hash = id;
  }

  const trimmedQuery = query.trim();
  const hasAnySearchHits = Boolean(
    searchResults &&
    (searchResults.people.length > 0 ||
      searchResults.documents.length > 0 ||
      searchResults.voice.length > 0 ||
      searchResults.conversations.length > 0 ||
      searchResults.photos.length > 0),
  );

  return (
    <div className="vault-page is-wide">
      {/* Unified Locked 56px Tahoe Titlebar */}
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{t('分身建设', 'Twin setup')}</h1>
          <span className="vault-topbar-meta">
            {status.name || t('本地记忆库', 'Local memory vault')}
            {status.lastUpdatedAt
              ? `  ${t('更新于', 'Updated')} ${when(status.lastUpdatedAt)}`
              : ''}
          </span>
        </div>

        <div className="vault-topbar-right">
          <VaultRedactToggle />

          <button
            type="button"
            className={`vault-pill-btn${unlocked ? ' is-active' : ''}`}
            onClick={() => setUnlocked(!unlocked)}
            aria-pressed={unlocked}
          >
            {unlocked ? <ShieldCheck /> : <Lock />}
            <span>
              {unlocked
                ? t('私密已解锁（点击锁定）', 'Private unlocked (click to lock)')
                : t('私密已隐藏', 'Private hidden')}
            </span>
          </button>

          {onCreateTask && (
            <button
              type="button"
              className="vault-pill-btn"
              onClick={() =>
                void onCreateTask(
                  t(
                    '结合我记忆库里的近期活动、待办与人物动态，帮我梳理接下来最值得推进的三件事。',
                    'Review my recent vault activities, open todos, and interactions, and outline the top three priorities to move forward.',
                  ),
                )
              }
            >
              <ChatCompose />
              <span>{t('带入新对话', 'New chat')}</span>
            </button>
          )}

          <button
            type="button"
            className="vault-icon-pill"
            aria-label={t('刷新记忆库状态', 'Refresh vault status')}
            title={t('刷新记忆库状态', 'Refresh vault status')}
            onClick={() => {
              onRefreshStatus();
              void loadBento();
            }}
          >
            <ArrowRotateCw />
          </button>

          <button type="button" className="vault-pill-btn" onClick={() => setSettingsOpen(true)}>
            <SettingsSlider />
            <span>{t('设置', 'Settings')}</span>
          </button>
        </div>
      </header>

      {/* Iconic Twin Portrait + Curved Arc Memory Pillars Stage */}
      <section
        className="vault-hero-stage"
        aria-label={t('数字分身完整度与记忆源', 'Twin completeness and memory sources')}
      >
        <TwinPortrait
          evidence={{
            sources: status.stats.documents + status.stats.voiceEpisodes + status.stats.photos,
            confirmed: status.stats.people + status.stats.dailyActivities + status.stats.moments,
            processing: false,
            eventKey: status.lastUpdatedAt || 'vault-connected',
            formation: portraitMetrics.formation,
          }}
          progress="confirmed"
          caption={t(
            `已汇入 ${portraitMetrics.activePillars} 类记忆源，分身完整度 ${portraitMetrics.percent}%`,
            `${portraitMetrics.activePillars} memory sources connected, ${portraitMetrics.percent}% complete`,
          )}
        />
        <div className="vault-arc-dock">
          <MaterialGallery
            items={arcItems}
            initialActiveId="voice-timeline"
            onOpen={handleOpenArcCard}
          />
        </div>
      </section>

      {/* One-Click Redact Share Mode Active Indicator */}
      {redacted && (
        <div className="vault-redact-banner" role="status">
          <div className="vault-redact-banner-copy">
            <ShieldLock />
            <span>
              {t(
                '脱敏分享模式已开启：所有人物名称、联系方式、摘录已匿名化且影像缩略图已模糊，原始本地数据保持不变。',
                'Redact Share Mode is active: names, contact handles, and excerpts are anonymized and thumbnails are blurred. Local data is untouched.',
              )}
            </span>
          </div>
          <VaultRedactToggle compact />
        </div>
      )}

      {/* Apple Local Snapshot Cold-Start Status & Curation Banner */}
      {isAppleLocal && (
        <section
          className="vault-apple-banner"
          aria-label={t('Mac 本机记忆状态', 'Mac local memory status')}
        >
          <div className="vault-apple-banner-copy">
            <strong>
              <Sparkles />
              <span>{t('Mac 本机记忆已只读开启', 'Mac local memory active (Read-Only)')}</span>
              {typeof status.appleStoresReady === 'number' &&
                typeof status.appleStoresTotal === 'number' && (
                  <span className="vault-mini-badge">
                    {status.appleStoresReady}/{status.appleStoresTotal} {t('项可读', 'ready')}
                  </span>
                )}
            </strong>
            <p>
              {status.curationCounts
                ? t(
                    `系统推测与已确认事实严格分离：已确认 ${status.curationCounts.confirmed} 条事实，已忽略 ${status.curationCounts.dismissed} 条噪声。所有校准仅保存在 SecondU 本地空间，绝不改写系统数据。`,
                    `System inferences and confirmed facts stay strictly separate: ${status.curationCounts.confirmed} confirmed facts, ${status.curationCounts.dismissed} dismissed noise. Curations are stored locally in SecondU only — never modifies macOS databases.`,
                  )
                : t(
                    '所有数据均在本机以只读方式读取，你可以在「关系图谱」中一键确认为事实或忽略系统推测噪声。',
                    'Read strictly on-device in read-only mode. Confirm facts or dismiss inferred noise anytime in Relationships.',
                  )}
            </p>
          </div>
          <div className="vault-apple-banner-actions">
            <button
              type="button"
              className="vault-pill-btn is-active"
              onClick={() => {
                location.hash = 'relationships';
              }}
            >
              <Users />
              <span>{t('去校准人物事实', 'Curate people')}</span>
            </button>
            <button type="button" className="vault-pill-btn" onClick={() => setAuditOpen(true)}>
              <ShieldCheck />
              <span>{t('本机数据自检', 'Privacy self-audit')}</span>
            </button>
          </div>
        </section>
      )}

      {/* Quiet Editorial Privacy Exposure Self-Audit Entry Card (available in Custom mode too) */}
      {!isAppleLocal && (
        <section
          className="vault-apple-banner"
          aria-label={t('本机数据隐私自检入口', 'Local privacy self-audit entry')}
        >
          <div className="vault-apple-banner-copy">
            <strong>
              <ShieldCheck />
              <span>{t('本机数据自检与脱敏分享', 'Local Privacy Self-Audit & Redact')}</span>
            </strong>
            <p>
              {t(
                '随时只读查看这台 Mac 上已记录的人物关系、通讯录、日历与相册概览，或一键开启脱敏模式安全截图演示。',
                'Audit what this Mac stores locally across contacts, schedules, and photos (read-only, zero uploads), or enable one-click Redact Mode for safe sharing.',
              )}
            </p>
          </div>
          <div className="vault-apple-banner-actions">
            <button type="button" className="vault-pill-btn" onClick={() => setAuditOpen(true)}>
              <ShieldCheck />
              <span>{t('查看本机自检', 'Open privacy audit')}</span>
            </button>
          </div>
        </section>
      )}

      {/* Global Spotlight Memory Search */}
      <div className="vault-search-shell" role="search">
        <Search aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t(
            '全局搜索人物、文档、语音逐字稿、微信对话与相册…',
            'Search people, documents, voice transcripts, WeChat & photos…',
          )}
          aria-label={t('全局搜索记忆库', 'Search memory vault')}
        />
        {trimmedQuery && (
          <button
            type="button"
            className="vault-icon-pill"
            aria-label={t('清空搜索', 'Clear search')}
            onClick={() => setQuery('')}
            style={{ width: 26, height: 26 }}
          >
            <X />
          </button>
        )}
      </div>

      {/* Live Grouped Search Results */}
      {trimmedQuery && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <ErrorNotice error={searchError} />

          {searching && !searchResults ? (
            <div className="vault-section">
              <Busy label={t('正在检索记忆库', 'Searching memory vault')} />
            </div>
          ) : searchResults && !hasAnySearchHits ? (
            <div className="vault-section">
              <Empty
                title={t('未找到相关记录', 'No matching memories')}
                description={
                  unlocked
                    ? t('试试换个关键词或人名。', 'Try a different keyword or name.')
                    : t(
                        '试试换个关键词，或解锁私密记录后再检索。',
                        'Try another keyword or unlock private items.',
                      )
                }
              />
            </div>
          ) : searchResults ? (
            <>
              {searchResults.people.length > 0 && (
                <section className="vault-section">
                  <div className="vault-section-head">
                    <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Users style={{ width: 15, height: 15 }} />
                      <span>{t('人物', 'People')}</span>
                    </h2>
                    <span className="vault-mini-badge">{searchResults.people.length}</span>
                  </div>
                  <div className="vault-list">
                    {searchResults.people.map(person => (
                      <button
                        key={person.id}
                        type="button"
                        className="vault-row-btn"
                        onClick={() => navigateToVaultPerson(person.name)}
                      >
                        <div className="vault-row-main">
                          <strong>
                            {person.name}
                            {person.relation
                              ? `（${localizeRedactedLabel(person.relation, redacted)}）`
                              : ''}
                          </strong>
                          {person.summary && <p>{person.summary}</p>}
                        </div>
                        <span className="vault-row-meta">
                          {person.circle
                            ? localizeRedactedLabel(person.circle, redacted)
                            : t('人物', 'Person')}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {searchResults.documents.length > 0 && (
                <section className="vault-section">
                  <div className="vault-section-head">
                    <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Document style={{ width: 15, height: 15 }} />
                      <span>{t('文档与备忘录', 'Documents & notes')}</span>
                    </h2>
                    <span className="vault-mini-badge">{searchResults.documents.length}</span>
                  </div>
                  <div className="vault-list">
                    {searchResults.documents.map(doc => (
                      <button
                        key={doc.path}
                        type="button"
                        className="vault-row-btn"
                        onClick={() => setActiveDocPath(doc.path)}
                      >
                        <div className="vault-row-main">
                          <strong>{doc.title}</strong>
                          {doc.snippet && <p>{doc.snippet}</p>}
                        </div>
                        <span className="vault-row-meta">
                          {doc.category || doc.path.split('/').pop()}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {searchResults.voice.length > 0 && (
                <section className="vault-section">
                  <div className="vault-section-head">
                    <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Voice5BarsSoundwave style={{ width: 15, height: 15 }} />
                      <span>{t('语音逐字稿', 'Voice transcripts')}</span>
                    </h2>
                    <span className="vault-mini-badge">{searchResults.voice.length}</span>
                  </div>
                  <div className="vault-list">
                    {searchResults.voice.map((hit, idx) => (
                      <button
                        key={`${hit.episodeId}-${hit.clock || idx}`}
                        type="button"
                        className="vault-row-btn"
                        onClick={() => navigateToVaultVoiceEpisode(hit.episodeId)}
                      >
                        <div className="vault-row-main">
                          <strong>{hit.title}</strong>
                          <p>
                            {hit.speaker ? `${hit.speaker}：` : ''}
                            {hit.snippet}
                          </p>
                        </div>
                        <span className="vault-row-meta">
                          {hit.date}
                          {hit.clock ? ` ${hit.clock}` : hit.timeRange ? ` ${hit.timeRange}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {searchResults.conversations.length > 0 && (
                <section className="vault-section">
                  <div className="vault-section-head">
                    <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Chat style={{ width: 15, height: 15 }} />
                      <span>{t('微信对话', 'WeChat conversations')}</span>
                    </h2>
                    <span className="vault-mini-badge">{searchResults.conversations.length}</span>
                  </div>
                  <div className="vault-list">
                    {searchResults.conversations.map((conv, idx) => (
                      <button
                        key={`${conv.person}-${conv.timestamp}-${idx}`}
                        type="button"
                        className="vault-row-btn"
                        onClick={() => navigateToVaultConversation(conv.person)}
                      >
                        <div className="vault-row-main">
                          <strong>
                            {conv.person}
                            {conv.roomName ? `（${conv.roomName}）` : ''}
                          </strong>
                          <p>
                            {conv.sender ? `${conv.sender}：` : ''}
                            {conv.snippet}
                          </p>
                        </div>
                        <span className="vault-row-meta">{conv.timestamp.slice(0, 16)}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {searchResults.photos.length > 0 && (
                <section className="vault-section">
                  <div className="vault-section-head">
                    <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Images style={{ width: 15, height: 15 }} />
                      <span>{t('相册照片', 'Photos')}</span>
                    </h2>
                    <span className="vault-mini-badge">{searchResults.photos.length}</span>
                  </div>
                  <VaultPhotoGrid
                    photos={redactPhotos(searchResults.photos)}
                    maxVisible={8}
                    onSelect={idx =>
                      setLightbox({ photos: redactPhotos(searchResults.photos), index: idx })
                    }
                  />
                </section>
              )}
            </>
          ) : null}
        </div>
      )}

      <ErrorNotice error={bentoError} />

      {/* Today & Recent Bento */}
      {bentoLoading && !todos && !timeline && recentPhotos.length === 0 ? (
        <Busy label={t('正在同步今日与近期记忆', 'Loading recent vault highlights')} />
      ) : (
        <div className="vault-bento">
          {/* Left Column: Open Todos + Recent Voice */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
            <section className="vault-section">
              <div className="vault-section-head">
                <h2>{t('当前待办', 'Open todos')}</h2>
                <button
                  type="button"
                  className="vault-link-btn"
                  onClick={() => {
                    location.hash = 'life';
                  }}
                >
                  <span>{t('全部待办', 'All todos')}</span>
                  <ChevronRight />
                </button>
              </div>

              {openTodos.length === 0 ? (
                <p className="vault-subtitle">
                  {t('暂无进行中的待办。', 'No open todos right now.')}
                </p>
              ) : (
                <div className="vault-list">
                  {openTodos.map(item => (
                    <div
                      key={item.id}
                      className={`vault-todo-item${item.status === 'done' ? ' is-done' : ''}`}
                    >
                      <button
                        type="button"
                        className={`vault-todo-check${item.status === 'done' ? ' is-done' : ''}`}
                        aria-label={
                          item.status === 'done'
                            ? t(`标记“${item.title}”为未完成`, `Mark "${item.title}" open`)
                            : t(`完成“${item.title}”`, `Complete "${item.title}"`)
                        }
                        aria-pressed={item.status === 'done'}
                        disabled={!todos?.writable || togglingIds.has(item.id)}
                        onClick={() => void handleToggleTodo(item)}
                      >
                        {item.status === 'done' && <Check />}
                      </button>
                      <div className="vault-todo-copy">
                        <span>{item.title}</span>
                        <small>{[item.group, item.note].filter(Boolean).join(' ')}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="vault-section">
              <div className="vault-section-head">
                <h2>{t('近期语音记录', 'Recent voice recordings')}</h2>
                <button
                  type="button"
                  className="vault-link-btn"
                  onClick={() => {
                    location.hash = 'voice-timeline';
                  }}
                >
                  <span>{t('语音时间线', 'Voice timeline')}</span>
                  <ChevronRight />
                </button>
              </div>

              {recentVoices.length === 0 ? (
                <p className="vault-subtitle">
                  {t('近期暂无语音记录。', 'No recent voice episodes.')}
                </p>
              ) : (
                <div className="vault-list">
                  {recentVoices.map(ep => (
                    <button
                      key={ep.id}
                      type="button"
                      className="vault-row-btn"
                      onClick={() => navigateToVaultVoiceEpisode(ep.id)}
                    >
                      <div className="vault-row-main">
                        <strong>{ep.title}</strong>
                        <p>
                          {ep.summary ||
                            (ep.people.length > 0 ? ep.people.join('、') : ep.timeRange)}
                        </p>
                      </div>
                      <span className="vault-row-meta">
                        {ep.date.slice(5)} {ep.durationLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Recent Photos + Recent Computer Activity */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
            {status.capabilities.photos && (
              <section className="vault-section">
                <div className="vault-section-head">
                  <h2>{t('近期相册', 'Recent photos')}</h2>
                  <button
                    type="button"
                    className="vault-link-btn"
                    onClick={() => {
                      location.hash = 'photos';
                    }}
                  >
                    <span>{t('全部照片', 'All photos')}</span>
                    <ChevronRight />
                  </button>
                </div>

                {recentPhotos.length === 0 ? (
                  <p className="vault-subtitle">
                    {t('暂无可展示的相册照片。', 'No recent photos available.')}
                  </p>
                ) : (
                  <VaultPhotoGrid
                    photos={redactPhotos(recentPhotos)}
                    maxVisible={6}
                    onSelect={idx =>
                      setLightbox({ photos: redactPhotos(recentPhotos), index: idx })
                    }
                  />
                )}
              </section>
            )}

            <section className="vault-section">
              <div className="vault-section-head">
                <h2>{t('近期电脑活动', 'Recent computer activity')}</h2>
                <button
                  type="button"
                  className="vault-link-btn"
                  onClick={() => {
                    location.hash = 'timeline';
                  }}
                >
                  <span>{t('时间轴', 'Timeline')}</span>
                  <ChevronRight />
                </button>
              </div>

              {latestActivityDay?.computerActivity ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="vault-day-badges">
                    <span className="vault-mini-badge">{latestActivityDay.date}</span>
                    <span className="vault-row-meta">
                      {latestActivityDay.computerActivity.title}
                    </span>
                  </div>
                  <p
                    className="vault-subtitle"
                    style={{ color: 'var(--hither-ink)', lineHeight: 1.65 }}
                  >
                    {latestActivityDay.computerActivity.summary}
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="vault-pill-btn"
                      onClick={() => setActiveDocPath(latestActivityDay.computerActivity!.path)}
                    >
                      <Document />
                      <span>{t('阅读完整记录', 'Read full log')}</span>
                    </button>
                    <button
                      type="button"
                      className="vault-pill-btn"
                      onClick={() => {
                        location.hash = 'timeline';
                      }}
                    >
                      <span>{t('进入时间轴', 'Open timeline')}</span>
                      <ChevronRight />
                    </button>
                  </div>
                </div>
              ) : (
                <p className="vault-subtitle">
                  {t('近期暂无电脑活动摘要。', 'No recent computer activity summary.')}
                </p>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Settings Dialog */}
      {settingsOpen && (
        <Dialog
          title={t('本地记忆库设置', 'Local memory vault settings')}
          onClose={() => setSettingsOpen(false)}
        >
          <VaultSettingsCard
            status={status}
            embedded
            onUpdated={() => {
              onRefreshStatus();
              void loadBento();
            }}
          />
        </Dialog>
      )}

      {/* Privacy Self-Audit Dialog */}
      {auditOpen && (
        <Dialog
          title={t('本机数据隐私自检', 'Local Privacy Self-Audit')}
          onClose={() => setAuditOpen(false)}
        >
          <ApplePrivacyAuditCard
            status={status}
            embedded
            onUpdated={() => {
              onRefreshStatus();
              void loadBento();
            }}
          />
        </Dialog>
      )}

      {/* Document Reader Modal */}
      <VaultDocumentModal docPath={activeDocPath} onClose={() => setActiveDocPath(null)} />

      {/* Photo Lightbox */}
      {lightbox && (
        <VaultPhotoLightbox
          photos={lightbox.photos}
          index={lightbox.index}
          onChangeIndex={next => setLightbox(prev => (prev ? { ...prev, index: next } : null))}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
