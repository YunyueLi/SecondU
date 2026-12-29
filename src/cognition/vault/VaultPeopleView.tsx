import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import {
  ArrowUpRight,
  Chat,
  ChatCompose,
  Check,
  ChevronDown,
  Document,
  Mic,
  Search,
  SettingsSlider,
  Sparkles,
  Trending,
  Users,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type { Person, Relationship, TwinVaultPhotoItem } from '../../../shared/contracts';
import type {
  TwinVaultCurationAction,
  TwinVaultPeopleGraphEnriched,
  TwinVaultPersonDetailEnriched,
  TwinVaultPersonNodeEnriched,
  TwinVaultProvenance,
  TwinVaultRhythmTrend,
} from '../../../shared/twin-vault-apple';
import { buildGraphFilterIndex, filterGraph } from '../../../shared/graph-filtering.mjs';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t } from '../../i18n';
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
import { VaultDossierContent } from './VaultDossierContent';
import { VaultPhotoGrid, VaultPhotoLightbox } from './VaultPhotoLightbox';
import {
  VaultRedactToggle,
  localizeRedactedLabel,
  redactPhotoItems,
  useVaultRedact,
} from './VaultRedactContext';
import {
  navigateToVaultConversation,
  navigateToVaultVoiceEpisode,
  readHashParam,
  twinVaultApi,
} from './useTwinVault';
import { matchesZhQuery } from './zhSearch';
import './VaultStyles.css';

type RightMode = 'graph' | 'dossier';
type GraphScope = 'core' | 'all';

const CORE_GRAPH_LIMIT = 60;

function needsAttentionProvenance(p?: TwinVaultProvenance): p is 'inferred' | 'dismissed' {
  return p === 'inferred' || p === 'dismissed';
}

function provenanceBadgeLabel(p?: TwinVaultProvenance): string {
  if (p === 'inferred') return t('待确认', 'Unconfirmed');
  if (p === 'dismissed') return t('已忽略', 'Dismissed');
  return '';
}

function rhythmTrendArrow(trend?: TwinVaultRhythmTrend): string {
  if (trend === 'warming') return '↑';
  if (trend === 'cooling') return '↓';
  return '';
}

function rhythmTrendShort(trend?: TwinVaultRhythmTrend): string {
  if (trend === 'warming') return t('升温 ↑', 'Warming ↑');
  if (trend === 'cooling') return t('降温 ↓', 'Cooling ↓');
  return '';
}

function PersonAvatar({
  name,
  avatarUrl,
  size = 34,
}: {
  name: string;
  avatarUrl?: string;
  size?: number;
}) {
  const { appendRedact, avatarBlurClass } = useVaultRedact();
  const [failed, setFailed] = useState(false);
  const src = avatarUrl ? appendRedact(avatarUrl) : '';
  useEffect(() => {
    setFailed(false);
  }, [name, src]);
  return (
    <span
      className="vault-avatar-badge"
      style={{ width: size, height: size, overflow: 'hidden' }}
      aria-hidden="true"
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className={avatarBlurClass}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={() => setFailed(true)}
        />
      ) : (
        Array.from(name.trim())[0] || '?'
      )}
    </span>
  );
}

export function VaultPeopleView({
  onCreateTask,
}: {
  onCreateTask?: (prompt: string) => void | Promise<void>;
} = {}) {
  const { redacted } = useVaultRedact();
  const [vaultGraph, setVaultGraph] = useState<TwinVaultPeopleGraphEnriched | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const [showCoOccurrence, setShowCoOccurrence] = useState(true);
  const [curatingKey, setCuratingKey] = useState<string | null>(null);
  const [graphReloadTick, setGraphReloadTick] = useState(0);

  // Left directory filters
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [circle, setCircle] = useState('all');
  const [circleMenuOpen, setCircleMenuOpen] = useState(false);
  const [rightMode, setRightMode] = useState<RightMode>('graph');
  const [graphScope, setGraphScope] = useState<GraphScope>('core');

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

  // Person Dossier state (with instant client cache & non-blocking async photos)
  const [detail, setDetail] = useState<TwinVaultPersonDetailEnriched | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [personPhotos, setPersonPhotos] = useState<TwinVaultPhotoItem[]>([]);
  const redactedPersonPhotos = useMemo(
    () => redactPhotoItems(personPhotos, redacted),
    [personPhotos, redacted],
  );
  const [docPath, setDocPath] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const detailCacheRef = useRef(new Map<string, TwinVaultPersonDetailEnriched>());
  const photoCacheRef = useRef(new Map<string, TwinVaultPhotoItem[]>());

  const rightModeIndicator = useSlidingIndicator<HTMLDivElement>(rightMode);

  // Clear caches and reset circle filter whenever Redact mode toggles so no stale unredacted labels linger
  useEffect(() => {
    detailCacheRef.current.clear();
    photoCacheRef.current.clear();
    setDetail(null);
    setPersonPhotos([]);
    setCircle('all');
    setCircleMenuOpen(false);
    setFocused(undefined);
  }, [redacted]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    twinVaultApi
      .getPeople({ includeDismissed, redact: redacted })
      .then(res => {
        if (!active) return;
        setVaultGraph(res);
        const clusterBasis =
          res.macroCircles && res.macroCircles.length > 0 ? res.macroCircles : res.circles;
        const seeded = clusterBasis.map((c, idx) => ({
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
  }, [includeDismissed, redacted, graphReloadTick]);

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

  const matchesCircleFilter = useCallback(
    (node: TwinVaultPersonNodeEnriched, activeFilter: string) => {
      if (activeFilter === 'all') return true;
      if (activeFilter.startsWith('macro:')) {
        const targetMacro = activeFilter.slice(6);
        return (node.macroCircle || node.circle) === targetMacro;
      }
      return node.circle === activeFilter || node.macroCircle === activeFilter;
    },
    [],
  );

  // Filtered left directory list (supports Chinese pinyin initials like hjy / gsx / zyc)
  const directoryNodes = useMemo(() => {
    if (!vaultGraph) return [];
    const q = query.trim();
    return vaultGraph.nodes.filter(n => {
      if (!matchesCircleFilter(n, circle)) return false;
      if (!q) return true;
      return (
        matchesZhQuery(q, n.name, n.aliases, n.circle, n.macroCircle) ||
        n.summary.toLowerCase().includes(q.toLowerCase())
      );
    });
  }, [vaultGraph, query, circle, matchesCircleFilter]);

  const activeCircleLabel = useMemo(() => {
    if (!vaultGraph) return t('全部圈层', 'All circles');
    if (circle === 'all') {
      return t(`全部圈层（${vaultGraph.total}）`, `All circles (${vaultGraph.total})`);
    }
    if (circle.startsWith('macro:')) {
      const mName = circle.slice(6);
      const displayM = localizeRedactedLabel(mName, redacted);
      const hit = vaultGraph.macroCircles?.find(m => m.name === mName);
      return hit
        ? t(`全部${displayM}（${hit.count}）`, `All ${displayM} (${hit.count})`)
        : displayM;
    }
    const displayC = localizeRedactedLabel(circle, redacted);
    const sub = vaultGraph.circles.find(c => c.name === circle);
    return sub ? `${displayC}（${sub.count}）` : displayC;
  }, [vaultGraph, circle, redacted]);

  // Project TwinVault graph onto Obsidian force-graph Person[] + Relationship[]
  const {
    allPeople,
    allRelationships,
    coOccurrenceEdgeIds,
    peopleMap,
    vaultNodeById,
    nodeWeights,
    nodeClusters,
    clusterColors,
    coreIds,
  } = useMemo(() => {
    const map = new Map<string, Person>();
    const vMap = new Map<string, TwinVaultPersonNodeEnriched>();
    const weights = new Map<string, number>();
    const clusters = new Map<string, string>();
    const cColors = new Map<string, string>();
    const core = new Set<string>(['self']);
    const coIds = new Set<string>();
    if (!vaultGraph) {
      return {
        allPeople: [] as Person[],
        allRelationships: [] as Relationship[],
        coOccurrenceEdgeIds: coIds,
        peopleMap: map,
        vaultNodeById: vMap,
        nodeWeights: weights,
        nodeClusters: clusters,
        clusterColors: cColors,
        coreIds: core,
      };
    }
    const clusterBasis =
      vaultGraph.macroCircles && vaultGraph.macroCircles.length > 0
        ? vaultGraph.macroCircles
        : vaultGraph.circles;
    clusterBasis.forEach((c, idx) => {
      cColors.set(localizeRedactedLabel(c.name, redacted), groupColors[idx % groupColors.length]);
    });
    const selfPerson: Person = {
      id: 'self',
      name: vaultGraph.selfName || t('本人', 'Me'),
      role: t('本人', 'Self'),
      description: '',
      sourceIds: [],
    };
    map.set(selfPerson.id, selfPerson);
    weights.set('self', 999999);
    const list: Person[] = [selfPerson];
    vaultGraph.nodes.forEach(node => {
      const displayCircle = localizeRedactedLabel(node.circle || node.relation || '', redacted);
      const p: Person = {
        id: node.id,
        name: node.name,
        role: displayCircle,
        description: [node.aliases.length ? `别名：${node.aliases.join('、')}` : '', node.summary]
          .filter(Boolean)
          .join(' '),
        sourceIds: [],
      };
      list.push(p);
      map.set(p.id, p);
      vMap.set(node.id, node);
      const interactionSignal =
        node.wechatCount +
        (node.messageCount || 0) +
        (node.callCount || 0) * 8 +
        node.voiceCount * 60 +
        node.photoCount * 4;
      weights.set(node.id, Math.max(1, interactionSignal));
      const clusterKey = localizeRedactedLabel(node.macroCircle || node.circle || '', redacted);
      if (clusterKey) clusters.set(node.id, clusterKey);
      if (node.tier === 'core') core.add(node.id);
    });
    for (const node of vaultGraph.nodes) {
      if (core.size > CORE_GRAPH_LIMIT) break;
      core.add(node.id);
    }
    const rels: Relationship[] = vaultGraph.edges
      .filter(edge => map.has(edge.from) && map.has(edge.to))
      .map((edge, idx) => {
        const id = `rel-${idx}`;
        const isCoOccurrence =
          (edge.kind && edge.kind !== 'ego') || (edge.from !== 'self' && edge.to !== 'self');
        if (isCoOccurrence) coIds.add(id);
        return {
          id,
          from: edge.from,
          to: edge.to,
          label: localizeRedactedLabel(edge.label || t('关联', 'Connected'), redacted),
          description: edge.channels.join(' '),
          sourceIds: [],
        };
      });
    return {
      allPeople: list,
      allRelationships: rels,
      coOccurrenceEdgeIds: coIds,
      peopleMap: map,
      vaultNodeById: vMap,
      nodeWeights: weights,
      nodeClusters: clusters,
      clusterColors: cColors,
      coreIds: core,
    };
  }, [vaultGraph, redacted]);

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

  const extraSelectedId =
    selectedId && selectedId !== 'self' && !coreIds.has(selectedId) ? selectedId : undefined;

  const { visibleIds, visibleRelations } = useMemo(() => {
    const isMacroFilter = circle.startsWith('macro:');
    const trimmedQuery = deferredQuery.trim();
    const base = filterGraph(graphIndex, {
      query: '',
      category: 'all',
      source: 'all',
      circle: isMacroFilter ? 'all' : circle,
      relationship: 'all',
      showOrphans: true,
      focused,
    });
    let filteredIds = base.visibleIds;
    let filteredRels = base.visibleRelations;
    if (isMacroFilter || trimmedQuery) {
      const targetMacro = isMacroFilter ? circle.slice(6) : '';
      filteredIds = new Set<string>();
      for (const id of base.visibleIds) {
        if (id === 'self') {
          filteredIds.add(id);
          continue;
        }
        const vn = vaultNodeById.get(id);
        if (!vn) continue;
        if (isMacroFilter && (vn.macroCircle || vn.circle) !== targetMacro) continue;
        if (
          trimmedQuery &&
          !(
            matchesZhQuery(trimmedQuery, vn.name, vn.aliases, vn.circle, vn.macroCircle) ||
            vn.summary.toLowerCase().includes(trimmedQuery.toLowerCase())
          )
        ) {
          continue;
        }
        filteredIds.add(id);
      }
      filteredRels = base.visibleRelations.filter(
        r => filteredIds.has(r.from) && filteredIds.has(r.to),
      );
    }
    const applyCoreCap =
      graphScope === 'core' &&
      circle === 'all' &&
      !trimmedQuery &&
      !focused &&
      (vaultGraph?.total ?? 0) > CORE_GRAPH_LIMIT;
    if (!applyCoreCap) return { visibleIds: filteredIds, visibleRelations: filteredRels };
    const cappedIds = new Set<string>();
    for (const id of filteredIds) {
      if (coreIds.has(id) || id === extraSelectedId) cappedIds.add(id);
    }
    const cappedRels = filteredRels.filter(r => cappedIds.has(r.from) && cappedIds.has(r.to));
    return { visibleIds: cappedIds, visibleRelations: cappedRels };
  }, [
    graphIndex,
    deferredQuery,
    circle,
    focused,
    graphScope,
    vaultGraph?.total,
    coreIds,
    extraSelectedId,
    vaultNodeById,
  ]);

  const visibleKey = useMemo(() => [...visibleIds].sort().join('|'), [visibleIds]);

  const nodeColors = useMemo(() => {
    const map = computeNodeColors(
      allPeople,
      groups,
      graphIndex.categories,
      graphIndex.personCategories,
    );
    for (const [id, clusterName] of nodeClusters.entries()) {
      const color = clusterColors.get(clusterName);
      if (color) map.set(id, color);
    }
    return map;
  }, [
    allPeople,
    groups,
    graphIndex.categories,
    graphIndex.personCategories,
    nodeClusters,
    clusterColors,
  ]);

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
    nodeWeights,
    nodeClusters,
    clusterColors,
    coOccurrenceEdgeIds,
    showCoOccurrenceEdges: showCoOccurrence,
    redacted,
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

  const handleCuratePerson = useCallback(
    async (node: TwinVaultPersonNodeEnriched, action: TwinVaultCurationAction) => {
      const entityKey = node.entityKey || node.id || node.name;
      if (!entityKey || curatingKey) return;
      setCuratingKey(entityKey);
      setDetailError('');
      try {
        await twinVaultApi.mutateCuration({
          entityKey,
          displayName: node.name,
          action,
        });
        detailCacheRef.current.delete(node.name);
        setGraphReloadTick(tick => tick + 1);
        if (action === 'dismiss' && !includeDismissed && selectedId === node.id) {
          setSelectedId(undefined);
          setDetail(null);
        } else if (selectedId === node.id && rightMode === 'dossier') {
          const refreshed = await twinVaultApi
            .getPersonDetail(node.name, redacted)
            .catch(() => null);
          if (refreshed) {
            detailCacheRef.current.set(node.name, refreshed);
            setDetail(refreshed);
          }
        }
      } catch (err) {
        setDetailError(
          err instanceof Error ? err.message : t('事实校准保存失败', 'Failed to save curation'),
        );
      } finally {
        setCuratingKey(null);
      }
    },
    [curatingKey, includeDismissed, redacted, rightMode, selectedId],
  );

  // Load full Person Dossier lazily only when Dossier tab is open, with 0ms client cache
  // Photos load asynchronously in parallel so the dossier renders instantaneously without waiting for Immich.
  useEffect(() => {
    setLightboxIndex(null);
    if (!selectedNode) {
      setDetail(null);
      setPersonPhotos([]);
      setDetailError('');
      setDetailLoading(false);
      return;
    }
    const name = selectedNode.name;
    const cachedPhotos = photoCacheRef.current.get(name);
    setPersonPhotos(cachedPhotos || []);

    const cached = detailCacheRef.current.get(name);
    if (cached) {
      setDetail(cached);
      setDetailError('');
      setDetailLoading(false);
    } else if (rightMode === 'dossier') {
      setDetail(null);
    }

    if (rightMode !== 'dossier') {
      return;
    }

    let active = true;

    if (!cached) {
      setDetailLoading(true);
      setDetailError('');
      twinVaultApi
        .getPersonDetail(name, redacted)
        .then(res => {
          detailCacheRef.current.set(name, res);
          if (active) {
            setDetail(res);
            if (res.recentPhotos.length > 0 && !photoCacheRef.current.has(name)) {
              photoCacheRef.current.set(name, res.recentPhotos);
              setPersonPhotos(res.recentPhotos);
            }
          }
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
    }

    if (!cachedPhotos) {
      twinVaultApi
        .searchPhotos({ person: name, limit: 12, redact: redacted })
        .then(res => {
          const items = res.items || [];
          photoCacheRef.current.set(name, items);
          if (active) setPersonPhotos(items);
        })
        .catch(() => {
          /* Immich optional */
        });
    }

    return () => {
      active = false;
    };
  }, [selectedNode?.name, rightMode, redacted, graphReloadTick]);

  const resetGraph = () => {
    setQuery('');
    setCircle('all');
    setGraphScope('core');
    setFocused(undefined);
    setShowLabels(false);
    setLabelThreshold(0.5);
    setNodeSize(1);
    setLinkWidth(1);
    setForces({ ...DEFAULT_GRAPH_FORCES });
    sim.fit();
  };

  const handleDeepExpandDossier = () => {
    if (!selectedNode || !onCreateTask) return;
    const prompt = t(
      `请基于我本地数字分身库中的真实证据（微信记录、语音转写、个人文档与相册信息），为「${selectedNode.name}」完善深度人物档案并更新至 90_清单与报告/人物档案/${selectedNode.name}.md，完成后运行 npm run people:sync 刷新总目录。严格保持现代自然档案体（自然导语 + 固定 2 字档案表 + 背景 / 细颗粒度时间线经历 / 性格 / 记录），不写死年龄与静态微信条数，零虚构，保留原有有效 ../../ 证据链接。`,
      `Deeply expand and update the digital-twin dossier for "${selectedNode.name}" in 90_清单与报告/人物档案/${selectedNode.name}.md using verified local evidence, then run npm run people:sync.`,
    );
    void onCreateTask(prompt);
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
            <Popover open={circleMenuOpen} onOpenChange={setCircleMenuOpen}>
              <Popover.Trigger>
                <button
                  type="button"
                  className="vault-glass-select-trigger"
                  aria-label={t('按圈层筛选', 'Filter by circle')}
                  aria-expanded={circleMenuOpen}
                >
                  <span className="vault-glass-select-label">{activeCircleLabel}</span>
                  <ChevronDown className="vault-glass-select-caret" />
                </button>
              </Popover.Trigger>
              <Popover.Content
                align="start"
                sideOffset={6}
                minWidth="auto"
                width="auto"
                translucent={true}
                className="vault-glass-popover-content is-match-trigger"
              >
                <div
                  className="vault-glass-menu"
                  role="listbox"
                  aria-label={t('圈层列表', 'Circles')}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={circle === 'all'}
                    className={`vault-glass-menu-item${circle === 'all' ? ' is-selected' : ''}`}
                    onClick={() => {
                      setCircle('all');
                      setCircleMenuOpen(false);
                    }}
                  >
                    <span>{t('全部圈层', 'All circles')}</span>
                    <span className="vault-glass-menu-meta">
                      <span>{vaultGraph.total}</span>
                      {circle === 'all' && <Check />}
                    </span>
                  </button>

                  {vaultGraph.macroCircles && vaultGraph.macroCircles.length > 0
                    ? vaultGraph.macroCircles.map(mc => {
                        const subCircles = mc.groups
                          .map(g => vaultGraph.circles.find(c => c.name === g))
                          .filter((x): x is { name: string; count: number; macroCircle?: string } =>
                            Boolean(x),
                          );
                        const dotColor =
                          clusterColors.get(localizeRedactedLabel(mc.name, redacted)) || '#8b6dcc';
                        if (subCircles.length === 1) {
                          const only = subCircles[0];
                          const isSel = circle === only.name || circle === `macro:${mc.name}`;
                          return (
                            <button
                              key={only.name}
                              type="button"
                              role="option"
                              aria-selected={isSel}
                              className={`vault-glass-menu-item${isSel ? ' is-selected' : ''}`}
                              onClick={() => {
                                setCircle(only.name);
                                setCircleMenuOpen(false);
                              }}
                            >
                              <span className="vault-glass-menu-name">
                                <span
                                  className="vault-graph-legend-dot"
                                  style={{ backgroundColor: dotColor }}
                                  aria-hidden="true"
                                />
                                <span>{localizeRedactedLabel(only.name, redacted)}</span>
                              </span>
                              <span className="vault-glass-menu-meta">
                                <span>{only.count}</span>
                                {isSel && <Check />}
                              </span>
                            </button>
                          );
                        }
                        const macroVal = `macro:${mc.name}`;
                        const isMacroSel = circle === macroVal;
                        return (
                          <div key={mc.name} className="vault-glass-menu-group">
                            <button
                              type="button"
                              role="option"
                              aria-selected={isMacroSel}
                              className={`vault-glass-menu-head${isMacroSel ? ' is-selected' : ''}`}
                              onClick={() => {
                                setCircle(macroVal);
                                setCircleMenuOpen(false);
                              }}
                            >
                              <span className="vault-glass-menu-name">
                                <span
                                  className="vault-graph-legend-dot"
                                  style={{ backgroundColor: dotColor }}
                                  aria-hidden="true"
                                />
                                <span>{localizeRedactedLabel(mc.name, redacted)}</span>
                              </span>
                              <span className="vault-glass-menu-meta">
                                <span>{mc.count}</span>
                                {isMacroSel && <Check />}
                              </span>
                            </button>
                            {subCircles.map(sc => {
                              const isSel = circle === sc.name;
                              return (
                                <button
                                  key={sc.name}
                                  type="button"
                                  role="option"
                                  aria-selected={isSel}
                                  className={`vault-glass-menu-item is-nested${isSel ? ' is-selected' : ''}`}
                                  onClick={() => {
                                    setCircle(sc.name);
                                    setCircleMenuOpen(false);
                                  }}
                                >
                                  <span>{localizeRedactedLabel(sc.name, redacted)}</span>
                                  <span className="vault-glass-menu-meta">
                                    <span>{sc.count}</span>
                                    {isSel && <Check />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })
                    : vaultGraph.circles.map(c => {
                        const isSel = circle === c.name;
                        return (
                          <button
                            key={c.name}
                            type="button"
                            role="option"
                            aria-selected={isSel}
                            className={`vault-glass-menu-item${isSel ? ' is-selected' : ''}`}
                            onClick={() => {
                              setCircle(c.name);
                              setCircleMenuOpen(false);
                            }}
                          >
                            <span>{localizeRedactedLabel(c.name, redacted)}</span>
                            <span className="vault-glass-menu-meta">
                              <span>{c.count}</span>
                              {isSel && <Check />}
                            </span>
                          </button>
                        );
                      })}
                </div>
              </Popover.Content>
            </Popover>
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
              {(vaultGraph?.dismissedCount ?? 0) > 0 && (
                <button
                  type="button"
                  className="vault-link-btn"
                  style={{ padding: '4px 10px 8px', alignSelf: 'flex-start' }}
                  onClick={() => setIncludeDismissed(prev => !prev)}
                >
                  <span>
                    {includeDismissed
                      ? t(
                          `隐藏已忽略噪声（${vaultGraph?.dismissedCount}）`,
                          `Hide dismissed (${vaultGraph?.dismissedCount})`,
                        )
                      : t(
                          `显示已忽略噪声（${vaultGraph?.dismissedCount}）`,
                          `Show dismissed (${vaultGraph?.dismissedCount})`,
                        )}
                  </span>
                </button>
              )}
              {directoryNodes.map(node => {
                const active = node.id === selectedId;
                const attentionProv = needsAttentionProvenance(node.provenance)
                  ? node.provenance
                  : undefined;
                const trendArrow = rhythmTrendArrow(node.rhythm?.trend);
                const countText =
                  node.wechatCount > 0
                    ? `${node.wechatCount.toLocaleString()} 条`
                    : (node.messageCount || 0) > 0
                      ? `${(node.messageCount || 0).toLocaleString()} 条`
                      : node.voiceCount > 0
                        ? `${node.voiceCount} 场语音`
                        : node.photoCount > 0
                          ? `${node.photoCount} 张`
                          : '';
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
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <span>{node.name}</span>
                          {attentionProv && (
                            <span
                              className={`vault-provenance-badge is-${attentionProv}`}
                              style={{ height: 17, padding: '0 6px', fontSize: 10 }}
                            >
                              {provenanceBadgeLabel(attentionProv)}
                            </span>
                          )}
                        </strong>
                        <time>
                          {countText}
                          {countText && trendArrow ? (
                            <span style={{ marginLeft: 3, opacity: 0.65 }} aria-hidden="true">
                              {trendArrow}
                            </span>
                          ) : null}
                        </time>
                      </span>
                      <span className="vault-contact-sub">
                        {localizeRedactedLabel(
                          node.circle || node.relation || node.summary,
                          redacted,
                        )}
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
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <VaultRedactToggle compact />
            {rightMode === 'graph' && coOccurrenceEdgeIds.size > 0 && (
              <button
                type="button"
                className={`vault-pill-btn vault-cooccur-toggle${showCoOccurrence ? ' is-active' : ''}`}
                aria-pressed={showCoOccurrence}
                title={t(
                  '切换人物之间合照/日历/社交圈共现连线（虚线）',
                  'Toggle person-to-person co-occurrence circle edges (dashed)',
                )}
                onClick={() => setShowCoOccurrence(prev => !prev)}
              >
                <Users />
                <span>
                  {t(
                    `共现圈层 ${vaultGraph?.coOccurrenceEdgeCount ?? coOccurrenceEdgeIds.size}`,
                    `Circles ${vaultGraph?.coOccurrenceEdgeCount ?? coOccurrenceEdgeIds.size}`,
                  )}
                </span>
              </button>
            )}
            {rightMode === 'graph' &&
              circle === 'all' &&
              !query.trim() &&
              vaultGraph &&
              vaultGraph.total > CORE_GRAPH_LIMIT && (
                <div
                  className="vault-graph-scope-pills"
                  role="group"
                  aria-label={t('图谱显示范围', 'Graph scope')}
                >
                  <button
                    type="button"
                    className={`vault-graph-scope-btn${graphScope === 'core' ? ' is-active' : ''}`}
                    onClick={() => setGraphScope('core')}
                  >
                    {t(`核心 ${CORE_GRAPH_LIMIT}`, `Core ${CORE_GRAPH_LIMIT}`)}
                  </button>
                  <button
                    type="button"
                    className={`vault-graph-scope-btn${graphScope === 'all' ? ' is-active' : ''}`}
                    onClick={() => setGraphScope('all')}
                  >
                    {t(`全量 ${vaultGraph.total}`, `All ${vaultGraph.total}`)}
                  </button>
                </div>
              )}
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
                      {coOccurrenceEdgeIds.size > 0 && (
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            fontSize: 12.5,
                            cursor: 'pointer',
                          }}
                        >
                          <span>
                            {t('显示人物共现圈层连线', 'Show co-occurrence circle edges')}
                          </span>
                          <input
                            type="checkbox"
                            checked={showCoOccurrence}
                            onChange={e => setShowCoOccurrence(e.target.checked)}
                          />
                        </label>
                      )}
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
                coOccurrenceEdgeIds={showCoOccurrence ? coOccurrenceEdgeIds : undefined}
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
              <div className="vault-graph-selected-card" style={{ flexWrap: 'wrap', gap: 10 }}>
                <PersonAvatar
                  name={selectedNode.name}
                  avatarUrl={selectedNode.avatarUrl}
                  size={36}
                />
                <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexWrap: 'wrap',
                      fontSize: 14,
                      fontWeight: 600,
                      color: 'var(--hither-ink)',
                    }}
                  >
                    <span>{selectedNode.name}</span>
                    {needsAttentionProvenance(selectedNode.provenance) && (
                      <span className={`vault-provenance-badge is-${selectedNode.provenance}`}>
                        {selectedNode.provenance === 'inferred' && <Sparkles />}
                        <span>
                          {provenanceBadgeLabel(selectedNode.provenance)}
                          {typeof selectedNode.confidence === 'number'
                            ? ` ${Math.round(selectedNode.confidence * 100)}%`
                            : ''}
                        </span>
                      </span>
                    )}
                    {rhythmTrendShort(selectedNode.rhythm?.trend) && (
                      <span className="vault-mini-badge">
                        <Trending style={{ width: 11, height: 11 }} />
                        <span>{rhythmTrendShort(selectedNode.rhythm?.trend)}</span>
                      </span>
                    )}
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
                    {localizeRedactedLabel(
                      selectedNode.circle || selectedNode.relation || selectedNode.summary,
                      redacted,
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {selectedNode.provenance === 'inferred' && (
                    <>
                      <button
                        type="button"
                        className="vault-curation-btn is-confirm"
                        disabled={Boolean(curatingKey)}
                        title={t('确认为个人事实', 'Confirm as Fact')}
                        onClick={() => void handleCuratePerson(selectedNode, 'confirm')}
                      >
                        <Check />
                        <span>{t('确认', 'Confirm')}</span>
                      </button>
                      <button
                        type="button"
                        className="vault-curation-btn is-dismiss"
                        disabled={Boolean(curatingKey)}
                        title={t('忽略系统推断噪声', 'Dismiss inferred noise')}
                        onClick={() => void handleCuratePerson(selectedNode, 'dismiss')}
                      >
                        <X />
                        <span>{t('忽略', 'Dismiss')}</span>
                      </button>
                    </>
                  )}
                  {selectedNode.provenance === 'dismissed' && (
                    <button
                      type="button"
                      className="vault-curation-btn"
                      disabled={Boolean(curatingKey)}
                      onClick={() => void handleCuratePerson(selectedNode, 'restore')}
                    >
                      <span>{t('恢复', 'Restore')}</span>
                    </button>
                  )}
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
              </div>
            )}

            {/* Minimal Quiet Bottom-Left Status Pill (no cluttered duplicate legend tray) */}
            {vaultGraph && (
              <div className="vault-graph-footer-status">
                <span className="vault-graph-stat-pill">
                  {visibleIds.size} / {allPeople.length}
                </span>
                {circle !== 'all' && (
                  <button
                    type="button"
                    className="vault-graph-filter-chip"
                    onClick={() => setCircle('all')}
                    title={t('清除圈层筛选', 'Clear circle filter')}
                  >
                    <span>{activeCircleLabel}</span>
                    <X />
                  </button>
                )}
              </div>
            )}

            <RelationshipGraphMapControls
              visiblePeopleCount={visibleIds.size}
              totalPeopleCount={allPeople.length}
              visibleRelationsCount={visibleRelations.length}
              hideCaption={true}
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
          <div className="vault-island-scroll vault-dossier-scroll">
            <div className="vault-dossier-container">
              {/* Digital-Twin Person Identity Hero */}
              <header className="vault-dossier-hero">
                <div className="vault-dossier-hero-main">
                  <PersonAvatar
                    name={selectedNode.name}
                    avatarUrl={selectedNode.avatarUrl}
                    size={54}
                  />
                  <div className="vault-dossier-hero-copy">
                    <div className="vault-dossier-hero-title-row">
                      <h2>{selectedNode.name}</h2>
                      {needsAttentionProvenance(
                        detail?.person.provenance || selectedNode.provenance,
                      ) && (
                        <span
                          className={`vault-provenance-badge is-${detail?.person.provenance || selectedNode.provenance}`}
                        >
                          {(detail?.person.provenance || selectedNode.provenance) ===
                            'inferred' && <Sparkles />}
                          <span>
                            {provenanceBadgeLabel(
                              detail?.person.provenance || selectedNode.provenance,
                            )}
                            {typeof (detail?.person.confidence ?? selectedNode.confidence) ===
                            'number'
                              ? ` ${Math.round((detail?.person.confidence ?? selectedNode.confidence ?? 0) * 100)}%`
                              : ''}
                          </span>
                        </span>
                      )}
                      {selectedNode.circle && (
                        <span className="vault-dossier-circle-pill">
                          <span
                            className="vault-graph-legend-dot"
                            style={{
                              backgroundColor:
                                clusterColors.get(
                                  localizeRedactedLabel(selectedNode.circle, redacted),
                                ) || '#8b6dcc',
                            }}
                            aria-hidden="true"
                          />
                          {localizeRedactedLabel(selectedNode.circle, redacted)}
                        </span>
                      )}
                    </div>
                    {selectedNode.aliases.length > 0 && (
                      <div className="vault-dossier-aliases">
                        {t('别名／备注：', 'Aliases: ')}
                        {selectedNode.aliases.join('、')}
                      </div>
                    )}
                    <div className="vault-dossier-metrics">
                      {detail?.interactionSpan?.firstAt && (
                        <span>
                          {detail.interactionSpan.firstAt.slice(0, 7)}
                          {detail.interactionSpan.lastAt
                            ? ` — ${detail.interactionSpan.lastAt.slice(0, 7)}`
                            : ''}
                        </span>
                      )}
                      {selectedNode.wechatCount > 0 && (
                        <span>
                          {t(
                            `微信 ${selectedNode.wechatCount.toLocaleString()} 条`,
                            `${selectedNode.wechatCount.toLocaleString()} WeChat msgs`,
                          )}
                        </span>
                      )}
                      {(detail?.recentVoiceEpisodes.length || selectedNode.voiceCount) > 0 && (
                        <span>
                          {t(
                            `语音 ${selectedNode.voiceCount || detail?.recentVoiceEpisodes.length || 0} 场`,
                            `${selectedNode.voiceCount || detail?.recentVoiceEpisodes.length || 0} voice`,
                          )}
                        </span>
                      )}
                      {personPhotos.length > 0 && (
                        <span>
                          {t(`共现影像 ${personPhotos.length} 张`, `${personPhotos.length} photos`)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {onCreateTask && (
                  <button
                    type="button"
                    className="vault-pill-btn"
                    onClick={handleDeepExpandDossier}
                  >
                    <ChatCompose />
                    <span>{t('深度扩写档案', 'Expand dossier')}</span>
                  </button>
                )}
              </header>

              <ErrorNotice error={detailError} />
              {detailLoading ? (
                <Busy label={t('正在读取人物档案', 'Loading person dossier')} />
              ) : !detail ? null : (
                <>
                  {/* Yearly Interaction Rhythm Sparkbar */}
                  {(() => {
                    const yearlyCounts = detail.interactionSpan?.yearlyCounts;
                    if (!yearlyCounts || yearlyCounts.length <= 1) return null;
                    const maxCnt = Math.max(1, ...yearlyCounts.map(y => y.count));
                    return (
                      <section
                        className="vault-dossier-sparkbar"
                        aria-label={t('历年互动节奏', 'Yearly interaction rhythm')}
                      >
                        <div className="vault-dossier-section-head">
                          <h3>{t('历年互动节奏', 'Yearly rhythm')}</h3>
                          <span>
                            {detail.interactionSpan?.firstAt?.slice(0, 4)} —{' '}
                            {detail.interactionSpan?.lastAt?.slice(0, 4)}
                          </span>
                        </div>
                        <div className="vault-spark-bars">
                          {yearlyCounts.map(item => {
                            const pct = Math.max(10, Math.round((item.count / maxCnt) * 100));
                            return (
                              <div
                                key={item.year}
                                className="vault-spark-col"
                                title={`${item.year} 年：${item.count.toLocaleString()} 条消息`}
                              >
                                <span className="vault-spark-count">
                                  {item.count >= 1000
                                    ? `${(item.count / 1000).toFixed(1)}k`
                                    : item.count}
                                </span>
                                <div className="vault-spark-track">
                                  <div className="vault-spark-fill" style={{ height: `${pct}%` }} />
                                </div>
                                <span className="vault-spark-year">{item.year}</span>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })()}

                  {/* Structured Editorial Digital-Twin Dossier */}
                  {detail.dossierMarkdown ||
                  detail.rhythm ||
                  detail.historyChanges?.length ||
                  detail.person.provenance ? (
                    <VaultDossierContent
                      markdown={detail.dossierMarkdown || ''}
                      provenance={detail.person.provenance || selectedNode.provenance}
                      confidence={detail.person.confidence ?? selectedNode.confidence}
                      sourceLabels={detail.person.sourceLabels || selectedNode.sourceLabels}
                      provenanceBreakdown={detail.provenanceBreakdown}
                      rhythm={detail.rhythm || detail.person.rhythm || selectedNode.rhythm}
                      historyChanges={detail.historyChanges}
                      curating={Boolean(curatingKey)}
                      onCurate={action => void handleCuratePerson(selectedNode, action)}
                      onOpenDocument={setDocPath}
                      onOpenConversation={() => navigateToVaultConversation(selectedNode.name)}
                    />
                  ) : (
                    <Empty title={t('暂无书面档案条目', 'No dossier text yet')} />
                  )}

                  {/* Multimodal Evidence Sections */}
                  <div className="vault-dossier-evidence">
                    {personPhotos.length > 0 && (
                      <section className="vault-dossier-section">
                        <div className="vault-dossier-section-head">
                          <h3>{t('共现视觉记忆', 'Shared visual memories')}</h3>
                          <span>
                            {t(`${personPhotos.length} 张`, `${personPhotos.length} items`)}
                          </span>
                        </div>
                        <VaultPhotoGrid
                          photos={redactedPersonPhotos}
                          maxVisible={8}
                          onSelect={idx => setLightboxIndex(idx)}
                        />
                      </section>
                    )}

                    {detail.recentVoiceEpisodes.length > 0 && (
                      <section className="vault-dossier-section">
                        <div className="vault-dossier-section-head">
                          <h3>{t('代表语音场次', 'Voice episodes')}</h3>
                          <span>
                            {t(
                              `${detail.recentVoiceEpisodes.length} 场`,
                              `${detail.recentVoiceEpisodes.length}`,
                            )}
                          </span>
                        </div>
                        <div className="vault-dossier-list">
                          {detail.recentVoiceEpisodes.slice(0, 6).map(ep => (
                            <button
                              key={ep.id}
                              type="button"
                              className="vault-dossier-evidence-row"
                              onClick={() => navigateToVaultVoiceEpisode(ep.id)}
                            >
                              <Mic className="vault-dossier-row-icon" />
                              <span className="vault-dossier-row-copy">
                                <strong>{ep.title || ep.date}</strong>
                                <small>
                                  {[ep.date, ep.timeRange, ep.durationLabel]
                                    .filter(Boolean)
                                    .join(' ')}
                                </small>
                              </span>
                              <ArrowUpRight className="vault-dossier-row-arrow" />
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {detail.documentMentions && detail.documentMentions.length > 0 && (
                      <section className="vault-dossier-section">
                        <div className="vault-dossier-section-head">
                          <h3>{t('个人文档提及', 'Document mentions')}</h3>
                          <span>{detail.documentMentions.length}</span>
                        </div>
                        <div className="vault-dossier-list">
                          {detail.documentMentions.map(doc => (
                            <button
                              key={doc.path}
                              type="button"
                              className="vault-dossier-evidence-row"
                              onClick={() => setDocPath(doc.path)}
                            >
                              <Document className="vault-dossier-row-icon" />
                              <span className="vault-dossier-row-copy">
                                <strong>{doc.title}</strong>
                                {doc.snippet && <small>{doc.snippet}</small>}
                              </span>
                              <ArrowUpRight className="vault-dossier-row-arrow" />
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {detail.relatedPeople && detail.relatedPeople.length > 0 && (
                      <section className="vault-dossier-section">
                        <div className="vault-dossier-section-head">
                          <h3 className="vault-dossier-icon-heading">
                            <Users />
                            <span>{t('关联人物', 'Related people')}</span>
                          </h3>
                        </div>
                        <div className="vault-dossier-related-grid">
                          {detail.relatedPeople.map(peer => (
                            <button
                              key={peer.name}
                              type="button"
                              className="vault-dossier-related-chip"
                              onClick={() => {
                                const hit = vaultGraph?.nodes.find(n => n.name === peer.name);
                                if (hit) setSelectedId(hit.id);
                              }}
                            >
                              <PersonAvatar name={peer.name} avatarUrl={peer.avatarUrl} size={26} />
                              <span className="vault-dossier-related-copy">
                                <strong>{peer.name}</strong>
                                <small>{localizeRedactedLabel(peer.reason, redacted)}</small>
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>

                  {detail.sourcePath && (
                    <button
                      type="button"
                      className="vault-link-btn"
                      style={{ alignSelf: 'flex-start', marginTop: 4 }}
                      onClick={() => setDocPath(detail.sourcePath)}
                    >
                      <Document />
                      <span>
                        {t('查看原始档案文档', 'Open source dossier')}（{detail.sourcePath}）
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>

      <VaultDocumentModal docPath={docPath} onClose={() => setDocPath(null)} />
      {lightboxIndex !== null && redactedPersonPhotos.length > 0 && (
        <VaultPhotoLightbox
          photos={redactedPersonPhotos}
          index={lightboxIndex}
          onChangeIndex={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onCreateTask={onCreateTask}
        />
      )}
    </div>
  );
}
