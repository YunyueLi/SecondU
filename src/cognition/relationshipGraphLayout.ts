import type { Person, Relationship } from '../../shared/contracts';
import { spaceStorageKey } from '../space';
import { displayRole } from './display';
import { visibleGraphLabels, type GraphLabelCandidate, type GraphViewport } from './graphGeometry';
import type { GraphNode } from './graphLayout';

export type Gesture = {
  pointerId: number;
  x: number;
  y: number;
  viewport: GraphViewport;
  node?: GraphNode;
  nodeX: number;
  nodeY: number;
  moved: boolean;
};

export type ColorGroup = { id: number; query: string; color: string };
export type GraphClusterAnchor = {
  name: string;
  shortName: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  count: number;
};

export const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reduced' ||
  matchMedia('(prefers-reduced-motion: reduce)').matches;

export const initialGroups: ColorGroup[] = [
  { id: 0, query: '同事|项目协作', color: '#3c8ce0' },
  { id: 1, query: '父亲|母亲|家人|姐姐|弟弟|共同研究', color: '#d99f20' },
  { id: 2, query: '老师|导师|兴趣伙伴', color: '#9868b0' },
  { id: 3, query: '同学|朋友', color: '#4eaa59' },
];

export const groupColors = [
  '#ce9568',
  '#c57491',
  '#648fbd',
  '#639b88',
  '#8b76c8',
  '#5a9cb2',
  '#8c919b',
];

export function savedGroups(fallback: ColorGroup[], readOnly: boolean): ColorGroup[] {
  if (readOnly) return fallback;
  try {
    const value = JSON.parse(
      localStorage.getItem(spaceStorageKey('hither.graph.groups')) || 'null',
    );
    if (
      Array.isArray(value) &&
      value.every(
        group =>
          typeof group.id === 'number' &&
          typeof group.query === 'string' &&
          /^#[0-9a-f]{6}$/i.test(group.color),
      )
    )
      return value;
  } catch (error) {
    console.warn('Failed to load relationship graph color groups from localStorage', error);
  }
  return fallback;
}

export function persistGroups(groups: ColorGroup[]) {
  try {
    localStorage.setItem(spaceStorageKey('hither.graph.groups'), JSON.stringify(groups));
  } catch (error) {
    console.warn('Failed to save relationship graph color groups to localStorage', error);
  }
}

export function personMatches(person: Person, text: string) {
  return `${person.name} ${displayRole(person.role)} ${person.description}`
    .toLocaleLowerCase()
    .includes(text.trim().toLocaleLowerCase());
}

export function computeNodeColors(
  people: Person[],
  groups: ColorGroup[],
  categories: Array<{ id: string; color?: string }>,
  personCategories: Map<string, string[]>,
) {
  return new Map(
    people.map(person => [
      person.id,
      groups.find(
        group =>
          group.query.trim() &&
          group.query
            .split('|')
            .map(query => query.trim())
            .filter(Boolean)
            .some(query => personMatches(person, query)),
      )?.color ||
        categories.find(item => (personCategories.get(person.id) || []).includes(item.id))?.color,
    ]),
  );
}

export function computeLabelVisibility({
  view,
  area,
  nodes,
  visibleIds,
  neighbors,
  selected,
  hovered,
  people,
  isSelf,
  radiusOf,
  labelOpacity,
}: {
  view: GraphViewport;
  area: HTMLDivElement | null;
  nodes: Iterable<GraphNode>;
  visibleIds: Set<string>;
  neighbors: Set<string>;
  selected?: string;
  hovered?: string;
  people: Map<string, Person>;
  isSelf: (id: string) => boolean;
  radiusOf: (node: GraphNode, zoom?: number) => number;
  labelOpacity: (zoom: number, active?: boolean) => number;
}) {
  const candidates: GraphLabelCandidate[] = [];
  for (const node of nodes) {
    if (
      !visibleIds.has(node.id) ||
      labelOpacity(view.k, neighbors.has(node.id) || selected === node.id) <= 0
    )
      continue;
    const active = selected === node.id || hovered === node.id;
    const x = (node.x || 0) * view.k + view.x,
      y = (node.y || 0) * view.k + view.y;
    if (area && (x < -100 || x > area.clientWidth + 100 || y < -40 || y > area.clientHeight + 40))
      continue;
    candidates.push({
      id: node.id,
      x,
      y,
      radius: radiusOf(node, view.k),
      text: people.get(node.id)?.name || '',
      fontSize: active ? 13 : 12,
      forced: hovered === node.id || selected === node.id,
      priority:
        (active ? 2000 : neighbors.has(node.id) ? 300 : isSelf(node.id) ? 500 : 0) +
        Math.log10(1 + (node.weight || 0)) * 45 +
        node.degree * 6,
    });
  }
  return visibleGraphLabels(candidates);
}

const canvasPaletteCache = new WeakMap<
  HTMLCanvasElement,
  {
    themeKey: string;
    font: string;
    primary: string;
    secondary: string;
    edge: string;
    accent: string;
    background: string;
  }
>();

function readCanvasPalette(surface: HTMLCanvasElement, palette: HTMLDivElement | null) {
  const themeKey =
    typeof document !== 'undefined'
      ? `${document.documentElement.dataset.theme || ''}:${document.documentElement.className}`
      : 'default';
  const hit = canvasPaletteCache.get(surface);
  if (hit && hit.themeKey === themeKey) return hit;
  const color = (name: string, fallback: string) => {
    const element = palette?.querySelector(`.${name}`);
    return element ? getComputedStyle(element).color : fallback;
  };
  const next = {
    themeKey,
    font: getComputedStyle(surface).fontFamily,
    primary: color('primary', '#1a1a1a'),
    secondary: color('secondary', '#929292'),
    edge: color('edge', '#d3d3d3'),
    accent: color('accent', '#8b6dcc'),
    background: color('background', '#fff'),
  };
  canvasPaletteCache.set(surface, next);
  return next;
}

export function drawGraphCanvas({
  surface,
  area,
  palette,
  view,
  nodeMap,
  visibleIds,
  visibleRelations,
  highlighted,
  neighbors,
  selected,
  hovered,
  showLabels,
  linkWidth,
  nodeColors,
  people,
  radiusOf,
  labelOpacity,
  labelVisibility,
  clusters,
  isSelf,
}: {
  surface: HTMLCanvasElement;
  area: HTMLDivElement;
  palette: HTMLDivElement | null;
  view: GraphViewport;
  nodeMap: Map<string, GraphNode>;
  visibleIds: Set<string>;
  visibleRelations: Relationship[];
  highlighted?: string;
  neighbors: Set<string>;
  selected?: string;
  hovered?: string;
  showLabels: boolean;
  linkWidth: number;
  nodeColors: Map<string, string | undefined>;
  people: Map<string, Person>;
  radiusOf: (node: GraphNode, zoom?: number) => number;
  labelOpacity: (zoom: number, active?: boolean) => number;
  labelVisibility: (view: GraphViewport) => Set<string>;
  clusters?: GraphClusterAnchor[];
  isSelf?: (id: string) => boolean;
}) {
  const ctx = surface.getContext('2d');
  if (!ctx) return;
  const width = area.clientWidth,
    height = area.clientHeight,
    ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (
    surface.width !== Math.round(width * ratio) ||
    surface.height !== Math.round(height * ratio)
  ) {
    surface.width = Math.round(width * ratio);
    surface.height = Math.round(height * ratio);
  }
  const { font, primary, secondary, edge, accent, background } = readCanvasPalette(
    surface,
    palette,
  );
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(view.x, view.y);
  ctx.scale(view.k, view.k);
  const labelScale = view.k;
  const focusId = highlighted || selected;

  // 1. Subtle nebula cluster halos & editorial sector labels (only when clustered)
  if (clusters && clusters.length > 1) {
    const clusterAlpha = focusId ? 0.35 : 1;
    for (const c of clusters) {
      const grad = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, c.radius);
      grad.addColorStop(0, c.color);
      grad.addColorStop(1, 'transparent');
      ctx.save();
      ctx.globalAlpha = 0.055 * clusterAlpha;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Place sector labels radially outside each cluster to avoid colliding with inner stars; fade out on deep zoom
    const zoomFade = labelScale > 1.75 ? Math.max(0, 1 - (labelScale - 1.75) * 1.4) : 1;
    if (zoomFade > 0.05) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const clusterFontPx = Math.max(
        10,
        Math.min(11.5, 11 / Math.sqrt(Math.max(0.45, labelScale))),
      );
      const fontWorld = clusterFontPx / labelScale;
      ctx.font = `600 ${fontWorld}px ${font}`;
      for (const c of clusters) {
        if (c.count < 2) continue;
        const dist = Math.hypot(c.x, c.y) || 1;
        const ux = c.x / dist;
        const uy = c.y / dist;
        const lx = c.x + ux * (c.radius * 1.14);
        const ly = c.y + uy * (c.radius * 1.14);
        const label = `${c.shortName} ${c.count}`;
        const tw = ctx.measureText(label).width;
        const padX = 7 / labelScale;
        const padY = 4 / labelScale;
        const pillW = tw + padX * 2;
        const pillH = fontWorld + padY * 2;
        ctx.globalAlpha = 0.86 * clusterAlpha * zoomFade;
        ctx.fillStyle = background;
        ctx.beginPath();
        ctx.roundRect(lx - pillW / 2, ly - pillH / 2, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.globalAlpha = 0.22 * clusterAlpha * zoomFade;
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 0.8 / labelScale;
        ctx.stroke();
        ctx.globalAlpha = 0.82 * clusterAlpha * zoomFade;
        ctx.fillStyle = c.color;
        ctx.fillText(label, lx, ly);
      }
      ctx.restore();
    }
  }

  // 2. Curved de-cluttered edges: whisper-quiet radial hub arcs, crisp peer edges, bright focus highlights
  const isSelfId = (id: string) => (isSelf ? isSelf(id) : id === 'self');
  const drawEdgeCurve = (a: GraphNode, b: GraphNode, subtleCurve: boolean) => {
    const ax = a.x || 0,
      ay = a.y || 0,
      bx = b.x || 0,
      by = b.y || 0;
    ctx.moveTo(ax, ay);
    if (!subtleCurve) {
      ctx.lineTo(bx, by);
      return;
    }
    const mx = (ax + bx) / 2,
      my = (ay + by) / 2;
    const dx = bx - ax,
      dy = by - ay;
    const curve = 0.08;
    ctx.quadraticCurveTo(mx - dy * curve, my + dx * curve, bx, by);
  };

  const idleHubAlpha = visibleRelations.length > 100 ? 0.065 : 0.12;
  const idlePeerAlpha = visibleRelations.length > 100 ? 0.24 : 0.34;
  for (const pass of ['hub-idle', 'peer-idle', 'active'] as const) {
    ctx.beginPath();
    for (const relation of visibleRelations) {
      const isFocusedEdge =
        Boolean(focusId) && (relation.from === focusId || relation.to === focusId);
      const isHub = isSelfId(relation.from) || isSelfId(relation.to);
      if (pass === 'active' && !isFocusedEdge) continue;
      if (pass === 'hub-idle' && (isFocusedEdge || !isHub)) continue;
      if (pass === 'peer-idle' && (isFocusedEdge || isHub)) continue;
      const a = nodeMap.get(relation.from),
        b = nodeMap.get(relation.to);
      if (!a || !b) continue;
      drawEdgeCurve(a, b, isHub && Boolean(clusters && clusters.length > 1));
    }
    ctx.strokeStyle = pass === 'active' ? accent : edge;
    ctx.lineWidth =
      (linkWidth * (pass === 'active' ? 1.45 : pass === 'peer-idle' ? 0.9 : 0.55)) / view.k;
    ctx.globalAlpha =
      pass === 'active'
        ? 0.86
        : focusId
          ? 0.035
          : pass === 'peer-idle'
            ? idlePeerAlpha
            : idleHubAlpha;
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const labelIds = labelVisibility(view);
  for (const relation of visibleRelations) {
    const active = relation.from === highlighted || relation.to === highlighted;
    if (!showLabels && !active) continue;
    if (showLabels && !active && (isSelfId(relation.from) || isSelfId(relation.to))) continue;
    const a = nodeMap.get(relation.from),
      b = nodeMap.get(relation.to);
    if (!a || !b) continue;
    const x = ((a.x || 0) + (b.x || 0)) / 2,
      y = ((a.y || 0) + (b.y || 0)) / 2 - 7 / labelScale;
    ctx.globalAlpha = highlighted && !active ? 0.15 : 1;
    ctx.font = `${10 / labelScale}px ${font}`;
    ctx.lineWidth = 4 / labelScale;
    ctx.strokeStyle = background;
    ctx.strokeText(relation.label, x, y);
    ctx.fillStyle = active ? accent : secondary;
    ctx.fillText(relation.label, x, y);
  }
  for (const node of nodeMap.values()) {
    if (!visibleIds.has(node.id)) continue;
    const x = node.x || 0,
      y = node.y || 0,
      screenX = x * view.k + view.x,
      screenY = y * view.k + view.y;
    if (screenX < -100 || screenX > width + 100 || screenY < -60 || screenY > height + 60) continue;
    const radius = radiusOf(node, view.k) / view.k,
      muted = !!focusId && !neighbors.has(node.id) && node.id !== focusId,
      active = selected === node.id || hovered === node.id,
      selfNode = isSelfId(node.id),
      fill = active ? accent : selfNode ? primary : nodeColors.get(node.id) || secondary;
    ctx.globalAlpha = muted ? 0.16 : 1;
    // Soft outer halo on self and high-weight core stars
    if (selfNode || active || (node.weight || 0) >= 12_000) {
      ctx.save();
      ctx.globalAlpha = muted ? 0.05 : selfNode || active ? 0.22 : 0.14;
      ctx.beginPath();
      ctx.arc(x, y, radius + (selfNode || active ? 4.5 : 3) / labelScale, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (selfNode) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 1.5 / labelScale, 0, Math.PI * 2);
      ctx.strokeStyle = background;
      ctx.lineWidth = 1.5 / labelScale;
      ctx.stroke();
    }
    const opacity = labelOpacity(
      view.k,
      neighbors.has(node.id) || selected === node.id || selfNode,
    );
    if (labelIds.has(node.id)) {
      ctx.globalAlpha = opacity * (muted ? 0.16 : 1);
      const name = people.get(node.id)?.name || '',
        labelY = y + radius + 14 / labelScale;
      ctx.font = `${active || selfNode ? 600 : 450} ${(active || selfNode ? 13 : 11.5) / labelScale}px ${font}`;
      ctx.lineWidth = 4 / labelScale;
      ctx.strokeStyle = background;
      ctx.strokeText(name, x, labelY);
      ctx.fillStyle = active ? accent : selfNode ? primary : secondary;
      ctx.fillText(name, x, labelY);
    }
  }
  ctx.globalAlpha = 1;
}
