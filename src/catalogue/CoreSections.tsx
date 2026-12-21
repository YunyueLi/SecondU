import { t } from '../i18n';
import { useContext, useRef, useState, type ReactNode } from 'react';
import { Button, CopyButton } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import { Slider } from '@openai/apps-sdk-ui/components/Slider';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import { Tooltip } from '@openai/apps-sdk-ui/components/Tooltip';
import { Avatar } from '@openai/apps-sdk-ui/components/Avatar';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { LoadingIndicator, LoadingDots } from '@openai/apps-sdk-ui/components/Indicator';
import {
  Search,
  Check,
  Plus,
  ArrowUp,
  Document,
  Agent,
  Clock,
  User,
  Settings,
  DotsHorizontalMoreMenu,
  ChevronDown,
  History,
} from '@openai/apps-sdk-ui/components/Icon';
import { Dialog, Field, TaskBadge } from '../components';
import type { TaskStatus } from '../../shared/contracts';
import { SettingsScaleExample } from './SettingsScaleExample';
import { ActivityEdgeExample, LightStudyExample, ConnectorIconExample } from './MotionExamples';
import { SetupHint } from '../design-system/SetupHint';
import { SectionLink } from '../design-system/SectionLink';
import { RecommendationIconCatalogue } from '../design-system/RecommendationIconCatalogue';
import { PlatformSelect } from '../cognition/PlatformSelect';
import {
  CatalogueQuery,
  getGroups,
  getSpecs,
  matches,
  type GroupId,
  type SpecId,
} from './catalogueSpecs';

export function Spec({
  id,
  children,
  note,
}: {
  id: SpecId;
  children: ReactNode;
  note?: ReactNode;
}) {
  const query = useContext(CatalogueQuery);
  const spec = getSpecs().find(item => item[0] === id)!;
  if (!matches(spec, query)) return null;
  return (
    <article className="ui-spec" id={`ui-${id}`}>
      <div className="ui-spec-label">
        <h3>{spec[2]}</h3>
        <span>{spec[3]}</span>
        <p>{spec[4]}</p>
      </div>
      <div className="ui-spec-example">
        {children}
        {note && <p className="ui-example-note">{note}</p>}
      </div>
    </article>
  );
}

export function CatalogueSection({ id, children }: { id: GroupId; children: ReactNode }) {
  const query = useContext(CatalogueQuery);
  const groups = getGroups(),
    specs = getSpecs();
  const group = groups.find(item => item.id === id)!;
  const count = specs.filter(spec => spec[1] === id && matches(spec, query)).length;
  if (!count) return null;
  return (
    <section
      className="ui-catalogue-section"
      id={`ui-section-${id}`}
      aria-labelledby={`ui-heading-${id}`}
    >
      <header>
        <div>
          <h2 id={`ui-heading-${id}`} tabIndex={-1}>
            {group.title}
          </h2>
          <p>{group.description}</p>
        </div>
        <span>{t(`${count} 项`, `${count} patterns`)}</span>
      </header>
      {children}
    </section>
  );
}

export function DemoBadge() {
  return (
    <Badge color="secondary" variant="outline" size="sm">
      {t('演示', 'Demo')}
    </Badge>
  );
}

export function Foundations() {
  const icons = [
    { label: t('搜索', 'Search'), Icon: Search },
    { label: t('新建', 'New'), Icon: Plus },
    { label: t('任务', 'Tasks'), Icon: Agent },
    { label: t('成果', 'Artifacts'), Icon: Document },
    { label: t('时间', 'Time'), Icon: Clock },
    { label: t('个人', 'Personal'), Icon: User },
    { label: t('设置', 'Settings'), Icon: Settings },
    { label: t('历史', 'History'), Icon: History },
  ];
  return (
    <CatalogueSection id="foundations">
      <Spec id="type">
        <div className="ui-type-scale">
          <div>
            <span>{t('页面标题', 'Page title')}</span>
            <strong className="ui-type-title">
              {t('把想法变成下一步', 'Turn an idea into a next step')}
            </strong>
            <small>{t('24px，字重 600', '24px, weight 600')}</small>
          </div>
          <div>
            <span>{t('区块标题', 'Section title')}</span>
            <strong className="ui-type-section">
              {t('当前正在推进的事情', 'What is in progress')}
            </strong>
            <small>{t('16px，字重 550', '16px, weight 550')}</small>
          </div>
          <div>
            <span>{t('正文、控件与标签', 'Body, controls and labels')}</span>
            <p>
              {t(
                '给内容足够的阅读空间，让重点和下一步自然出现。',
                'Give content room to breathe so priorities and next steps are clear.',
              )}
            </p>
            <small>{t('14px，字重 400', '14px, weight 400')}</small>
          </div>
          <div>
            <span>{t('次级说明', 'Supporting text')}</span>
            <p className="ui-type-caption">
              {t(
                '说明紧随相关内容，字号保持可读。',
                'Keep supporting text readable and near its content.',
              )}
            </p>
            <small>{t('13px，字重 400', '13px, weight 400')}</small>
          </div>
          <div>
            <span>{t('时间、版本与计数', 'Time, versions and counts')}</span>
            <p className="ui-type-meta">{t('版本 1，今天 09:30', 'Version 1, today at 09:30')}</p>
            <small>{t('12px，字重 400', '12px, weight 400')}</small>
          </div>
        </div>
      </Spec>
      <Spec id="settings-scale">
        <SettingsScaleExample />
      </Spec>
      <Spec id="spacing">
        <div className="ui-space-scale">
          {[4, 8, 12, 16, 24, 32].map(value => (
            <div key={value}>
              <span style={{ width: value }} />
              <small>{value}px</small>
            </div>
          ))}
        </div>
        <div className="ui-dimensions">
          <span>
            {t('控件间距', 'Control gap')} <strong>8px</strong>
          </span>
          <span>
            {t('内容间距', 'Content gap')} <strong>16px</strong>
          </span>
          <span>
            {t('区块间距', 'Section gap')} <strong>32px</strong>
          </span>
        </div>
      </Spec>
      <Spec id="color">
        <div className="ui-color-grid">
          {[
            { name: t('主表面', 'Primary surface'), token: 'surface' },
            { name: t('次级表面', 'Secondary surface'), token: 'surface-secondary' },
            { name: t('悬停表面', 'Hover surface'), token: 'surface-tertiary' },
            { name: t('主文字', 'Primary text'), token: 'text' },
            { name: t('次级文字', 'Secondary text'), token: 'text-secondary' },
            { name: t('细分隔', 'Subtle border'), token: 'border-subtle' },
          ].map(item => (
            <div key={item.token}>
              <span
                className="ui-color-swatch"
                style={{ background: `var(--color-${item.token})` }}
              />
              <strong>{item.name}</strong>
              <small>{item.token}</small>
            </div>
          ))}
        </div>
      </Spec>
      <Spec id="identity">
        <div className="ui-icon-grid">
          {icons.map(({ label, Icon }) => (
            <div key={label}>
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="ui-identity-row">
          <Avatar name={t('示例人物', 'Example person')} size={36} />
          <div>
            <strong>{t('示例人物', 'Example person')}</strong>
            <p className="ui-muted">
              {t('没有图片时使用姓名首字', 'Use initials when no image is available')}
            </p>
          </div>
          <Avatar Icon={Agent} size={36} />
          <div>
            <strong>{t('资料助理', 'Research agent')}</strong>
            <p className="ui-muted">
              {t('角色与个人使用不同标识', 'Distinguish agents from people')}
            </p>
          </div>
        </div>
      </Spec>
      <Spec id="recommendation-icons">
        <RecommendationIconCatalogue />
      </Spec>
      <Spec id="connector-icons">
        <ConnectorIconExample />
      </Spec>
    </CatalogueSection>
  );
}

export function Motion() {
  return (
    <CatalogueSection id="motion">
      <Spec id="activity-edge">
        <ActivityEdgeExample />
      </Spec>
      <Spec id="light-families">
        <LightStudyExample />
      </Spec>
    </CatalogueSection>
  );
}

export function Controls() {
  const [state, setState] = useState('default');
  const [title, setTitle] = useState(t('周末活动计划', 'Weekend activity plan'));
  const [body, setBody] = useState(
    t(
      '把需要确认的事项列出来，先从最重要的一件开始。',
      'List what needs confirmation, starting with the most important item.',
    ),
  );
  const [choice, setChoice] = useState('balanced');
  const [platform, setPlatform] = useState('slack');
  const [checks, setChecks] = useState([true, false]);
  const [enabled, setEnabled] = useState(false);
  const [scope, setScope] = useState('once');
  const [range, setRange] = useState(30);
  const [clicks, setClicks] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const disabled = state === 'disabled';
  return (
    <CatalogueSection id="controls">
      <div className="ui-demo-toolbar">
        <span>{t('切换控件状态', 'Change control state')}</span>
        <SegmentedControl
          value={state}
          onChange={setState}
          aria-label={t('控件演示状态', 'Control demo state')}
          size="md"
        >
          <SegmentedControl.Option value="default">{t('默认', 'Default')}</SegmentedControl.Option>
          <SegmentedControl.Option value="disabled">
            {t('禁用', 'Disabled')}
          </SegmentedControl.Option>
          <SegmentedControl.Option value="loading">{t('加载', 'Loading')}</SegmentedControl.Option>
          <SegmentedControl.Option value="error">{t('错误', 'Error')}</SegmentedControl.Option>
        </SegmentedControl>
      </div>
      <Spec
        id="button"
        note={t(
          '悬停和键盘焦点均采用官方状态，下方按钮仅作页面内状态演示。',
          'Hover and focus use official component states in this local demo.',
        )}
      >
        <div className="ui-inline">
          <Button
            color="primary"
            size="lg"
            loading={state === 'loading'}
            disabled={disabled}
            onClick={() => setClicks(value => value + 1)}
          >
            <Plus />
            {t('主要操作', 'Primary action')}
          </Button>
          <Button
            color="secondary"
            variant="outline"
            size="lg"
            disabled={disabled}
            onClick={() => setClicks(value => value + 1)}
          >
            {t('次要操作', 'Secondary action')}
          </Button>
          <Button
            color="secondary"
            variant="ghost"
            size="lg"
            disabled={disabled}
            onClick={() => setClicks(value => value + 1)}
          >
            {t('轻量操作', 'Quiet action')}
          </Button>
          <Button
            color="primary"
            size="lg"
            uniform
            aria-label={t('示例发送', 'Demo send')}
            disabled={disabled}
            onClick={() => setClicks(value => value + 1)}
          >
            <ArrowUp />
          </Button>
        </div>
        <p className="ui-result" aria-live="polite">
          {t('本页操作计数：', 'Actions on this page: ')}
          {clicks}
        </p>
      </Spec>
      <Spec id="input">
        <Field
          label={t('计划名称', 'Plan name')}
          hint={
            state === 'error'
              ? undefined
              : t('名称只用于这个组件示例。', 'This name is only used in the component example.')
          }
        >
          <Input
            ref={inputRef}
            size="lg"
            value={title}
            disabled={disabled}
            invalid={state === 'error'}
            aria-describedby={state === 'error' ? 'ui-input-error' : undefined}
            onChange={event => setTitle(event.target.value)}
            placeholder={t('例如：周末活动计划', 'For example: weekend activity plan')}
          />
        </Field>
        {state === 'error' && (
          <p id="ui-input-error" className="ui-field-error">
            {t(
              '错误状态示例：请填写一个能辨认的名称。',
              'Example error: enter a recognizable name.',
            )}
          </p>
        )}
        <Button
          color="secondary"
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => inputRef.current?.focus()}
        >
          {t('查看输入焦点', 'Focus the input')}
        </Button>
      </Spec>
      <Spec id="textarea">
        <Field label={t('补充背景', 'Additional context')}>
          <Textarea
            size="lg"
            value={body}
            onChange={event => setBody(event.target.value)}
            rows={3}
            autoResize
            maxRows={6}
            disabled={disabled}
            invalid={state === 'error'}
          />
        </Field>
        <p className="ui-muted">
          {t(
            `${body.length} 字，内容仅留在当前页面`,
            `${body.length} characters, kept on this page only`,
          )}
        </p>
      </Spec>
      <Spec id="select">
        <Field label={t('回答深度', 'Response depth')}>
          <Select
            value={choice}
            options={[
              {
                value: 'brief',
                label: t('简短', 'Brief'),
                description: t('只保留结论与下一步', 'Conclusions and next steps only'),
              },
              {
                value: 'balanced',
                label: t('均衡', 'Balanced'),
                description: t('说明重点及必要依据', 'Key points with supporting evidence'),
              },
              {
                value: 'deep',
                label: t('深入', 'Detailed'),
                description: t('展开背景、取舍与依据', 'Context, trade-offs, and evidence'),
              },
            ]}
            onChange={option => setChoice(option.value)}
            disabled={disabled}
          />
        </Field>
        <p className="ui-muted">
          {t('当前选择：', 'Selected: ')}
          {
            {
              brief: t('简短', 'Brief'),
              balanced: t('均衡', 'Balanced'),
              deep: t('深入', 'Detailed'),
            }[choice]
          }
        </p>
      </Spec>
      <Spec id="platform-select">
        <Field label={t('通信平台', 'Platform')}>
          <PlatformSelect value={platform} onChange={setPlatform} disabled={disabled} />
        </Field>
      </Spec>
      <Spec id="checkbox">
        <div className="ui-stack">
          <Checkbox
            checked={checks[0]}
            disabled={disabled}
            label={t('这条理解符合我的情况', 'This understanding fits my situation')}
            onCheckedChange={value => setChecks([value, checks[1]])}
          />
          <Checkbox
            checked={checks[1]}
            disabled={disabled}
            label={t('在本次任务中使用这条背景', 'Use this context for this task')}
            onCheckedChange={value => setChecks([checks[0], value])}
          />
        </div>
        <p className="ui-muted">
          {t(
            `已选 ${checks.filter(Boolean).length} 项，彼此独立。`,
            `${checks.filter(Boolean).length} independent options selected.`,
          )}
        </p>
      </Spec>
      <Spec id="switch">
        <div className="ui-setting-row">
          <div>
            <strong>
              <label htmlFor="ui-reminder-switch">{t('示例提醒', 'Demo reminder')}</label>
            </strong>
            <p id="ui-reminder-hint">
              {enabled
                ? t('已开启（页面内状态演示）。', 'On (local state demo).')
                : t('已关闭（页面内状态演示）。', 'Off (local state demo).')}
            </p>
          </div>
          <Switch
            id="ui-reminder-switch"
            aria-describedby="ui-reminder-hint"
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={disabled}
          />
        </div>
      </Spec>
      <Spec id="radio">
        <RadioGroup
          value={scope}
          onChange={setScope}
          aria-label={t('演示使用范围', 'Demo permission scope')}
          disabled={disabled}
          direction="col"
        >
          <RadioGroup.Item value="once">{t('仅这一次', 'Only this once')}</RadioGroup.Item>
          <RadioGroup.Item value="session">
            {t('当前演示会话', 'This demo session')}
          </RadioGroup.Item>
          <RadioGroup.Item value="permanent" disabled>
            {t('长期授权（此例不可用）', 'Ongoing permission (unavailable here)')}
          </RadioGroup.Item>
        </RadioGroup>
      </Spec>
      <Spec id="slider">
        <Slider
          label={t('计划时长', 'Planned duration')}
          value={range}
          min={15}
          max={120}
          step={15}
          resetValue={30}
          resetTooltip={t('恢复 30 分钟', 'Reset to 30 minutes')}
          unit={t('分钟', 'min')}
          disabled={disabled}
          onChange={setRange}
        />
        <p className="ui-muted">
          {t(`当前 ${range} 分钟，每步 15 分钟`, `${range} minutes, in 15-minute steps`)}
        </p>
      </Spec>
    </CatalogueSection>
  );
}

export function Navigation() {
  const [view, setView] = useState('preview');
  const [viewText, setViewText] = useState(
    t(
      '先确认时间，再安排需要协作的工作。',
      'Confirm availability before planning collaborative work.',
    ),
  );
  const [sort, setSort] = useState('recent');
  const [pinned, setPinned] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [name, setName] = useState(t('周末计划', 'Weekend plan'));
  const [savedName, setSavedName] = useState(t('周末计划', 'Weekend plan'));
  return (
    <CatalogueSection id="navigation">
      <Spec id="section-link">
        <div className="ui-inline">
          <SectionLink href="#timeline">{t('时间轴', 'Timeline')}</SectionLink>
          <SectionLink href="#relationships">{t('图谱', 'Map')}</SectionLink>
        </div>
      </Spec>
      <Spec id="segments">
        <SegmentedControl
          value={view}
          onChange={setView}
          aria-label={t('示例对象视图', 'Example object view')}
        >
          <SegmentedControl.Option value="preview">{t('预览', 'Preview')}</SegmentedControl.Option>
          <SegmentedControl.Option value="edit">{t('编辑', 'Edit')}</SegmentedControl.Option>
          <SegmentedControl.Option value="history">{t('版本', 'Versions')}</SegmentedControl.Option>
        </SegmentedControl>
        <div className="ui-inset">
          {view === 'preview' ? (
            <p>{viewText}</p>
          ) : view === 'edit' ? (
            <Textarea
              aria-label={t('分段控件编辑示例', 'Segmented control editing example')}
              value={viewText}
              onChange={event => setViewText(event.target.value)}
              rows={2}
            />
          ) : (
            <p>
              <Badge color="secondary" size="sm">
                {t('第 1 版', 'Version 1')}
              </Badge>{' '}
              {t('初始示例内容', 'Initial example content')}
            </p>
          )}
        </div>
      </Spec>
      <Spec id="menu">
        <div className="ui-inline">
          <Menu>
            <Menu.Trigger>
              <Button color="secondary" variant="outline" size="lg">
                {t('整理视图', 'Organize view')}
                <ChevronDown />
              </Button>
            </Menu.Trigger>
            <Menu.Content minWidth={210} align="start">
              <Menu.CheckboxItem
                checked={pinned}
                onCheckedChange={value => setPinned(value === true)}
              >
                {t('固定在顶部', 'Pin to top')}
              </Menu.CheckboxItem>
              <Menu.Separator />
              <Menu.RadioGroup value={sort} onChange={setSort}>
                <Menu.RadioItem value="recent">
                  {t('按最近更新', 'By latest update')}
                </Menu.RadioItem>
                <Menu.RadioItem value="name">{t('按名称', 'By name')}</Menu.RadioItem>
              </Menu.RadioGroup>
              <Menu.Separator />
              <Menu.Item disabled>{t('删除受保护示例', 'Delete protected example')}</Menu.Item>
            </Menu.Content>
          </Menu>
          <span className="ui-muted">
            {pinned ? t('已固定', 'Pinned') : t('未固定', 'Not pinned')}
            {t('，', ', ')}
            {sort === 'recent' ? t('最近更新', 'Latest update') : t('名称排序', 'Name order')}
          </span>
        </div>
      </Spec>
      <Spec id="popover">
        <Popover open={sourceOpen} onOpenChange={setSourceOpen}>
          <Popover.Trigger>
            <Button color="secondary" variant="outline" size="lg">
              <Document />
              {t('查看示例来源', 'View example source')}
            </Button>
          </Popover.Trigger>
          <Popover.Content width={310} minWidth="auto" align="start">
            <div className="ui-popover-content">
              <div className="ui-inline ui-spread">
                <strong>{t('周末筹备笔记', 'Weekend planning notes')}</strong>
                <DemoBadge />
              </div>
              <p>
                {t(
                  '“我更希望先确定所有参与人的时间，再安排后面的工作。”',
                  '“I would rather confirm everyone’s availability before planning the rest.”',
                )}
              </p>
              <span>
                {t('虚构笔记，仅用于组件展示', 'Fictional notes for this component example')}
              </span>
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                onClick={() => setSourceOpen(false)}
              >
                {t('收起来源', 'Hide source')}
              </Button>
            </div>
          </Popover.Content>
        </Popover>
      </Spec>
      <Spec
        id="tooltip"
        note={t(
          '也可以用 Tab 聚焦按钮；复制按钮使用内置的示例文本。',
          'You can also focus the button with Tab; the copy button uses sample demo text.',
        )}
      >
        <div className="ui-inline">
          <Tooltip content={t('复制示例名称', 'Copy example name')} compact>
            <CopyButton
              copyValue={t('周末计划（组件示例）', 'Weekend plan (component demo)')}
              color="secondary"
              variant="outline"
              size="lg"
            >
              {t('复制名称', 'Copy name')}
            </CopyButton>
          </Tooltip>
          <Tooltip
            content={t(
              '更多操作通常放在靠近对象的位置。',
              'Keep additional actions near the relevant object.',
            )}
          >
            <Button
              color="secondary"
              variant="ghost"
              size="lg"
              uniform
              aria-label={t('查看更多操作提示', 'More actions hint')}
            >
              <DotsHorizontalMoreMenu />
            </Button>
          </Tooltip>
        </div>
      </Spec>
      <Spec id="dialog">
        <div className="ui-inline">
          <Button
            color="secondary"
            variant="outline"
            size="lg"
            onClick={() => {
              setName(savedName);
              setDialog(true);
            }}
          >
            {t('打开编辑对话框', 'Open edit dialog')}
          </Button>
          <span className="ui-muted" aria-live="polite">
            {t('示例名称：', 'Example name: ')}
            {savedName}
          </span>
        </div>
        {dialog && (
          <Dialog title={t('编辑示例名称', 'Edit example name')} onClose={() => setDialog(false)}>
            <form
              className="ui-dialog-form"
              onSubmit={event => {
                event.preventDefault();
                setSavedName(name.trim());
                setDialog(false);
              }}
            >
              <p>
                {t(
                  '这是界面演示，确认后只更新本页名称。',
                  'This UI demo updates the name on this page only.',
                )}
              </p>
              <Field label={t('名称', 'Name')}>
                <Input
                  required
                  value={name}
                  maxLength={40}
                  onChange={event => setName(event.target.value)}
                  size="lg"
                />
              </Field>
              <div className="ui-inline ui-end">
                <Button
                  color="secondary"
                  variant="ghost"
                  size="lg"
                  onClick={() => setDialog(false)}
                >
                  {t('取消', 'Cancel')}
                </Button>
                <Button color="primary" size="lg" type="submit" disabled={!name.trim()}>
                  {t('确认修改', 'Confirm changes')}
                </Button>
              </div>
            </form>
          </Dialog>
        )}
      </Spec>
    </CatalogueSection>
  );
}

export function Feedback() {
  const [message, setMessage] = useState('info');
  const [loading, setLoading] = useState(true);
  const [address, setAddress] = useState(t('请输入服务地址', 'Enter a service URL'));
  const [validation, setValidation] = useState<'idle' | 'error' | 'valid'>('idle');
  const [empty, setEmpty] = useState('first');
  const alerts = {
    info: {
      color: 'info',
      title: t('示例提示', 'Example notice'),
      description: t(
        '补充信息不会中断当前操作。',
        'Supporting information does not interrupt the current action.',
      ),
    },
    success: {
      color: 'success',
      title: t('示例：更改已保存', 'Example: changes saved'),
      description: t(
        '成功消息应对应已经完成的动作，此处只切换消息样式。',
        'Success should describe a completed action. This example changes the message style only.',
      ),
    },
    warning: {
      color: 'warning',
      title: t('示例：需要你确认', 'Example: confirmation needed'),
      description: t(
        '说明需要决定的事情，以及确认后会发生什么。',
        'Explain the decision and what happens after confirmation.',
      ),
    },
    danger: {
      color: 'danger',
      title: t('示例：操作未完成', 'Example: action incomplete'),
      description: t(
        '保留已有内容，提供可行的恢复动作。',
        'Preserve existing content and offer a way to recover.',
      ),
    },
  } as const;
  const alert = alerts[message as keyof typeof alerts];
  function validate() {
    try {
      const url = new URL(address);
      setValidation(url.protocol === 'https:' || url.protocol === 'http:' ? 'valid' : 'error');
    } catch {
      setValidation('error');
    }
  }
  return (
    <CatalogueSection id="feedback">
      <Spec id="badges">
        <div className="ui-inline">
          <Badge color="secondary" size="sm">
            {t('已确认', 'Confirmed')}
          </Badge>
          <Badge color="secondary" variant="outline" size="sm">
            {t('推断', 'Inferred')}
          </Badge>
          <Badge color="warning" size="sm">
            {t('待确认', 'Needs confirmation')}
          </Badge>
        </div>
        <div className="ui-inline">
          {(
            [
              'queued',
              'running',
              'needs_input',
              'awaiting_approval',
              'completed',
              'failed',
              'cancelled',
              'interrupted',
            ] as TaskStatus[]
          ).map(status => (
            <TaskBadge key={status} status={status} />
          ))}
        </div>
      </Spec>
      <Spec id="alert">
        <Select
          aria-label={t('反馈样式', 'Feedback style')}
          value={message}
          options={[
            { value: 'info', label: t('提示', 'Information') },
            { value: 'success', label: t('成功', 'Success') },
            { value: 'warning', label: t('等待确认', 'Awaiting confirmation') },
            { value: 'danger', label: t('错误', 'Error') },
          ]}
          onChange={option => setMessage(option.value)}
        />
        <Alert
          color={alert.color}
          variant="soft"
          title={alert.title}
          description={alert.description}
        />
      </Spec>
      <Spec id="setup-hint">
        <SetupHint href="#settings/model" action={t('连接模型', 'Connect a model')}>
          {t('连接后即可开始对话。', 'Connect to start a conversation.')}
        </SetupHint>
      </Spec>
      <Spec id="loading">
        <div className="ui-inline ui-spread">
          <span className="ui-muted">
            {t('手动控制演示状态', 'Manually control the demo state')}
          </span>
          <Switch
            label={t('显示等待', 'Show waiting')}
            checked={loading}
            onCheckedChange={setLoading}
          />
        </div>
        <div className="ui-loading-demo" aria-live="polite">
          {loading ? (
            <>
              <LoadingIndicator />
              <span>{t('等待示例内容', 'Waiting for example content')}</span>
              <LoadingDots />
            </>
          ) : (
            <>
              <Check />
              <span>{t('已切换到内容状态', 'Content state selected')}</span>
            </>
          )}
        </div>
      </Spec>
      <Spec id="recovery">
        <form
          className="ui-stack"
          onSubmit={event => {
            event.preventDefault();
            validate();
          }}
        >
          <Field label={t('服务地址', 'Service URL')}>
            <Input
              size="lg"
              value={address}
              invalid={validation === 'error'}
              onChange={event => {
                setAddress(event.target.value);
                setValidation('idle');
              }}
            />
          </Field>
          {validation === 'error' && (
            <Alert
              color="danger"
              variant="soft"
              title={t('地址格式不完整', 'Invalid URL format')}
              description={t(
                '请输入以 https:// 或 http:// 开头的地址（本地格式校验演示）。',
                'Enter a URL starting with https:// or http:// (local format check).',
              )}
            />
          )}
          {validation === 'valid' && (
            <Alert
              color="success"
              variant="soft"
              title={t('地址格式正确', 'Valid URL format')}
              description={t('已通过本地地址格式校验。', 'Local URL format check passed.')}
            />
          )}
          <div className="ui-inline">
            <Button color="secondary" variant="outline" size="lg" type="submit">
              {t('检查格式', 'Check format')}
            </Button>
            <Button
              color="secondary"
              variant="ghost"
              size="lg"
              onClick={() => {
                setAddress('https://example.test');
                setValidation('idle');
              }}
            >
              {t('填入有效示例', 'Use a valid example')}
            </Button>
          </div>
        </form>
      </Spec>
      <Spec id="empty">
        <SegmentedControl
          value={empty}
          onChange={setEmpty}
          aria-label={t('空状态场景', 'Empty state example')}
        >
          <SegmentedControl.Option value="first">
            {t('首次使用', 'First use')}
          </SegmentedControl.Option>
          <SegmentedControl.Option value="search">
            {t('无匹配', 'No results')}
          </SegmentedControl.Option>
        </SegmentedControl>
        <div className="ui-empty-demo">
          <EmptyMessage fill="none">
            <EmptyMessage.Icon>{empty === 'first' ? <Document /> : <Search />}</EmptyMessage.Icon>
            <EmptyMessage.Title>
              {empty === 'first'
                ? t('还没有成果', 'No artifacts yet')
                : t('没有匹配的结果', 'No matching results')}
            </EmptyMessage.Title>
            <EmptyMessage.Description>
              {empty === 'first'
                ? t(
                    '完成一件具体的事，成果会保存在这里。',
                    'Finish a task and its artifacts will appear here.',
                  )
                : t(
                    '缩短关键词，或者清除筛选后重新查看。',
                    'Try a shorter search or clear the filters.',
                  )}
            </EmptyMessage.Description>
            <EmptyMessage.ActionRow>
              <Button
                color="secondary"
                variant="outline"
                size="lg"
                onClick={() => setEmpty(empty === 'first' ? 'search' : 'first')}
              >
                {t('切换另一种空态', 'Switch empty state')}
              </Button>
            </EmptyMessage.ActionRow>
          </EmptyMessage>
        </div>
      </Spec>
    </CatalogueSection>
  );
}
