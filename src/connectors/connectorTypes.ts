import type { Bootstrap, Connector, ConnectorKind } from '../../shared/contracts';
import type { ConnectorOAuthStart } from '../../shared/connectors';
import { findCatalogService, type CatalogService } from '../../shared/connector-catalog.mjs';
import { t } from '../i18n';

export type AuthMode = 'none' | 'bearer' | 'oauth';

export type OAuthConfig = {
  clientId?: string;
  clientSecret?: string;
  hasClientSecret?: boolean;
  scopes?: string[];
  callbackPort?: number;
  issuerUrl?: string;
  resourceUrl?: string;
  authorized?: boolean;
  expiresAt?: string;
};

export type Connection = Connector & {
  catalogId?: string;
  authMode?: AuthMode;
  oauth?: OAuthConfig;
};

export type Editing = Connection | ConnectorKind | CatalogService;
export type OAuthAttempt = ConnectorOAuthStart;
export type ConnectorStatusKind = Connector['status'] | 'attention';

export function statusLabel(connector: Connection) {
  return {
    ready: t('已连接', 'Connected'),
    untested:
      connector.authMode === 'oauth' && !connector.oauth?.authorized
        ? t('待授权', 'Needs authorization')
        : t('待检查', 'Not checked'),
    error: t('连接失败', 'Connection failed'),
    unavailable: t('暂不可用', 'Unavailable'),
    disabled: t('已停用', 'Disabled'),
  }[connector.status];
}

export function matchingConnections(data: Bootstrap, service: CatalogService) {
  return (data.connectors || []).filter(
    item => findCatalogService(item)?.id === service.id,
  ) as Connection[];
}

export function initialService(value: Editing) {
  return typeof value !== 'string' && 'authMethods' in value
    ? value
    : typeof value !== 'string'
      ? findCatalogService(value)
      : undefined;
}

export function external(url: string) {
  return { href: url, target: '_blank', rel: 'noreferrer noopener' };
}
