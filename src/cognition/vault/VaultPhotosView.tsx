import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Heart, MapPin, Minus, Plus, Search, Users, X } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultPhotoItem, TwinVaultPhotoOverview } from '../../../shared/contracts';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t, useLocale } from '../../i18n';
import { twinVaultApi, useInfiniteSentinel } from './useTwinVault';
import { VaultPhotoLightbox } from './VaultPhotoLightbox';
import { VaultPhotoPlaces, type ActivePlaceFilter } from './VaultPhotoPlaces';
import { VaultRedactToggle, redactPhotoItems, useVaultRedact } from './VaultRedactContext';
import './VaultStyles.css';
import './VaultPhotos.css';

type TimeScale = 'years' | 'months' | 'all';
type GridZoom = 0 | 1 | 2;

/** Apple Photos iOS/macOS aspect-ratio toggle glyph (outward arrows = expand to aspect, inward = crop to square). */
function PhotoAspectIcon({ mode }: { mode: 'grid' | 'justified' }) {
  const isAspect = mode === 'justified';
  return (
    <svg
      className={`vp-aspect-icon${isAspect ? ' is-aspect' : ''}`}
      width="17"
      height="17"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        className="vp-aspect-arrow-top"
        d={isAspect ? 'M10 5.3L7.6 2.3H12.4L10 5.3Z' : 'M10 2L12.4 5H7.6L10 2Z'}
        fill="currentColor"
      />
      <rect
        x="4.5"
        y="6.8"
        width="11"
        height="6.4"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        className="vp-aspect-arrow-bottom"
        d={isAspect ? 'M10 14.7L12.4 17.7H7.6L10 14.7Z' : 'M10 18L7.6 15H12.4L10 18Z'}
        fill="currentColor"
      />
    </svg>
  );
}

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
  const { appendRedact, avatarBlurClass } = useVaultRedact();
  const [failed, setFailed] = useState(false);
  const src = person.avatarUrl ? appendRedact(person.avatarUrl) : '';
  useEffect(() => {
    setFailed(false);
  }, [person.id, src]);
  return (
    <button
      type="button"
      className={`vp-person-chip${active ? ' is-active' : ''}`}
      onClick={onClick}
    >
      <span className="vp-person-avatar">
        {!failed && src ? (
          <img
            src={src}
            alt={person.name}
            loading="lazy"
            className={avatarBlurClass}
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

/** Swiss-watch / Immich-grade proportional timeline scrubber along right edge. */
function PhotoTimelineScrubber({
  years,
  activeYear,
  activeMonth,
  visibleYm,
  onJumpMonth,
  onClearTime,
}: {
  years: TwinVaultPhotoOverview['years'];
  activeYear: string;
  activeMonth: string;
  visibleYm: string;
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

  // Build proportional month slots weighted by pow(count, 0.45) so both dense recent years and older years stay navigable
  const { slots, yearTicks, minorNotches, totalWeight } = useMemo(() => {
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
        const w = Math.max(1.2, Math.pow(m.count, 0.45));
        flat.push({ ym: m.ym, year: y.year, count: m.count, start: acc, end: acc + w });
        acc += w;
      }
    }
    const denom = Math.max(1, acc);
    const ticks: Array<{ year: string; ratio: number }> = [];
    let lastRatio = -1;
    const entries = [...yStart.entries()];
    entries.forEach(([year, pos], idx) => {
      const ratio = pos / denom;
      const isLast = idx === entries.length - 1;
      if (ticks.length === 0 || ratio - lastRatio >= 0.088) {
        ticks.push({ year, ratio });
        lastRatio = ratio;
      } else if (isLast && ticks.length > 1 && ratio - ticks[ticks.length - 2].ratio >= 0.088) {
        // Prefer showing the earliest year anchor at the bottom of the rail
        ticks[ticks.length - 1] = { year, ratio };
        lastRatio = ratio;
      }
    });

    // Subtle precision micro-notches between year marks (cap ~28 evenly distributed dots)
    const notches: number[] = [];
    const notchCount = 26;
    for (let i = 1; i < notchCount; i++) {
      const r = i / notchCount;
      if (!ticks.some(tk => Math.abs(tk.ratio - r) < 0.022)) {
        notches.push(r);
      }
    }

    return { slots: flat, yearTicks: ticks, minorNotches: notches, totalWeight: denom };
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

  // Active indicator position: tracks explicit time jump OR live scrolled viewport month
  const effectiveYm = activeMonth !== 'all' ? activeMonth : visibleYm;
  const effectiveYear =
    activeYear !== 'all' ? activeYear : visibleYm ? visibleYm.slice(0, 4) : years[0]?.year || '';

  const activeRatio = useMemo(() => {
    if (!slots.length) return 0;
    if (effectiveYm) {
      const hit = slots.find(s => s.ym === effectiveYm);
      if (hit) return (hit.start + hit.end) / 2 / totalWeight;
    }
    if (activeYear !== 'all') {
      const hit = slots.find(s => s.year === activeYear);
      if (hit) return hit.start / totalWeight;
    }
    return 0;
  }, [slots, effectiveYm, activeYear, totalWeight]);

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

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!slots.length) return;
    if (e.key === 'Home') {
      e.preventDefault();
      onClearTime();
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      const last = slots[slots.length - 1];
      onJumpMonth(last.year, last.ym);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const curIdx = Math.max(
        0,
        slots.findIndex(s => s.ym === effectiveYm),
      );
      const nextIdx =
        e.key === 'ArrowDown' ? Math.min(slots.length - 1, curIdx + 1) : Math.max(0, curIdx - 1);
      const next = slots[nextIdx];
      onJumpMonth(next.year, next.ym);
    }
  }

  if (slots.length === 0) return null;

  const clampedHoverRatio = hoverInfo ? Math.max(0.02, Math.min(0.98, hoverInfo.ratio)) : 0;

  return (
    <aside className="vp-scrubber-col" aria-label={t('时间轴快速定位', 'Timeline scrubber')}>
      <div
        ref={railRef}
        className={`vp-scrubber-rail${dragging ? ' is-dragging' : ''}${hoverInfo ? ' is-hovering' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={t('拖动快速跳转年月', 'Scrub photo timeline by year and month')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((hoverInfo ? hoverInfo.ratio : activeRatio) * 100)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
        onPointerLeave={() => {
          if (!dragging) setHoverInfo(null);
        }}
      >
        {/* Subtle precision month cadence micro-notches */}
        {minorNotches.map((r, i) => (
          <span
            key={i}
            className="vp-scrubber-notch"
            style={{ top: `${(r * 100).toFixed(2)}%` }}
            aria-hidden="true"
          />
        ))}

        {/* Major year ticks + labels */}
        {yearTicks.map(tick => {
          const isCurrent = effectiveYear === tick.year;
          const isNearCursor = hoverInfo !== null && Math.abs(tick.ratio - hoverInfo.ratio) < 0.055;
          return (
            <span
              key={tick.year}
              className={`vp-scrubber-tick${isCurrent ? ' is-active' : ''}${isNearCursor ? ' is-dimmed' : ''}`}
              style={{ top: `${(tick.ratio * 100).toFixed(2)}%` }}
            >
              <span className="vp-scrubber-tick-label">{tick.year}</span>
              <i className="vp-scrubber-tick-mark" aria-hidden="true" />
            </span>
          );
        })}

        {/* Current viewport / active month indicator bar */}
        <span
          className="vp-scrubber-now"
          style={{ top: `${(activeRatio * 100).toFixed(2)}%` }}
          aria-hidden="true"
        />

        {/* Live hover/scrub optical laser hairline + Liquid Glass callout */}
        {hoverInfo && (
          <>
            <span
              className="vp-scrubber-cursor-line"
              style={{ top: `${(hoverInfo.ratio * 100).toFixed(2)}%` }}
              aria-hidden="true"
            />
            <div
              className="vp-scrubber-callout"
              style={{ top: `${(clampedHoverRatio * 100).toFixed(2)}%` }}
            >
              <strong>{formatYearMonth(hoverInfo.ym)}</strong>
              <small>{hoverInfo.count.toLocaleString()} 张</small>
            </div>
          </>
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
  const { redacted, appendRedact, mediaBlurClass } = useVaultRedact();
  const [overview, setOverview] = useState<TwinVaultPhotoOverview | null>(null);
  const [photos, setPhotos] = useState<TwinVaultPhotoItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const [scale, setScale] = useState<TimeScale>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedPerson, setSelectedPerson] = useState<{ id: string; name: string } | null>(null);
  const [activePlace, setActivePlace] = useState<ActivePlaceFilter | null>(null);
  const [ribbonTab, setRibbonTab] = useState<'none' | 'people' | 'places'>('people');
  const [wallLayout, setWallLayout] = useState<'grid' | 'justified'>(() => {
    try {
      return localStorage.getItem('hither.photoWallLayout') === 'justified' ? 'justified' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [gridZoom, setGridZoom] = useState<GridZoom>(() => {
    try {
      const raw = localStorage.getItem('hither.photoGridZoom');
      if (raw === '0') return 0;
      if (raw === '1') return 1;
      if (raw === '2') return 2;
    } catch {
      /* ignore */
    }
    return 1;
  });

  const [loadedIds, setLoadedIds] = useState<Set<string>>(() => new Set());
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [visibleYm, setVisibleYm] = useState<string>('');
  const wallRef = useRef<HTMLDivElement | null>(null);

  const scaleIndicator = useSlidingIndicator<HTMLDivElement>(scale);

  useEffect(() => {
    if (searchOpen) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  // If user types a semantic search, enables favorites, or picks person/place while in years/months overview, jump smoothly to all photos
  useEffect(() => {
    if (
      (debouncedQuery || selectedPerson || activePlace || favoritesOnly) &&
      (scale === 'years' || scale === 'months')
    ) {
      setScale('all');
    }
  }, [debouncedQuery, selectedPerson, activePlace, favoritesOnly, scale]);

  useEffect(() => {
    if (!connected) {
      setLoading(false);
      return;
    }
    let active = true;
    twinVaultApi
      .getPhotoOverview(redacted)
      .then(res => {
        if (active) setOverview(res);
      })
      .catch(() => {
        /* fallback gracefully */
      });
    return () => {
      active = false;
    };
  }, [connected, redacted]);

  const isWallScale = scale === 'all';
  const isFavoritesScale = favoritesOnly;

  useEffect(() => {
    if (!connected || !isWallScale) return;
    let active = true;
    setLoading(true);
    setError('');
    setPage(1);
    const placeQuery =
      activePlace?.filterKind === 'country'
        ? { country: activePlace.filterValue }
        : activePlace?.filterKind === 'state'
          ? { state: activePlace.filterValue }
          : activePlace?.filterKind === 'city'
            ? { city: activePlace.filterValue }
            : {};
    twinVaultApi
      .searchPhotos({
        q: debouncedQuery || undefined,
        personId: selectedPerson?.id || undefined,
        ...placeQuery,
        year: selectedYear !== 'all' && selectedMonth === 'all' ? selectedYear : undefined,
        month: selectedMonth !== 'all' ? selectedMonth : undefined,
        favorites: isFavoritesScale,
        limit: PAGE_SIZE,
        offset: 0,
        redact: redacted,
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
    activePlace,
    selectedYear,
    selectedMonth,
    redacted,
  ]);

  const loadMore = useCallback(() => {
    if (!connected || !isWallScale || loadingMore || loading || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    const placeQuery =
      activePlace?.filterKind === 'country'
        ? { country: activePlace.filterValue }
        : activePlace?.filterKind === 'state'
          ? { state: activePlace.filterValue }
          : activePlace?.filterKind === 'city'
            ? { city: activePlace.filterValue }
            : {};
    twinVaultApi
      .searchPhotos({
        q: debouncedQuery || undefined,
        personId: selectedPerson?.id || undefined,
        ...placeQuery,
        year: selectedYear !== 'all' && selectedMonth === 'all' ? selectedYear : undefined,
        month: selectedMonth !== 'all' ? selectedMonth : undefined,
        favorites: favoritesOnly,
        limit: PAGE_SIZE,
        offset: (nextPage - 1) * PAGE_SIZE,
        redact: redacted,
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
    favoritesOnly,
    hasMore,
    loading,
    loadingMore,
    page,
    activePlace,
    redacted,
    selectedMonth,
    selectedPerson,
    selectedYear,
  ]);

  const sentinelRef = useInfiniteSentinel(
    isWallScale && hasMore && !loading && !loadingMore,
    loadMore,
  );

  const visiblePhotos = useMemo(
    () =>
      redactPhotoItems(
        photos.filter(p => !failedIds.has(p.id)),
        redacted,
      ),
    [photos, failedIds, redacted],
  );

  const redactedPlaces = useMemo(
    () =>
      overview?.places
        ? redacted
          ? overview.places.map(place =>
              place.coverUrl ? { ...place, coverUrl: appendRedact(place.coverUrl) } : place,
            )
          : overview.places
        : [],
    [overview?.places, redacted, appendRedact],
  );

  const redactedPlaceSpots = useMemo(
    () =>
      overview?.placeSpots
        ? redacted
          ? overview.placeSpots.map(spot =>
              spot.coverUrl ? { ...spot, coverUrl: appendRedact(spot.coverUrl) } : spot,
            )
          : overview.placeSpots
        : [],
    [overview?.placeSpots, redacted, appendRedact],
  );

  // Live scroll-sync: keep right-edge timeline scrubber anchored to the month currently visible at top of viewport
  useEffect(() => {
    if (!isWallScale) return;
    const wall = wallRef.current;
    if (!wall) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const groups = wall.querySelectorAll<HTMLElement>('.vp-day-group[data-ym]');
      if (!groups.length) return;
      const anchorY = 120;
      let chosen = groups[0].dataset.ym || '';
      for (const el of groups) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY) {
          chosen = el.dataset.ym || chosen;
        } else {
          break;
        }
      }
      if (chosen) {
        setVisibleYm(prev => (prev === chosen ? prev : chosen));
      }
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(measure);
    };
    measure();
    const scrollParent = wall.closest('.app-workspace, .cognition-workspace') || window;
    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      scrollParent.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll);
    };
  }, [isWallScale, visiblePhotos.length]);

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
    activePlace ||
    selectedYear !== 'all' ||
    selectedMonth !== 'all' ||
    favoritesOnly,
  );

  function clearFilters() {
    setQuery('');
    setDebouncedQuery('');
    setSearchOpen(false);
    setSelectedPerson(null);
    setActivePlace(null);
    setSelectedYear('all');
    setSelectedMonth('all');
    setFavoritesOnly(false);
  }

  function stepGridZoom(delta: -1 | 1) {
    setGridZoom(prev => {
      const next = Math.max(0, Math.min(2, prev + delta)) as GridZoom;
      try {
        localStorage.setItem('hither.photoGridZoom', String(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function jumpToYear(year: string) {
    setSelectedYear(year);
    setSelectedMonth('all');
    setScale('months');
  }

  function jumpToMonth(year: string, ym: string) {
    setSelectedYear(year);
    setSelectedMonth(ym);
    setScale('all');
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
      <header className="vault-topbar is-photos-bar">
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
                ['all', t('所有', 'All')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={scale === id}
                className="vault-seg-tab"
                onClick={() => {
                  if (
                    id === 'all' &&
                    scale === 'all' &&
                    (selectedYear !== 'all' || selectedMonth !== 'all')
                  ) {
                    setSelectedYear('all');
                    setSelectedMonth('all');
                  } else {
                    setScale(id);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div
          className={`vault-topbar-right vp-topbar-right${searchOpen || query ? ' is-searching' : ''}`}
        >
          {searchOpen || query ? (
            <div className="vault-search-shell vp-search-popover" role="search">
              <Search aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    if (query) {
                      setQuery('');
                    } else {
                      setSearchOpen(false);
                    }
                  }
                }}
                onBlur={() => {
                  if (!query.trim()) setSearchOpen(false);
                }}
                placeholder={t('语义搜图…', 'Search photos…')}
                aria-label={t('语义搜图', 'Search photos')}
              />
              <button
                type="button"
                className="vault-icon-pill"
                style={{ width: 22, height: 22 }}
                aria-label={query ? t('清空搜索', 'Clear search') : t('收起搜索', 'Close search')}
                onMouseDown={e => e.preventDefault()}
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
              >
                <X />
              </button>
            </div>
          ) : null}

          <VaultRedactToggle compact />

          <button
            type="button"
            className={`vault-icon-pill vp-topbar-icon-btn${searchOpen || debouncedQuery ? ' is-active' : ''}`}
            aria-label={t('语义搜图', 'Search photos')}
            title={t('语义搜图', 'Search photos')}
            onClick={() => setSearchOpen(true)}
          >
            <Search />
          </button>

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

          <button
            type="button"
            className={`vault-icon-pill vp-topbar-icon-btn${favoritesOnly ? ' is-active' : ''}`}
            aria-label={t('只看收藏', 'Favorites only')}
            title={t('只看收藏', 'Favorites only')}
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly(prev => !prev)}
          >
            <Heart />
          </button>

          <button
            type="button"
            className="vault-icon-pill vp-topbar-icon-btn"
            disabled={!isWallScale}
            aria-label={
              wallLayout === 'justified'
                ? t('切换为方格网格', 'Switch to square grid')
                : t('切换为原比例显示', 'Switch to aspect ratio grid')
            }
            title={
              wallLayout === 'justified'
                ? t('切回方格网格', 'Crop to square grid')
                : t('按原比例显示', 'Show original aspect ratio')
            }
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
            <PhotoAspectIcon mode={wallLayout} />
          </button>

          <div
            className={`vp-zoom-stepper${!isWallScale ? ' is-disabled' : ''}`}
            role="group"
            aria-label={t('缩放照片网格', 'Zoom photo grid')}
          >
            <button
              type="button"
              disabled={!isWallScale || gridZoom === 0}
              aria-label={t('缩小网格', 'Zoom out grid')}
              title={t('缩小照片（更紧凑）', 'Smaller thumbnails')}
              onClick={() => stepGridZoom(-1)}
            >
              <Minus />
            </button>
            <button
              type="button"
              disabled={!isWallScale || gridZoom === 2}
              aria-label={t('放大网格', 'Zoom in grid')}
              title={t('放大照片', 'Larger thumbnails')}
              onClick={() => stepGridZoom(1)}
            >
              <Plus />
            </button>
          </div>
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

      {/* Places Interactive Map & Destinations Panel */}
      {ribbonTab === 'places' && overview && overview.places.length > 0 && (
        <VaultPhotoPlaces
          places={redactedPlaces}
          spots={redactedPlaceSpots}
          activePlace={activePlace}
          onSelectPlace={setActivePlace}
        />
      )}

      {/* Active filter summary pills */}
      {(selectedPerson || activePlace || debouncedQuery || favoritesOnly) && (
        <div className="vp-active-summary">
          {favoritesOnly && (
            <span className="vault-mini-badge">
              <Heart style={{ width: 12, height: 12 }} />
              {t('已收藏', 'Favorites')}
            </span>
          )}
          {selectedPerson && (
            <span className="vault-mini-badge">
              <Users style={{ width: 12, height: 12 }} />
              {selectedPerson.name}
            </span>
          )}
          {activePlace && (
            <span className="vault-mini-badge">
              <MapPin style={{ width: 12, height: 12 }} />
              {activePlace.label}
            </span>
          )}
          {debouncedQuery && (
            <span className="vault-mini-badge">
              <Search style={{ width: 12, height: 12 }} />
              {t(`画面语义：${debouncedQuery}`, `Smart search: ${debouncedQuery}`)}
            </span>
          )}
          {hasActiveFilter && (
            <button type="button" className="vp-clear-filter-btn" onClick={clearFilters}>
              <X style={{ width: 12, height: 12 }} />
              <span>{t('清除筛选', 'Clear')}</span>
            </button>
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
                      className={`vp-cover-photo${mediaBlurClass ? ` ${mediaBlurClass}` : ''}`}
                      src={appendRedact(y.coverUrl)}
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
                              className={`vp-cover-photo${mediaBlurClass ? ` ${mediaBlurClass}` : ''}`}
                              src={appendRedact(m.coverUrl)}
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
        /* ALL PHOTOS WALL + RIGHT-EDGE PROPORTIONAL SCRUBBER */
        <div className="vp-stage">
          <div
            ref={wallRef}
            className={`vp-wall${gridZoom === 0 ? ' is-compact' : gridZoom === 2 ? ' is-large' : ''}${
              wallLayout === 'justified' ? ' is-justified' : ''
            }`}
          >
            {activeYearEntry && (
              <div className="vp-months-bar" aria-label={t('按月份跳转', 'Jump to month')}>
                <button
                  type="button"
                  className="vp-month-pill vp-month-reset"
                  onClick={() => {
                    setSelectedYear('all');
                    setSelectedMonth('all');
                  }}
                >
                  {t('↑ 最新', '↑ Latest')}
                </button>
                {activeYearEntry.months.length > 1 && (
                  <button
                    type="button"
                    className={`vp-month-pill${selectedMonth === 'all' ? ' is-active' : ''}`}
                    onClick={() => setSelectedMonth('all')}
                  >
                    {selectedYear}
                    {t('年全年', '')}
                  </button>
                )}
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
                  <section
                    key={group.date}
                    className="vp-day-group"
                    data-ym={group.date.slice(0, 7)}
                  >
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
                              src={appendRedact(photo.thumbnailUrl)}
                              alt={photo.description || photo.date}
                              className={mediaBlurClass}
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

          {/* Right-Edge Swiss-Watch Proportional Timeline Scrubber */}
          {overview && overview.years.length > 1 && (
            <PhotoTimelineScrubber
              years={overview.years}
              activeYear={selectedYear}
              activeMonth={selectedMonth}
              visibleYm={visibleYm}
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
