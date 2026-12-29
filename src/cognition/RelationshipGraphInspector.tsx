import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Check, Sparkles, X } from '@openai/apps-sdk-ui/components/Icon';
import type { Bootstrap, Person, Relationship } from '../../shared/contracts';
import type { TwinVaultCurationAction, TwinVaultProvenance } from '../../shared/twin-vault-apple';
import { Empty } from '../components';
import { t } from '../i18n';
import { displayRole } from './display';
import type { GraphViewport } from './graphGeometry';
import type { GraphNode } from './graphLayout';
import { PersonInspector } from './PersonInspector';
import { PersonForm, RelationshipForm } from './RecordForms';
import type { Gesture } from './relationshipGraphLayout';

export type RelationshipGraphStageProps = {
  svgRef: RefObject<SVGSVGElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  paletteRef: RefObject<HTMLDivElement | null>;
  gestureRef: RefObject<Gesture | null>;
  nodeMapRef: RefObject<Map<string, GraphNode>>;
  canvasMode: boolean;
  settling: boolean;
  readOnly: boolean;
  totalPeopleCount: number;
  nodes: GraphNode[];
  visibleIds: Set<string>;
  visibleRelations: Relationship[];
  viewport: GraphViewport;
  people: Map<string, Person>;
  selected?: string;
  hovered?: string;
  focused?: string;
  highlighted?: string;
  neighbors: Set<string>;
  showLabels: boolean;
  linkWidth: number;
  nodeColors: Map<string, string | undefined>;
  coOccurrenceEdgeIds?: Set<string>;
  svgLabelIds: Set<string>;
  radiusOf: (node: GraphNode, zoom?: number) => number;
  labelOpacity: (zoom: number, active?: boolean) => number;
  hitNode: (clientX: number, clientY: number) => GraphNode | undefined;
  onStartGesture: (
    event: ReactPointerEvent<SVGElement | HTMLCanvasElement>,
    node?: GraphNode,
  ) => void;
  onMoveGesture: (event: ReactPointerEvent<SVGSVGElement | HTMLCanvasElement>) => void;
  onEndGesture: (event: ReactPointerEvent<SVGSVGElement | HTMLCanvasElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<SVGSVGElement | HTMLCanvasElement>) => void;
  onHover: (id?: string) => void;
  onFocus: (id?: string) => void;
  onSelect: (id: string, center?: boolean) => void;
  onAddPerson: () => void;
  onClearFilters: () => void;
};

export function RelationshipGraphStage({
  svgRef,
  canvasRef,
  paletteRef,
  gestureRef,
  nodeMapRef,
  canvasMode,
  settling,
  readOnly,
  totalPeopleCount,
  nodes,
  visibleIds,
  visibleRelations,
  viewport,
  people,
  selected,
  hovered,
  focused,
  highlighted,
  neighbors,
  showLabels,
  linkWidth,
  nodeColors,
  coOccurrenceEdgeIds,
  svgLabelIds,
  radiusOf,
  labelOpacity,
  hitNode,
  onStartGesture,
  onMoveGesture,
  onEndGesture,
  onKeyDown,
  onHover,
  onFocus,
  onSelect,
  onAddPerson,
  onClearFilters,
}: RelationshipGraphStageProps) {
  return (
    <>
      {settling && (
        <span className="network-settling" role="status">
          {t('正在整理关系布局', 'Arranging connections')}
        </span>
      )}
      {canvasMode && (
        <span className="sr-only" aria-live="polite">
          {hovered ? people.get(hovered)?.name : ''}
        </span>
      )}
      {focused && (
        <div className="network-focus-label">
          <Badge color="secondary" variant="soft">
            {t(
              `${people.get(focused)?.name}的局部图谱`,
              `${people.get(focused)?.name}'s connections`,
            )}
          </Badge>
          <Button color="secondary" variant="ghost" size="sm" onClick={() => onFocus(undefined)}>
            {t('退出', 'Exit')}
          </Button>
        </div>
      )}
      <div ref={paletteRef} className="network-palette" aria-hidden="true">
        <span className="primary" />
        <span className="secondary" />
        <span className="edge" />
        <span className="accent" />
        <span className="background" />
      </div>
      {nodes.length ? (
        canvasMode ? (
          <canvas
            ref={canvasRef}
            className="network-canvas"
            role="img"
            tabIndex={0}
            onKeyDown={onKeyDown}
            aria-label={t(
              '人物关系图。悬停查看连接，点击查看资料。方向键平移，加减键缩放，Home 适应视图。N 或 P 选择人物，Enter 打开资料。',
              'Relationship graph. Hover to highlight connections, click for details. Arrow keys pan, plus and minus zoom, Home fits the view. N or P selects a person, Enter opens details.',
            )}
            onPointerDown={event => onStartGesture(event, hitNode(event.clientX, event.clientY))}
            onPointerMove={onMoveGesture}
            onPointerLeave={() => {
              if (!gestureRef.current) onHover(undefined);
            }}
            onPointerUp={onEndGesture}
            onPointerCancel={onEndGesture}
            onLostPointerCapture={onEndGesture}
            onDoubleClick={event => {
              const node = hitNode(event.clientX, event.clientY);
              if (node) {
                onFocus(node.id);
                onSelect(node.id);
              }
            }}
          />
        ) : (
          <svg
            ref={svgRef}
            className="network-canvas"
            role="group"
            tabIndex={0}
            onKeyDown={onKeyDown}
            aria-label={t(
              '人物关系图。拖动人物调整位置，拖动画布平移，滚轮缩放。方向键平移，Shift 加速，加减键缩放，Home 适应视图。',
              'Relationship graph. Drag a person to move it, drag the canvas to pan, scroll to zoom. Arrow keys pan, Shift moves faster, plus and minus zoom, Home fits the view. N or P selects a person, Enter opens details.',
            )}
            onPointerDown={event => onStartGesture(event)}
            onPointerMove={onMoveGesture}
            onPointerUp={onEndGesture}
            onPointerCancel={onEndGesture}
            onLostPointerCapture={onEndGesture}
            onPointerLeave={() => {
              if (!gestureRef.current) onHover(undefined);
            }}
          >
            <g transform={`translate(${viewport.x},${viewport.y}) scale(${viewport.k})`}>
              {visibleRelations.map(relation => {
                const a = nodeMapRef.current.get(relation.from),
                  b = nodeMapRef.current.get(relation.to);
                if (!a || !b) return null;
                const active = relation.from === highlighted || relation.to === highlighted;
                const isCoOccurrence = Boolean(coOccurrenceEdgeIds?.has(relation.id));
                return (
                  <g
                    key={relation.id}
                    className={`network-edge ${isCoOccurrence ? 'is-cooccurrence' : ''} ${active ? 'is-highlighted' : ''} ${highlighted && !active ? 'is-muted' : ''}`}
                  >
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      vectorEffect="non-scaling-stroke"
                      style={{
                        strokeWidth: linkWidth * (active ? 1.35 : isCoOccurrence ? 1.0 : 0.8),
                      }}
                    />
                    {(showLabels || active) && (
                      <text
                        x={((a.x || 0) + (b.x || 0)) / 2}
                        y={((a.y || 0) + (b.y || 0)) / 2 - 7 / viewport.k}
                        style={{ fontSize: 10 / viewport.k, strokeWidth: 4 / viewport.k }}
                        textAnchor="middle"
                      >
                        {relation.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {nodes
                .filter(node => visibleIds.has(node.id))
                .map(node => {
                  const record = people.get(node.id);
                  if (!record) return null;
                  const radius = radiusOf(node) / viewport.k,
                    labelScale = viewport.k,
                    active = selected === node.id || hovered === node.id,
                    opacity = labelOpacity(
                      viewport.k,
                      neighbors.has(node.id) || selected === node.id,
                    );
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x || 0},${node.y || 0})`}
                      className={`network-node ${selected === node.id || hovered === node.id ? 'is-selected' : ''} ${highlighted && !neighbors.has(node.id) ? 'is-muted' : ''}`}
                      style={{ '--graph-group-color': nodeColors.get(node.id) } as CSSProperties}
                      role="button"
                      tabIndex={0}
                      aria-label={t(
                        `查看${record.name}的关系`,
                        `View relationships for ${record.name}`,
                      )}
                      aria-pressed={selected === node.id}
                      onPointerDown={event => onStartGesture(event, node)}
                      onPointerEnter={() => {
                        if (!gestureRef.current) onHover(node.id);
                      }}
                      onPointerLeave={() => {
                        if (!gestureRef.current) onHover(undefined);
                      }}
                      onDoubleClick={() => {
                        onFocus(node.id);
                        onSelect(node.id);
                      }}
                      onFocus={() => onHover(node.id)}
                      onBlur={() => onHover(undefined)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          event.stopPropagation();
                          onSelect(node.id, true);
                        }
                      }}
                    >
                      <title>
                        {record.name} — {displayRole(record.role)}
                      </title>
                      <circle
                        className="network-node-hit"
                        r={Math.max(12 / viewport.k, radius + 4 / viewport.k)}
                      />
                      <circle
                        className="network-node-ring"
                        r={radius + 3 / viewport.k}
                        vectorEffect="non-scaling-stroke"
                      />
                      <circle className="network-node-dot" r={radius} />
                      {svgLabelIds.has(node.id) && (
                        <text
                          y={radius + 14 / labelScale}
                          style={{
                            fontSize: (active ? 13 : 12) / labelScale,
                            strokeWidth: 4 / labelScale,
                            opacity,
                          }}
                          textAnchor="middle"
                        >
                          {record.name}
                        </text>
                      )}
                    </g>
                  );
                })}
            </g>
          </svg>
        )
      ) : totalPeopleCount ? null : (
        <div className="network-empty">
          <Empty
            title={t('暂无人物', 'No people yet')}
            description={
              readOnly
                ? undefined
                : t(
                    '添加人物与关系，建立个人关系图谱。',
                    'Add people and relationships to build your graph.',
                  )
            }
            action={
              !readOnly && (
                <Button color="secondary" variant="outline" onClick={onAddPerson}>
                  {t('添加人物', 'Add person')}
                </Button>
              )
            }
          />
        </div>
      )}
      {!!totalPeopleCount && !visibleIds.size && (
        <div className="network-empty">
          <Empty
            title={t('没有符合筛选的人物', 'No people match this filter')}
            action={
              <Button color="secondary" variant="outline" onClick={onClearFilters}>
                {t('清除筛选', 'Clear filters')}
              </Button>
            }
          />
        </div>
      )}
    </>
  );
}

export interface GraphInspectorCurationMeta {
  provenance?: TwinVaultProvenance;
  confidence?: number;
  sourceLabels?: string[];
  curating?: boolean;
  redacted?: boolean;
  onCurate?: (action: TwinVaultCurationAction) => void;
}

export function RelationshipGraphInspector({
  data,
  person,
  detailsOpen,
  focused,
  readOnly,
  refs,
  personForm,
  relationshipForm,
  curationMeta,
  isSelf,
  onCloseDetails,
  onSelectFromInspector,
  onToggleFocus,
  onEditPerson,
  onEditRelationship,
  onClosePersonForm,
  onCloseRelationshipForm,
  onRefresh,
}: {
  data: Bootstrap;
  person?: Person;
  detailsOpen: boolean;
  focused?: string;
  readOnly: boolean;
  refs: (ids: string[], compact?: boolean) => ReactNode;
  personForm?: { person?: Person };
  relationshipForm?: { relationship?: Relationship };
  curationMeta?: GraphInspectorCurationMeta;
  isSelf: (id: string) => boolean;
  onCloseDetails: () => void;
  onSelectFromInspector: (id: string) => void;
  onToggleFocus: () => void;
  onEditPerson: (person: Person) => void;
  onEditRelationship: (relationship: Relationship) => void;
  onClosePersonForm: () => void;
  onCloseRelationshipForm: () => void;
  onRefresh: () => Promise<void>;
}) {
  const provenanceLabel =
    curationMeta?.provenance === 'confirmed'
      ? t('已确认事实', 'Confirmed fact')
      : curationMeta?.provenance === 'given'
        ? t('原始记录', 'Source given')
        : curationMeta?.provenance === 'dismissed'
          ? t('已忽略噪声', 'Dismissed noise')
          : curationMeta?.provenance === 'inferred'
            ? t('系统推断', 'System inferred')
            : '';

  return (
    <>
      {detailsOpen && (
        <div className="network-details-stack" style={{ display: 'contents' }}>
          <PersonInspector
            person={person}
            isSelf={isSelf}
            people={data.people}
            relationships={data.relationships}
            focused={focused}
            readOnly={readOnly}
            refs={refs}
            onClose={onCloseDetails}
            onSelect={onSelectFromInspector}
            onFocus={onToggleFocus}
            onEditPerson={onEditPerson}
            onEditRelationship={onEditRelationship}
          />
          {person &&
            curationMeta &&
            (curationMeta.provenance === 'inferred' || curationMeta.provenance === 'dismissed') && (
              <div
                className="vault-curation-bar"
                style={{
                  position: 'absolute',
                  right: 16,
                  bottom: 16,
                  zIndex: 12,
                  maxWidth: 260,
                }}
                aria-label={t('待确认事实校准', 'Pending fact curation')}
              >
                <div className="vault-curation-meta">
                  {provenanceLabel && (
                    <span className={`vault-provenance-badge is-${curationMeta.provenance}`}>
                      {curationMeta.provenance === 'inferred' && <Sparkles />}
                      <span>
                        {provenanceLabel}
                        {typeof curationMeta.confidence === 'number'
                          ? ` ${Math.round(curationMeta.confidence * 100)}%`
                          : ''}
                      </span>
                    </span>
                  )}
                </div>
                {curationMeta.onCurate && (
                  <div className="vault-curation-actions">
                    {curationMeta.provenance === 'inferred' && (
                      <>
                        <button
                          type="button"
                          className="vault-curation-btn is-confirm"
                          disabled={curationMeta.curating}
                          onClick={() => curationMeta.onCurate?.('confirm')}
                        >
                          <Check />
                          <span>{t('确认事实', 'Confirm fact')}</span>
                        </button>
                        <button
                          type="button"
                          className="vault-curation-btn is-dismiss"
                          disabled={curationMeta.curating}
                          onClick={() => curationMeta.onCurate?.('dismiss')}
                        >
                          <X />
                          <span>{t('忽略噪声', 'Dismiss noise')}</span>
                        </button>
                      </>
                    )}
                    {curationMeta.provenance === 'dismissed' && (
                      <button
                        type="button"
                        className="vault-curation-btn"
                        disabled={curationMeta.curating}
                        onClick={() => curationMeta.onCurate?.('restore')}
                      >
                        <span>{t('恢复显示', 'Restore')}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
        </div>
      )}
      {!readOnly && personForm && (
        <PersonForm
          person={personForm.person}
          data={data}
          onClose={onClosePersonForm}
          onSaved={onRefresh}
        />
      )}
      {!readOnly && relationshipForm && (
        <RelationshipForm
          relationship={relationshipForm.relationship}
          data={data}
          onClose={onCloseRelationshipForm}
          onSaved={onRefresh}
        />
      )}
    </>
  );
}
