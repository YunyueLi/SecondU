// Graph interactions follow https://obsidian.md/help/plugins/graph (checked 2026-09-29).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Bootstrap, Person, Relationship } from '../../shared/contracts';
import { DEFAULT_GRAPH_FORCES, type GraphForces } from './graphLayout';
import { buildGraphFilterIndex, filterGraph } from '../../shared/graph-filtering.mjs';
import {
  computeNodeColors,
  groupColors,
  initialGroups,
  persistGroups,
  reducedMotion,
  savedGroups,
  type ColorGroup,
} from './relationshipGraphLayout';
import { RelationshipGraphHeader, RelationshipGraphMapControls } from './RelationshipGraphControls';
import { RelationshipGraphInspector, RelationshipGraphStage } from './RelationshipGraphInspector';
import { useRelationshipGraphSimulation } from './useRelationshipGraphSimulation';
import './explorer.css';

type Props = {
  data: Bootstrap;
  refs: (ids: string[], compact?: boolean) => ReactNode;
  onRefresh: () => Promise<void>;
  readOnly?: boolean;
};

export function RelationshipGraph({ data, refs, onRefresh, readOnly = false }: Props) {
  const graphIndex = useMemo(
    () =>
      buildGraphFilterIndex({
        people: data.people,
        relationships: data.relationships,
        sources: data.sources,
        selfPersonId: data.profile.selfPersonId,
      }),
    [data.people, data.relationships, data.sources, data.profile.selfPersonId],
  );
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [showOrphans, setShowOrphans] = useState(true);
  const [category, setCategory] = useState('all');
  const [circle, setCircle] = useState('all');
  const [source, setSource] = useState(() =>
    data.people.length > 120 &&
    graphIndex.sources.some(item => item.id === 'documented' && item.count > 0)
      ? 'documented'
      : 'all',
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [focused, setFocused] = useState<string>();
  const [hovered, setHovered] = useState<string>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [labelThreshold, setLabelThreshold] = useState(0.5);
  const [nodeSize, setNodeSize] = useState(1);
  const [linkWidth, setLinkWidth] = useState(1);
  const [forces, setForces] = useState<GraphForces>({ ...DEFAULT_GRAPH_FORCES });
  const [groups, setGroups] = useState<ColorGroup[]>(() =>
    savedGroups(data.profile.demo ? initialGroups.map(group => ({ ...group })) : [], readOnly),
  );
  const nextGroup = useRef(Math.max(4, ...groups.map(group => group.id + 1)));
  useEffect(() => {
    if (!readOnly) persistGroups(groups);
  }, [groups, readOnly]);

  const [personForm, setPersonForm] = useState<{ person?: Person }>();
  const [relationshipForm, setRelationshipForm] = useState<{ relationship?: Relationship }>();

  const people = useMemo(
    () => new Map(data.people.map(person => [person.id, person])),
    [data.people],
  );
  const relationLabels = useMemo(
    () => [...new Set(data.relationships.map(relation => relation.label))].sort(),
    [data.relationships],
  );
  const { visibleIds, visibleRelations, matches } = useMemo(
    () =>
      filterGraph(graphIndex, {
        query,
        category,
        source,
        circle,
        relationship: filter,
        showOrphans,
        focused,
      }),
    [graphIndex, query, category, source, circle, filter, showOrphans, focused],
  );
  const visibleKey = useMemo(() => [...visibleIds].sort().join('|'), [visibleIds]);
  const visibleRef = useRef(visibleIds);
  visibleRef.current = visibleIds;

  useEffect(() => {
    if (selected && !visibleRef.current.has(selected)) {
      setSelected(undefined);
      setDetailsOpen(false);
    }
    setHovered(undefined);
  }, [selected, visibleKey]);

  const person = selected ? people.get(selected) : undefined;
  const nodeColors = useMemo(
    () =>
      computeNodeColors(data.people, groups, graphIndex.categories, graphIndex.personCategories),
    [data.people, groups, graphIndex.categories, graphIndex.personCategories],
  );
  const isSelf = (id: string) =>
    data.profile.selfPersonId
      ? id === data.profile.selfPersonId
      : id === 'person-self' ||
        (!!data.profile.demo &&
          (['本人', '我', 'self', 'me'].includes((people.get(id)?.role || '').toLowerCase()) ||
            /^我[（(]/.test(people.get(id)?.role || '')));

  const sim = useRelationshipGraphSimulation({
    allPeople: data.people,
    allRelationships: data.relationships,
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
    isSelf,
    onSelect: id => {
      setSelected(id);
      setDetailsOpen(true);
    },
    onClearSelection: () => {
      setSelected(undefined);
      setDetailsOpen(false);
    },
    onHover: setHovered,
  });

  function select(id: string, center = false) {
    setSelected(id);
    setDetailsOpen(true);
    if (center) sim.centerNode(id);
  }
  function clearFilters() {
    setQuery('');
    setFilter('all');
    setCategory('all');
    setCircle('all');
    setSource('all');
    setFocused(undefined);
    setShowOrphans(true);
    setSearchOpen(false);
  }
  function resetSettings() {
    clearFilters();
    setShowOrphans(true);
    setShowLabels(false);
    setLabelThreshold(0.5);
    setNodeSize(1);
    setLinkWidth(1);
    setGroups(data.profile.demo ? initialGroups.map(group => ({ ...group })) : []);
    setForces({ ...DEFAULT_GRAPH_FORCES });
    sim.fit();
  }

  return (
    <div className={`network-workspace ${detailsOpen ? 'has-details' : ''}`}>
      <RelationshipGraphHeader
        readOnly={readOnly}
        peopleCount={data.people.length}
        selected={selected}
        detailsOpen={detailsOpen}
        settingsOpen={settingsOpen}
        query={query}
        searchOpen={searchOpen}
        matches={matches}
        filter={filter}
        relationLabels={relationLabels}
        showOrphans={showOrphans}
        category={category}
        circle={circle}
        source={source}
        focused={focused}
        graphIndex={graphIndex}
        groups={groups}
        labelThreshold={labelThreshold}
        nodeSize={nodeSize}
        linkWidth={linkWidth}
        showLabels={showLabels}
        forces={forces}
        onAddPerson={() => setPersonForm({})}
        onAddRelationship={() => setRelationshipForm({})}
        onToggleDetails={() => setDetailsOpen(!detailsOpen)}
        onSettingsOpenChange={setSettingsOpen}
        onResetSettings={resetSettings}
        onFilterChange={setFilter}
        onShowOrphansChange={setShowOrphans}
        onGroupsChange={setGroups}
        onAddGroup={() =>
          setGroups(current => [
            ...current,
            {
              id: nextGroup.current++,
              query: '',
              color: groupColors[current.length % groupColors.length],
            },
          ])
        }
        onLabelThresholdChange={setLabelThreshold}
        onNodeSizeChange={setNodeSize}
        onLinkWidthChange={setLinkWidth}
        onShowLabelsChange={setShowLabels}
        onForcesChange={setForces}
        onQueryChange={value => {
          setQuery(value);
          setFocused(undefined);
          setSearchOpen(true);
        }}
        onSearchOpenChange={setSearchOpen}
        onSelectPerson={select}
        onSourceChange={value => {
          setSource(value);
          setFocused(undefined);
        }}
        onCircleChange={value => {
          setCircle(value);
          setFocused(undefined);
        }}
        onCategoryChange={value => {
          setCategory(value);
          setFocused(undefined);
        }}
        onClearFilters={clearFilters}
      />
      <div className={`network-body ${detailsOpen ? 'has-details' : ''}`}>
        <div
          className={`network-stage ${sim.settling && reducedMotion() ? 'is-settling' : ''}`}
          ref={sim.stage}
        >
          <RelationshipGraphStage
            svgRef={sim.svg}
            canvasRef={sim.canvas}
            paletteRef={sim.palette}
            gestureRef={sim.gesture}
            nodeMapRef={sim.nodeMap}
            canvasMode={sim.canvasMode}
            settling={sim.settling}
            readOnly={readOnly}
            totalPeopleCount={data.people.length}
            nodes={sim.nodes}
            visibleIds={visibleIds}
            visibleRelations={visibleRelations}
            viewport={sim.viewport}
            people={people}
            selected={selected}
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
            onFocus={setFocused}
            onSelect={select}
            onAddPerson={() => setPersonForm({})}
            onClearFilters={clearFilters}
          />
          <RelationshipGraphMapControls
            visiblePeopleCount={visibleIds.size}
            totalPeopleCount={data.people.length}
            visibleRelationsCount={visibleRelations.length}
            onZoomIn={() => sim.zoom(1.2)}
            onZoomOut={() => sim.zoom(1 / 1.2)}
            onFit={sim.fit}
          />
        </div>
      </div>
      <RelationshipGraphInspector
        data={data}
        person={person}
        detailsOpen={detailsOpen}
        focused={focused}
        readOnly={readOnly}
        refs={refs}
        personForm={personForm}
        relationshipForm={relationshipForm}
        isSelf={isSelf}
        onCloseDetails={() => setDetailsOpen(false)}
        onSelectFromInspector={id => {
          clearFilters();
          setFocused(id);
          select(id, true);
        }}
        onToggleFocus={() => person && setFocused(focused === person.id ? undefined : person.id)}
        onEditPerson={person => setPersonForm({ person })}
        onEditRelationship={relationship => setRelationshipForm({ relationship })}
        onClosePersonForm={() => setPersonForm(undefined)}
        onCloseRelationshipForm={() => setRelationshipForm(undefined)}
        onRefresh={onRefresh}
      />
    </div>
  );
}
