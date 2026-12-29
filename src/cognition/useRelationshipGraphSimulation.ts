import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { Simulation } from 'd3-force';
import type { Person, Relationship } from '../../shared/contracts';
import {
  fitGraphViewport,
  zoomGraphAt,
  screenToGraph,
  graphLabelOpacity,
  type GraphViewport,
} from './graphGeometry';
import {
  createGraphSimulation,
  applyGraphForces,
  graphScreenRadius,
  type GraphNode,
  type GraphLink,
  type GraphForces,
} from './graphLayout';
import {
  computeLabelVisibility,
  drawGraphCanvas,
  reducedMotion,
  type ColorGroup,
  type Gesture,
  type GraphClusterAnchor,
} from './relationshipGraphLayout';

export function shortenClusterLabel(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const stripped = s.includes('：') ? s.slice(s.lastIndexOf('：') + 1).trim() : s;
  return stripped.length > 8 ? `${stripped.slice(0, 7)}…` : stripped;
}

export function useRelationshipGraphSimulation({
  allPeople,
  allRelationships,
  people,
  visibleIds,
  visibleKey,
  visibleRelations,
  selected,
  hovered,
  focused,
  filter,
  showLabels,
  labelThreshold,
  nodeSize,
  linkWidth,
  forces,
  groups,
  nodeColors,
  nodeWeights,
  nodeClusters,
  clusterColors,
  coOccurrenceEdgeIds,
  showCoOccurrenceEdges = true,
  redacted = false,
  isSelf,
  onSelect,
  onClearSelection,
  onHover,
}: {
  allPeople: Person[];
  allRelationships: Relationship[];
  people: Map<string, Person>;
  visibleIds: Set<string>;
  visibleKey: string;
  visibleRelations: Relationship[];
  selected?: string;
  hovered?: string;
  focused?: string;
  filter: string;
  showLabels: boolean;
  labelThreshold: number;
  nodeSize: number;
  linkWidth: number;
  forces: GraphForces;
  groups: ColorGroup[];
  nodeColors: Map<string, string | undefined>;
  nodeWeights?: Map<string, number>;
  nodeClusters?: Map<string, string>;
  clusterColors?: Map<string, string>;
  coOccurrenceEdgeIds?: Set<string>;
  showCoOccurrenceEdges?: boolean;
  redacted?: boolean;
  isSelf: (id: string) => boolean;
  onSelect: (id: string) => void;
  onClearSelection: () => void;
  onHover: (id?: string) => void;
}) {
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const stageRef = useCallback((el: HTMLDivElement | null) => {
    stage.current = el;
    setStageEl(el);
  }, []);
  const [settling, setSettling] = useState(true);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [viewport, setViewport] = useState<GraphViewport>({ x: 0, y: 0, k: 1 });
  const stage = useRef<HTMLDivElement>(null),
    svg = useRef<SVGSVGElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    palette = useRef<HTMLDivElement>(null);
  const nodeMap = useRef(new Map<string, GraphNode>());
  const simulation = useRef<Simulation<GraphNode, GraphLink> | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const manualViewport = useRef(false);
  const viewportRef = useRef(viewport);
  const visibleRef = useRef(visibleIds);
  visibleRef.current = visibleIds;
  const hoveredRef = useRef(hovered);
  hoveredRef.current = hovered;
  const canvasMode = visibleIds.size > 40 || Boolean(nodeClusters && nodeClusters.size > 0);
  const drawCanvas = useRef<() => void>(() => {});
  const drawFrame = useRef(0);
  const stageRect = useRef<DOMRect | null>(null);
  const hoverFrame = useRef(0);
  const hoverPoint = useRef<{ x: number; y: number } | null>(null);
  const hoverTick = useRef<() => void>(() => {});

  const refreshStageRect = useCallback(() => {
    stageRect.current = stage.current?.getBoundingClientRect() ?? null;
  }, []);

  const cancelPendingHover = useCallback(() => {
    if (hoverFrame.current) {
      cancelAnimationFrame(hoverFrame.current);
      hoverFrame.current = 0;
    }
    hoverPoint.current = null;
  }, []);

  const scheduleDraw = useCallback(() => {
    if (!drawFrame.current)
      drawFrame.current = requestAnimationFrame(() => {
        drawFrame.current = 0;
        drawCanvas.current();
      });
  }, []);
  const applyViewport = useCallback(
    (next: GraphViewport | ((current: GraphViewport) => GraphViewport)) => {
      const resolved = typeof next === 'function' ? next(viewportRef.current) : next;
      viewportRef.current = resolved;
      if (canvasMode) {
        scheduleDraw();
      } else {
        setViewport(resolved);
      }
    },
    [canvasMode, scheduleDraw],
  );
  const publish = useCallback(() => {
    if (canvasMode) scheduleDraw();
    else setNodes([...nodeMap.current.values()]);
  }, [canvasMode, scheduleDraw]);

  const effectiveRelations = useMemo(() => {
    if (showCoOccurrenceEdges || !coOccurrenceEdgeIds || coOccurrenceEdgeIds.size === 0) {
      return visibleRelations;
    }
    return visibleRelations.filter(rel => !coOccurrenceEdgeIds.has(rel.id));
  }, [visibleRelations, showCoOccurrenceEdges, coOccurrenceEdgeIds]);

  const topology = useMemo(
    () =>
      JSON.stringify([
        visibleKey,
        effectiveRelations.map(relation => [relation.id, relation.from, relation.to]),
      ]),
    [visibleKey, effectiveRelations],
  );
  const highlighted = hovered;
  const neighbors = useMemo(
    () =>
      new Set(
        highlighted
          ? [
              highlighted,
              ...effectiveRelations
                .filter(relation => relation.from === highlighted || relation.to === highlighted)
                .flatMap(relation => [relation.from, relation.to]),
            ]
          : [],
      ),
    [highlighted, effectiveRelations],
  );
  const radiusOf = (node: GraphNode, zoom = viewportRef.current.k) =>
    Math.max(
      visibleIds.size <= 60 ? 4 : visibleIds.size <= 250 ? 2.5 : 1.5,
      graphScreenRadius(node.degree, zoom, nodeSize, isSelf(node.id), node.weight || 0),
    );
  const labelOpacity = (zoom: number, active = false) =>
    graphLabelOpacity(
      zoom,
      visibleIds.size <= 60
        ? 0
        : visibleIds.size <= 250
          ? Math.min(labelThreshold, 0.15)
          : labelThreshold,
      active,
    );
  const labelVisibility = (view: GraphViewport) =>
    computeLabelVisibility({
      view,
      area: stage.current,
      nodes: nodeMap.current.values(),
      visibleIds,
      neighbors,
      selected,
      hovered,
      people,
      isSelf,
      radiusOf,
      labelOpacity,
    });
  const svgLabelIds = canvasMode ? new Set<string>() : labelVisibility(viewport);
  const settingsRef = useRef({ forces, nodeSize });
  settingsRef.current = { forces, nodeSize };
  const appliedSettings = useRef('');

  const fit = useCallback(() => {
    const area = stage.current;
    if (!area || !area.clientWidth || !area.clientHeight) return;
    manualViewport.current = false;
    applyViewport(
      fitGraphViewport(
        [...nodeMap.current.values()].filter(node => visibleRef.current.has(node.id)),
        area.clientWidth,
        area.clientHeight,
      ),
    );
  }, [applyViewport]);

  const clusterAnchors = useMemo<GraphClusterAnchor[]>(() => {
    if (!nodeClusters || nodeClusters.size === 0) return [];
    const counts = new Map<string, number>();
    for (const id of visibleIds) {
      if (isSelf(id)) continue;
      const cname = nodeClusters.get(id);
      if (!cname) continue;
      counts.set(cname, (counts.get(cname) || 0) + 1);
    }
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (entries.length <= 1) return [];
    const ringR = visibleIds.size > 100 ? 340 : 250;
    return entries.map(([name, count], idx) => {
      const angle = (idx / entries.length) * Math.PI * 2 - Math.PI / 2;
      return {
        name,
        shortName: shortenClusterLabel(name),
        x: Math.cos(angle) * ringR,
        y: Math.sin(angle) * ringR,
        radius: Math.max(76, Math.min(165, 58 + Math.sqrt(count) * 18)),
        color: clusterColors?.get(name) || '#8b6dcc',
        count,
      };
    });
  }, [nodeClusters, visibleIds, isSelf, clusterColors]);

  useLayoutEffect(() => {
    const degrees = new Map<string, number>();
    for (const relation of effectiveRelations) {
      if (!people.has(relation.from) || !people.has(relation.to)) continue;
      degrees.set(relation.from, (degrees.get(relation.from) || 0) + 1);
      degrees.set(relation.to, (degrees.get(relation.to) || 0) + 1);
    }
    const anchorByName = new Map(clusterAnchors.map(c => [c.name, c]));
    let maxLogW = 1;
    if (nodeWeights) {
      for (const id of visibleIds) {
        const lw = Math.log10(1 + (nodeWeights.get(id) || 0));
        if (lw > maxLogW) maxLogW = lw;
      }
    }
    const nextNodes: GraphNode[] = allPeople
      .filter(person => visibleIds.has(person.id))
      .map(person => {
        const selfNode = isSelf(person.id);
        const weight = nodeWeights?.get(person.id) || 0;
        const clusterName = selfNode ? undefined : nodeClusters?.get(person.id);
        const anchor = clusterName ? anchorByName.get(clusterName) : undefined;
        // High-weight stars sit closer to the center along their circle's sector axis; weak ties sit further out
        const normWeight = maxLogW > 0 ? Math.log10(1 + weight) / maxLogW : 0;
        const radialScale = 1.24 - normWeight * 0.56; // 0.68 (inner core) -> 1.24 (outer halo)
        const clusterX = selfNode ? 0 : anchor ? anchor.x * radialScale : undefined;
        const clusterY = selfNode ? 0 : anchor ? anchor.y * radialScale : undefined;
        const targetDistance = selfNode ? 0 : Math.round(115 + (1 - normWeight) * 240);
        return {
          ...nodeMap.current.get(person.id),
          id: person.id,
          degree: degrees.get(person.id) || 0,
          weight,
          cluster: clusterName,
          clusterX,
          clusterY,
          targetDistance,
          fx: null,
          fy: null,
        };
      });
    nodeMap.current = new Map(nextNodes.map(node => [node.id, node]));
    const links: GraphLink[] = effectiveRelations
      .filter(relation => nodeMap.current.has(relation.from) && nodeMap.current.has(relation.to))
      .map(relation => {
        const isHubLink = isSelf(relation.from) || isSelf(relation.to);
        const otherId = isSelf(relation.from) ? relation.to : relation.from;
        const other = nodeMap.current.get(otherId);
        return {
          id: relation.id,
          source: relation.from,
          target: relation.to,
          isHubLink,
          targetDistance: isHubLink ? other?.targetDistance : 64,
        };
      });
    const current = settingsRef.current;
    const force = createGraphSimulation(nextNodes, links, current.forces, current.nodeSize);
    simulation.current = force;
    setNodes([...nextNodes]);
    setSettling(true);
    manualViewport.current = false;
    appliedSettings.current = JSON.stringify(current);
    force.on('tick', publish).on('end', () => {
      if (!manualViewport.current) fit();
    });
    let frame = 0,
      ticks = 0,
      cancelled = false;
    const settle = () => {
      const deadline = performance.now() + 8;
      do {
        force.tick();
        ticks++;
      } while (ticks < 300 && performance.now() < deadline);
      if (cancelled) return;
      if (!reducedMotion() || ticks >= 300) {
        publish();
        if (!manualViewport.current) fit();
      }
      if (ticks < 300) frame = requestAnimationFrame(settle);
      else setSettling(false);
    };
    frame = requestAnimationFrame(settle);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      force.stop();
      simulation.current = null;
    };
    // Rebuild topology only; unchanged records and locale switches preserve geometry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topology, canvasMode, publish, fit]);

  useEffect(() => {
    const signature = JSON.stringify({ forces, nodeSize });
    const force = simulation.current;
    if (!force || signature === appliedSettings.current) return;
    appliedSettings.current = signature;
    manualViewport.current = false;
    applyGraphForces(force, forces, nodeSize);
    force.alpha(0.65);
    if (reducedMotion()) {
      force.stop().tick(150);
      publish();
      fit();
    } else force.restart();
  }, [forces, nodeSize, publish, fit]);

  useLayoutEffect(() => {
    fit();
  }, [visibleKey, fit]);

  useLayoutEffect(() => {
    const area = stageEl;
    if (!area) return;
    let previous = { width: area.clientWidth, height: area.clientHeight };
    stageRect.current = area.getBoundingClientRect();
    if (!manualViewport.current) fit();
    scheduleDraw();
    const observer = new ResizeObserver(() => {
      stageRect.current = area.getBoundingClientRect();
      const next = { width: area.clientWidth, height: area.clientHeight };
      if (!next.width || !next.height) return;
      if (!manualViewport.current) fit();
      else
        applyViewport(current => ({
          ...current,
          x: current.x + (next.width - previous.width) / 2,
          y: current.y + (next.height - previous.height) / 2,
        }));
      previous = next;
      scheduleDraw();
    });
    observer.observe(area);
    window.addEventListener('resize', refreshStageRect, { passive: true });
    window.addEventListener('scroll', refreshStageRect, { passive: true, capture: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', refreshStageRect);
      window.removeEventListener('scroll', refreshStageRect, true);
    };
  }, [stageEl, fit, applyViewport, scheduleDraw, refreshStageRect]);

  useEffect(() => {
    const area = stageEl;
    if (!area) return;
    const wheel = (event: Event) => {
      if (!(event instanceof WheelEvent)) return;
      event.preventDefault();
      event.stopPropagation();
      if (gesture.current) return;
      manualViewport.current = true;
      const rect = area.getBoundingClientRect();
      stageRect.current = rect;
      if (!rect.width || !rect.height) return;
      const absX = Math.abs(event.deltaX);
      const absY = Math.abs(event.deltaY);
      // Horizontal two-finger trackpad pan or Shift+wheel pan (unless pinching with ctrlKey)
      if (!event.ctrlKey && (event.shiftKey || (absX > 2 && absX > absY * 1.35))) {
        const dx = event.shiftKey && absX === 0 ? event.deltaY : event.deltaX;
        const dy = event.shiftKey && absX === 0 ? 0 : event.deltaY;
        applyViewport(current => ({
          ...current,
          x: current.x - dx,
          y: current.y - dy,
        }));
        return;
      }
      // Cursor-anchored smooth zoom: crisp sensitivity for macOS trackpad pinch (ctrlKey) and mouse/trackpad scroll
      const rawDelta = event.deltaMode === 1 ? event.deltaY * 18 : event.deltaY;
      const clamped = Math.max(-160, Math.min(160, rawDelta));
      const sensitivity = event.ctrlKey ? 0.011 : 0.0024;
      const factor = Math.exp(-clamped * sensitivity);
      applyViewport(current =>
        zoomGraphAt(current, factor, event.clientX - rect.left, event.clientY - rect.top),
      );
    };
    const preventGesture = (event: Event) => {
      event.preventDefault();
    };
    area.addEventListener('wheel', wheel, { passive: false });
    area.addEventListener('gesturestart', preventGesture, { passive: false });
    area.addEventListener('gesturechange', preventGesture, { passive: false });
    area.addEventListener('pointerleave', cancelPendingHover);
    return () => {
      area.removeEventListener('wheel', wheel);
      area.removeEventListener('gesturestart', preventGesture);
      area.removeEventListener('gesturechange', preventGesture);
      area.removeEventListener('pointerleave', cancelPendingHover);
      cancelPendingHover();
    };
  }, [stageEl, applyViewport, cancelPendingHover]);

  drawCanvas.current = () => {
    if (!canvasMode || !canvas.current || !stage.current) return;
    const baseRelations =
      coOccurrenceEdgeIds && coOccurrenceEdgeIds.size > 0
        ? effectiveRelations.filter(r => !coOccurrenceEdgeIds.has(r.id))
        : effectiveRelations;
    drawGraphCanvas({
      surface: canvas.current,
      area: stage.current,
      palette: palette.current,
      view: viewportRef.current,
      nodeMap: nodeMap.current,
      visibleIds,
      visibleRelations: baseRelations,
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
      clusters: clusterAnchors,
      isSelf,
    });

    // Visually distinct person-to-person co-occurrence circle edges (dashed subtle curves)
    if (showCoOccurrenceEdges && coOccurrenceEdgeIds && coOccurrenceEdgeIds.size > 0) {
      const ctx = canvas.current.getContext('2d');
      if (ctx) {
        const view = viewportRef.current;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const focusId = highlighted || selected;
        const isDark =
          typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
        const baseColor = isDark ? 'rgba(218, 222, 236, 0.72)' : 'rgba(40, 46, 62, 0.56)';
        const accentColor = isDark ? '#b79cf2' : '#7a5ec4';

        ctx.save();
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.translate(view.x, view.y);
        ctx.scale(view.k, view.k);
        ctx.setLineDash([4.5 / view.k, 3.5 / view.k]);
        ctx.lineCap = 'round';

        for (const pass of ['idle', 'active'] as const) {
          ctx.beginPath();
          let count = 0;
          for (const rel of effectiveRelations) {
            if (!coOccurrenceEdgeIds.has(rel.id)) continue;
            const isActive = Boolean(focusId) && (rel.from === focusId || rel.to === focusId);
            if (pass === 'active' && !isActive) continue;
            if (pass === 'idle' && isActive) continue;
            const a = nodeMap.current.get(rel.from);
            const b = nodeMap.current.get(rel.to);
            if (!a || !b) continue;
            const ax = a.x || 0;
            const ay = a.y || 0;
            const bx = b.x || 0;
            const by = b.y || 0;
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            const dx = bx - ax;
            const dy = by - ay;
            ctx.moveTo(ax, ay);
            ctx.quadraticCurveTo(mx + dy * 0.14, my - dx * 0.14, bx, by);
            count++;
          }
          if (count === 0) continue;
          ctx.strokeStyle = pass === 'active' ? accentColor : baseColor;
          ctx.lineWidth = (linkWidth * (pass === 'active' ? 1.5 : 0.95)) / view.k;
          ctx.globalAlpha = pass === 'active' ? 0.92 : focusId ? 0.1 : 0.42;
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  };

  useEffect(() => {
    scheduleDraw();
  }, [
    viewport,
    selected,
    hovered,
    focused,
    filter,
    showLabels,
    labelThreshold,
    nodeSize,
    linkWidth,
    groups,
    nodes,
    canvasMode,
    visibleKey,
    allPeople,
    allRelationships,
    coOccurrenceEdgeIds,
    showCoOccurrenceEdges,
    redacted,
    scheduleDraw,
  ]);

  useEffect(() => {
    const observer = new MutationObserver(scheduleDraw);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    });
    const media = matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', scheduleDraw);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', scheduleDraw);
      cancelAnimationFrame(drawFrame.current);
      drawFrame.current = 0;
      cancelPendingHover();
    };
  }, [scheduleDraw, cancelPendingHover]);

  function hitNode(clientX: number, clientY: number) {
    const area = stage.current;
    if (!area) return;
    let rect = stageRect.current;
    if (!rect || (!rect.width && !rect.height)) {
      rect = area.getBoundingClientRect();
      stageRect.current = rect;
    }
    const view = viewportRef.current;
    const point = screenToGraph(view, clientX - rect.left, clientY - rect.top);
    let nearest: GraphNode | undefined,
      distance = Infinity;
    for (const node of nodeMap.current.values()) {
      if (!visibleIds.has(node.id)) continue;
      const candidate = Math.hypot((node.x || 0) - point.x, (node.y || 0) - point.y);
      if (candidate < Math.max(12, radiusOf(node) + 4) / view.k && candidate < distance) {
        nearest = node;
        distance = candidate;
      }
    }
    return nearest;
  }

  hoverTick.current = () => {
    if (!canvasMode || gesture.current || !hoverPoint.current) return;
    const { x, y } = hoverPoint.current;
    hoverPoint.current = null;
    const nextId = hitNode(x, y)?.id;
    if (nextId !== hoveredRef.current) {
      hoveredRef.current = nextId;
      onHover(nextId);
    }
  };

  function centerNode(id: string) {
    const node = nodeMap.current.get(id),
      area = stage.current;
    if (node && area) {
      manualViewport.current = true;
      applyViewport(current => ({
        ...current,
        x: area.clientWidth / 2 - (node.x || 0) * current.k,
        y: area.clientHeight / 2 - (node.y || 0) * current.k,
      }));
    }
  }

  function startGesture(
    event: ReactPointerEvent<SVGElement | HTMLCanvasElement>,
    node?: GraphNode,
  ) {
    if (event.button !== 0) return;
    cancelPendingHover();
    event.preventDefault();
    event.stopPropagation();
    const surface = canvasMode ? canvas.current : svg.current;
    surface?.focus({ preventScroll: true });
    surface?.setPointerCapture(event.pointerId);
    gesture.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      viewport: viewportRef.current,
      node,
      nodeX: node?.x || 0,
      nodeY: node?.y || 0,
      moved: false,
    };
    if (node) {
      node.fx = node.x;
      node.fy = node.y;
    }
  }

  function moveGesture(event: ReactPointerEvent<SVGSVGElement | HTMLCanvasElement>) {
    const current = gesture.current;
    if (canvasMode && !current) {
      hoverPoint.current = { x: event.clientX, y: event.clientY };
      if (!hoverFrame.current) {
        hoverFrame.current = requestAnimationFrame(() => {
          hoverFrame.current = 0;
          hoverTick.current();
        });
      }
    }
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x,
      dy = event.clientY - current.y;
    if (Math.hypot(dx, dy) > 3) {
      current.moved = true;
      manualViewport.current = true;
    }
    if (!current.moved) return;
    if (current.node) {
      current.node.fx = current.nodeX + dx / current.viewport.k;
      current.node.fy = current.nodeY + dy / current.viewport.k;
      current.node.x = current.node.fx;
      current.node.y = current.node.fy;
      const force = simulation.current;
      if (force) {
        if (reducedMotion()) force.alpha(0.3).alphaTarget(0).stop().tick(3);
        else force.alphaTarget(0.12).restart();
      }
      publish();
    } else
      applyViewport({
        ...current.viewport,
        x: current.viewport.x + dx,
        y: current.viewport.y + dy,
      });
  }

  function endGesture(event: ReactPointerEvent<SVGSVGElement | HTMLCanvasElement>) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (current.node) {
      current.node.fx = null;
      current.node.fy = null;
      simulation.current?.alphaTarget(0);
      if (current.moved && reducedMotion()) {
        simulation.current?.stop().tick(100);
        publish();
      }
      if (!current.moved && event.type === 'pointerup') onSelect(current.node.id);
    } else if (!current.moved && event.type === 'pointerup') {
      onClearSelection();
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function zoom(factor: number) {
    const area = stage.current;
    if (!area) return;
    manualViewport.current = true;
    applyViewport(current =>
      zoomGraphAt(current, factor, area.clientWidth / 2, area.clientHeight / 2),
    );
  }

  function canvasKey(event: ReactKeyboardEvent<SVGSVGElement | HTMLCanvasElement>) {
    if (canvasMode && ['n', 'p', 'Enter'].includes(event.key)) {
      event.preventDefault();
      if (event.key === 'Enter') {
        if (hovered) {
          onSelect(hovered);
          centerNode(hovered);
        }
        return;
      }
      const ids = [...visibleIds],
        index = ids.indexOf(hovered || '');
      const id = ids[(index + (event.key === 'n' ? 1 : ids.length - 1) + ids.length) % ids.length];
      if (id) {
        onHover(id);
        centerNode(id);
      }
      return;
    }
    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', 'Home', 'Escape'].includes(
        event.key,
      )
    )
      event.preventDefault();
    if (event.key === '+' || event.key === '=') zoom(1.2);
    else if (event.key === '-') zoom(1 / 1.2);
    else if (event.key === 'Home') fit();
    else if (event.key === 'Escape') {
      onHover(undefined);
      onClearSelection();
    } else if (event.key.startsWith('Arrow')) {
      manualViewport.current = true;
      const step = event.shiftKey ? 120 : 40;
      applyViewport(current => ({
        ...current,
        x: current.x + (event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0),
        y: current.y + (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0),
      }));
    }
  }

  return {
    stage: stageRef,
    stageRef: stage,
    svg,
    canvas,
    palette,
    gesture,
    nodeMap,
    nodes,
    viewport,
    settling,
    canvasMode,
    highlighted,
    neighbors,
    svgLabelIds,
    radiusOf,
    labelOpacity,
    fit,
    zoom,
    centerNode,
    hitNode,
    startGesture,
    moveGesture,
    endGesture,
    canvasKey,
    cancelPendingHover,
  };
}
