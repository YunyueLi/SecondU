import { useCallback, useEffect, useMemo, useState } from 'react';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import {
  ArrowUpRight,
  Chat,
  Document,
  Search,
  SettingsSlider,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type {
  Person,
  Relationship,
  TwinVaultPeopleGraph,
  TwinVaultPersonDetail,
} from '../../../shared/contracts';
import { buildGraphFilterIndex, filterGraph } from '../../../shared/graph-filtering.mjs';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t } from '../../i18n';
import { RichText } from '../../RichText';
import { DEFAULT_GRAPH_FORCES, type GraphForces } from '../graphLayout';
import {
  computeNodeColors,
  groupColors,
  reducedMotion,
  type ColorGroup,
} from '../relationshipGraphLayout';
import { RelationshipGraphMapControls } from '../RelationshipGraphControls';
import { RelationshipGraphStage } from '../RelationshipGraphInspector';
import { useRelationshipGraphSimulation } from '../useRelationshipGraphSimulation';
import '../explorer.css';
import { VaultDocumentModal } from './VaultDocumentModal';
import { navigateToVaultConversation, readHashParam, twinVaultApi } from './useTwinVault';
import './VaultStyles.css';

type RightMode = 'graph' | 'dossier';

function PersonAvatar({
  name,
  avatarUrl,
  size = 34,
}: {
  name: string;
  avatarUrl?: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [name, avatarUrl]);
  return (
    <span
      className="vault-avatar-badge"
      style={{ width: size, height: size, overflow: 'hidden' }}
      aria-hidden="true"
    >
      {avatarUrl && !failed ? (
        <img
          src={avatarUrl}
          alt=""
          loading="lazy"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={() => setFailed(true)}
        />
      ) : (
        Array.from(name.trim())[0] || '?'
      )}
    </span>
  );
}

export function VaultPeopleView() {
  const [vaultGraph, setVaultGraph] = useState<TwinVaultPeopleGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Left directory filters
  const [query, setQuery] = useState('');
  const [circle, setCircle] = useState('all');
  const [rightMode, setRightMode] = useState<RightMode>('graph');

  // Obsidian force-graph state
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [focused, setFocused] = useState<string | undefined>();
  const [hovered, setHovered] = useState<string | undefined>();
  const [showLabels, setShowLabels] = useState(false);
  const [labelThreshold, setLabelThreshold] = useState(0.5);
  const [nodeSize, setNodeSize] = useState(1);
  const [linkWidth, setLinkWidth] = useState(1);
  const [forces, setForces] = useState<GraphForces>({ ...DEFAULT_GRAPH_FORCES });
  const [groups, setGroups] = useState<ColorGroup[]>([]);

  // Person Dossier state
  const [detail, setDetail] = useState<TwinVaultPersonDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [docPath, setDocPath] = useState<string | null>(null);

  const rightModeIndicator = useSlidingIndicator<HTMLDivElement>(rightMode);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    twinVaultApi
      .getPeople()
      .then(res => {
        if (!active) return;
        setVaultGraph(res);
        const seeded = res.circles.slice(0, 6).map((c, idx) => ({
          id: idx + 1,
          query: c.name,
          color: groupColors[idx % groupColors.length],
        }));
        setGroups(seeded);
        const target = readHashParam('person');
        if (target) {
          const hit = res.nodes.find(
            n => n.name === target || n.aliases.includes(target) || n.id === target,
          );
          if (hit) {
            setSelectedId(hit.id);
            setRightMode('dossier');
          }
        }
      })
      .catch(err => {
        if (active) {
          setError(
            err instanceof Error ? err.message : t('人物图谱加载失败', 'Failed to load graph'),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const syncHash = () => {
      const target = readHashParam('person');
      if (!target || !vaultGraph) return;
      const hit = vaultGraph.nodes.find(
        n => n.name === target || n.aliases.includes(target) || n.id === target,
      );
      if (hit) {
        setSelectedId(hit.id);
        setRightMode('dossier');
      }
    };
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, [vaultGraph]);

  // Filtered left directory list
  const directoryNodes = useMemo(() => {
    if (!vaultGraph) return [];
    const q = query.trim().toLowerCase();
    return vaultGraph.nodes.filter(n => {
      if (circle !== 'all' && n.circle !== circle) return false;
      if (!q) return true;
      return (
        n.name.toLowerCase().includes(q) ||
        n.aliases.some(a => a.toLowerCase().includes(q)) ||
        n.circle.toLowerCase().includes(q) ||
        n.relation.toLowerCase().includes(q) ||
        n.summary.toLowerCase().includes(q)
      );
    });
  }, [vaultGraph, query, circle]);

  // Project TwinVault graph onto Obsidian force-graph Person[] + Relationship[]
  const { allPeople, allRelationships, peopleMap, vaultNodeById } = useMemo(() => {
    const map = new Map<string, Person>();
    const vMap = new Map<string, TwinVaultPeopleGraph['nodes'][number]>();
    if (!vaultGraph) {
      return {
        allPeople: [] as Person[],
        allRelationships: [] as Relationship[],
        peopleMap: map,
        vaultNodeById: vMap,
      };
    }
    const selfPerson: Person = {
      id: 'self',
      name: vaultGraph.selfName || t('本人', 'Me'),
      role: t('本人', 'Self'),
      description: '',
      sourceIds: [],
    };
    map.set(selfPerson.id, selfPerson);
    const list: Person[] = [selfPerson];
    for (const node of vaultGraph.nodes) {
      const p: Person = {
        id: node.id,
        name: node.name,
        role: node.circle || node.relation || '',
        description: [node.aliases.length ? `别名：${node.aliases.join('、')}` : '', node.summary]
          .filter(Boolean)
          .join(' '),
        sourceIds: [],
      };
      list.push(p);
      map.set(p.id, p);
      vMap.set(node.id, node);
    }
    const rels: Relationship[] = vaultGraph.edges
      .filter(edge => map.has(edge.from) && map.has(edge.to))
      .map((edge, idx) => ({
        id: `rel-${idx}`,
        from: edge.from,
        to: edge.to,
        label: edge.label || t('关联', 'Connected'),
        description: edge.channels.join(' '),
        sourceIds: [],
      }));
    return { allPeople: list, allRelationships: rels, peopleMap: map, vaultNodeById: vMap };
  }, [vaultGraph]);

  const graphIndex = useMemo(
    () =>
      buildGraphFilterIndex({
        people: allPeople,
        relationships: allRelationships,
        sources: [],
        selfPersonId: 'self',
      }),
    [allPeople, allRelationships],
  );

  const { visibleIds, visibleRelations } = useMemo(
    () =>
      filterGraph(graphIndex, {
        query,
        category: 'all',
        source: 'all',
        circle,
        relationship: 'all',
        showOrphans: true,
        focused,
      }),
    [graphIndex, query, circle, focused],
  );

  const visibleKey = useMemo(() => [...visibleIds].sort().join('|'), [visibleIds]);

  const nodeColors = useMemo(
    () => computeNodeColors(allPeople, groups, graphIndex.categories, graphIndex.personCategories),
    [allPeople, groups, graphIndex.categories, graphIndex.personCategories],
  );

  const isSelf = useCallback((id: string) => id === 'self', []);

  const sim = useRelationshipGraphSimulation({
    allPeople,
    allRelationships,
    people: peopleMap,
    visibleIds,
    visibleKey,
    visibleRelations,
    selected: selectedId,
    hovered,
    focused,
    filter: 'all',
    showLabels,
    labelThreshold,
    nodeSize,
    linkWidth,
    forces,
    groups,
    nodeColors,
    isSelf,
    onSelect: id => {
      setSelectedId(id);
    },
    onClearSelection: () => {
      setSelectedId(undefined);
    },
    onHover: setHovered,
  });

  const selectedNode = selectedId && selectedId !== 'self' ? vaultNodeById.get(selectedId) : null;

  // Load full Person Dossier whenever selectedNode changes
  useEffect(() => {
    if (!selectedNode) {
      setDetail(null);
      setDetailError('');
      return;
    }
    let active = true;
    setDetailLoading(true);
    setDetailError('');
    twinVaultApi
      .getPersonDetail(selectedNode.name)
      .then(res => {
        if (active) setDetail(res);
      })
      .catch(err => {
        if (active) {
          setDetailError(
            err instanceof Error ? err.message : t('人物档案加载失败', 'Failed to load dossier'),
          );
        }
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedNode?.name]);

  const resetGraph = () => {
    setQuery('');
    setCircle('all');
    setFocused(undefined);
    setShowLabels(false);
    setLabelThreshold(0.5);
    setNodeSize(1);
    setLinkWidth(1);
    setForces({ ...DEFAULT_GRAPH_FORCES });
    sim.fit();
  };

  return (
    <div className="vault-split">
      {/* Left People Directory Island (unified 16px split header) */}
      <aside className="vault-island">
        <header className="vault-island-head">
          <h1>{t('关系图谱', 'Relationships')}</h1>
          <span className="vault-mini-badge">
            {vaultGraph ? `${vaultGraph.total} ${t('位人物', 'people')}` : ''}
          </span>
        </header>

        <div className="vault-island-controls">
          <div className="vault-search-shell is-compact">
            <Search />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('搜索姓名、别名或圈层…', 'Search name, alias, or circle…')}
              aria-label={t('搜索人物', 'Search people')}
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

          {vaultGraph && vaultGraph.circles.length > 0 && (
            <select
              className="vault-circle-select"
              aria-label={t('按圈层筛选', 'Filter by circle')}
              value={circle}
              onChange={e => setCircle(e.target.value)}
            >
              <option value="all">
                {t(`全部圈层（${vaultGraph.total}）`, `All circles (${vaultGraph.total})`)}
              </option>
              {vaultGraph.circles.map(c => (
                <option key={c.name} value={c.name}>
                  {c.name}（{c.count}）
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="vault-island-scroll">
          <ErrorNotice error={error} />
          {loading ? (
            <Busy label={t('正在加载人物图谱', 'Loading people')} />
          ) : directoryNodes.length === 0 ? (
            <Empty
              title={t('没有匹配的人物', 'No matching people')}
              description={t('试试换个关键词或圈层筛选。', 'Try another keyword or circle.')}
            />
          ) : (
            <div className="vault-list">
              {directoryNodes.map(node => {
                const active = node.id === selectedId;
                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`vault-contact-row${active ? ' is-active' : ''}`}
                    onClick={() => {
                      setSelectedId(node.id);
                      if (rightMode === 'graph') {
                        sim.centerNode(node.id);
                      }
                    }}
                  >
                    <PersonAvatar name={node.name} avatarUrl={node.avatarUrl} />
                    <span className="vault-contact-copy">
                      <span className="vault-contact-top">
                        <strong>{node.name}</strong>
                        <time>
                          {node.wechatCount > 0
                            ? `${node.wechatCount.toLocaleString()} 条`
                            : node.voiceCount > 0
                              ? `${node.voiceCount} 场语音`
                              : ''}
                        </time>
                      </span>
                      <span className="vault-contact-sub">
                        {node.circle || node.relation || node.summary}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Right Stage Island: Obsidian Force Graph | Unified Person Dossier */}
      <section className="vault-island is-reader">
        <header className="vault-island-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              ref={rightModeIndicator.containerRef}
              className="vault-seg-track"
              role="tablist"
              aria-label={t('图谱与档案视图', 'Graph and dossier views')}
            >
              <span className="vault-seg-indicator" {...rightModeIndicator.indicatorProps} />
              <button
                type="button"
                role="tab"
                aria-selected={rightMode === 'graph'}
                className="vault-seg-tab"
                onClick={() => setRightMode('graph')}
              >
                {t('关系星图', 'Graph')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightMode === 'dossier'}
                className="vault-seg-tab"
                onClick={() => setRightMode('dossier')}
              >
                {selectedNode ? `${selectedNode.name}` : t('人物档案', 'Dossier')}
              </button>
            </div>
            {selectedNode && rightMode === 'graph' && (
              <span className="vault-row-meta">
                {selectedNode.name}
                {selectedNode.circle ? `（${selectedNode.circle}）` : ''}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {selectedNode && (
              <button
                type="button"
                className="vault-pill-btn"
                onClick={() => navigateToVaultConversation(selectedNode.name)}
              >
                <Chat />
                <span>{t('微信对话', 'WeChat')}</span>
              </button>
            )}
            {rightMode === 'graph' && (
              <Popover>
                <Popover.Trigger>
                  <button
                    type="button"
                    className="vault-pill-btn"
                    aria-label={t('图谱显示与力导向设置', 'Graph settings')}
                  >
                    <SettingsSlider />
                    <span>{t('图谱设置', 'Display')}</span>
                  </button>
                </Popover.Trigger>
                <Popover.Content align="end" sideOffset={8}>
                  <div className="vault-graph-settings">
                    <div className="vault-graph-settings-section">
                      <h4>{t('显示', 'Display')}</h4>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12.5,
                          cursor: 'pointer',
                        }}
                      >
                        <span>{t('显示全部关系标签', 'Show all edge labels')}</span>
                        <input
                          type="checkbox"
                          checked={showLabels}
                          onChange={e => setShowLabels(e.target.checked)}
                        />
                      </label>
                      <div className="vault-graph-slider-row">
                        <header>
                          <span>{t('节点大小', 'Node size')}</span>
                          <span>{nodeSize.toFixed(1)}×</span>
                        </header>
                        <input
                          type="range"
                          min={0.6}
                          max={2}
                          step={0.1}
                          value={nodeSize}
                          onChange={e => setNodeSize(Number(e.target.value))}
                        />
                      </div>
                      <div className="vault-graph-slider-row">
                        <header>
                          <span>{t('连线粗细', 'Link thickness')}</span>
                          <span>{linkWidth.toFixed(1)}×</span>
                        </header>
                        <input
                          type="range"
                          min={0.5}
                          max={2.5}
                          step={0.1}
                          value={linkWidth}
                          onChange={e => setLinkWidth(Number(e.target.value))}
                        />
                      </div>
                      <div className="vault-graph-slider-row">
                        <header>
                          <span>{t('姓名淡入阈值', 'Label fade threshold')}</span>
                          <span>{Math.round(labelThreshold * 100)}%</span>
                        </header>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={labelThreshold}
                          onChange={e => setLabelThreshold(Number(e.target.value))}
                        />
                      </div>
                    </div>

                    <div className="vault-graph-settings-section">
                      <h4>{t('力导向', 'Forces')}</h4>
                      <div className="vault-graph-slider-row">
                        <header>
                          <span>{t('中心引力', 'Center force')}</span>
                          <span>{forces.center.toFixed(2)}</span>
                        </header>
                        <input
                          type="range"
                          min={0.02}
                          max={0.4}
                          step={0.02}
                          value={forces.center}
                          onChange={e =>
                            setForces(prev => ({ ...prev, center: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div className="vault-graph-slider-row">
                        <header>
                          <span>{t('节点斥力', 'Repel force')}</span>
                          <span>{Math.round(forces.repel)}</span>
                        </header>
                        <input
                          type="range"
                          min={60}
                          max={500}
                          step={10}
                          value={forces.repel}
                          onChange={e =>
                            setForces(prev => ({ ...prev, repel: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div className="vault-graph-slider-row">
                        <header>
                          <span>{t('连线距离', 'Link distance')}</span>
                          <span>{Math.round(forces.distance)}</span>
                        </header>
                        <input
                          type="range"
                          min={40}
                          max={240}
                          step={5}
                          value={forces.distance}
                          onChange={e =>
                            setForces(prev => ({ ...prev, distance: Number(e.target.value) }))
                          }
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      className="vault-pill-btn"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={resetGraph}
                    >
                      {t('重置图谱与筛选', 'Reset graph & filters')}
                    </button>
                  </div>
                </Popover.Content>
              </Popover>
            )}
          </div>
        </header>

        {rightMode === 'graph' ? (
          <div
            className={`network-stage ${sim.settling && reducedMotion() ? 'is-settling' : ''}`}
            ref={sim.stage}
            style={{ position: 'relative', flex: 1, minHeight: 0 }}
          >
            {loading ? (
              <div style={{ flex: 1, height: '100%', display: 'grid', placeItems: 'center' }}>
                <Busy label={t('正在构建关系星图', 'Building relationship graph')} />
              </div>
            ) : (
              <RelationshipGraphStage
                svgRef={sim.svg}
                canvasRef={sim.canvas}
                paletteRef={sim.palette}
                gestureRef={sim.gesture}
                nodeMapRef={sim.nodeMap}
                canvasMode={sim.canvasMode}
                settling={sim.settling}
                readOnly={true}
                totalPeopleCount={allPeople.length}
                nodes={sim.nodes}
                visibleIds={visibleIds}
                visibleRelations={visibleRelations}
                viewport={sim.viewport}
                people={peopleMap}
                selected={selectedId}
                hovered={hovered}
                focused={focused}
                highlighted={sim.highlighted}
                neighbors={sim.neighbors}
                showLabels={showLabels}
                linkWidth={linkWidth}
                nodeColors={nodeColors}
                svgLabelIds={sim.svgLabelIds}
                radiusOf={sim.radiusOf}
                labelOpacity={sim.labelOpacity}
                hitNode={sim.hitNode}
                onStartGesture={sim.startGesture}
                onMoveGesture={sim.moveGesture}
                onEndGesture={sim.endGesture}
                onKeyDown={sim.canvasKey}
                onHover={id => {
                  if (id === undefined) sim.cancelPendingHover();
                  setHovered(id);
                }}
                onFocus={id => {
                  if (id && id !== 'self') {
                    setSelectedId(id);
                    setRightMode('dossier');
                  } else {
                    setFocused(id);
                  }
                }}
                onSelect={id => setSelectedId(id)}
                onAddPerson={() => {}}
                onClearFilters={resetGraph}
              />
            )}

            {/* Floating Top-Left Selected Person Card inside Graph (zero collision with bottom stats pill) */}
            {selectedNode && (
              <div
                style={{
                  position: 'absolute',
                  left: 16,
                  top: 16,
                  zIndex: 18,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '10px 14px',
                  borderRadius: 16,
                  maxWidth: 360,
                  background: 'var(--hither-glass-popover, var(--hither-canvas-solid))',
                  backdropFilter: 'var(--hither-blur-chrome, blur(28px) saturate(180%))',
                  WebkitBackdropFilter: 'var(--hither-blur-chrome, blur(28px) saturate(180%))',
                  boxShadow: 'var(--hither-glass-rim), var(--hither-shadow-md)',
                }}
              >
                <PersonAvatar
                  name={selectedNode.name}
                  avatarUrl={selectedNode.avatarUrl}
                  size={36}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--hither-ink)' }}>
                    {selectedNode.name}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--hither-ink-2)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {selectedNode.circle || selectedNode.relation || selectedNode.summary}
                  </div>
                </div>
                <button
                  type="button"
                  className="vault-pill-btn is-active"
                  style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                  onClick={() => setRightMode('dossier')}
                >
                  <span>{t('看档案', 'Dossier')}</span>
                  <ArrowUpRight />
                </button>
              </div>
            )}

            <RelationshipGraphMapControls
              visiblePeopleCount={visibleIds.size}
              totalPeopleCount={allPeople.length}
              visibleRelationsCount={visibleRelations.length}
              onZoomIn={() => sim.zoom(1.22)}
              onZoomOut={() => sim.zoom(1 / 1.22)}
              onFit={sim.fit}
            />
          </div>
        ) : !selectedNode ? (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 32 }}>
            <Empty
              title={t('选择一位人物查看档案', 'Select a person')}
              description={t(
                '从左侧列表或关系星图中点击任意人物，查看人物关系档案。',
                'Select anyone from the directory or constellation graph to view their dossier.',
              )}
            />
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '16px 24px 10px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <PersonAvatar
                  name={selectedNode.name}
                  avatarUrl={selectedNode.avatarUrl}
                  size={42}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{selectedNode.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--hither-ink-2)' }}>
                    {selectedNode.circle &&
                    selectedNode.relation &&
                    selectedNode.circle !== selectedNode.relation
                      ? `${selectedNode.circle} ${selectedNode.relation}`
                      : selectedNode.circle || selectedNode.relation}
                  </div>
                </div>
              </div>
            </div>

            <div className="vault-island-scroll" style={{ padding: '10px 24px 36px' }}>
              <ErrorNotice error={detailError} />
              {detailLoading ? (
                <Busy label={t('正在读取人物档案', 'Loading person dossier')} />
              ) : !detail ? null : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 760 }}>
                  {detail.dossierMarkdown ? (
                    <div className="vault-prose">
                      <RichText>{detail.dossierMarkdown}</RichText>
                    </div>
                  ) : (
                    <Empty title={t('暂无书面档案条目', 'No dossier text yet')} />
                  )}
                  {detail.sourcePath && (
                    <button
                      type="button"
                      className="vault-link-btn"
                      style={{ alignSelf: 'flex-start' }}
                      onClick={() => setDocPath(detail.sourcePath)}
                    >
                      <Document />
                      <span>
                        {t('查看原始档案文档', 'Open source dossier')}（{detail.sourcePath}）
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <VaultDocumentModal docPath={docPath} onClose={() => setDocPath(null)} />
    </div>
  );
}
