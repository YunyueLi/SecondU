import { useState } from 'react';
import type { Bootstrap, ConnectorTestResult } from '../../shared/contracts';
import {
  CONNECTOR_CATEGORIES,
  FINANCE_CONNECTOR_CATALOG,
  findCatalogService,
  type CatalogService,
  type FinanceCatalogService,
} from '../../shared/connector-catalog.mjs';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Plus, Search } from '@openai/apps-sdk-ui/components/Icon';
import { ErrorNotice } from '../components';
import { write, messageOf } from '../api';
import { t } from '../i18n';
import { connectorDirectorySections } from './connector-directory-model.mjs';
import { FinanceServiceDetail } from '../finance/FinanceConnections';
import { matchingConnections, type Connection, type Editing } from './connectorTypes';
import { useFinanceConnections } from './FinanceConnectorsPanel';
import { ConnectorConnectedList, ConnectorDiscoverGrid } from './ConnectorCardGrid';
import { ConnectorForm, ServiceDetail } from './ConnectorSetupDialog';
import { useSlidingIndicator } from '../design-system/useSlidingIndicator';
import './connectors.css';
import './connector-directory.css';

export function ConnectorsSettings({
  data,
  onRefresh,
}: {
  data: Bootstrap;
  onRefresh: () => Promise<void>;
  presentation?: 'desktop' | 'mobile';
}) {
  const [search, setSearch] = useState(''),
    [category, setCategory] = useState('all'),
    [view, setView] = useState('discover');
  const { containerRef: tabsRef, indicatorProps: tabIndicator } = useSlidingIndicator(view);
  const [financeDetail, setFinanceDetail] = useState<FinanceCatalogService>();
  const [editing, setEditing] = useState<Editing>(),
    [detail, setDetail] = useState<CatalogService>(),
    [busy, setBusy] = useState<string>(),
    [error, setError] = useState('');

  const { finance, financeById } = useFinanceConnections(!!financeDetail);
  const query = search.trim().toLowerCase();
  const all = (data.connectors || []) as Connection[];
  const knownConnectionCount =
    all.length + Object.values(financeById).filter(status => status.linked).length;
  const connectionCount =
    finance.loading || finance.unknown
      ? knownConnectionCount
        ? `${knownConnectionCount}+`
        : '—'
      : String(knownConnectionCount);
  const countDescription = finance.loading
    ? t(
        '正在检查财务连接，连接总数尚未确认',
        'Checking financial connections; total is not confirmed',
      )
    : finance.unknown
      ? t(
          '部分财务状态待检查，数量仅包含已确认添加的连接',
          'Some financial status is unknown; count includes confirmed saved connections only',
        )
      : t(`${knownConnectionCount} 个已添加连接`, `${knownConnectionCount} saved connections`);
  const directorySections = connectorDirectorySections({ category, query });
  const connections = all.filter(item => {
    const service = findCatalogService(item);
    return (
      (category === 'all' || service?.category === category) &&
      `${item.name} ${service?.description || ''} ${item.url || ''}`.toLowerCase().includes(query)
    );
  });

  async function toggle(item: Connection) {
    setBusy(item.id);
    setError('');
    try {
      await write(`/connectors/${item.id}`, { enabled: !item.enabled }, 'PUT');
      await onRefresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(undefined);
    }
  }
  async function test(item: Connection) {
    setBusy(item.id);
    setError('');
    try {
      const result = await write<ConnectorTestResult>(`/connectors/${item.id}/test`, {});
      await onRefresh();
      if (!result.ok) setError(result.message);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(undefined);
    }
  }
  const start = (value: Editing) => {
    setDetail(undefined);
    setEditing(value);
    setError('');
  };
  const financeServices = FINANCE_CONNECTOR_CATALOG.filter(
    item =>
      (category === 'all' || category === item.category) &&
      `${item.name} ${item.description} ${item.descriptionEn} finance 财务`
        .toLowerCase()
        .includes(query),
  );
  const savedFinanceServices = financeServices.filter(service => financeById[service.id].showRow);

  return (
    <div className="connectors-settings">
      <header className="settings-panel-heading">
        <div className="settings-title-row">
          <h2 id="settings-connectors-title">{t('连接器', 'Connectors')}</h2>
          <Button size="sm" color="secondary" variant="outline" onClick={() => start('mcp_http')}>
            <Plus />
            {t('自定义', 'Custom')}
          </Button>
        </div>
      </header>
      <Input
        aria-label={t('搜索连接器', 'Search connectors')}
        placeholder={t('搜索服务与工具', 'Search services and tools')}
        startAdornment={<Search />}
        value={search}
        onChange={e => setSearch(e.target.value)}
      />
      <div
        ref={tabsRef}
        className="connector-directory-tabs sliding-tabs"
        role="tablist"
        aria-label={t('连接器目录', 'Connector directory')}
      >
        <span
          className="sliding-tab-indicator sliding-tab-indicator--underline"
          {...tabIndicator}
        />
        <button role="tab" aria-selected={view === 'discover'} onClick={() => setView('discover')}>
          <span className="connector-tab-label">{t('发现服务', 'Discover')}</span>
        </button>
        <button
          role="tab"
          aria-selected={view === 'connected'}
          onClick={() => setView('connected')}
        >
          <span className="connector-tab-label">{t('我的连接', 'My connections')}</span>
          <span
            className="connector-tab-count"
            title={countDescription}
            aria-label={countDescription}
          >
            {connectionCount}
          </span>
        </button>
      </div>
      <div className="connector-directory-filters" aria-label={t('服务分类', 'Service categories')}>
        {CONNECTOR_CATEGORIES.map(item => (
          <Button
            key={item.id}
            color="secondary"
            variant="ghost"
            size="sm"
            selected={category === item.id}
            onClick={() => setCategory(item.id)}
          >
            {t(item.zh, item.en)}
          </Button>
        ))}
      </div>
      <ErrorNotice error={error} />
      {view === 'discover' ? (
        <ConnectorDiscoverGrid
          data={data}
          category={category}
          query={query}
          directorySections={directorySections}
          financeById={financeById}
          onOpenFinanceDetail={setFinanceDetail}
          onOpenServiceDetail={setDetail}
          onStart={start}
        />
      ) : (
        <ConnectorConnectedList
          data={data}
          query={query}
          busy={busy}
          connections={connections}
          savedFinanceServices={savedFinanceServices}
          financeById={financeById}
          onOpenFinanceDetail={setFinanceDetail}
          onStart={start}
          onTest={item => void test(item)}
          onToggle={item => void toggle(item)}
          onBrowseServices={() => {
            setView('discover');
            setCategory('all');
            setSearch('');
          }}
        />
      )}
      {financeDetail && (
        <FinanceServiceDetail service={financeDetail} onClose={() => setFinanceDetail(undefined)} />
      )}
      {detail && (
        <ServiceDetail
          service={detail}
          connections={matchingConnections(data, detail)}
          onClose={() => setDetail(undefined)}
          onConfigure={start}
        />
      )}
      {editing && (
        <ConnectorForm
          key={
            typeof editing === 'string'
              ? editing
              : 'authMethods' in editing
                ? `catalog-${editing.id}`
                : editing.id
          }
          value={editing}
          data={data}
          onRefresh={onRefresh}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}
