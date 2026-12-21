import type { ReactNode } from 'react';
import type { Bootstrap, ConnectorKind } from '../../shared/contracts';
import {
  findCatalogService,
  type CatalogService,
  type FinanceCatalogService,
} from '../../shared/connector-catalog.mjs';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import {
  Document,
  Folder,
  Code,
  Plus,
  CheckCircle,
  Warning,
  SettingsCog,
  ChevronRight,
} from '@openai/apps-sdk-ui/components/Icon';
import { t } from '../i18n';
import type { DirectoryService } from './connector-directory-model.mjs';
import { ServiceIcon } from './ConnectorServiceIcon';
import { FinanceServiceIcon } from '../finance/FinanceConnections';
import {
  matchingConnections,
  statusLabel,
  type Connection,
  type ConnectorStatusKind,
  type Editing,
} from './connectorTypes';
import { financeStatusKind, type FinanceServiceStatus } from './FinanceConnectorsPanel';

function LocalIcon({ kind }: { kind: ConnectorKind }) {
  const Icon = kind === 'library' ? Document : kind === 'project' ? Folder : Code;
  return <Icon />;
}

export function ConnectorStatusBadge({
  status,
  state,
}: {
  status: ReactNode;
  state: ConnectorStatusKind;
}) {
  const color =
    state === 'ready'
      ? 'success'
      : state === 'error'
        ? 'danger'
        : state === 'attention'
          ? 'warning'
          : 'secondary';
  return (
    <Badge className="connector-status-badge" color={color} variant="soft" size="sm">
      {state === 'ready' ? (
        <CheckCircle aria-hidden="true" />
      ) : state === 'error' || state === 'attention' ? (
        <Warning aria-hidden="true" />
      ) : null}
      {status}
    </Badge>
  );
}

export function ConnectorServiceRow({
  icon,
  name,
  description,
  status,
  statusKind = 'untested',
  saved = false,
  live = false,
  label,
  actionLabel,
  onOpen,
}: {
  icon: ReactNode;
  name: string;
  description: string;
  status?: ReactNode;
  statusKind?: ConnectorStatusKind;
  saved?: boolean;
  live?: boolean;
  label: string;
  actionLabel?: string;
  onOpen: () => void;
}) {
  return (
    <Button
      className={`connector-directory-row${actionLabel ? ' connector-directory-row--manage' : ''}`}
      color="secondary"
      variant="ghost"
      pill={false}
      onClick={onOpen}
      aria-label={label}
    >
      <span className="connector-directory-row-layout">
        {icon}
        <span className="connector-directory-row-copy">
          <span className="connector-directory-row-heading">
            <strong>{name}</strong>
            {status && (
              <span
                className="connector-directory-row-status"
                aria-live={live ? 'polite' : undefined}
              >
                <ConnectorStatusBadge status={status} state={statusKind} />
              </span>
            )}
          </span>
          <span className="connector-directory-row-description">{description}</span>
        </span>
        <span className="connector-directory-row-action" aria-hidden="true">
          {actionLabel ? (
            <>
              {actionLabel}
              <ChevronRight />
            </>
          ) : saved ? (
            <SettingsCog />
          ) : (
            <Plus />
          )}
        </span>
      </span>
    </Button>
  );
}

export function ConnectorConnectionRow({
  icon,
  name,
  description,
  status,
  statusKind,
  statusDetail,
  actions,
  error,
}: {
  icon: ReactNode;
  name: string;
  description: ReactNode;
  status: ReactNode;
  statusKind: ConnectorStatusKind;
  statusDetail?: ReactNode;
  actions: ReactNode;
  error?: string;
}) {
  return (
    <article className="connector-connected-row">
      {icon}
      <div className="connector-directory-row-copy">
        <div className="connector-directory-row-heading">
          <h3>{name}</h3>
          <span className="connector-directory-row-status">
            <ConnectorStatusBadge status={status} state={statusKind} />
          </span>
          {statusDetail}
        </div>
        <p className="connector-directory-row-description">{description}</p>
      </div>
      <div className="connector-connected-row-actions">{actions}</div>
      {error && <p className="connector-connected-row-error">{error}</p>}
    </article>
  );
}

export function ConnectorDiscoverGrid({
  data,
  category,
  query,
  directorySections,
  financeById,
  onOpenFinanceDetail,
  onOpenServiceDetail,
  onStart,
}: {
  data: Bootstrap;
  category: string;
  query: string;
  directorySections: Array<{
    id: string;
    zh: string;
    en: string;
    services: DirectoryService[];
  }>;
  financeById: Record<string, FinanceServiceStatus>;
  onOpenFinanceDetail: (service: FinanceCatalogService) => void;
  onOpenServiceDetail: (service: CatalogService) => void;
  onStart: (value: Editing) => void;
}) {
  const discoveryRow = (service: DirectoryService) => {
    if (!('authMethods' in service)) {
      const state = financeById[service.id],
        status = state.loading || state.state === 'disconnected' ? undefined : state.label;
      return (
        <ConnectorServiceRow
          key={service.id}
          icon={<FinanceServiceIcon service={service} />}
          name={service.name}
          description={t(service.description, service.descriptionEn)}
          status={status}
          statusKind={financeStatusKind(state)}
          saved={state.linked}
          live
          label={t(`查看 ${service.name} 连接方式`, `View ${service.name} connection`)}
          onOpen={() => onOpenFinanceDetail(service)}
        />
      );
    }
    const bindings = matchingConnections(data, service),
      ready = bindings.find(item => item.status === 'ready'),
      saved = ready || bindings[0];
    const status = saved
      ? statusLabel(saved)
      : service.providerReview
        ? t('需服务商准入', 'Provider approval')
        : service.preview
          ? t('预览版', 'Preview')
          : service.localServer
            ? t('本机服务', 'Local service')
            : undefined;
    return (
      <ConnectorServiceRow
        key={service.id}
        icon={<ServiceIcon service={service} />}
        name={service.name}
        description={t(service.description, service.descriptionEn)}
        status={status}
        statusKind={saved?.status}
        saved={!!saved}
        label={t(`查看 ${service.name} 连接方式`, `View ${service.name} connection`)}
        onOpen={() => onOpenServiceDetail(service)}
      />
    );
  };

  return (
    <div className="connector-discovery">
      {directorySections.map(section => (
        <section
          className="connector-directory-section"
          key={section.id}
          aria-labelledby={`connector-section-${section.id}`}
        >
          <h3 id={`connector-section-${section.id}`}>{t(section.zh, section.en)}</h3>
          <div className="connector-directory-rows">{section.services.map(discoveryRow)}</div>
        </section>
      ))}
      {!directorySections.length && (
        <p className="connector-empty-state">{t('没有找到匹配的服务', 'No matching services')}</p>
      )}
      {category === 'all' && !query && (
        <section className="connector-directory-section" aria-labelledby="connector-section-local">
          <h3 id="connector-section-local">{t('本机资源', 'Local resources')}</h3>
          <div className="connector-directory-rows">
            <ConnectorServiceRow
              icon={
                <span className="connector-service-icon is-local">
                  <Document />
                </span>
              }
              name={t('资料库', 'Library')}
              description={t('搜索当前空间的资料', 'Search this space’s sources')}
              label={t('连接当前空间资料库', 'Connect this space’s library')}
              onOpen={() => onStart('library')}
            />
            <ConnectorServiceRow
              icon={
                <span className="connector-service-icon is-local">
                  <Folder />
                </span>
              }
              name={t('本地项目', 'Local project')}
              description={t('阅读项目文件', 'Read project files')}
              label={t('连接本地项目', 'Connect a local project')}
              onOpen={() => onStart('project')}
            />
          </div>
        </section>
      )}
    </div>
  );
}

export function ConnectorConnectedList({
  data,
  query,
  busy,
  connections,
  savedFinanceServices,
  financeById,
  onOpenFinanceDetail,
  onStart,
  onTest,
  onToggle,
  onBrowseServices,
}: {
  data: Bootstrap;
  query: string;
  busy?: string;
  connections: Connection[];
  savedFinanceServices: FinanceCatalogService[];
  financeById: Record<string, FinanceServiceStatus>;
  onOpenFinanceDetail: (service: FinanceCatalogService) => void;
  onStart: (value: Editing) => void;
  onTest: (item: Connection) => void;
  onToggle: (item: Connection) => void;
  onBrowseServices: () => void;
}) {
  return (
    <div className="connector-catalog">
      {savedFinanceServices.map(service => (
        <ConnectorServiceRow
          key={service.id}
          icon={<FinanceServiceIcon service={service} />}
          name={service.name}
          description={t(service.description, service.descriptionEn)}
          status={financeById[service.id].label}
          statusKind={financeStatusKind(financeById[service.id])}
          live
          actionLabel={t('管理连接', 'Manage connection')}
          label={t(`管理 ${service.name} 连接`, `Manage ${service.name} connection`)}
          onOpen={() => onOpenFinanceDetail(service)}
        />
      ))}
      {connections.map(item => {
        const service = findCatalogService(item);
        return (
          <ConnectorConnectionRow
            key={item.id}
            icon={
              service ? (
                <ServiceIcon service={service} />
              ) : (
                <span className="connector-service-icon is-local">
                  <LocalIcon kind={item.kind} />
                </span>
              )
            }
            name={item.name}
            description={
              service
                ? t(service.description, service.descriptionEn)
                : item.kind === 'library'
                  ? t('当前空间的资料库', 'This space’s library')
                  : item.kind === 'project'
                    ? data.projects.find(project => project.id === item.projectId)?.name ||
                      t('项目不可用', 'Project unavailable')
                    : item.url
            }
            status={statusLabel(item)}
            statusDetail={
              item.status === 'ready' && (
                <span className="connector-tool-count">
                  {t(`${item.tools.length} 项工具`, `${item.tools.length} tools`)}
                </span>
              )
            }
            statusKind={item.status}
            actions={
              <>
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  pill={false}
                  aria-label={t(`配置 ${item.name}`, `Configure ${item.name}`)}
                  onClick={() => onStart(item)}
                >
                  {t('配置', 'Configure')}
                </Button>
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  pill={false}
                  loading={busy === item.id}
                  disabled={!!busy || !item.enabled}
                  onClick={() =>
                    item.authMode === 'oauth' && !item.oauth?.authorized
                      ? onStart(item)
                      : onTest(item)
                  }
                >
                  {item.authMode === 'oauth' && !item.oauth?.authorized
                    ? t('授权账号', 'Authorize account')
                    : t('检查连接', 'Check connection')}
                </Button>
                <Switch
                  aria-label={t(`启用 ${item.name}`, `Enable ${item.name}`)}
                  checked={item.enabled}
                  disabled={!!busy}
                  onCheckedChange={() => onToggle(item)}
                />
              </>
            }
            error={item.status === 'error' ? item.statusMessage : undefined}
          />
        );
      })}
      {!connections.length && !savedFinanceServices.length && (
        <div className="connector-my-empty">
          <Code />
          <h3>
            {query
              ? t('没有匹配的连接', 'No matching connections')
              : t('连接你常用的服务', 'Connect the services you use')}
          </h3>
          <p>{t('添加后，可在对话中选择使用。', 'Once connected, choose it in a conversation.')}</p>
          <Button color="secondary" variant="outline" onClick={onBrowseServices}>
            {t('浏览服务', 'Browse services')}
          </Button>
        </div>
      )}
    </div>
  );
}
