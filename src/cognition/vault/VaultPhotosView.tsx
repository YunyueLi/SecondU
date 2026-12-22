import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Heart, MapPin, Search, Users, X } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultPhotoItem, TwinVaultPhotoOverview } from '../../../shared/contracts';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t, useLocale } from '../../i18n';
import { twinVaultApi, useInfiniteSentinel } from './useTwinVault';
import { VaultPhotoLightbox } from './VaultPhotoLightbox';
import './VaultStyles.css';
import './VaultPhotos.css';

type TimeScale = 'years' | 'months' | 'days' | 'compact' | 'favorites';

const PAGE_SIZE = 60;
const ZH_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatPhotoDayHeading(dateStr: string): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const [, y, m, d] = match;
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  const weekday = Number.isNaN(dt.getTime()) ? '' : ZH_WEEKDAYS[dt.getDay()];
  return `${y}年${Number(m)}月${Number(d)}日${weekday ? ` ${weekday}` : ''}`;
}

function formatYearMonth(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  return `${m[1]}年${Number(m[2])}月`;
}

function PersonFaceChip({
  person,
  active,
  onClick,
}: {
  person: TwinVaultPhotoOverview['people'][number];
  active: boolean;
  onClick: () => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [person.id, person.avatarUrl]);
  return (
    <button
      type="button"
      className={`vp-person-chip${active ? ' is-active' : ''}`}
      onClick={onClick}
    >
      <span className="vp-person-avatar">
        {!failed && person.avatarUrl ? (
          <img
            src={person.avatarUrl}
            alt={person.name}
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="vp-person-fallback" aria-hidden="true">
            {Array.from(person.name.trim())[0] || '?'}
          </span>
        )}
      </span>
      <span className="vp-person-name">{person.name}</span>
    </button>
  );
}

/** Google Photos / Immich-grade proportional timeline scrubber rail along right edge. */
function PhotoTimelineScrubber({
  years,
  activeYear,
  activeMonth,
  onJumpMonth,
  onClearTime,
}: {
  years: TwinVaultPhotoOverview['years'];
  activeYear: string;
  activeMonth: string;
  onJumpMonth: (year: string, ym: string) => void;
  onClearTime: () => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    ratio: number;
    ym: string;
    year: string;
    count: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  // Build proportional month slots weighted slightly by sqrt(count) so sparse older years remain reachable
  const { slots, yearTicks, totalWeight } = useMemo(() => {
    const flat: Array<{
      ym: string;
      year: string;
      count: number;
      start: number;
      end: number;
    }> = [];
    const yStart = new Map<string, number>();
    let acc = 0;
    for (const y of years) {
      if (!yStart.has(y.year)) yStart.set(y.year, acc);
      for (const m of y.months) {
        const w = Math.max(1, Math.pow(m.count, 0.52));
        flat.push({ ym: m.ym, year: y.year, count: m.count, start: acc, end: acc + w });
        acc += w;
      }
    }
    const denom = Math.max(1, acc);
    // Thin out year labels so ticks stay spacious (>= 7.5% rail gap between labels)
    const ticks: Array<{ year: string; ratio: number }> = [];
    let lastRatio = -1;
    for (const [year, pos] of yStart.entries()) {
      const ratio = pos / denom;
      if (ticks.length === 0 || ratio - lastRatio >= 0.085) {
        ticks.push({ year, ratio });
        lastRatio = ratio;
      }
    }
    return { slots: flat, yearTicks: ticks, totalWeight: denom };
  }, [years]);

  const resolveAtClientY = useCallback(
    (clientY: number) => {
      const el = railRef.current;
      if (!el || slots.length === 0) return null;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      const target = ratio * totalWeight;
      let hit = slots[slots.length - 1];
      for (const s of slots) {
        if (target <= s.end) {
          hit = s;
          break;
        }
      }
      return { ratio, ym: hit.ym, year: hit.year, count: hit.count };
    },
    [slots, totalWeight],
  );

  // Active thumb position on rail
  const activeRatio = useMemo(() => {
    if (!slots.length) return 0;
    if (activeMonth !== 'all') {
      const hit = slots.find(s => s.ym === activeMonth);
      if (hit) return (hit.start + hit.end) / 2 / totalWeight;
    }
    if (activeYear !== 'all') {
      const hit = slots.find(s => s.year === activeYear);
      if (hit) return hit.start / totalWeight;
    }
    return 0;
  }, [slots, activeYear, activeMonth, totalWeight]);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    const info = resolveAtClientY(e.clientY);
    if (info) setHoverInfo(info);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const info = resolveAtClientY(e.clientY);
    if (info) setHoverInfo(info);
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (dragging) {
      const info = resolveAtClientY(e.clientY);
      setDragging(false);
      if (info) onJumpMonth(info.year, info.ym);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  if (slots.length === 0) return null;

  const displayRatio = hoverInfo ? hoverInfo.ratio : activeRatio;

  return (
    <aside className="vp-scrubber-col" aria-label={t('时间轴快速定位', 'Timeline scrubber')}>
      {(activeYear !== 'all' || activeMonth !== 'all') && (
        <button
          type="button"
          className="vp-scrubber-reset"
          title={t('回到最新照片', 'Back to latest')}
          onClick={onClearTime}
        >
          {t('最新', 'Now')}
        </button>
      )}
      <div
        ref={railRef}
        className={`vp-scrubber-rail${dragging ? ' is-dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={t('拖动快速跳转年月', 'Scrub photo timeline by year and month')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(displayRatio * 100)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          if (!dragging) setHoverInfo(null);
        }}
      >
        <span className="vp-scrubber-track" aria-hidden="true" />
        <span
          className="vp-scrubber-thumb"
          style={{ top: `${(displayRatio * 100).toFixed(2)}%` }}
          aria-hidden="true"
        />
        {yearTicks.map(tick => (
          <span
            key={tick.year}
            className={`vp-scrubber-tick${activeYear === tick.year ? ' is-active' : ''}`}
            style={{ top: `${(tick.ratio * 100).toFixed(2)}%` }}
          >
            {tick.year}
          </span>
        ))}

        {hoverInfo && (
          <div
            className="vp-scrubber-callout"
            style={{ top: `${(hoverInfo.ratio * 100).toFixed(2)}%` }}
          >
            <strong>{formatYearMonth(hoverInfo.ym)}</strong>
            <small>{hoverInfo.count.toLocaleString()} 张</small>
          </div>
        )}
      </div>
    </aside>
  );
}

export function VaultPhotosView({
  connected,
  onCreateTask,
}: {
  connected: boolean;
  onCreateTask?: (prompt: string) => void | Promise<void>;
}) {
  useLocale();
  const [overview, setOverview] = useState<TwinVaultPhotoOverview | null>(null);
  const [photos, setPhotos] = useState<TwinVaultPhotoItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const [scale, setScale] = useState<TimeScale>('days');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedPerson, setSelectedPerson] = useState<{ id: string; name: string } | null>(null);
  const [selectedCity, setSelectedCity] = useState<string>('');
  const [ribbonTab, setRibbonTab] = useState<'none' | 'people' | 'places'>('people');
  const [wallLayout, setWallLayout] = useState<'grid' | 'justified'>(() => {
    try {
      return localStorage.getItem('hither.photoWallLayout') === 'justified' ? 'justified' : 'grid';
    } catch {
      return 'grid';
    }
  });

  const [loadedIds, setLoadedIds] = useState<Set<string>>(() => new Set());
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const scaleIndicator = useSlidingIndicator<HTMLDivElement>(scale);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  // If user types a semantic search or picks person/place while in years/months overview, jump smoothly to days wall
  useEffect(() => {
    if (
      (debouncedQuery || selectedPerson || selectedCity) &&
      (scale === 'years' || scale === 'months')
    ) {
      setScale('days');
    }
  }, [debouncedQuery, selectedPerson, selectedCity, scale]);

  useEffect(() => {
    if (!connected) {
      setLoading(false);
      return;
    }
    let active = true;
    twinVaultApi
      .getPhotoOverview()
      .then(res => {
        if (active) setOverview(res);
      })
      .catch(() => {
        /* fallback gracefully */
      });
    return () => {
      active = false;
    };
  }, [connected]);

  const isWallScale = scale === 'days' || scale === 'compact' || scale === 'favorites';
  const isFavoritesScale = scale === 'favorites';

  useEffect(() => {
    if (!connected || !isWallScale) return;
    let active = true;
    setLoading(true);
    setError('');
    setPage(1);
    twinVaultApi
      .searchPhotos({
        q: debouncedQuery || undefined,
        personId: selectedPerson?.id || undefined,
        city: selectedCity || undefined,
        year: selectedYear !== 'all' && selectedMonth === 'all' ? selectedYear : undefined,
        month: selectedMonth !== 'all' ? selectedMonth : undefined,
        favorites: isFavoritesScale,
        limit: PAGE_SIZE,
        offset: 0,
      })
      .then(res => {
        if (!active) return;
        setPhotos(res.items);
        setPage(1);
        setHasMore(res.hasMore);
      })
      .catch(err => {
        if (!active) return;
        setError(err instanceof Error ? err.message : t('相册加载失败', 'Failed to load photos'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    connected,
    isWallScale,
    isFavoritesScale,
    debouncedQuery,
    selectedPerson,
    selectedCity,
    selectedYear,
    selectedMonth,
  ]);

  const loadMore = useCallback(() => {
    if (!connected || !isWallScale || loadingMore || loading || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    twinVaultApi
      .searchPhotos({
        q: debouncedQuery || undefined,
        personId: selectedPerson?.id || undefined,
        city: selectedCity || undefined,
        year: selectedYear !== 'all' && selectedMonth === 'all' ? selectedYear : undefined,
        month: selectedMonth !== 'all' ? selectedMonth : undefined,
        favorites: scale === 'favorites',
        limit: PAGE_SIZE,
        offset: (nextPage - 1) * PAGE_SIZE,
      })
      .then(res => {
        setPhotos(prev => {
          const seen = new Set(prev.map(p => p.id));
          return [...prev, ...res.items.filter(p => !seen.has(p.id))];
        });
        setPage(nextPage);
        setHasMore(res.hasMore);
      })
      .catch(err => {
        setError(
          err instanceof Error ? err.message : t('加载更多照片失败', 'Failed to load more photos'),
        );
      })
      .finally(() => setLoadingMore(false));
  }, [
    connected,
    isWallScale,
    debouncedQuery,
    scale,
    hasMore,
    loading,
    loadingMore,
    page,
    selectedCity,
    selectedMonth,
    selectedPerson,
    selectedYear,
  ]);

  const sentinelRef = useInfiniteSentinel(
    isWallScale && hasMore && !loading && !loadingMore,
    loadMore,
  );

  const visiblePhotos = useMemo(
    () => photos.filter(p => !failedIds.has(p.id)),
    [photos, failedIds],
  );

  const dayGroups = useMemo(() => {
    const groups: Array<{
      date: string;
      cities: string[];
      entries: Array<{ photo: TwinVaultPhotoItem; globalIndex: number }>;
    }> = [];
    const byDate = new Map<string, (typeof groups)[number]>();
    visiblePhotos.forEach((photo, globalIndex) => {
      const date = photo.date || '未知日期';
      let bucket = byDate.get(date);
      if (!bucket) {
        bucket = { date, cities: [], entries: [] };
        byDate.set(date, bucket);
        groups.push(bucket);
      }
      bucket.entries.push({ photo, globalIndex });
      if (photo.city && !bucket.cities.includes(photo.city)) {
        bucket.cities.push(photo.city);
      }
    });
    return groups;
  }, [visiblePhotos]);

  const activeYearEntry = useMemo(
    () => overview?.years.find(y => y.year === selectedYear) || null,
    [overview, selectedYear],
  );

  const maxYearCount = useMemo(
    () => Math.max(1, ...(overview?.years.map(y => y.count) || [1])),
    [overview],
  );

  const hasActiveFilter = Boolean(
    debouncedQuery ||
    selectedPerson ||
    selectedCity ||
    selectedYear !== 'all' ||
    selectedMonth !== 'all' ||
    scale === 'favorites',
  );

  function clearFilters() {
    setQuery('');
    setDebouncedQuery('');
    setSelectedPerson(null);
    setSelectedCity('');
    setSelectedYear('all');
    setSelectedMonth('all');
    if (scale === 'favorites') setScale('days');
  }

  function jumpToYear(year: string) {
    setSelectedYear(year);
    setSelectedMonth('all');
    setScale('months');
  }

  function jumpToMonth(year: string, ym: string) {
    setSelectedYear(year);
    setSelectedMonth(ym);
    setScale('days');
  }

  if (!connected) {
    return (
      <div className="vault-page">
        <header className="vault-header">
          <div className="vault-title-group">
            <div className="vault-title-row">
              <h1>{t('视觉记忆', 'Photos')}</h1>
            </div>
            <p className="vault-subtitle">
              {t(
                '连接本地记忆库或 Immich 相册后，可在这里按年、月、日、人物、地点与画面语义浏览照片。',
                'Connect your local vault or Immich library to explore photos by years, months, days, people, places, and semantic search.',
              )}
            </p>
          </div>
        </header>
        <Empty
          title={t('尚未连接相册记忆库', 'No photo vault connected')}
          description={t(
            '可在「分身建设」或「设置」中挂载本地记忆库。',
            'Configure your local memory vault in Twin setup or Settings.',
          )}
        />
      </div>
    );
  }

  return (
    <div className="vault-page is-wide vp-page">
      {/* Unified Locked 56px Apple Photos macOS Titlebar */}
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{t('视觉记忆', 'Photos')}</h1>
          {overview?.total ? (
            <span className="vault-topbar-meta">{overview.total.toLocaleString()}</span>
          ) : null}
        </div>

        <div className="vault-topbar-center">
          <div
            ref={scaleIndicator.containerRef}
            className="vault-seg-track"
            role="tablist"
            aria-label={t('相册时间尺度', 'Photo time scale')}
          >
            <span className="vault-seg-indicator" {...scaleIndicator.indicatorProps} />
            {(
              [
                ['years', t('年', 'Years')],
                ['months', t('月', 'Months')],
                ['days', t('日', 'Days')],
                ['compact', t('紧凑', 'Compact')],
                ['favorites', t('收藏', 'Favorites')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={scale === id}
                className="vault-seg-tab"
                onClick={() => setScale(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="vault-topbar-right">
          <div className="vault-search-shell is-compact" role="search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('语义搜图…', 'Search photos…')}
              aria-label={t('语义搜图', 'Search photos')}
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

          {overview && overview.people.length > 0 && (
            <button
              type="button"
              className={`vault-pill-btn${ribbonTab === 'people' ? ' is-active' : ''}`}
              onClick={() => setRibbonTab(prev => (prev === 'people' ? 'none' : 'people'))}
            >
              <Users />
              <span>{t('人物', 'People')}</span>
            </button>
          )}
          {overview && overview.places.length > 0 && (
            <button
              type="button"
              className={`vault-pill-btn${ribbonTab === 'places' ? ' is-active' : ''}`}
              onClick={() => setRibbonTab(prev => (prev === 'places' ? 'none' : 'places'))}
            >
              <MapPin />
              <span>{t('地点', 'Places')}</span>
            </button>
          )}
          {isWallScale && scale !== 'compact' && (
            <button
              type="button"
              className={`vault-pill-btn${wallLayout === 'justified' ? ' is-active' : ''}`}
              title={t('切换方格与原比例瀑布流', 'Toggle square grid and natural aspect masonry')}
              aria-pressed={wallLayout === 'justified'}
              onClick={() =>
                setWallLayout(prev => {
                  const next = prev === 'justified' ? 'grid' : 'justified';
                  try {
                    localStorage.setItem('hither.photoWallLayout', next);
                  } catch {
                    /* ignore */
                  }
                  return next;
                })
              }
            >
              <span>{wallLayout === 'justified' ? t('原比例', 'Aspect') : t('方格', 'Grid')}</span>
            </button>
          )}
          {hasActiveFilter && (
            <button type="button" className="vault-pill-btn" onClick={clearFilters}>
              <X />
              <span>{t('重置', 'Reset')}</span>
            </button>
          )}
        </div>
      </header>

      {/* People Faces Ribbon */}
      {ribbonTab === 'people' && overview && overview.people.length > 0 && (
        <div className="vp-people-ribbon" aria-label={t('按人物筛选', 'Filter by person')}>
          {overview.people.map(person => {
            const active = selectedPerson?.id === person.id;
            return (
              <PersonFaceChip
                key={person.id}
                person={person}
                active={active}
                onClick={() =>
                  setSelectedPerson(active ? null : { id: person.id, name: person.name })
                }
              />
            );
          })}
        </div>
      )}

      {/* Places Ribbon */}
      {ribbonTab === 'places' && overview && overview.places.length > 0 && (
        <div className="vp-places-ribbon" aria-label={t('按地点筛选', 'Filter by place')}>
          {overview.places.map(place => {
            const active = selectedCity === place.city;
            return (
              <button
                key={place.city}
                type="button"
                className={`vault-pill-btn${active ? ' is-active' : ''}`}
                onClick={() => setSelectedCity(active ? '' : place.city)}
              >
                <MapPin />
                <span>{place.city}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Active Drilldown Breadcrumb / Month Pills */}
      {isWallScale && activeYearEntry && activeYearEntry.months.length > 1 && (
        <div className="vp-months-bar" aria-label={t('按月份跳转', 'Jump to month')}>
          <button
            type="button"
            className={`vp-month-pill${selectedMonth === 'all' ? ' is-active' : ''}`}
            onClick={() => setSelectedMonth('all')}
          >
            {selectedYear}
            {t('年全年', '')}
          </button>
          {activeYearEntry.months.map(m => {
            const monthNum = Number(m.ym.slice(5, 7));
            const active = selectedMonth === m.ym;
            return (
              <button
                key={m.ym}
                type="button"
                className={`vp-month-pill${active ? ' is-active' : ''}`}
                onClick={() => setSelectedMonth(active ? 'all' : m.ym)}
              >
                <span>
                  {monthNum}
                  {t('月', '')}
                </span>
                <small>{m.count}</small>
              </button>
            );
          })}
        </div>
      )}

      {/* Active filter summary pills */}
      {(selectedPerson || selectedCity || debouncedQuery) && (
        <div className="vp-active-summary">
          {selectedPerson && (
            <span className="vault-mini-badge">
              <Users style={{ width: 12, height: 12 }} />
              {selectedPerson.name}
            </span>
          )}
          {selectedCity && (
            <span className="vault-mini-badge">
              <MapPin style={{ width: 12, height: 12 }} />
              {selectedCity}
            </span>
          )}
          {debouncedQuery && (
            <span className="vault-mini-badge">
              <Search style={{ width: 12, height: 12 }} />
              {t(`画面语义：${debouncedQuery}`, `Smart search: ${debouncedQuery}`)}
            </span>
          )}
        </div>
      )}

      <ErrorNotice error={error} />

      {/* YEARS VIEW — Apple Photos Year Cards with Representative Cover Photos & Monthly Rhythm */}
      {scale === 'years' ? (
        overview && overview.years.length > 0 ? (
          <div className="vp-years-grid">
            {overview.years.map(y => {
              const ratio = Math.max(0.08, y.count / maxYearCount);
              const maxM = Math.max(1, ...y.months.map(m => m.count));
              const monthLookup = new Map(y.months.map(m => [Number(m.ym.slice(5, 7)), m.count]));
              return (
                <button
                  key={y.year}
                  type="button"
                  className={`vp-year-card${y.coverUrl ? ' has-cover' : ''}`}
                  onClick={() => jumpToYear(y.year)}
                >
                  {y.coverUrl && (
                    <img
                      className="vp-cover-photo"
                      src={y.coverUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                  {y.coverUrl && <span className="vp-cover-smoked-glass" aria-hidden="true" />}
                  <div className="vp-year-card-head">
                    <strong>{y.year}</strong>
                    <span>
                      {y.count.toLocaleString()} {t('张', 'items')}
                    </span>
                  </div>
                  <div className="vp-year-spark" aria-hidden="true">
                    {Array.from({ length: 12 }, (_, idx) => {
                      const c = monthLookup.get(idx + 1) || 0;
                      const h = c > 0 ? Math.max(14, Math.round((c / maxM) * 100)) : 6;
                      return (
                        <i
                          key={idx}
                          style={{ height: `${h}%` }}
                          className={c > 0 ? 'has-data' : undefined}
                        />
                      );
                    })}
                  </div>
                  <div className="vp-year-card-foot">
                    <span>
                      {y.months.length} {t('个月有影像', 'active months')}
                    </span>
                    <span className="vp-year-bar">
                      <i style={{ width: `${Math.round(ratio * 100)}%` }} />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <Busy label={t('正在统计年份概览', 'Loading years')} />
        )
      ) : scale === 'months' ? (
        /* MONTHS VIEW — Grouped by Year with Real Cover Photography */
        overview && overview.years.length > 0 ? (
          <div className="vp-months-directory">
            {(selectedYear !== 'all'
              ? overview.years.filter(y => y.year === selectedYear)
              : overview.years
            ).map(y => {
              const maxM = Math.max(1, ...y.months.map(m => m.count));
              return (
                <section key={y.year} className="vp-month-year-section">
                  <header className="vp-day-header">
                    <h2>
                      {y.year}
                      {t('年', '')}
                    </h2>
                    <span className="vp-day-places">
                      {y.count.toLocaleString()} {t('张照片与影像', 'photos & videos')}
                    </span>
                  </header>
                  <div className="vp-months-grid">
                    {y.months.map(m => {
                      const mNum = Number(m.ym.slice(5, 7));
                      const pct = Math.max(8, Math.round((m.count / maxM) * 100));
                      return (
                        <button
                          key={m.ym}
                          type="button"
                          className={`vp-month-card${m.coverUrl ? ' has-cover' : ''}`}
                          onClick={() => jumpToMonth(y.year, m.ym)}
                        >
                          {m.coverUrl && (
                            <img
                              className="vp-cover-photo"
                              src={m.coverUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                          {m.coverUrl && (
                            <span className="vp-cover-smoked-glass" aria-hidden="true" />
                          )}
                          <div className="vp-month-card-top">
                            <strong>
                              {t(
                                `${mNum}月`,
                                new Date(2000, mNum - 1, 1).toLocaleString('en-US', {
                                  month: 'short',
                                }),
                              )}
                            </strong>
                            <span>{m.count.toLocaleString()}</span>
                          </div>
                          <span className="vp-year-bar">
                            <i style={{ width: `${pct}%` }} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <Busy label={t('正在加载月份目录', 'Loading months')} />
        )
      ) : (
        /* DAYS / COMPACT / FAVORITES WALL + RIGHT-EDGE PROPORTIONAL SCRUBBER */
        <div className="vp-stage">
          <div
            className={`vp-wall${scale === 'compact' ? ' is-compact' : ''}${
              scale !== 'compact' && wallLayout === 'justified' ? ' is-justified' : ''
            }`}
          >
            {loading ? (
              <Busy label={t('正在加载视觉记忆', 'Loading photos')} />
            ) : dayGroups.length === 0 ? (
              <Empty
                title={t('这一条件下没有匹配的照片', 'No matching photos')}
                description={t(
                  '试试切换年份、人物或换一个画面关键词。',
                  'Try switching year, person, or search keyword.',
                )}
              />
            ) : (
              <>
                {dayGroups.map(group => (
                  <section key={group.date} className="vp-day-group">
                    <header className="vp-day-header">
                      <h2>{formatPhotoDayHeading(group.date)}</h2>
                      {group.cities.length > 0 && (
                        <span className="vp-day-places">{group.cities.slice(0, 3).join('、')}</span>
                      )}
                    </header>

                    <div className="vp-justified-grid">
                      {group.entries.map(({ photo, globalIndex }) => {
                        const rawRatio =
                          photo.width && photo.height && photo.height > 0
                            ? photo.width / photo.height
                            : 1;
                        const ratio = Math.max(0.65, Math.min(2.1, rawRatio));
                        const isLoaded = loadedIds.has(photo.id);
                        return (
                          <button
                            key={photo.id}
                            type="button"
                            className={`vp-tile${isLoaded ? ' is-loaded' : ''}`}
                            style={{ '--tile-ratio': ratio } as CSSProperties}
                            aria-label={photo.description || photo.date}
                            onClick={() => setLightboxIndex(globalIndex)}
                          >
                            <img
                              src={photo.thumbnailUrl}
                              alt={photo.description || photo.date}
                              loading="lazy"
                              decoding="async"
                              onLoad={() =>
                                setLoadedIds(prev => {
                                  if (prev.has(photo.id)) return prev;
                                  const next = new Set(prev);
                                  next.add(photo.id);
                                  return next;
                                })
                              }
                              onError={() =>
                                setFailedIds(prev => {
                                  if (prev.has(photo.id)) return prev;
                                  const next = new Set(prev);
                                  next.add(photo.id);
                                  return next;
                                })
                              }
                            />
                            {photo.type === 'video' && photo.duration && (
                              <span className="vp-video-badge">{photo.duration}</span>
                            )}
                            {photo.isFavorite && (
                              <span className="vp-fav-badge" aria-label={t('已收藏', 'Favorite')}>
                                <Heart />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}

                {hasMore && (
                  <div ref={sentinelRef} className="vp-sentinel">
                    {loadingMore ? t('正在加载更早照片…', 'Loading earlier photos…') : ''}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right-Edge Google Photos / Immich Proportional Timeline Scrubber Rail */}
          {overview && overview.years.length > 1 && (
            <PhotoTimelineScrubber
              years={overview.years}
              activeYear={selectedYear}
              activeMonth={selectedMonth}
              onJumpMonth={(y, ym) => jumpToMonth(y, ym)}
              onClearTime={() => {
                setSelectedYear('all');
                setSelectedMonth('all');
              }}
            />
          )}
        </div>
      )}

      {/* Cinema Lightbox with Filmstrip & EXIF Inspector */}
      {lightboxIndex !== null && visiblePhotos[lightboxIndex] && (
        <VaultPhotoLightbox
          photos={visiblePhotos}
          index={lightboxIndex}
          onChangeIndex={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onCreateTask={onCreateTask}
        />
      )}
    </div>
  );
}
