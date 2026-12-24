import { useUnsavedChanges } from '../useUnsavedChanges';
import { t } from '../i18n';
import { lazy, Suspense, useState } from 'react';
import type {
  Bootstrap,
  Fact,
  FactKind,
  FactStatus,
  PreferenceDomain,
  Source,
} from '../../shared/contracts';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { ArrowRight, Document, ChevronDown } from '@openai/apps-sdk-ui/components/Icon';
import { Dialog, Empty, ErrorNotice, Field, PageHeading, when } from '../components';
import { messageOf, write } from '../api';
import './cognition.css';
import { SourcePill } from '../design-system/SourcePill';
import './reading.css';

const ConversationInbox = lazy(() =>
  import('./ConversationInbox').then(m => ({ default: m.ConversationInbox })),
);
const RelationshipGraph = lazy(() =>
  import('./RelationshipGraph').then(m => ({ default: m.RelationshipGraph })),
);
const LifeTimeline = lazy(() => import('./LifeTimeline').then(m => ({ default: m.LifeTimeline })));
const PersonalOverview = lazy(() =>
  import('./PersonalOverview').then(m => ({ default: m.PersonalOverview })),
);
const TodoWorkspace = lazy(() =>
  import('./TodoWorkspace').then(m => ({ default: m.TodoWorkspace })),
);
const TwinBuilding = lazy(() => import('./TwinBuilding').then(m => ({ default: m.TwinBuilding })));
const SourceDetail = lazy(() => import('./SourceDetail').then(m => ({ default: m.SourceDetail })));
const SourceTextImport = lazy(() =>
  import('./SourceImport').then(m => ({ default: m.SourceTextImport })),
);
const VoiceTimeline = lazy(() =>
  import('./voice-timeline/VoiceTimeline').then(m => ({ default: m.VoiceTimeline })),
);
const VaultHubView = lazy(() =>
  import('./vault/VaultHubView').then(m => ({ default: m.VaultHubView })),
);
const VaultProfileView = lazy(() =>
  import('./vault/VaultProfileView').then(m => ({ default: m.VaultProfileView })),
);
const VaultTodosView = lazy(() =>
  import('./vault/VaultTodosView').then(m => ({ default: m.VaultTodosView })),
);
const VaultConversationsView = lazy(() =>
  import('./vault/VaultConversationsView').then(m => ({ default: m.VaultConversationsView })),
);
const VaultTimelineView = lazy(() =>
  import('./vault/VaultTimelineView').then(m => ({ default: m.VaultTimelineView })),
);
const VaultPeopleView = lazy(() =>
  import('./vault/VaultPeopleView').then(m => ({ default: m.VaultPeopleView })),
);
const VaultPhotosView = lazy(() =>
  import('./vault/VaultPhotosView').then(m => ({ default: m.VaultPhotosView })),
);
const VaultConnectPlaceholder = lazy(() =>
  import('./vault/VaultConnectPlaceholder').then(m => ({ default: m.VaultConnectPlaceholder })),
);
import { useTwinVaultStatus } from './vault/useTwinVault';

interface Props {
  presentation?: 'desktop' | 'mobile';
  showBuildingProfileLink?: boolean;
  view: string;
  data: Bootstrap;
  onRefresh: () => Promise<void>;
  onMobileBack?: () => void;
  onCreateTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
  ) => void | Promise<void>;
}
const statusLabels = (): Record<FactStatus, string> => ({
  confirmed: t('已确认', 'Confirmed'),
  inferred: t('推断', 'Inferred'),
  candidate: t('待确认', 'To confirm'),
  superseded: t('已替代', 'Superseded'),
});
const kindLabels = (): Record<FactKind, string> => ({
  preference: t('偏好', 'Preferences'),
  value: t('价值取向', 'Values'),
  capability: t('能力', 'Capabilities'),
  constraint: t('约束', 'Constraints'),
  identity: t('身份', 'Identity'),
  decision: t('决定', 'Decisions'),
});
const factOptions = () => Object.entries(kindLabels()).map(([value, label]) => ({ value, label }));
const preferenceDomainLabels = (): Record<PreferenceDomain, string> => ({
  work: t('做事方式', 'Working preferences'),
  taste: t('审美与生活', 'Taste and lifestyle'),
  general: t('其他偏好', 'General preferences'),
});
const preferenceDomainOptions = () =>
  Object.entries(preferenceDomainLabels()).map(([value, label]) => ({ value, label }));
const statusOptions = () =>
  Object.entries(statusLabels()).map(([value, label]) => ({ value, label }));

export function CognitionWorkspace({
  view,
  data,
  onRefresh,
  onMobileBack,
  onCreateTask,
  presentation = 'desktop',
  showBuildingProfileLink = true,
}: Props) {
  const [taskError, setTaskError] = useState('');
  const [sourceId, setSourceId] = useState<string>();
  const {
    status: vaultStatus,
    loading: vaultLoading,
    refresh: refreshVault,
  } = useTwinVaultStatus(!data.profile.demo);
  const vaultConnected = Boolean(!data.profile.demo && vaultStatus?.connected);
  const awaitingVaultStatus = Boolean(!data.profile.demo && vaultLoading && !vaultStatus);
  const createTask: Props['onCreateTask'] = async (...args) => {
    setTaskError('');
    try {
      await onCreateTask(...args);
    } catch (error) {
      setTaskError(messageOf(error));
    }
  };
  const source = data.sources.find(s => s.id === sourceId);
  const refs = (ids: string[], compact = false) =>
    ids.length ? (
      <div
        className={`cog-refs ${compact ? 'is-compact' : ''}`}
        aria-label={t('资料来源', 'Sources')}
      >
        {ids.map(id => {
          const title =
            data.sources.find(s => s.id === id)?.title || t('来源已不可用', 'Source unavailable');
          return (
            <SourcePill key={id} title={title} compact={compact} onOpen={() => setSourceId(id)} />
          );
        })}
      </div>
    ) : null;
  return (
    <div
      className={`cognition-workspace${presentation === 'mobile' ? ' is-mobile' : ''} ${view === 'conversations' || view === 'relationships' || view === 'voice-timeline' ? 'is-immersive' : ''}`}
    >
      <ErrorNotice error={taskError} />
      <Suspense fallback={null}>
        {awaitingVaultStatus && view !== 'voice-timeline' && view !== 'sources' ? (
          <div style={{ flex: 1, minHeight: 240 }} aria-busy="true" />
        ) : view === 'building' ? (
          vaultConnected && vaultStatus ? (
            <VaultHubView
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
              onCreateTask={createTask}
            />
          ) : data.profile.demo ? (
            <TwinBuilding
              data={data}
              showProfileLink={presentation !== 'mobile' && showBuildingProfileLink}
              onRefresh={onRefresh}
              onCreateTask={createTask}
            />
          ) : (
            <VaultConnectPlaceholder
              view="building"
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
            />
          )
        ) : view === 'conversations' ? (
          vaultConnected && vaultStatus?.capabilities.conversations ? (
            <VaultConversationsView />
          ) : data.profile.demo ? (
            <ConversationInbox data={data} refs={refs} onRefresh={onRefresh} />
          ) : (
            <VaultConnectPlaceholder
              view="conversations"
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
            />
          )
        ) : view === 'voice-timeline' ? (
          <VoiceTimeline
            data={data}
            presentation={presentation}
            onMobileBack={onMobileBack}
            onCreateTask={createTask}
          />
        ) : view === 'photos' ? (
          vaultConnected && vaultStatus?.capabilities.photos ? (
            <VaultPhotosView connected onCreateTask={createTask} />
          ) : (
            <VaultConnectPlaceholder
              view="photos"
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
            />
          )
        ) : view === 'timeline' ? (
          vaultConnected && vaultStatus?.capabilities.timeline ? (
            <VaultTimelineView />
          ) : data.profile.demo ? (
            <LifeTimeline data={data} refs={refs} onRefresh={onRefresh} />
          ) : (
            <VaultConnectPlaceholder
              view="timeline"
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
            />
          )
        ) : view === 'relationships' ? (
          vaultConnected && vaultStatus?.capabilities.people ? (
            <VaultPeopleView onCreateTask={createTask} />
          ) : data.profile.demo ? (
            <RelationshipGraph data={data} refs={refs} onRefresh={onRefresh} />
          ) : (
            <VaultConnectPlaceholder
              view="relationships"
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
            />
          )
        ) : view === 'life' ? (
          vaultConnected && vaultStatus?.capabilities.todos ? (
            <VaultTodosView onCreateTask={createTask} />
          ) : data.profile.demo ? (
            <Life data={data} refs={refs} onRefresh={onRefresh} onCreateTask={createTask} />
          ) : (
            <VaultConnectPlaceholder
              view="life"
              status={vaultStatus}
              onRefreshStatus={() => void refreshVault()}
            />
          )
        ) : view === 'sources' ? (
          <Sources data={data} onRefresh={onRefresh} onSelect={setSourceId} />
        ) : vaultConnected && vaultStatus?.capabilities.profile ? (
          <VaultProfileView onCreateTask={createTask} />
        ) : data.profile.demo ? (
          <Self
            data={data}
            refs={refs}
            onRefresh={onRefresh}
            onCreateTask={createTask}
            presentation={presentation}
          />
        ) : (
          <VaultConnectPlaceholder
            view="self"
            status={vaultStatus}
            onRefreshStatus={() => void refreshVault()}
          />
        )}
      </Suspense>
      {source && (
        <Suspense fallback={null}>
          <SourceDetail
            source={source}
            attachments={data.attachments}
            facts={data.facts}
            onClose={() => setSourceId(undefined)}
          />
        </Suspense>
      )}
    </div>
  );
}
type Refs = { refs: (ids: string[], compact?: boolean) => React.ReactNode };

function Self({
  data,
  refs,
  onRefresh,
  onCreateTask,
  presentation,
}: Pick<Props, 'data' | 'onRefresh' | 'onCreateTask' | 'presentation'> & Refs) {
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<Fact>();
  const [history, setHistory] = useState<Fact>();
  const [preferenceDomain, setPreferenceDomain] = useState<PreferenceDomain>('general');
  const [statement, setStatement] = useState('');
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState<FactStatus>('confirmed');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const snapshot = JSON.stringify([statement, status, preferenceDomain, reason]);
  const [baseline, setBaseline] = useState(snapshot);
  useUnsavedChanges({ unsaved: !!editing && snapshot !== baseline, busy });
  const facts = data.facts.filter(f =>
    filter === 'all' ? f.status !== 'superseded' : f.status === filter,
  );
  const groups = (['confirmed', 'candidate', 'inferred', 'superseded'] as FactStatus[])
    .map(value => ({ status: value, facts: facts.filter(f => f.status === value) }))
    .filter(group => group.facts.length);
  const descriptions: Record<FactStatus, string> = {
    confirmed: t('用于助理判断的个人背景', 'Confirmed personal context'),
    candidate: t('等待你确认后，再作为事实使用', 'Confirm before using as a fact'),
    inferred: t('已有依据，仍需要你的核实', 'Supported by evidence; still needs your review'),
    superseded: t('保留过去的表述与修订过程', 'Earlier statements and revisions are retained'),
  };
  return (
    <section className="cog-reading-page">
      <PersonalOverview
        presentation={presentation}
        data={data}
        refs={refs}
        onEdit={fact => {
          setBaseline(
            JSON.stringify([fact.statement, fact.status, fact.preferenceDomain || 'general', '']),
          );
          setEditing(fact);
          setStatement(fact.statement);
          setStatus(fact.status);
          setPreferenceDomain(fact.preferenceDomain || 'general');
          setReason('');
          setError('');
        }}
        onHistory={setHistory}
        onCreateTask={onCreateTask}
      />
      <details className="twin-management">
        <summary>
          <span>{t('管理全部理解', 'Manage all personal context')}</span>
          <span>{data.facts.length}</span>
          <ChevronDown />
        </summary>
        <div className="twin-management-content">
          <div className="cog-reading-filters" aria-label={t('认知状态', 'Insight status')}>
            {[{ value: 'all', label: t('当前理解', 'Current') }, ...statusOptions()].map(option => (
              <Button
                key={option.value}
                color="secondary"
                variant="ghost"
                size="sm"
                selected={filter === option.value}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <div className="cog-reading-groups">
            {groups.map(group => (
              <section key={group.status} className="cog-reading-group">
                <h2>
                  {statusLabels()[group.status]}
                  <span>{group.facts.length}</span>
                </h2>
                {group.status !== 'confirmed' && (
                  <p className="cog-reading-group-note">{descriptions[group.status]}</p>
                )}
                {group.facts.map(fact => (
                  <details key={fact.id} className="cog-reading-row cog-insight-row">
                    <summary>
                      <span className="cog-reading-kind">{kindLabels()[fact.kind]}</span>
                      <span className="cog-reading-statement">{fact.statement}</span>
                      <ChevronDown className="cog-reading-chevron" aria-hidden="true" />
                    </summary>
                    <div className="cog-reading-detail">
                      <div className="cog-reading-meta">
                        <span>{t(`第 ${fact.version} 版`, `Version ${fact.version}`)}</span>
                        <time>{when(fact.updatedAt)}</time>
                      </div>
                      {refs(fact.sourceIds)}
                      <div className="cog-reading-actions">
                        <Button
                          color="secondary"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setBaseline(
                              JSON.stringify([
                                fact.statement,
                                fact.status,
                                fact.preferenceDomain || 'general',
                                '',
                              ]),
                            );
                            setEditing(fact);
                            setStatement(fact.statement);
                            setStatus(fact.status);
                            setPreferenceDomain(fact.preferenceDomain || 'general');
                            setReason('');
                            setError('');
                          }}
                        >
                          {t('纠正理解', 'Correct')}
                        </Button>
                        <Button
                          color="secondary"
                          variant="ghost"
                          size="sm"
                          onClick={() => setHistory(fact)}
                        >
                          {t('修订记录', 'History')}
                        </Button>
                        <Button
                          color="secondary"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            onCreateTask(
                              t(
                                `请根据这条个人背景，帮我安排今天能做的一步：${fact.statement}`,
                                `Use this personal context to plan one step I can take today: ${fact.statement}`,
                              ),
                              [fact.id],
                            )
                          }
                        >
                          {t('用于任务', 'Use in a task')}
                          <ArrowRight aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </details>
                ))}
              </section>
            ))}
          </div>
          {!facts.length && <Empty title={t('暂无记录', 'No entries yet')} />}
        </div>
      </details>
      {editing && (
        <Dialog
          className="record-dialog"
          title={t('编辑画像条目', 'Edit profile entry')}
          onClose={() => setEditing(undefined)}
        >
          <form
            className="cog-stack record-form"
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                await write(
                  `/facts/${editing.id}`,
                  {
                    statement,
                    status,
                    reason,
                    ...(editing.kind === 'preference' ? { preferenceDomain } : {}),
                    baseVersion: editing.version,
                  },
                  'PUT',
                );
                setBaseline(snapshot);
                await onRefresh();
                setEditing(undefined);
              } catch (err) {
                setError(messageOf(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label={t('修订内容', 'Revised content')}>
              <Textarea
                aria-label={t('修订内容', 'Revised content')}
                rows={4}
                required
                value={statement}
                onChange={e => setStatement(e.target.value)}
              />
            </Field>
            <Field label={t('确认状态', 'Status')}>
              <Select
                align="start"
                listMinWidth={180}
                listMaxWidth={260}
                value={status}
                options={statusOptions()}
                onChange={o => setStatus(o.value as FactStatus)}
              />
            </Field>
            <>
              {editing.kind === 'preference' && (
                <Field label={t('偏好分类', 'Preference category')}>
                  <Select
                    align="start"
                    listMinWidth={180}
                    listMaxWidth={260}
                    value={preferenceDomain}
                    options={preferenceDomainOptions()}
                    onChange={option => setPreferenceDomain(option.value as PreferenceDomain)}
                  />
                </Field>
              )}
            </>
            <Field label={t('修正原因', 'Reason for change')}>
              <Input
                aria-label={t('修正原因', 'Reason for change')}
                required
                placeholder={t(
                  '例如：我的时间安排已经改变',
                  'For example: my availability has changed',
                )}
                value={reason}
                onChange={e => setReason(e.target.value)}
              />
            </Field>
            <p className="cog-muted">
              {t(
                '保留原始来源与修订记录，后续任务将采用更新后的内容。',
                'Original sources and revision history are preserved for future tasks.',
              )}
            </p>
            <ErrorNotice error={error} />
            <Button color="primary" type="submit" loading={busy}>
              {t('保存修订', 'Save revision')}
            </Button>
          </form>
        </Dialog>
      )}
      {history && (
        <Dialog title={t('修订记录', 'Revision history')} onClose={() => setHistory(undefined)}>
          <div className="cog-stack">
            {[...history.history].reverse().map(h => (
              <article key={h.version} className="cog-revision">
                <Badge color="secondary">
                  {t(
                    `第 ${h.version} 版，${statusLabels()[h.status]}`,
                    `Version ${h.version}, ${statusLabels()[h.status]}`,
                  )}
                </Badge>
                <p>{h.statement}</p>
                {h.kind === 'preference' && (
                  <p className="cog-muted">
                    {preferenceDomainLabels()[h.preferenceDomain || 'general']}
                  </p>
                )}
                <small>
                  <span>{h.reason}</span>
                  <time>{when(h.recordedAt)}</time>
                </small>
              </article>
            ))}
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Life(props: Pick<Props, 'data' | 'onRefresh' | 'onCreateTask'> & Refs) {
  return <TodoWorkspace {...props} />;
}

function Sources({
  data,
  onRefresh,
  onSelect,
}: {
  data: Bootstrap;
  onRefresh: () => Promise<void>;
  onSelect: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [candidate, setCandidate] = useState<Source>();
  const [text, setText] = useState('');
  const [factKind, setFactKind] = useState<FactKind>('preference');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const snapshot = JSON.stringify([text, factKind]);
  const [baseline, setBaseline] = useState(snapshot);
  useUnsavedChanges({ unsaved: !!candidate && snapshot !== baseline, busy });
  return (
    <section className="cog-reading-page">
      <PageHeading
        title={t('资料来源', 'Sources')}
        description={t(
          '管理导入的原始资料与对应条目。',
          'Manage imported sources and linked entries.',
        )}
        compactDescription={t('管理原始资料。', 'Manage original sources.')}
        illustration="/art/page-sources-v1.png"
        action={
          <Button color="secondary" variant="outline" size="sm" onClick={() => setAdding(true)}>
            {t('导入文字', 'Import text')}
          </Button>
        }
      />
      <div className="cog-reading-source-list">
        {data.sources.map(source => (
          <details key={source.id} className="cog-reading-row cog-reading-source">
            <summary>
              <Document aria-hidden="true" />
              <span className="cog-reading-statement">{source.title}</span>
              {source.demo && (
                <span className="cog-reading-source-kind">{t('示例', 'Sample')}</span>
              )}
              <ChevronDown className="cog-reading-chevron" aria-hidden="true" />
            </summary>
            <div className="cog-reading-detail">
              <p>
                {source.text.length > 200
                  ? t(
                      '这条资料较长，可打开原文查看完整内容。',
                      'Open the source to read the full text.',
                    )
                  : source.text}
              </p>
              <div className="cog-reading-meta">
                <time>{when(source.createdAt)}</time>
                <span>
                  {t(
                    `${data.facts.filter(f => f.sourceIds.includes(source.id)).length} 条相关理解`,
                    `${data.facts.filter(f => f.sourceIds.includes(source.id)).length} related insights`,
                  )}
                </span>
                <span>
                  {source.demo
                    ? t('虚构示例资料', 'Fictional sample')
                    : t('本机资料', 'Local source')}
                </span>
              </div>
              <div className="cog-reading-actions">
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  onClick={() => onSelect(source.id)}
                >
                  {t('查看原文', 'View original')}
                </Button>
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setBaseline(JSON.stringify(['', factKind]));
                    setCandidate(source);
                    setText('');
                    setError('');
                  }}
                >
                  {t('补充一条理解', 'Add an insight')}
                </Button>
              </div>
            </div>
          </details>
        ))}
      </div>
      {!data.sources.length && <Empty title={t('暂无资料', 'No sources yet')} />}
      {adding && (
        <Suspense fallback={null}>
          <SourceTextImport onClose={() => setAdding(false)} onRefresh={onRefresh} />
        </Suspense>
      )}
      {candidate && (
        <Dialog
          className="record-dialog"
          title={t('添加待确认条目', 'Add item for review')}
          onClose={() => setCandidate(undefined)}
        >
          <form
            className="cog-stack record-form"
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                await write('/facts', {
                  kind: factKind,
                  statement: text,
                  sourceIds: [candidate.id],
                  status: 'candidate',
                });
                setBaseline(snapshot);
                await onRefresh();
                setCandidate(undefined);
              } catch (err) {
                setError(messageOf(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="cog-muted">
              {t('来源：', 'Source: ')}
              {candidate.title}
            </p>
            <Select
              align="start"
              listMinWidth={180}
              listMaxWidth={260}
              value={factKind}
              options={factOptions()}
              onChange={o => setFactKind(o.value as FactKind)}
            />
            <Textarea
              aria-label={t('条目内容', 'Entry content')}
              required
              rows={4}
              placeholder={t('输入提取的条目内容', 'Enter extracted content')}
              value={text}
              onChange={e => setText(e.target.value)}
            />
            <ErrorNotice error={error} />
            <Button color="primary" type="submit" loading={busy}>
              {t('保存为待确认', 'Save for review')}
            </Button>
          </form>
        </Dialog>
      )}
    </section>
  );
}
