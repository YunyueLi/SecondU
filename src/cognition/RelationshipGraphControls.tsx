import type { Dispatch, SetStateAction } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { Slider } from '@openai/apps-sdk-ui/components/Slider';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import {
  Search,
  Plus,
  Minus,
  Expand,
  Settings,
  UserAdd,
  SidebarRight,
  CloseBold,
  ArrowRight,
  ChevronDown,
} from '@openai/apps-sdk-ui/components/Icon';
import type { Person } from '../../shared/contracts';
import type { buildGraphFilterIndex } from '../../shared/graph-filtering.mjs';
import { PageHeading, PageToolbar } from '../components';
import { t } from '../i18n';
import { displayRole } from './display';
import type { GraphForces } from './graphLayout';
import { groupColors, type ColorGroup } from './relationshipGraphLayout';

type GraphIndex = ReturnType<typeof buildGraphFilterIndex>;

export type RelationshipGraphHeaderProps = {
  readOnly: boolean;
  peopleCount: number;
  selected?: string;
  detailsOpen: boolean;
  settingsOpen: boolean;
  query: string;
  searchOpen: boolean;
  matches: Person[];
  filter: string;
  relationLabels: string[];
  showOrphans: boolean;
  category: string;
  circle: string;
  source: string;
  focused?: string;
  graphIndex: GraphIndex;
  groups: ColorGroup[];
  labelThreshold: number;
  nodeSize: number;
  linkWidth: number;
  showLabels: boolean;
  forces: GraphForces;
  onAddPerson: () => void;
  onAddRelationship: () => void;
  onToggleDetails: () => void;
  onSettingsOpenChange: (open: boolean) => void;
  onResetSettings: () => void;
  onFilterChange: (value: string) => void;
  onShowOrphansChange: (value: boolean) => void;
  onGroupsChange: Dispatch<SetStateAction<ColorGroup[]>>;
  onAddGroup: () => void;
  onLabelThresholdChange: (value: number) => void;
  onNodeSizeChange: (value: number) => void;
  onLinkWidthChange: (value: number) => void;
  onShowLabelsChange: (value: boolean) => void;
  onForcesChange: Dispatch<SetStateAction<GraphForces>>;
  onQueryChange: (value: string) => void;
  onSearchOpenChange: (open: boolean) => void;
  onSelectPerson: (id: string, center?: boolean) => void;
  onSourceChange: (value: string) => void;
  onCircleChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onClearFilters: () => void;
};

export function RelationshipGraphHeader({
  readOnly,
  peopleCount,
  selected,
  detailsOpen,
  settingsOpen,
  query,
  searchOpen,
  matches,
  filter,
  relationLabels,
  showOrphans,
  category,
  circle,
  source,
  focused,
  graphIndex,
  groups,
  labelThreshold,
  nodeSize,
  linkWidth,
  showLabels,
  forces,
  onAddPerson,
  onAddRelationship,
  onToggleDetails,
  onSettingsOpenChange,
  onResetSettings,
  onFilterChange,
  onShowOrphansChange,
  onGroupsChange,
  onAddGroup,
  onLabelThresholdChange,
  onNodeSizeChange,
  onLinkWidthChange,
  onShowLabelsChange,
  onForcesChange,
  onQueryChange,
  onSearchOpenChange,
  onSelectPerson,
  onSourceChange,
  onCircleChange,
  onCategoryChange,
  onClearFilters,
}: RelationshipGraphHeaderProps) {
  return (
    <header className="network-header">
      <PageHeading
        title={t('关系图谱', 'Relationships')}
        description={t(
          '管理人物关系、分组与关联记录。',
          'Manage people, groups, and linked records.',
        )}
        compactDescription={t('管理人物关系与分组。', 'Manage people and groups.')}
        illustration="/art/page-connections-v2.png"
        action={
          <div className="network-toolbar">
            {!readOnly && (
              <Menu>
                <Menu.Trigger>
                  <Button
                    color="secondary"
                    variant="ghost"
                    size="sm"
                    uniform
                    aria-label={t('添加人物或关系', 'Add a person or relationship')}
                    title={t('添加', 'Add')}
                  >
                    <Plus />
                  </Button>
                </Menu.Trigger>
                <Menu.Content align="end" minWidth={180}>
                  <Menu.Item onSelect={onAddPerson}>
                    <UserAdd />
                    {t('添加人物', 'Add person')}
                  </Menu.Item>
                  <Menu.Item disabled={peopleCount < 2} onSelect={onAddRelationship}>
                    <Plus />
                    {t('添加关系', 'Add relationship')}
                  </Menu.Item>
                </Menu.Content>
              </Menu>
            )}
            {selected && (
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                uniform
                aria-label={
                  detailsOpen
                    ? t('收起人物资料', 'Hide person details')
                    : t('展开人物资料', 'Show person details')
                }
                title={t('人物资料', 'Person details')}
                aria-expanded={detailsOpen}
                onClick={onToggleDetails}
              >
                <SidebarRight />
              </Button>
            )}
            <Popover open={settingsOpen} onOpenChange={onSettingsOpenChange}>
              <Popover.Trigger>
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  uniform
                  aria-label={t('图谱设置', 'Graph settings')}
                  title={t('图谱设置', 'Graph settings')}
                >
                  <Settings />
                  {(query || filter !== 'all' || !showOrphans) && (
                    <span className="network-filter-dot" />
                  )}
                </Button>
              </Popover.Trigger>
              <Popover.Content align="end" side="bottom" width={300} minWidth="auto">
                <div className="network-settings">
                  <header>
                    <strong>{t('图谱设置', 'Graph settings')}</strong>
                    <Button color="secondary" variant="ghost" size="sm" onClick={onResetSettings}>
                      {t('恢复默认', 'Reset')}
                    </Button>
                  </header>
                  <details open>
                    <summary>{t('更多筛选', 'More filters')}</summary>
                    <div className="network-setting-fields">
                      <Select
                        value={filter}
                        options={[
                          { value: 'all', label: t('所有关系标签', 'All relationship labels') },
                          ...relationLabels.map(label => ({ value: label, label })),
                        ]}
                        onChange={option => onFilterChange(option.value)}
                        aria-label={t('关系标签', 'Relationship label')}
                      />
                      <Checkbox
                        checked={showOrphans}
                        onCheckedChange={onShowOrphansChange}
                        label={t('显示未关联人物', 'Show unconnected people')}
                      />
                    </div>
                  </details>
                  <details>
                    <summary>
                      {t('分组', 'Groups')}
                      {groups.length > 0 && <small>{groups.length}</small>}
                    </summary>
                    <div className="network-setting-fields">
                      <p>
                        {t(
                          '关键词决定人物颜色，用 | 分隔多个关键词。优先采用第一个匹配分组。',
                          'Color people by keyword. The first matching group takes precedence.',
                        )}
                      </p>
                      {groups.map(group => (
                        <div className="network-color-group" key={group.id}>
                          <input
                            type="color"
                            value={group.color}
                            aria-label={t('分组颜色', 'Group color')}
                            onChange={event =>
                              onGroupsChange(current =>
                                current.map(item =>
                                  item.id === group.id
                                    ? { ...item, color: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                          <Input
                            variant="soft"
                            size="sm"
                            placeholder={t('姓名或角色关键词', 'Name or role keyword')}
                            aria-label={t('分组关键词', 'Group keyword')}
                            value={group.query}
                            onChange={event =>
                              onGroupsChange(current =>
                                current.map(item =>
                                  item.id === group.id
                                    ? { ...item, query: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                          <Button
                            color="secondary"
                            variant="ghost"
                            uniform
                            size="sm"
                            aria-label={t('移除分组', 'Remove group')}
                            onClick={() =>
                              onGroupsChange(current =>
                                current.filter(item => item.id !== group.id),
                              )
                            }
                          >
                            <CloseBold />
                          </Button>
                        </div>
                      ))}
                      <Button
                        color="secondary"
                        variant="ghost"
                        size="sm"
                        onClick={onAddGroup}
                        data-next-color={groupColors[groups.length % groupColors.length]}
                      >
                        <Plus />
                        {t('新建分组', 'New group')}
                      </Button>
                    </div>
                  </details>
                  <details>
                    <summary>{t('显示', 'Display')}</summary>
                    <div className="network-setting-fields">
                      <Slider
                        label={t('文字显示阈值', 'Text fade threshold')}
                        value={labelThreshold}
                        min={0}
                        max={2}
                        step={0.05}
                        onChange={onLabelThresholdChange}
                      />
                      <Slider
                        label={t('节点大小', 'Node size')}
                        value={nodeSize}
                        min={0.5}
                        max={2}
                        step={0.1}
                        onChange={onNodeSizeChange}
                      />
                      <Slider
                        label={t('连线粗细', 'Link thickness')}
                        value={linkWidth}
                        min={0.3}
                        max={2}
                        step={0.1}
                        onChange={onLinkWidthChange}
                      />
                      <Checkbox
                        label={t('显示关系名称', 'Show relationship labels')}
                        checked={showLabels}
                        onCheckedChange={onShowLabelsChange}
                      />
                    </div>
                  </details>
                  <details>
                    <summary>{t('力学', 'Forces')}</summary>
                    <div className="network-setting-fields">
                      <Slider
                        label={t('向心力', 'Center force')}
                        value={forces.center}
                        min={0}
                        max={100}
                        step={1}
                        onChange={center => onForcesChange(current => ({ ...current, center }))}
                      />
                      <Slider
                        label={t('排斥力', 'Repel force')}
                        value={forces.repel}
                        min={0}
                        max={600}
                        step={10}
                        onChange={repel => onForcesChange(current => ({ ...current, repel }))}
                      />
                      <Slider
                        label={t('连线引力', 'Link force')}
                        value={forces.link}
                        min={0}
                        max={100}
                        step={1}
                        onChange={link => onForcesChange(current => ({ ...current, link }))}
                      />
                      <Slider
                        label={t('连线距离', 'Link distance')}
                        value={forces.distance}
                        min={30}
                        max={250}
                        step={5}
                        onChange={distance => onForcesChange(current => ({ ...current, distance }))}
                      />
                    </div>
                  </details>
                </div>
              </Popover.Content>
            </Popover>
          </div>
        }
      />
      <PageToolbar className="network-filter-bar" label={t('关系图谱筛选', 'Relationship filters')}>
        <div
          className="network-search"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              onSearchOpenChange(false);
          }}
        >
          <Input
            className="network-search-input"
            variant="soft"
            size="md"
            startAdornment={<Search />}
            aria-label={t('搜索人物', 'Search people')}
            placeholder={t('搜索姓名、角色或背景', 'Search name, role, or context')}
            value={query}
            onFocus={() => onSearchOpenChange(true)}
            onChange={event => onQueryChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                onQueryChange('');
                onSearchOpenChange(false);
              }
              if (event.key === 'Enter' && matches.length) {
                onSelectPerson(matches[0].id, true);
                onSearchOpenChange(false);
              }
            }}
          />
          {searchOpen && query.trim() && (
            <div
              className="network-search-results"
              role="list"
              aria-label={t('匹配人物', 'Matching people')}
            >
              <p>{t(`${matches.length} 位匹配人物`, `${matches.length} matching people`)}</p>
              {matches.slice(0, 8).map(record => (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => {
                    onSelectPerson(record.id, true);
                    onSearchOpenChange(false);
                  }}
                >
                  <span className="network-search-avatar">{record.name.slice(0, 1)}</span>
                  <span>
                    <strong>{record.name}</strong>
                    <small>{displayRole(record.role)}</small>
                  </span>
                  <ArrowRight />
                </button>
              ))}
              {matches.length === 0 && (
                <span>{t('请调整姓名或筛选条件', 'Adjust the name or filter settings')}</span>
              )}
            </div>
          )}
        </div>
        <Menu>
          <Menu.Trigger>
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              pill={false}
              className="network-source-filter"
              aria-label={t('资料范围', 'Source scope')}
            >
              <span>
                {source === 'all'
                  ? t('全部人物', 'All people')
                  : t(
                      graphIndex.sources.find(item => item.id === source)?.label || '',
                      graphIndex.sources.find(item => item.id === source)?.labelEn || '',
                    )}
              </span>
              <ChevronDown />
            </Button>
          </Menu.Trigger>
          <Menu.Content align="end" minWidth={208}>
            <Menu.RadioGroup value={source} onChange={onSourceChange}>
              <Menu.RadioItem value="all">
                {t('全部人物', 'All people')}
                <small className="network-menu-count">{peopleCount}</small>
              </Menu.RadioItem>
              {graphIndex.sources
                .filter(item => item.count > 0)
                .map(item => (
                  <Menu.RadioItem key={item.id} value={item.id}>
                    {t(item.label, item.labelEn)}
                    <small className="network-menu-count">{item.count}</small>
                  </Menu.RadioItem>
                ))}
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu>
        <Menu>
          <Menu.Trigger>
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              pill={false}
              className="network-source-filter network-circle-filter"
              aria-label={t('人物圈层', 'People circles')}
            >
              <span>{circle === 'all' ? t('所有圈层', 'All circles') : circle}</span>
              <ChevronDown />
            </Button>
          </Menu.Trigger>
          <Menu.Content align="end" minWidth={220} maxHeight={320}>
            <Menu.RadioGroup value={circle} onChange={onCircleChange}>
              <Menu.RadioItem value="all">{t('所有圈层', 'All circles')}</Menu.RadioItem>
              {graphIndex.circles.map(item => (
                <Menu.RadioItem key={item.id} value={item.id}>
                  {item.label}
                  <small className="network-menu-count">{item.count}</small>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu>
        <Select
          variant="soft"
          size="md"
          block={false}
          triggerClassName="network-relation-filter"
          value={category}
          options={[
            { value: 'all', label: t('全部关系', 'All relationships') },
            ...graphIndex.categories
              .filter(item => item.count > 0)
              .map(item => ({ value: item.id, label: t(item.label, item.labelEn) })),
          ]}
          onChange={option => onCategoryChange(option.value)}
          aria-label={t('关系分类', 'Relationship category')}
        />
        {(query ||
          filter !== 'all' ||
          category !== 'all' ||
          circle !== 'all' ||
          source !== 'all' ||
          focused ||
          !showOrphans) && (
          <Button color="secondary" variant="ghost" size="sm" onClick={onClearFilters}>
            {t('重置', 'Reset')}
          </Button>
        )}
      </PageToolbar>
    </header>
  );
}

export function RelationshipGraphMapControls({
  visiblePeopleCount,
  totalPeopleCount,
  visibleRelationsCount,
  hideCaption = false,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  visiblePeopleCount: number;
  totalPeopleCount: number;
  visibleRelationsCount: number;
  hideCaption?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  return (
    <>
      <div className="network-map-controls">
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('放大图谱', 'Zoom in')}
          title={t('放大', 'Zoom in')}
          onClick={onZoomIn}
        >
          <Plus />
        </Button>
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('缩小图谱', 'Zoom out')}
          title={t('缩小', 'Zoom out')}
          onClick={onZoomOut}
        >
          <Minus />
        </Button>
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('适应全部可见人物', 'Fit visible people')}
          title={t('适应视图', 'Fit view')}
          onClick={onFit}
        >
          <Expand />
        </Button>
      </div>
      {!hideCaption && (
        <div className="network-map-caption">
          <span>
            {t(
              `显示 ${visiblePeopleCount.toLocaleString()} / ${totalPeopleCount.toLocaleString()} 位人物`,
              `${visiblePeopleCount.toLocaleString()} / ${totalPeopleCount.toLocaleString()} people`,
            )}
          </span>
          <span>
            {t(`${visibleRelationsCount} 段关系`, `${visibleRelationsCount} relationships`)}
          </span>
          <span>{t('双击人物查看局部图谱', 'Double-click a person for a local graph')}</span>
        </div>
      )}
    </>
  );
}
