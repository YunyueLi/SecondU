import { useCallback, useEffect, useState } from 'react';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import {
  Check,
  ChevronDown,
  Desktop,
  Document,
  Eye,
  Lock,
  Mic,
  Search,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultPhotoItem, TwinVaultTimelineDay } from '../../../shared/contracts';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t } from '../../i18n';
import { RichText } from '../../RichText';
import { VaultDocumentModal } from './VaultDocumentModal';
import { VaultMomentCard } from './VaultMomentCard';
import { VaultPhotoGrid, VaultPhotoLightbox } from './VaultPhotoLightbox';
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

export function VaultTimelineView() {
  const { unlocked: privateUnlocked, setUnlocked: setPrivateUnlocked } = usePrivateUnlock();

  const [kind, setKind] = useState<TimelineKind>('all');
  const [year, setYear] = useState<string>('all');
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const [years, setYears] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [days, setDays] = useState<TwinVaultTimelineDay[]>([]);
  const [totalDays, setTotalDays] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const [expandedActivities, setExpandedActivities] = useState<Record<string, boolean>>({});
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
  }, [year, kind, debouncedQuery, privateUnlocked]);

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
  }, [days.length, debouncedQuery, hasMore, kind, loadingMore, privateUnlocked, year]);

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
            const hasPhotos = showSection('photos') && day.photos.length > 0;
            const hasVoice = showSection('voice') && day.voiceEpisodes.length > 0;
            const hasActivity = showSection('activity') && Boolean(day.computerActivity);
            const hasMoments = showSection('moments') && day.moments.length > 0;
            const expanded = Boolean(expandedActivities[day.date]);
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
                    {day.computerActivity && <span>{t('电脑活动', 'Activity')}</span>}
                  </div>
                </aside>

                {/* Right Visual-First Editorial Story Column */}
                <div className="vault-chronicle-body">
                  {hasPhotos && (
                    <div className="vault-journal-block">
                      <VaultPhotoGrid
                        photos={day.photos}
                        maxVisible={10}
                        onSelect={index => setLightbox({ photos: day.photos, index })}
                      />
                    </div>
                  )}

                  {hasMoments && (
                    <div className="vault-journal-block vault-moments-stack">
                      {day.moments.map(moment => (
                        <VaultMomentCard
                          key={moment.id}
                          moment={moment}
                          onOpenLightbox={(photos, idx) => setLightbox({ photos, index: idx })}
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
