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

export const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reduced' ||
  matchMedia('(prefers-reduced-motion: reduce)').matches;

export const initialGroups: ColorGroup[] = [
  { id: 0, query: '同事|项目协作', color: '#3c8ce0' },
  { id: 1, query: '父亲|母亲|家人|姐姐|弟弟|共同研究', color: '#d99f20' },
  { id: 2, query: '老师|导师|兴趣伙伴', color: '#9868b0' },
  { id: 3, query: '同学|朋友', color: '#4eaa59' },
];

export const groupColors = ['#9b78d0', '#639b88', '#ce9568', '#648fbd', '#c57491'];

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
      forced: hovered === node.id,
      priority:
        (active ? 1000 : neighbors.has(node.id) ? 100 : isSelf(node.id) ? 80 : 0) + node.degree,
    });
  }
  return visibleGraphLabels(candidates);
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
}) {
  const ctx = surface.getContext('2d');
  if (!ctx) return;
  const width = area.clientWidth,
    height = area.clientHeight,
    ratio = window.devicePixelRatio || 1;
  if (
    surface.width !== Math.round(width * ratio) ||
    surface.height !== Math.round(height * ratio)
  ) {
    surface.width = Math.round(width * ratio);
    surface.height = Math.round(height * ratio);
  }
  const color = (name: string, fallback: string) => {
    const element = palette?.querySelector(`.${name}`);
    return element ? getComputedStyle(element).color : fallback;
  };
  const secondary = color('secondary', '#929292'),
    edge = color('edge', '#d3d3d3'),
    accent = color('accent', '#8b6dcc'),
    background = color('background', '#fff');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(view.x, view.y);
  ctx.scale(view.k, view.k);
  const focusId = highlighted || selected;
  const idleEdgeAlpha =
    visibleRelations.length > 100 ? 0.16 : visibleRelations.length > 40 ? 0.26 : 0.44;
  for (const active of [false, true]) {
    ctx.beginPath();
    for (const relation of visibleRelations) {
      const isFocusedEdge =
        Boolean(focusId) && (relation.from === focusId || relation.to === focusId);
      if (isFocusedEdge !== active) continue;
      const a = nodeMap.get(relation.from),
        b = nodeMap.get(relation.to);
      if (!a || !b) continue;
      ctx.moveTo(a.x || 0, a.y || 0);
      ctx.lineTo(b.x || 0, b.y || 0);
    }
    ctx.strokeStyle = active ? accent : edge;
    ctx.lineWidth = (linkWidth * (active ? 1.3 : 0.65)) / view.k;
    ctx.globalAlpha = active ? 0.85 : focusId ? 0.06 : idleEdgeAlpha;
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const font = getComputedStyle(surface).fontFamily,
    labelScale = view.k,
    labelIds = labelVisibility(view);
  for (const relation of visibleRelations) {
    const active = relation.from === highlighted || relation.to === highlighted;
    if (!showLabels && !active) continue;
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
      muted = !!highlighted && !neighbors.has(node.id),
      active = selected === node.id || hovered === node.id;
    ctx.globalAlpha = muted ? 0.16 : 1;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = active ? accent : nodeColors.get(node.id) || secondary;
    ctx.fill();
    const opacity = labelOpacity(view.k, neighbors.has(node.id) || selected === node.id);
    if (labelIds.has(node.id)) {
      ctx.globalAlpha = opacity * (muted ? 0.16 : 1);
      const name = people.get(node.id)?.name || '',
        labelY = y + radius + 14 / labelScale;
      ctx.font = `${active ? 500 : 400} ${(active ? 13 : 12) / labelScale}px ${font}`;
      ctx.lineWidth = 4 / labelScale;
      ctx.strokeStyle = background;
      ctx.strokeText(name, x, labelY);
      ctx.fillStyle = active ? accent : secondary;
      ctx.fillText(name, x, labelY);
    }
  }
  ctx.globalAlpha = 1;
}
