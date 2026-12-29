import { useCallback, useEffect, useState } from 'react';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import {
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Desktop,
  Document,
  Eye,
  Lock,
  Mic,
  Music,
  Search,
  Sparkles,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultPhotoItem } from '../../../shared/contracts';
import type {
  TwinVaultTimelineDayEnriched,
  TwinVaultTimelineMusicSlice,
} from '../../../shared/twin-vault-apple';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t } from '../../i18n';
import { RichText } from '../../RichText';
import { VaultDocumentModal } from './VaultDocumentModal';
import { VaultMomentCard } from './VaultMomentCard';
import { VaultPhotoGrid, VaultPhotoLightbox } from './VaultPhotoLightbox';
import {
  VaultRedactToggle,
  redactMomentItem,
  redactPhotoItems,
  useVaultRedact,
} from './VaultRedactContext';
import {
  navigateToVaultVoiceEpisode,
  twinVaultApi,
  useInfiniteSentinel,
  usePrivateUnlock,
} from './useTwinVault';
import './VaultStyles.css';

type TimelineKind = 'all' | 'photos' | 'activity' | 'voice' | 'moments';

const TIMELINE_PAGE_SIZE = 20;
const ZH_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function parseDateParts(dateStr: string): {
  year: string;
  monthLabel: string;
  dayNum: string;
  weekday: string;
} {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { year: '', monthLabel: dateStr, dayNum: '—', weekday: '' };
  const [, y, m, d] = match;
  const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
  const weekday = Number.isNaN(dateObj.getTime()) ? '' : ZH_WEEKDAYS[dateObj.getDay()];
  return {
    year: y,
    monthLabel: `${Number(m)}月`,
    dayNum: String(Number(d)).padStart(2, '0'),
    weekday,
  };
}

interface DeduplicatedMusicTrack {
  key: string;
  title: string;
  artist?: string;
  playCount: number;
}

function deduplicateMusicEvents(events: TwinVaultTimelineMusicSlice[]): DeduplicatedMusicTrack[] {
  const byKey = new Map<string, DeduplicatedMusicTrack>();
  for (const item of events) {
    const title = String(item.title || '').trim();
    if (!title) continue;
    const artist = String(item.artist || '').trim() || undefined;
    const key = `${title.toLowerCase()}::${(artist || '').toLowerCase()}`;
    const plays = Math.max(1, Number(item.playCount) || 1);
    const existing = byKey.get(key);
    if (existing) {
      existing.playCount += plays;
    } else {
      byKey.set(key, { key, title, artist, playCount: plays });
    }
  }
  return Array.from(byKey.values());
}

const NOISE_BUNDLE_RE =
  /(?:wetype|sogou|baidu\.input|inputmethod|keyboard|extension|springboard|notificationcenter|usernotifications|spotlight|loginwindow|windowserver|systemuiserver|apple\.dock|widget|todayview)/iu;

const APP_BUNDLE_MAP: ReadonlyArray<[RegExp, string, string]> = [
  [/com\.xingin\.discover/iu, '小红书', 'Xiaohongshu'],
  [/com\.tencent\.xin/iu, '微信', 'WeChat'],
  [/com\.tencent\.(?:mqq|qq\b)/iu, 'QQ', 'QQ'],
  [/com\.tencent\.weread/iu, '微信读书', 'WeRead'],
  [/com\.apple\.MobileSMS|com\.apple\.iChat|com\.apple\.Messages/iu, '信息', 'Messages'],
  [/com\.apple\.InCallService|com\.apple\.mobilephone/iu, '电话', 'Phone'],
  [/com\.apple\.facetime/iu, 'FaceTime', 'FaceTime'],
  [/com\.apple\.Music/iu, 'Apple Music', 'Apple Music'],
  [/com\.apple\.mobilemail|com\.apple\.mail/iu, '邮件', 'Mail'],
  [/com\.apple\.mobilecal|com\.apple\.iCal|com\.apple\.Calendar/iu, '日历', 'Calendar'],
  [/com\.apple\.mobilesafari|com\.apple\.Safari/iu, 'Safari', 'Safari'],
  [/com\.apple\.Photos|com\.apple\.mobileslideshow/iu, '照片', 'Photos'],
  [/com\.apple\.mobilenotes|com\.apple\.Notes/iu, '备忘录', 'Notes'],
  [/com\.apple\.reminders/iu, '提醒事项', 'Reminders'],
  [/com\.apple\.Maps/iu, '地图', 'Maps'],
  [/com\.taobao\./iu, '淘宝', 'Taobao'],
  [/com\.alipay\.|com\.eg\.android\.Alipay/iu, '支付宝', 'Alipay'],
  [/com\.ss\.iphone\.ugc\.Aweme/iu, '抖音', 'Douyin'],
  [/tv\.danmaku\.|com\.bilibili\./iu, '哔哩哔哩', 'Bilibili'],
  [/com\.google\.Gmail/iu, 'Gmail', 'Gmail'],
  [/com\.google\.Chrome/iu, 'Chrome', 'Chrome'],
  [/com\.openai\.chat/iu, 'ChatGPT', 'ChatGPT'],
  [/soulapp/iu, 'Soul', 'Soul'],
  [/bytedance\.ee\.lark|electron\.lark|feishu/iu, '飞书', 'Lark'],
  [/netease\.cloudmusic/iu, '网易云音乐', 'NetEase Music'],
  [/com\.spotify\.client/iu, 'Spotify', 'Spotify'],
  [/com\.mdvinyl\./iu, 'MD Vinyl', 'MD Vinyl'],
  [/dingtalk/iu, '钉钉', 'DingTalk'],
  [/meituan/iu, '美团', 'Meituan'],
  [/dianping/iu, '大众点评', 'Dianping'],
  [/zhihu/iu, '知乎', 'Zhihu'],
  [/weibo|sina\.weibo/iu, '微博', 'Weibo'],
  [/360buy|jingdong|jd\.com/iu, '京东', 'JD'],
  [/pinduoduo|xunmeng/iu, '拼多多', 'Pinduoduo'],
  [/autonavi|amap/iu, '高德地图', 'Amap'],
  [/baidu\.map/iu, '百度地图', 'Baidu Maps'],
  [/ctrip/iu, '携程', 'Trip.com'],
  [/ximalaya/iu, '喜马拉雅', 'Ximalaya'],
  [/notion/iu, 'Notion', 'Notion'],
  [/obsidian/iu, 'Obsidian', 'Obsidian'],
  [/telegram/iu, 'Telegram', 'Telegram'],
  [/whatsapp/iu, 'WhatsApp', 'WhatsApp'],
  [/discord/iu, 'Discord', 'Discord'],
  [/slack/iu, 'Slack', 'Slack'],
  [/instagram/iu, 'Instagram', 'Instagram'],
  [/youtube/iu, 'YouTube', 'YouTube'],
  [/atebits\.Tweetie|twitter/iu, 'X', 'X'],
  [/vscode|VSCode/iu, 'VS Code', 'VS Code'],
];

function formatAppBundleLabel(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (NOISE_BUNDLE_RE.test(s)) return '';
  for (const [re, zh, en] of APP_BUNDLE_MAP) {
    if (re.test(s)) return t(zh, en);
  }
  // Never leak raw reverse-DNS bundle IDs (`com.xxx.yyy`, `cn.xxx.yyy`, `tv.xxx.yyy`, etc.)
  if (/^(?:com|cn|tv|org|io|net|app|me|co)\.[A-Za-z0-9_.-]+$/iu.test(s)) {
    const parts = s
      .split('.')
      .filter(
        p =>
          p &&
          !/^(?:com|cn|tv|org|io|net|app|me|co|iphone|ipad|ios|mac|macos|client|mobile|ugc|ee|discover|official)$/iu.test(
            p,
          ),
      );
    const chosen = parts[parts.length - 1] || s.split('.').pop() || '';
    const cleaned = chosen.replace(/4iphone$|iphone$|ios$|app$/iu, '').trim() || chosen;
    if (!cleaned) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return s;
}

const DEFAULT_VISIBLE_MUSIC = 5;
const DEFAULT_VISIBLE_CALENDAR = 5;

export function VaultTimelineView() {
  const { unlocked: privateUnlocked, setUnlocked: setPrivateUnlocked } = usePrivateUnlock();
  const { redacted } = useVaultRedact();
  const redactPhotos = useCallback(
    (items: TwinVaultPhotoItem[]) => redactPhotoItems(items, redacted),
    [redacted],
  );

  const [kind, setKind] = useState<TimelineKind>('all');
  const [year, setYear] = useState<string>('all');
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const [years, setYears] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [days, setDays] = useState<TwinVaultTimelineDayEnriched[]>([]);
  const [totalDays, setTotalDays] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const [expandedActivities, setExpandedActivities] = useState<Record<string, boolean>>({});
  const [expandedMusic, setExpandedMusic] = useState<Record<string, boolean>>({});
  const [expandedCalendar, setExpandedCalendar] = useState<Record<string, boolean>>({});
  const [docModalPath, setDocModalPath] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ photos: TwinVaultPhotoItem[]; index: number } | null>(
    null,
  );

  const filterIndicator = useSlidingIndicator<HTMLDivElement>(kind);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 240);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    twinVaultApi
      .getTimeline({
        year: year === 'all' ? undefined : year,
        kind: kind === 'all' ? undefined : kind,
        q: debouncedQuery || undefined,
        includePrivate: privateUnlocked,
        limit: TIMELINE_PAGE_SIZE,
        offset: 0,
        redact: redacted,
      })
      .then(res => {
        if (!active) return;
        setDays(res.days);
        setTotalDays(res.totalDays);
        setHasMore(res.hasMore);
        if (res.years.length > 0) setYears(res.years);
      })
      .catch(err => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : t('加载时间轴失败', 'Failed to load timeline'),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year, kind, debouncedQuery, privateUnlocked, redacted]);

  const loadOlderDays = useCallback(() => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    twinVaultApi
      .getTimeline({
        year: year === 'all' ? undefined : year,
        kind: kind === 'all' ? undefined : kind,
        q: debouncedQuery || undefined,
        includePrivate: privateUnlocked,
        limit: TIMELINE_PAGE_SIZE,
        offset: days.length,
        redact: redacted,
      })
      .then(res => {
        setDays(prev => {
          const seen = new Set(prev.map(d => d.date));
          return [...prev, ...res.days.filter(d => !seen.has(d.date))];
        });
        setTotalDays(res.totalDays);
        setHasMore(res.hasMore);
      })
      .catch(err => {
        setError(
          err instanceof Error
            ? err.message
            : t('加载更早日期失败', 'Failed to load earlier dates'),
        );
      })
      .finally(() => setLoadingMore(false));
  }, [days.length, debouncedQuery, hasMore, kind, loadingMore, privateUnlocked, redacted, year]);

  const toggleActivityExpanded = useCallback((date: string) => {
    setExpandedActivities(prev => ({ ...prev, [date]: !prev[date] }));
  }, []);

  const showSection = (section: Exclude<TimelineKind, 'all'>) => kind === 'all' || kind === section;

  const loadMoreRef = useInfiniteSentinel(hasMore && !loadingMore && !loading, () => {
    void loadOlderDays();
  });

  return (
    <div className="vault-page is-wide">
      {/* Unified Locked 56px Tahoe Titlebar */}
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{t('时间轴', 'Timeline')}</h1>
          {totalDays > 0 && (
            <span className="vault-topbar-meta">
              {totalDays} {t('天', 'days')}
            </span>
          )}
        </div>

        <div className="vault-topbar-center">
          <div
            ref={filterIndicator.containerRef}
            className="vault-seg-track"
            role="tablist"
            aria-label={t('时间轴内容筛选', 'Timeline filter')}
          >
            <span className="vault-seg-indicator" {...filterIndicator.indicatorProps} />
            {(
              [
                ['all', t('全部', 'All')],
                ['photos', t('相册', 'Photos')],
                ['activity', t('活动', 'Activity')],
                ['voice', t('语音', 'Voice')],
                ['moments', t('朋友圈', 'Moments')],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={kind === value}
                className="vault-seg-tab"
                onClick={() => setKind(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="vault-topbar-right">
          <div className="vault-search-shell is-compact">
            <Search />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('检索日期或摘要…', 'Search timeline…')}
              aria-label={t('检索时间轴', 'Search timeline')}
            />
            {query && (
              <button
                type="button"
                className="vault-icon-pill"
                style={{ width: 22, height: 22 }}
                aria-label={t('清空搜索', 'Clear search')}
                onClick={() => setQuery('')}
              >
                <X />
              </button>
            )}
          </div>

          <Popover open={yearMenuOpen} onOpenChange={setYearMenuOpen}>
            <Popover.Trigger>
              <button
                type="button"
                aria-label={t('按年份筛选', 'Filter by year')}
                aria-expanded={yearMenuOpen}
                className={`vault-pill-btn${year !== 'all' ? ' is-active' : ''}`}
              >
                <span>{year === 'all' ? t('全部年份', 'All years') : `${year}${t('年', '')}`}</span>
                <ChevronDown style={{ width: 13, height: 13, opacity: 0.7 }} />
              </button>
            </Popover.Trigger>
            <Popover.Content
              align="end"
              sideOffset={6}
              minWidth="auto"
              width={156}
              translucent={true}
              className="vault-glass-popover-content"
            >
              <div
                className="vault-glass-menu is-compact"
                role="listbox"
                aria-label={t('年份列表', 'Years')}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={year === 'all'}
                  className={`vault-glass-menu-item${year === 'all' ? ' is-selected' : ''}`}
                  onClick={() => {
                    setYear('all');
                    setYearMenuOpen(false);
                  }}
                >
                  <span>{t('全部年份', 'All years')}</span>
                  {year === 'all' && <Check />}
                </button>
                {years.map(y => {
                  const isSel = year === y;
                  return (
                    <button
                      key={y}
                      type="button"
                      role="option"
                      aria-selected={isSel}
                      className={`vault-glass-menu-item${isSel ? ' is-selected' : ''}`}
                      onClick={() => {
                        setYear(y);
                        setYearMenuOpen(false);
                      }}
                    >
                      <span>
                        {y}
                        {t('年', '')}
                      </span>
                      {isSel && <Check />}
                    </button>
                  );
                })}
              </div>
            </Popover.Content>
          </Popover>

          <VaultRedactToggle compact />

          <button
            type="button"
            className={`vault-pill-btn ${privateUnlocked ? 'is-active' : ''}`}
            onClick={() => setPrivateUnlocked(!privateUnlocked)}
            title={
              privateUnlocked
                ? t('仅当前会话可见，刷新后自动恢复隐藏', 'Visible for this session only')
                : t('点击在本次会话中显示私密语音与记录', 'Unlock private items for this session')
            }
          >
            {privateUnlocked ? <Eye /> : <Lock />}
            <span>{privateUnlocked ? t('已解锁', 'Unlocked') : t('私密', 'Private')}</span>
          </button>
        </div>
      </header>

      <ErrorNotice error={error} />

      {/* Apple Journal Two-Column Editorial Chronicle */}
      {loading && days.length === 0 ? (
        <Busy label={t('正在聚合时间轴', 'Loading timeline')} />
      ) : !loading && days.length === 0 ? (
        <Empty
          title={t('这一范围下暂无记录', 'No records in this range')}
          description={t(
            '可以切换年份、内容分类，或清空关键词后再看。',
            'Try switching year, filter category, or clearing the search query.',
          )}
        />
      ) : (
        <div className={`vault-chronicle${loading ? ' is-refreshing' : ''}`}>
          {days.map(day => {
            const dedupedMusic = day.musicEvents ? deduplicateMusicEvents(day.musicEvents) : [];
            const totalMusicPlays = dedupedMusic.reduce((sum, item) => sum + item.playCount, 0);
            const hasPhotos = showSection('photos') && day.photos.length > 0;
            const hasVoice = showSection('voice') && day.voiceEpisodes.length > 0;
            const hasActivity = showSection('activity') && Boolean(day.computerActivity);
            const hasMoments = showSection('moments') && day.moments.length > 0;
            const hasCalendar =
              (kind === 'all' || kind === 'activity') &&
              Boolean(day.calendarEvents && day.calendarEvents.length > 0);
            const hasMusic = (kind === 'all' || kind === 'activity') && dedupedMusic.length > 0;
            const hasLifeEvents =
              (kind === 'all' || kind === 'activity') &&
              Boolean(day.lifeEvents && day.lifeEvents.length > 0);
            const hasMobileRhythm =
              (kind === 'all' || kind === 'activity') &&
              Boolean(day.mobileRhythmSummary && day.mobileRhythmSummary.interactions > 0);
            const expanded = Boolean(expandedActivities[day.date]);
            const musicExpanded = Boolean(expandedMusic[day.date]);
            const calendarExpanded = Boolean(expandedCalendar[day.date]);
            const visibleMusic = musicExpanded
              ? dedupedMusic
              : dedupedMusic.slice(0, DEFAULT_VISIBLE_MUSIC);
            const visibleCalendar =
              day.calendarEvents && !calendarExpanded
                ? day.calendarEvents.slice(0, DEFAULT_VISIBLE_CALENDAR)
                : day.calendarEvents || [];
            const parts = parseDateParts(day.date);

            return (
              <section key={day.date} className="vault-chronicle-day">
                {/* Sticky Left Typographic Calendar Spine */}
                <aside className="vault-chronicle-rail">
                  <span className="vault-chronicle-daynum">{parts.dayNum}</span>
                  <span className="vault-chronicle-ym">
                    {parts.monthLabel} {parts.weekday}
                  </span>
                  {parts.year && <span className="vault-chronicle-year">{parts.year}</span>}
                  <div className="vault-chronicle-pills">
                    {day.photos.length > 0 && (
                      <span>
                        {day.photos.length} {t('张照片', 'photos')}
                      </span>
                    )}
                    {day.voiceEpisodes.length > 0 && (
                      <span>
                        {day.voiceEpisodes.length} {t('场语音', 'voice')}
                      </span>
                    )}
                    {day.moments.length > 0 && (
                      <span>
                        {day.moments.length} {t('条动态', 'moments')}
                      </span>
                    )}
                    {day.calendarEvents && day.calendarEvents.length > 0 && (
                      <span>
                        {day.calendarEvents.length} {t('项日程', 'events')}
                      </span>
                    )}
                    {dedupedMusic.length > 0 && (
                      <span>
                        {dedupedMusic.length} {t('首听歌', 'tracks')}
                      </span>
                    )}
                    {day.computerActivity && <span>{t('电脑活动', 'Activity')}</span>}
                    {day.mobileRhythmSummary && day.mobileRhythmSummary.interactions > 0 && (
                      <span>
                        {day.mobileRhythmSummary.interactions} {t('次跨端', 'signals')}
                      </span>
                    )}
                  </div>
                </aside>

                {/* Right Visual-First Editorial Story Column */}
                <div className="vault-chronicle-body">
                  {hasPhotos && (
                    <div className="vault-journal-block">
                      <VaultPhotoGrid
                        photos={redactPhotos(day.photos)}
                        maxVisible={10}
                        onSelect={index => setLightbox({ photos: redactPhotos(day.photos), index })}
                      />
                    </div>
                  )}

                  {hasMoments && (
                    <div className="vault-journal-block vault-moments-stack">
                      {day.moments.map(moment => (
                        <VaultMomentCard
                          key={moment.id}
                          moment={redactMomentItem(moment, redacted)}
                          onOpenLightbox={(photos, idx) =>
                            setLightbox({ photos: redactPhotos(photos), index: idx })
                          }
                        />
                      ))}
                    </div>
                  )}

                  {hasVoice && (
                    <div className="vault-journal-block">
                      <div className="vault-journal-subhead">
                        <Mic />
                        <span>
                          {t('语音记录', 'Voice')}（{day.voiceEpisodes.length}）
                        </span>
                      </div>
                      <div className="vault-chronicle-voice-grid">
                        {day.voiceEpisodes.map(ep => (
                          <button
                            key={ep.id}
                            type="button"
                            className="vault-chronicle-voice-card"
                            onClick={() => navigateToVaultVoiceEpisode(ep.id)}
                          >
                            <div className="vault-chronicle-voice-top">
                              <span>{ep.timeRange || t('语音', 'Voice')}</span>
                              <span>{ep.durationLabel}</span>
                            </div>
                            <strong>{ep.title}</strong>
                            {ep.people.length > 0 && <small>{ep.people.join('、')}</small>}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Apple Calendar Schedule — compact de-boxified hairline rows */}
                  {hasCalendar && day.calendarEvents && (
                    <div className="vault-journal-block vault-timeline-compact-block">
                      <div className="vault-journal-subhead">
                        <Calendar />
                        <span>{t('日程', 'Schedule')}</span>
                        <span className="vault-timeline-subcount">{day.calendarEvents.length}</span>
                      </div>
                      <div className="vault-timeline-compact-list">
                        {visibleCalendar.map(ev => {
                          const timeLabel = ev.allDay
                            ? t('全天', 'All day')
                            : [ev.startTime?.slice(11, 16), ev.endTime?.slice(11, 16)]
                                .filter(Boolean)
                                .join('–');
                          const metaParts = [
                            ev.location,
                            ev.attendees.length > 0
                              ? `${t('与', 'with')} ${ev.attendees.slice(0, 3).join('、')}`
                              : '',
                            ev.calendarName,
                          ].filter(Boolean);
                          return (
                            <div key={ev.id} className="vault-timeline-compact-row">
                              {timeLabel && (
                                <span className="vault-timeline-compact-time">{timeLabel}</span>
                              )}
                              <strong className="vault-timeline-compact-title">{ev.title}</strong>
                              {metaParts.length > 0 && (
                                <span className="vault-timeline-compact-meta">
                                  {metaParts.map((part, idx) => (
                                    <span key={idx}>{part}</span>
                                  ))}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        {day.calendarEvents.length > DEFAULT_VISIBLE_CALENDAR && (
                          <button
                            type="button"
                            className="vault-timeline-more-pill"
                            style={{ alignSelf: 'flex-start', marginTop: 4 }}
                            onClick={() =>
                              setExpandedCalendar(prev => ({
                                ...prev,
                                [day.date]: !prev[day.date],
                              }))
                            }
                          >
                            {calendarExpanded
                              ? t('收起', 'Less')
                              : `+${day.calendarEvents.length - DEFAULT_VISIBLE_CALENDAR} ${t('项', 'more')}`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Apple Life Events — compact wrapping pill strip */}
                  {hasLifeEvents && day.lifeEvents && (
                    <div className="vault-journal-block vault-timeline-compact-block">
                      <div className="vault-journal-subhead">
                        <Sparkles />
                        <span>{t('生活事件', 'Milestones')}</span>
                        <span className="vault-timeline-subcount">{day.lifeEvents.length}</span>
                      </div>
                      <div className="vault-timeline-pill-strip">
                        {day.lifeEvents.map(le => (
                          <span key={le.id} className="vault-timeline-inline-pill">
                            <strong>{le.title}</strong>
                            {le.category && <small>{le.category}</small>}
                            {le.startTime && (
                              <small className="is-tabular">{le.startTime.slice(11, 16)}</small>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Apple Music Listening — deduplicated compact horizontal pill strip (1–2 lines) */}
                  {hasMusic && (
                    <div className="vault-journal-block vault-timeline-compact-block">
                      <div className="vault-journal-subhead">
                        <Music />
                        <span>{t('听歌', 'Listening')}</span>
                        <span className="vault-timeline-subcount">
                          {dedupedMusic.length} {t('首', 'tracks')}
                          {totalMusicPlays > dedupedMusic.length
                            ? ` / ${totalMusicPlays} ${t('次', 'plays')}`
                            : ''}
                        </span>
                      </div>
                      <div className="vault-timeline-pill-strip">
                        {visibleMusic.map(track => (
                          <span
                            key={track.key}
                            className="vault-timeline-music-pill"
                            title={[track.title, track.artist].filter(Boolean).join(' — ')}
                          >
                            <span className="vault-timeline-music-title">{track.title}</span>
                            {track.artist && (
                              <span className="vault-timeline-music-artist">{track.artist}</span>
                            )}
                            {track.playCount > 1 && (
                              <span className="vault-timeline-music-count">×{track.playCount}</span>
                            )}
                          </span>
                        ))}
                        {dedupedMusic.length > DEFAULT_VISIBLE_MUSIC && (
                          <button
                            type="button"
                            className="vault-timeline-more-pill"
                            onClick={() =>
                              setExpandedMusic(prev => ({
                                ...prev,
                                [day.date]: !prev[day.date],
                              }))
                            }
                          >
                            {musicExpanded
                              ? t('收起', 'Less')
                              : `+${dedupedMusic.length - DEFAULT_VISIBLE_MUSIC} ${t('首', 'more')}`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Cross-Device Mobile Rhythm — single subtle 1-line inline metadata strip (zero dots) */}
                  {hasMobileRhythm && day.mobileRhythmSummary && (
                    <div
                      className="vault-timeline-rhythm-inline"
                      aria-label={t('跨端节奏', 'Cross-Device')}
                    >
                      <span className="vault-timeline-rhythm-label">
                        <Clock aria-hidden="true" />
                        <span>{t('跨端节奏', 'Cross-Device')}</span>
                      </span>
                      <span>
                        {day.mobileRhythmSummary.interactions} {t('次', 'signals')}
                      </span>
                      <span>
                        {t('主动', 'Initiated')}{' '}
                        {Math.round(day.mobileRhythmSummary.activeRatio * 100)}%
                      </span>
                      {(() => {
                        const cleanApps = Array.from(
                          new Set(
                            day.mobileRhythmSummary.topApps
                              .map(formatAppBundleLabel)
                              .filter(Boolean),
                          ),
                        ).slice(0, 4);
                        if (cleanApps.length === 0) return null;
                        return (
                          <span className="vault-timeline-rhythm-apps vault-inline-spaced">
                            <span>{t('常用', 'Top')}</span>
                            {cleanApps.map(app => (
                              <span key={app}>{app}</span>
                            ))}
                          </span>
                        );
                      })()}
                    </div>
                  )}

                  {hasActivity && day.computerActivity && (
                    <div className="vault-journal-block vault-journal-activity">
                      <div className="vault-journal-activity-head">
                        <div className="vault-journal-subhead">
                          <Desktop />
                          <span>
                            {day.computerActivity.title || t('当日电脑活动', 'Computer activity')}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {day.computerActivity.markdown && (
                            <button
                              type="button"
                              className="vault-link-btn"
                              onClick={() => toggleActivityExpanded(day.date)}
                            >
                              <ChevronDown
                                style={{
                                  transform: expanded ? 'rotate(180deg)' : 'none',
                                  transition: 'transform 160ms',
                                }}
                              />
                              <span>
                                {expanded ? t('收起全文', 'Collapse') : t('展开全文', 'Expand')}
                              </span>
                            </button>
                          )}
                          {day.computerActivity.path && (
                            <button
                              type="button"
                              className="vault-link-btn"
                              onClick={() => setDocModalPath(day.computerActivity!.path)}
                            >
                              <Document />
                              <span>{t('原文', 'Doc')}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {!expanded && day.computerActivity.summary && (
                        <p className="vault-journal-activity-summary">
                          {day.computerActivity.summary}
                        </p>
                      )}

                      {expanded && day.computerActivity.markdown && (
                        <div className="vault-prose" style={{ fontSize: 13.5, paddingTop: 6 }}>
                          <RichText>{day.computerActivity.markdown}</RichText>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            );
          })}

          {hasMore && (
            <div
              ref={loadMoreRef}
              style={{
                display: 'flex',
                justifyContent: 'center',
                padding: '16px 0',
                fontSize: 12.5,
                color: 'var(--hither-ink-3)',
              }}
            >
              {loadingMore ? t('正在加载更早日期…', 'Loading earlier dates…') : ''}
            </div>
          )}
        </div>
      )}

      {lightbox && (
        <VaultPhotoLightbox
          photos={lightbox.photos}
          index={lightbox.index}
          onChangeIndex={next => setLightbox(prev => (prev ? { ...prev, index: next } : null))}
          onClose={() => setLightbox(null)}
        />
      )}

      <VaultDocumentModal docPath={docModalPath} onClose={() => setDocModalPath(null)} />
    </div>
  );
}
