import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force';
import type { Simulation, SimulationNodeDatum, SimulationLinkDatum } from 'd3-force';
export interface GraphNode extends SimulationNodeDatum {
  id: string;
  degree: number;
  weight?: number;
  cluster?: string;
  clusterX?: number;
  clusterY?: number;
  targetDistance?: number;
}
export interface GraphLink extends SimulationLinkDatum<GraphNode> {
  id: string;
  isHubLink?: boolean;
  targetDistance?: number;
}
export type GraphForces = { center: number; repel: number; link: number; distance: number };
export const DEFAULT_GRAPH_FORCES: GraphForces = { center: 5, repel: 320, link: 65, distance: 110 };
/** World-space radius: crisp jewel-like star hierarchy scaled by interaction weight & degree. */
export function graphNodeRadius(degree: number, size = 1, self = false, weight = 0): number {
  if (self) return 8.5 * size;
  const weightRadius = weight > 0 ? 2.2 + Math.min(5.2, Math.log10(1 + weight) * 1.05) : 0;
  const degreeRadius = 2.4 + Math.min(6.4, Math.sqrt(Math.max(0, degree)) * 1.05);
  return Math.max(weightRadius, degreeRadius) * size;
}
export function graphScreenRadius(
  degree: number,
  zoom: number,
  size = 1,
  self = false,
  weight = 0,
): number {
  return Math.max(1.5, graphNodeRadius(degree, size, self, weight) * zoom);
}

export function applyGraphForces(
  simulation: Simulation<GraphNode, GraphLink>,
  settings: GraphForces,
  nodeSize = 1,
): void {
  const hasClusters = simulation.nodes().some(node => Number.isFinite(node.clusterX));
  simulation
    .force('center', hasClusters ? null : forceCenter<GraphNode>(0, 0))
    .force(
      'charge',
      forceManyBody<GraphNode>().strength(-settings.repel * (hasClusters ? 0.85 : 1)),
    )
    .force(
      'collision',
      forceCollide<GraphNode>().radius(
        node =>
          graphNodeRadius(node.degree, nodeSize, node.id === 'self', node.weight || 0) +
          (hasClusters ? 9 : 4),
      ),
    )
    // Pull clustered nodes gently toward their circle sector & intimacy ring; keep unclustered orphans near field.
    .force(
      'x',
      forceX<GraphNode>(node =>
        Number.isFinite(node.clusterX) ? Number(node.clusterX) : 0,
      ).strength(node => {
        if (node.id === 'self' && hasClusters) return 0.9;
        if (Number.isFinite(node.clusterX)) {
          return Math.max(0.12, Math.min(0.45, 0.18 + settings.center / 120));
        }
        return node.degree ? settings.center / 1000 : Math.max(0.18, settings.center / 200);
      }),
    )
    .force(
      'y',
      forceY<GraphNode>(node =>
        Number.isFinite(node.clusterY) ? Number(node.clusterY) : 0,
      ).strength(node => {
        if (node.id === 'self' && hasClusters) return 0.9;
        if (Number.isFinite(node.clusterY)) {
          return Math.max(0.12, Math.min(0.45, 0.18 + settings.center / 120));
        }
        return node.degree ? settings.center / 1000 : Math.max(0.18, settings.center / 200);
      }),
    );
  const link = simulation.force('link') as ReturnType<typeof forceLink<GraphNode, GraphLink>>;
  link
    .distance(edge => {
      if (Number.isFinite(edge.targetDistance)) {
        return Number(edge.targetDistance) * (settings.distance / DEFAULT_GRAPH_FORCES.distance);
      }
      if (hasClusters) {
        return edge.isHubLink ? settings.distance * 1.45 : settings.distance * 0.72;
      }
      return settings.distance;
    })
    .strength(edge => {
      const base = settings.link / 100;
      if (hasClusters && edge.isHubLink) return base * 0.12;
      if (hasClusters && !edge.isHubLink) return base * 0.42;
      return base;
    });
}
export function createGraphSimulation(
  nodes: GraphNode[],
  links: GraphLink[],
  settings = DEFAULT_GRAPH_FORCES,
  nodeSize = 1,
): Simulation<GraphNode, GraphLink> {
  nodes.forEach((node, index) => {
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      if (Number.isFinite(node.clusterX) && Number.isFinite(node.clusterY)) {
        const jitterAngle = index * 2.399963229728653;
        const jitterR = node.id === 'self' ? 0 : 18 + (index % 7) * 9;
        node.x = Number(node.clusterX) + Math.cos(jitterAngle) * jitterR;
        node.y = Number(node.clusterY) + Math.sin(jitterAngle) * jitterR;
      } else {
        const angle = index * 2.399963229728653,
          radius = 12 * Math.sqrt(index + 0.5);
        node.x = Math.cos(angle) * radius;
        node.y = Math.sin(angle) * radius;
      }
    }
  });
  const simulation = forceSimulation<GraphNode>(nodes)
    .stop()
    .alphaDecay(0.035)
    .velocityDecay(0.38)
    .force(
      'link',
      forceLink<GraphNode, GraphLink>(links).id(node => node.id),
    );
  applyGraphForces(simulation, settings, nodeSize);
  return simulation;
}
