import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe, MapPin, Minus, Plus, X } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultPhotoPlace, TwinVaultPhotoSpot } from '../../../shared/contracts';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t } from '../../i18n';
import {
  ATLAS_WORLD_HEIGHT,
  ATLAS_WORLD_WIDTH,
  atlasTransitionBox,
  atlasXY,
  clamp,
  constrainAtlasBox,
  nearLongitude,
  projectAtlasPoint,
  type AtlasBox,
  type AtlasPose,
} from './atlas/atlasProjection';
import type { AtlasSceneHandle } from './atlas/atlasScene';
import { useVaultRedact } from './VaultRedactContext';

export interface ActivePlaceFilter {
  id: string;
  label: string;
  sublabel?: string;
  filterKind: 'country' | 'state' | 'city';
  filterValue: string;
  spotCount: number;
}

type PlacesMode = 'map' | 'cards';
type ProjectionMode = 'globe' | 'flat';

interface RegionPreset {
  id: string;
  label: string;
  lon: number;
  lat: number;
  globeZoom: number;
  flatHeight: number;
}

const REGION_PRESETS: readonly RegionPreset[] = [
  { id: 'all', label: '全部足迹', lon: 106, lat: 26, globeZoom: 1.04, flatHeight: 330 },
  { id: 'cn', label: '中国', lon: 109, lat: 31, globeZoom: 1.52, flatHeight: 195 },
  { id: 'jpkr', label: '日韩', lon: 133, lat: 36, globeZoom: 2.05, flatHeight: 118 },
  { id: 'sea', label: '东南亚', lon: 107, lat: 5, globeZoom: 1.65, flatHeight: 195 },
  { id: 'eu', label: '欧洲', lon: 5, lat: 48, globeZoom: 1.9, flatHeight: 145 },
];

interface MapCluster {
  id: string;
  x: number;
  y: number;
  opacity: number;
  lat: number;
  lon: number;
  spots: TwinVaultPhotoSpot[];
  coverUrl: string;
  label: string;
  sublabel: string;
  filterKind: 'country' | 'state' | 'city';
  filterValue: string;
}

function summarizeCluster(spots: TwinVaultPhotoSpot[]): {
  label: string;
  sublabel: string;
  filterKind: 'country' | 'state' | 'city';
  filterValue: string;
} {
  const byPlace = new Map<
    string,
    {
      count: number;
      label: string;
      sublabel: string;
      filterKind: 'country' | 'state' | 'city';
      filterValue: string;
    }
  >();
  const countries = new Set<string>();
  const states = new Set<string>();
  for (const s of spots) {
    if (s.country) countries.add(s.country);
    if (s.state) states.add(s.state);
    const fk: 'country' | 'state' | 'city' =
      s.filterKind || (s.state ? 'state' : s.country ? 'country' : 'city');
    const fv = s.filterValue || (fk === 'state' ? s.state : fk === 'country' ? s.country : s.city);
    const key = `${fk}:${fv}`;
    const cur = byPlace.get(key);
    if (cur) {
      cur.count += 1;
    } else {
      byPlace.set(key, {
        count: 1,
        label: s.placeLabel || s.label || s.city || s.state || s.countryLabel,
        sublabel: s.countryLabel,
        filterKind: fk,
        filterValue: fv,
      });
    }
  }
  const ranked = [...byPlace.values()].sort((a, b) => b.count - a.count);
  const top = ranked[0];
  if (!top) {
    return { label: t('足迹', 'Place'), sublabel: '', filterKind: 'city', filterValue: '' };
  }
  if (spots.length === 1) {
    const s = spots[0];
    const fk: 'country' | 'state' | 'city' =
      s.filterKind || (s.state ? 'state' : s.country ? 'country' : 'city');
    const fv = s.filterValue || (fk === 'state' ? s.state : fk === 'country' ? s.country : s.city);
    return {
      label: s.placeLabel || s.label || s.city || s.state || s.countryLabel,
      sublabel: s.countryLabel,
      filterKind: fk,
      filterValue: fv,
    };
  }
  if (countries.size === 1 && states.size > 2 && top.count / spots.length < 0.58) {
    const onlyCountry = spots[0].country;
    const countryLabel = spots[0].countryLabel || onlyCountry;
    return {
      label: countryLabel,
      sublabel: `${states.size} ${t('个地区', 'regions')}`,
      filterKind: 'country',
      filterValue: onlyCountry,
    };
  }
  return {
    label: top.label,
    sublabel: top.sublabel,
    filterKind: top.filterKind,
    filterValue: top.filterValue,
  };
}

function buildFlatBoxForCenter(
  lon: number,
  lat: number,
  flatHeight: number,
  width: number,
  height: number,
): AtlasBox {
  const center = atlasXY(lon, lat);
  const ratio = Math.max(0.5, width / Math.max(1, height));
  const h = clamp(flatHeight, 48, ATLAS_WORLD_HEIGHT);
  const w = h * ratio;
  return constrainAtlasBox({ x: center.x - w / 2, y: center.y - h / 2, w, h });
}

function computeClusters(
  spots: readonly TwinVaultPhotoSpot[],
  view: AtlasBox,
  pose: AtlasPose,
  width: number,
  height: number,
): MapCluster[] {
  if (!spots.length || width < 40 || height < 40) return [];
  const projected: Array<{
    spot: TwinVaultPhotoSpot;
    x: number;
    y: number;
    opacity: number;
  }> = [];
  const marginX = 28;
  const marginTop = 58;
  const marginBottom = 30;
  for (const spot of spots) {
    const p = projectAtlasPoint(spot.lon, spot.lat, view, width, height, pose);
    if (!p.visible) continue;
    if (p.x < marginX || p.x > width - marginX || p.y < marginTop || p.y > height - marginBottom) {
      continue;
    }
    projected.push({ spot, x: p.x, y: p.y, opacity: p.opacity });
  }

  const radius = pose.morph > 0.5 ? (pose.zoom > 1.7 ? 54 : 64) : view.w < 260 ? 52 : 62;
  const radiusSq = radius * radius;
  const buckets: Array<{
    sumX: number;
    sumY: number;
    sumLat: number;
    sumLon: number;
    maxOpacity: number;
    spots: TwinVaultPhotoSpot[];
  }> = [];

  for (const item of projected) {
    let best: (typeof buckets)[number] | null = null;
    let bestDist = Infinity;
    for (const b of buckets) {
      const cx = b.sumX / b.spots.length;
      const cy = b.sumY / b.spots.length;
      const d2 = (item.x - cx) ** 2 + (item.y - cy) ** 2;
      if (d2 <= radiusSq && d2 < bestDist) {
        best = b;
        bestDist = d2;
      }
    }
    if (best) {
      best.sumX += item.x;
      best.sumY += item.y;
      best.sumLat += item.spot.lat;
      best.sumLon += item.spot.lon;
      if (item.opacity > best.maxOpacity) best.maxOpacity = item.opacity;
      best.spots.push(item.spot);
    } else {
      buckets.push({
        sumX: item.x,
        sumY: item.y,
        sumLat: item.spot.lat,
        sumLon: item.spot.lon,
        maxOpacity: item.opacity,
        spots: [item.spot],
      });
    }
  }

  return buckets
    .map((b, idx) => {
      const meta = summarizeCluster(b.spots);
      const latest =
        b.spots.find(s => s.coverUrl && s.takenAt) || b.spots.find(s => s.coverUrl) || b.spots[0];
      return {
        id: `cluster-${idx}-${meta.filterKind}-${meta.filterValue}`,
        x: b.sumX / b.spots.length,
        y: b.sumY / b.spots.length,
        opacity: b.maxOpacity,
        lat: b.sumLat / b.spots.length,
        lon: b.sumLon / b.spots.length,
        spots: b.spots,
        coverUrl: latest.coverUrl,
        label: meta.label,
        sublabel: meta.sublabel,
        filterKind: meta.filterKind,
        filterValue: meta.filterValue,
      };
    })
    .sort((a, b) => a.spots.length - b.spots.length);
}

export function VaultPhotoPlaces({
  places,
  spots,
  activePlace,
  onSelectPlace,
}: {
  places: TwinVaultPhotoPlace[];
  spots: TwinVaultPhotoSpot[];
  activePlace: ActivePlaceFilter | null;
  onSelectPlace: (place: ActivePlaceFilter | null) => void;
}) {
  const { redacted, appendRedact, mediaBlurClass } = useVaultRedact();
  const [mode, setMode] = useState<PlacesMode>(() => (spots.length > 0 ? 'map' : 'cards'));
  const [projection, setProjection] = useState<ProjectionMode>('globe');
  const [atlasReady, setAtlasReady] = useState(false);
  const [atlasFailed, setAtlasFailed] = useState(false);
  const [isMorphing, setIsMorphing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [activePreset, setActivePreset] = useState<string>('all');
  const [countryFilter, setCountryFilter] = useState<string>('all');
  const [clusters, setClusters] = useState<MapCluster[]>([]);

  const modeIndicator = useSlidingIndicator<HTMLDivElement>(mode);
  const projIndicator = useSlidingIndicator<HTMLDivElement>(projection);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const spotsRef = useRef(spots);
  spotsRef.current = spots;

  // Imperative 60fps WebGL2 atlas controller refs (keeps VaultPhotosView isolated from drag frames)
  const sceneRef = useRef<AtlasSceneHandle | null>(null);
  const ctrlRef = useRef<{
    width: number;
    height: number;
    mode: ProjectionMode;
    box: AtlasBox;
    target: AtlasBox;
    pose: AtlasPose;
    globeTarget: { longitude: number; latitude: number; zoom: number };
    light: { x: number; y: number };
    lightTarget: { x: number; y: number };
    velocity: { longitude: number; latitude: number };
    morph: { from: number; to: number; elapsed: number; duration: number } | null;
    pointers: Map<number, { x: number; y: number }>;
    drag: { id: number; x: number; y: number; startX: number; startY: number; time: number } | null;
    pinch: { distance: number; x: number; y: number } | null;
    moved: boolean;
    suppressClickUntil: number;
    frame: number;
    last: number;
    lastClusterPush: number;
    schedule: () => void;
  }>({
    width: 960,
    height: 410,
    mode: 'globe',
    box: { x: 1180, y: 380, w: 720, h: 310 },
    target: { x: 1180, y: 380, w: 720, h: 310 },
    pose: { morph: 1, longitude: 106, latitude: 26, zoom: 1.04 },
    globeTarget: { longitude: 106, latitude: 26, zoom: 1.04 },
    light: { x: 0, y: 0 },
    lightTarget: { x: 0, y: 0 },
    velocity: { longitude: 0, latitude: 0 },
    morph: null,
    pointers: new Map(),
    drag: null,
    pinch: null,
    moved: false,
    suppressClickUntil: 0,
    frame: 0,
    last: 0,
    lastClusterPush: 0,
    schedule: () => {},
  });

  // Country summary pills for Cards mode
  const countries = useMemo(() => {
    const map = new Map<string, { country: string; label: string; count: number }>();
    for (const p of places) {
      const key = p.country || p.countryLabel || 'other';
      const label = p.countryLabel || p.country || t('其他', 'Other');
      const cur = map.get(key) || { country: key, label, count: 0 };
      cur.count += p.count;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [places]);

  const filteredCards = useMemo(() => {
    if (countryFilter === 'all') return places;
    return places.filter(p => (p.country || p.countryLabel || 'other') === countryFilter);
  }, [places, countryFilter]);

  // Sync visited glow texture when spots update
  useEffect(() => {
    sceneRef.current?.updateVisited(spots);
    ctrlRef.current.schedule();
  }, [spots]);

  // Main WebGL2 3D/2D Relief Atlas lifecycle
  useEffect(() => {
    if (mode !== 'map') return;
    const host = stageRef.current;
    if (!host) return;

    const ac = new AbortController();
    const { signal } = ac;
    const state = ctrlRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;

    const pushClusters = (force = false) => {
      const now = performance.now();
      if (!force && now - state.lastClusterPush < 42) return;
      state.lastClusterPush = now;
      if (state.morph) return;
      const view = atlasTransitionBox(state.box, state.pose.morph);
      setClusters(computeClusters(spotsRef.current, view, state.pose, state.width, state.height));
    };

    const renderFrame = (forceClusters = false) => {
      if (disposed || state.width < 2 || state.height < 2) return;
      const view = atlasTransitionBox(state.box, state.pose.morph);
      const scene = sceneRef.current;
      if (scene) {
        try {
          scene.render(view, state.width, state.height, state.light, state.pose);
        } catch {
          setAtlasFailed(true);
        }
      }
      pushClusters(forceClusters);
    };

    const tick = (now: number) => {
      state.frame = 0;
      if (disposed || document.hidden) return;
      const dt = Math.min(0.05, (now - (state.last || now - 16)) / 1000);
      state.last = now;
      const calm = reducedMotion.matches;
      const follow = calm ? 1 : 1 - Math.exp(-dt * 10.5);
      let more = false;

      if (state.morph) {
        state.morph.elapsed += dt;
        const progress = calm ? 1 : Math.min(1, state.morph.elapsed / state.morph.duration);
        const eased = progress * progress * (3 - 2 * progress);
        state.pose.morph = state.morph.from + (state.morph.to - state.morph.from) * eased;
        if (progress === 1) {
          state.pose.morph = state.morph.to;
          state.morph = null;
          setIsMorphing(false);
          pushClusters(true);
        } else {
          more = true;
        }
      }

      if (!state.drag && !state.pinch && !calm && state.mode === 'globe') {
        for (const key of ['longitude', 'latitude'] as const) {
          if (Math.abs(state.velocity[key]) > 0.08) {
            state.globeTarget[key] += state.velocity[key] * dt;
            state.velocity[key] *= Math.exp(-dt * 7);
            more = true;
          } else {
            state.velocity[key] = 0;
          }
        }
        state.globeTarget.latitude = clamp(state.globeTarget.latitude, -75, 75);
      }

      for (const key of ['x', 'y', 'w', 'h'] as const) {
        state.box[key] += (state.target[key] - state.box[key]) * follow;
        if (Math.abs(state.target[key] - state.box[key]) > 0.02) more = true;
        else state.box[key] = state.target[key];
      }

      for (const key of ['longitude', 'latitude', 'zoom'] as const) {
        state.pose[key] += (state.globeTarget[key] - state.pose[key]) * follow;
        if (Math.abs(state.globeTarget[key] - state.pose[key]) > 0.0006) more = true;
        else state.pose[key] = state.globeTarget[key];
      }

      for (const key of ['x', 'y'] as const) {
        state.light[key] +=
          (state.lightTarget[key] - state.light[key]) * (calm ? 1 : 1 - Math.exp(-dt * 5));
        if (Math.abs(state.lightTarget[key] - state.light[key]) > 0.003) more = true;
        else state.light[key] = state.lightTarget[key];
      }

      renderFrame(!more);
      if (more) schedule();
    };

    const schedule = () => {
      if (!state.frame && !disposed && !document.hidden) {
        state.frame = requestAnimationFrame(tick);
      }
    };
    state.schedule = schedule;

    let measured = false;
    const updateSize = () => {
      const rect = host.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w < 2 || h < 2) return;
      state.width = w;
      state.height = h;
      if (!measured) {
        measured = true;
        const initialBox = buildFlatBoxForCenter(106, 26, 330, w, h);
        state.target = initialBox;
        state.box = { ...initialBox };
      } else {
        const centerX = state.target.x + state.target.w / 2;
        const nextW = state.target.h * (w / h);
        state.target = constrainAtlasBox({ ...state.target, x: centerX - nextW / 2, w: nextW });
        state.box = { ...state.target };
      }
      schedule();
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(host);

    const themeObserver = new MutationObserver(() => schedule());
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const onVisibility = () => {
      if (!document.hidden) {
        state.last = 0;
        schedule();
      }
    };
    document.addEventListener('visibilitychange', onVisibility, { signal });

    // Dynamically import Three.js WebGL2 relief scene
    void (async () => {
      try {
        const { createAtlasScene } = await import('./atlas/atlasScene');
        if (signal.aborted) return;
        const nextScene = await createAtlasScene(host, spotsRef.current, signal, schedule);
        if (signal.aborted) {
          nextScene.dispose();
          return;
        }
        sceneRef.current = nextScene;
        setAtlasFailed(false);
        setAtlasReady(true);
        renderFrame(true);
        schedule();
      } catch {
        if (!signal.aborted) {
          setAtlasFailed(true);
        }
      }
    })();

    // Pointer, pinch, and wheel gesture handlers
    const stopVelocity = () => {
      state.velocity.longitude = 0;
      state.velocity.latitude = 0;
    };

    const pinchState = () => {
      const [a, b] = [...state.pointers.values()];
      return {
        distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    };

    const zoomBy = (factor: number, anchor = { x: 0.5, y: 0.5 }) => {
      stopVelocity();
      if (state.mode === 'globe') {
        state.globeTarget.zoom = clamp(state.globeTarget.zoom / factor, 0.78, 2.7);
      } else {
        const nextW = clamp(
          state.target.w * factor,
          80,
          Math.min(
            ATLAS_WORLD_WIDTH,
            (ATLAS_WORLD_HEIGHT * state.width) / Math.max(1, state.height),
          ),
        );
        const nextH = (nextW * state.height) / Math.max(1, state.width);
        state.target = constrainAtlasBox({
          x: state.target.x + (state.target.w - nextW) * anchor.x,
          y: state.target.y + (state.target.h - nextH) * anchor.y,
          w: nextW,
          h: nextH,
        });
      }
      schedule();
    };

    const panBy = (dx: number, dy: number, dt = 0.016, inertia = false) => {
      if (state.mode === 'globe') {
        const speed = 135 / Math.max(240, Math.min(state.width, state.height)) / state.pose.zoom;
        const dLon = -dx * speed;
        const dLat = dy * speed;
        state.globeTarget.longitude += dLon;
        state.globeTarget.latitude = clamp(state.globeTarget.latitude + dLat, -75, 75);
        state.pose.longitude = state.globeTarget.longitude;
        state.pose.latitude = state.globeTarget.latitude;
        if (inertia && !reducedMotion.matches) {
          state.velocity.longitude =
            state.velocity.longitude * 0.35 + clamp(dLon / dt, -140, 140) * 0.65;
          state.velocity.latitude =
            state.velocity.latitude * 0.35 + clamp(dLat / dt, -100, 100) * 0.65;
        }
      } else {
        const scale = state.width / Math.max(1, state.box.w);
        state.target = constrainAtlasBox({
          ...state.target,
          x: state.target.x - dx / scale,
          y: state.target.y - dy / scale,
        });
        state.box = { ...state.target };
      }
      schedule();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      stopVelocity();
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (state.pointers.size === 2) {
        state.pinch = pinchState();
        state.drag = null;
        state.moved = true;
        setIsDragging(true);
      } else if (state.pointers.size === 1) {
        state.drag = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          time: e.timeStamp,
        };
        state.moved = false;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !reducedMotion.matches) {
        const rect = host.getBoundingClientRect();
        state.lightTarget.x = ((e.clientX - rect.left) / Math.max(1, state.width)) * 2 - 1;
        state.lightTarget.y = 1 - ((e.clientY - rect.top) / Math.max(1, state.height)) * 2;
        schedule();
      }
      if (!state.pointers.has(e.pointerId)) return;
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (state.pointers.size >= 2 && state.pinch) {
        const next = pinchState();
        const rect = host.getBoundingClientRect();
        zoomBy(state.pinch.distance / next.distance, {
          x: (next.x - rect.left) / Math.max(1, state.width),
          y: (next.y - rect.top) / Math.max(1, state.height),
        });
        panBy(next.x - state.pinch.x, next.y - state.pinch.y);
        state.pinch = next;
        host.setPointerCapture(e.pointerId);
        return;
      }
      if (!state.drag || state.drag.id !== e.pointerId) return;
      if (!state.moved) {
        if (Math.hypot(e.clientX - state.drag.startX, e.clientY - state.drag.startY) < 5) return;
        state.moved = true;
        host.setPointerCapture(e.pointerId);
        setIsDragging(true);
      }
      const dt = clamp((e.timeStamp - state.drag.time) / 1000, 0.008, 0.06);
      panBy(e.clientX - state.drag.x, e.clientY - state.drag.y, dt, true);
      state.drag.x = e.clientX;
      state.drag.y = e.clientY;
      state.drag.time = e.timeStamp;
    };

    const onPointerEnd = (e: PointerEvent) => {
      if (!state.pointers.has(e.pointerId)) return;
      if (state.moved) state.suppressClickUntil = performance.now() + 260;
      if (state.drag && e.timeStamp - state.drag.time > 90) stopVelocity();
      state.pointers.delete(e.pointerId);
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      if (state.pointers.size === 1) {
        const [id, pt] = [...state.pointers.entries()][0];
        state.drag = { id, x: pt.x, y: pt.y, startX: pt.x, startY: pt.y, time: e.timeStamp };
        state.pinch = null;
        state.moved = false;
      } else if (state.pointers.size === 0) {
        state.drag = null;
        state.pinch = null;
        setIsDragging(false);
      }
      schedule();
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      const delta = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? state.height : 1);
      zoomBy(Math.exp(clamp(delta * 0.0022, -0.24, 0.24)), {
        x: (e.clientX - rect.left) / Math.max(1, state.width),
        y: (e.clientY - rect.top) / Math.max(1, state.height),
      });
    };

    const onPointerLeave = () => {
      state.lightTarget.x = 0;
      state.lightTarget.y = 0;
      schedule();
    };

    host.addEventListener('pointerdown', onPointerDown, { signal });
    host.addEventListener('pointermove', onPointerMove, { signal });
    host.addEventListener('pointerleave', onPointerLeave, { signal });
    host.addEventListener('wheel', onWheel, { passive: false, signal });
    window.addEventListener('pointerup', onPointerEnd, { signal });
    host.addEventListener('pointercancel', onPointerEnd, { signal });

    return () => {
      disposed = true;
      ac.abort();
      ro.disconnect();
      themeObserver.disconnect();
      cancelAnimationFrame(state.frame);
      state.frame = 0;
      state.pointers.clear();
      state.drag = null;
      state.pinch = null;
      sceneRef.current?.dispose();
      sceneRef.current = null;
      setAtlasReady(false);
    };
  }, [mode]);

  const switchProjection = useCallback((next: ProjectionMode) => {
    const state = ctrlRef.current;
    if (state.mode === next) return;
    state.mode = next;
    state.velocity.longitude = 0;
    state.velocity.latitude = 0;
    setProjection(next);
    const end = next === 'globe' ? 1 : 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      state.pose.morph = end;
      state.morph = null;
      setIsMorphing(false);
    } else {
      state.morph = {
        from: state.pose.morph,
        to: end,
        elapsed: 0,
        duration: Math.max(0.3, 1.15 * Math.abs(end - state.pose.morph)),
      };
      setIsMorphing(true);
    }
    state.schedule();
  }, []);

  const flyToPreset = useCallback((preset: RegionPreset) => {
    const state = ctrlRef.current;
    setActivePreset(preset.id);
    state.velocity.longitude = 0;
    state.velocity.latitude = 0;
    state.globeTarget.longitude = nearLongitude(preset.lon, state.pose.longitude);
    state.globeTarget.latitude = clamp(preset.lat, -75, 75);
    state.globeTarget.zoom = preset.globeZoom;
    state.target = buildFlatBoxForCenter(
      preset.lon,
      preset.lat,
      preset.flatHeight,
      state.width,
      state.height,
    );
    state.schedule();
  }, []);

  const zoomControl = useCallback((direction: 'in' | 'out') => {
    const state = ctrlRef.current;
    const factor = direction === 'in' ? 1 / 1.32 : 1.32;
    state.velocity.longitude = 0;
    state.velocity.latitude = 0;
    if (state.mode === 'globe') {
      state.globeTarget.zoom = clamp(state.globeTarget.zoom / factor, 0.78, 2.7);
    } else {
      const nextW = clamp(
        state.target.w * factor,
        80,
        Math.min(ATLAS_WORLD_WIDTH, (ATLAS_WORLD_HEIGHT * state.width) / Math.max(1, state.height)),
      );
      const nextH = (nextW * state.height) / Math.max(1, state.width);
      state.target = constrainAtlasBox({
        x: state.target.x + (state.target.w - nextW) * 0.5,
        y: state.target.y + (state.target.h - nextH) * 0.5,
        w: nextW,
        h: nextH,
      });
    }
    state.schedule();
  }, []);

  const handleClusterClick = (cluster: MapCluster) => {
    const state = ctrlRef.current;
    if (performance.now() <= state.suppressClickUntil || state.morph) return;
    const isSame =
      activePlace &&
      activePlace.filterKind === cluster.filterKind &&
      activePlace.filterValue === cluster.filterValue;
    if (isSame) {
      onSelectPlace(null);
      return;
    }
    onSelectPlace({
      id: `${cluster.filterKind}:${cluster.filterValue}`,
      label: cluster.label,
      sublabel: cluster.sublabel,
      filterKind: cluster.filterKind,
      filterValue: cluster.filterValue,
      spotCount: cluster.spots.length,
    });

    // Gently focus camera onto clicked cluster
    state.velocity.longitude = 0;
    state.velocity.latitude = 0;
    state.globeTarget.longitude = nearLongitude(cluster.lon, state.pose.longitude);
    state.globeTarget.latitude = clamp(cluster.lat, -75, 75);
    if (cluster.spots.length > 2) {
      state.globeTarget.zoom = clamp(Math.max(state.globeTarget.zoom, 1.65), 1.0, 2.4);
    }
    const nextFlatH = cluster.spots.length > 12 ? 165 : cluster.spots.length > 3 ? 115 : 88;
    state.target = buildFlatBoxForCenter(
      cluster.lon,
      cluster.lat,
      Math.min(state.target.h, nextFlatH),
      state.width,
      state.height,
    );
    state.schedule();
  };

  return (
    <section
      className="vp-places-panel"
      aria-label={t('按地点探索照片', 'Explore photos by place')}
    >
      <div className="vp-places-bar">
        <div className="vp-places-bar-left">
          <div
            ref={modeIndicator.containerRef}
            className="vault-seg-track is-compact"
            role="tablist"
            aria-label={t('地点视图切换', 'Places view mode')}
          >
            <span className="vault-seg-indicator" {...modeIndicator.indicatorProps} />
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'map'}
              className="vault-seg-tab"
              onClick={() => setMode('map')}
            >
              {t('足迹地图', 'Atlas')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'cards'}
              className="vault-seg-tab"
              onClick={() => setMode('cards')}
            >
              {t('目的地', 'Destinations')}
            </button>
          </div>
          <span className="vp-places-summary">
            {t(
              `${countries.length} 个国家与地区，${spots.length || places.length} 处足迹`,
              `${countries.length} countries/regions, ${spots.length || places.length} spots`,
            )}
          </span>
        </div>

        <div className="vp-places-bar-right">
          {mode === 'map'
            ? REGION_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  className={`vp-places-preset-btn${activePreset === preset.id ? ' is-active' : ''}`}
                  onClick={() => flyToPreset(preset)}
                >
                  {preset.label}
                </button>
              ))
            : null}
          {activePlace && (
            <button
              type="button"
              className="vp-places-active-chip"
              onClick={() => onSelectPlace(null)}
            >
              <MapPin />
              <span>{activePlace.label}</span>
              <X />
            </button>
          )}
        </div>
      </div>

      {mode === 'map' ? (
        <div
          ref={stageRef}
          className={`vp-map-stage${isDragging ? ' is-dragging' : ''}${isMorphing ? ' is-morphing' : ''}${atlasReady ? ' is-ready' : ''}`}
        >
          {!atlasReady && !atlasFailed && (
            <div className="vp-map-loading" role="status">
              {t('正在加载地形星图…', 'Loading topographic atlas…')}
            </div>
          )}

          {atlasFailed && (
            <div className="vp-map-loading" role="status">
              {t(
                '当前环境暂不支持 WebGL 地形渲染，请切换「目的地」浏览。',
                'WebGL relief unavailable; switch to Destinations.',
              )}
            </div>
          )}

          {/* Dynamic Apple Photos-style Rounded Photo Cluster Pins */}
          <div className="vp-map-pins" aria-label={t('地图照片聚合点', 'Map photo clusters')}>
            {clusters.map((cluster, idx) => {
              const isSelected =
                activePlace?.filterKind === cluster.filterKind &&
                activePlace?.filterValue === cluster.filterValue;
              const pinLabel = redacted ? t(`地点 ${idx + 1}`, `Place ${idx + 1}`) : cluster.label;
              return (
                <button
                  key={cluster.id}
                  type="button"
                  className={`vp-map-pin${isSelected ? ' is-selected' : ''}`}
                  style={{
                    transform: `translate3d(${Math.round(cluster.x)}px, ${Math.round(cluster.y)}px, 0)`,
                    opacity: isMorphing ? 0 : cluster.opacity,
                  }}
                  title={`${pinLabel}（${cluster.spots.length} 处足迹）`}
                  onClick={e => {
                    e.stopPropagation();
                    handleClusterClick(cluster);
                  }}
                >
                  <span className="vp-map-pin-frame">
                    <img
                      src={appendRedact(cluster.coverUrl)}
                      alt=""
                      loading="lazy"
                      className={mediaBlurClass}
                    />
                    {cluster.spots.length > 1 && (
                      <span className="vp-map-pin-badge">{cluster.spots.length}</span>
                    )}
                  </span>
                  <span className="vp-map-pin-stem" aria-hidden="true" />
                  <span className="vp-map-pin-label">{pinLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Bottom-Left 3D Globe / 2D Flat Projection Toggle */}
          <div className="vp-map-proj-dock">
            <div
              ref={projIndicator.containerRef}
              className="vault-seg-track is-compact vp-map-proj-track"
              role="group"
              aria-label={t('地图投影切换', 'Map projection')}
            >
              <span className="vault-seg-indicator" {...projIndicator.indicatorProps} />
              <button
                type="button"
                className="vault-seg-tab"
                aria-pressed={projection === 'globe'}
                aria-selected={projection === 'globe'}
                onClick={() => switchProjection('globe')}
              >
                3D
              </button>
              <button
                type="button"
                className="vault-seg-tab"
                aria-pressed={projection === 'flat'}
                aria-selected={projection === 'flat'}
                onClick={() => switchProjection('flat')}
              >
                2D
              </button>
            </div>
          </div>

          {/* Bottom-Right Floating Glass Zoom & Reset Controls */}
          <div
            className="vp-map-controls"
            role="group"
            aria-label={t('地图缩放控制', 'Map controls')}
          >
            <button
              type="button"
              aria-label={t('放大地图', 'Zoom in')}
              onClick={() => zoomControl('in')}
            >
              <Plus />
            </button>
            <button
              type="button"
              aria-label={t('缩小地图', 'Zoom out')}
              onClick={() => zoomControl('out')}
            >
              <Minus />
            </button>
            <button
              type="button"
              aria-label={t('重置视角', 'Reset atlas view')}
              title={t('重置视角', 'Reset atlas view')}
              onClick={() => flyToPreset(REGION_PRESETS[0])}
            >
              <Globe />
            </button>
          </div>
        </div>
      ) : (
        <div className="vp-places-cards-wrap">
          {countries.length > 1 && (
            <div className="vp-places-country-row">
              <button
                type="button"
                className={`vp-month-pill${countryFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => setCountryFilter('all')}
              >
                {t(`全部（${places.length}）`, `All (${places.length})`)}
              </button>
              {countries.map((c, idx) => (
                <button
                  key={c.country}
                  type="button"
                  className={`vp-month-pill${countryFilter === c.country ? ' is-active' : ''}`}
                  onClick={() => setCountryFilter(prev => (prev === c.country ? 'all' : c.country))}
                >
                  <span>{redacted ? t(`区域 ${idx + 1}`, `Region ${idx + 1}`) : c.label}</span>
                  <small>{c.count}</small>
                </button>
              ))}
            </div>
          )}

          <div className="vp-places-grid">
            {filteredCards.map((place, idx) => {
              const fk = place.filterKind || 'city';
              const fv = place.filterValue || place.city;
              const displayLabel = redacted
                ? t(`地点 ${idx + 1}`, `Place ${idx + 1}`)
                : place.label || place.city;
              const isSelected = activePlace?.filterKind === fk && activePlace?.filterValue === fv;
              return (
                <button
                  key={place.id || `${fk}:${fv}`}
                  type="button"
                  className={`vp-place-card${isSelected ? ' is-selected' : ''}`}
                  onClick={() =>
                    onSelectPlace(
                      isSelected
                        ? null
                        : {
                            id: place.id || `${fk}:${fv}`,
                            label: displayLabel,
                            sublabel: redacted ? undefined : place.countryLabel,
                            filterKind: fk,
                            filterValue: fv,
                            spotCount: place.count,
                          },
                    )
                  }
                >
                  {place.coverUrl ? (
                    <img
                      src={appendRedact(place.coverUrl)}
                      alt=""
                      loading="lazy"
                      className={`vp-place-card-img${mediaBlurClass ? ` ${mediaBlurClass}` : ''}`}
                    />
                  ) : (
                    <div className="vp-place-card-fallback">
                      <MapPin />
                    </div>
                  )}
                  <div className="vp-place-card-scrim" />
                  <div className="vp-place-card-copy">
                    <strong>{displayLabel}</strong>
                    <span>
                      {!redacted && place.countryLabel && place.countryLabel !== displayLabel
                        ? `${place.countryLabel}，${place.count} ${t('处足迹', 'spots')}`
                        : `${place.count} ${t('处足迹', 'spots')}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
