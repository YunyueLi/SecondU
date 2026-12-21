import { useEffect, useState } from 'react';
import { FINANCE_CONNECTOR_CATALOG } from '../../shared/connector-catalog.mjs';
import { financeRequest } from '../finance/api';
import { t } from '../i18n';
import type { ConnectorStatusKind } from './connectorTypes';

export type FinanceMethod = 'oauth' | 'appkey';

export type FinanceDirectoryConnection = {
  provider: string;
  method?: FinanceMethod;
  state: 'connected' | 'attention' | 'disconnected' | 'unknown' | 'unavailable';
  linked: boolean;
  connected: boolean;
};

export const financeMethods: FinanceMethod[] = ['oauth', 'appkey'];

export function financeDirectoryConnection(
  value: unknown,
  method: FinanceMethod,
): FinanceDirectoryConnection {
  if (!value || typeof value !== 'object') throw new Error('Invalid finance connection status');
  const status = value as Record<string, unknown>;
  const knownStatuses =
    method === 'appkey'
      ? ['disconnected', 'configured', 'connected']
      : ['disconnected', 'awaiting_authorization', 'refresh_required', 'connected'];
  if (
    status.provider !== 'moomoo' ||
    status.readOnly !== true ||
    typeof status.connected !== 'boolean' ||
    typeof status.status !== 'string' ||
    !knownStatuses.includes(status.status) ||
    (method === 'appkey' && (status.method !== 'appkey' || typeof status.configured !== 'boolean'))
  )
    throw new Error('Invalid finance connection status');
  if (status.available === false)
    return {
      provider: 'moomoo',
      method,
      state: status.reason === 'showcase' ? 'unavailable' : 'unknown',
      linked: false,
      connected: false,
    };
  if (
    (status.status === 'connected' && !status.connected) ||
    (status.status === 'disconnected' && (status.connected || status.configured === true)) ||
    (method === 'appkey' && status.connected && !status.configured)
  )
    throw new Error('Inconsistent finance connection status');
  const linked =
    status.connected ||
    status.configured === true ||
    status.status === 'awaiting_authorization' ||
    status.status === 'refresh_required';
  const connected = status.connected && status.status === 'connected';
  const attention =
    status.status === 'configured' ||
    status.status === 'awaiting_authorization' ||
    status.status === 'refresh_required' ||
    status.syncStatus === 'stale' ||
    Boolean(status.lastSyncError) ||
    Boolean(status.lastError);
  return {
    provider: 'moomoo',
    method,
    state: attention ? 'attention' : connected ? 'connected' : 'disconnected',
    linked,
    connected,
  };
}

export function financeServiceStatus(connections: FinanceDirectoryConnection[], loading: boolean) {
  const linked = connections.some(item => item.linked),
    connected = connections.some(item => item.connected);
  const unknown = connections.some(item => item.state === 'unknown'),
    attention = connections.some(item => item.state === 'attention'),
    unavailable = connections.every(item => item.state === 'unavailable');
  const label = loading
    ? t('正在检查连接', 'Checking connection')
    : unknown
      ? t('状态待检查', 'Status unknown')
      : attention
        ? t('连接需处理', 'Needs attention')
        : connected
          ? t('已连接', 'Connected')
          : unavailable
            ? t('示例空间不可用', 'Unavailable in example space')
            : t('未连接', 'Not connected');
  return {
    linked,
    unknown,
    loading,
    label,
    showRow: linked || unknown || loading,
    state: unknown
      ? 'unknown'
      : attention
        ? 'attention'
        : connected
          ? 'connected'
          : unavailable
            ? 'unavailable'
            : 'disconnected',
  };
}

export type FinanceServiceStatus = ReturnType<typeof financeServiceStatus>;

export function financeStatusKind(item: FinanceServiceStatus): ConnectorStatusKind {
  return item.loading
    ? 'untested'
    : item.state === 'connected'
      ? 'ready'
      : item.state === 'attention'
        ? 'attention'
        : item.state === 'unavailable'
          ? 'unavailable'
          : 'untested';
}

export function useFinanceConnections(paused: boolean) {
  const [financeConnections, setFinanceConnections] = useState<FinanceDirectoryConnection[]>(() =>
    financeMethods.map(method => ({
      provider: 'moomoo',
      method,
      state: 'unknown',
      linked: false,
      connected: false,
    })),
  );
  const [financeLoading, setFinanceLoading] = useState(true);

  useEffect(() => {
    if (paused) return;
    let active = true,
      controller: AbortController | undefined;
    const refresh = async () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      setFinanceLoading(true);
      const results = await Promise.allSettled([
        ...financeMethods.map(async method =>
          financeDirectoryConnection(
            await financeRequest<unknown>(
              `/connections/moomoo/${method === 'appkey' ? 'appkey/' : ''}status`,
              undefined,
              'GET',
              request.signal,
            ),
            method,
          ),
        ),
        financeRequest<{
          providers: Array<{
            provider: string;
            available: boolean;
            connected: boolean;
            configured: boolean;
            status: string;
            lastSyncError?: unknown;
          }>;
        }>('/connections', undefined, 'GET', request.signal),
      ]);
      if (!active || request.signal.aborted) return;
      const native = results[2],
        values =
          native.status === 'fulfilled' && 'providers' in native.value
            ? native.value.providers
            : [];
      const next: FinanceDirectoryConnection[] = financeMethods.map((method, index) => {
        const result = results[index];
        return result.status === 'fulfilled' && 'provider' in result.value
          ? result.value
          : { provider: 'moomoo', method, state: 'unknown', linked: false, connected: false };
      });
      for (const service of FINANCE_CONNECTOR_CATALOG.filter(item => item.id !== 'moomoo')) {
        const status = values.find(item => item.provider === service.id);
        next.push({
          provider: service.id,
          state: !status
            ? 'unknown'
            : !status.available
              ? 'unavailable'
              : status.configured && (status.lastSyncError || status.status === 'error')
                ? 'attention'
                : status.connected
                  ? 'connected'
                  : status.configured
                    ? 'attention'
                    : 'disconnected',
          linked: !!status?.configured,
          connected: !!status?.connected,
        });
      }
      setFinanceConnections(next);
      setFinanceLoading(false);
    };
    const wake = () => {
      if (!document.hidden) void refresh();
    };
    void refresh();
    window.addEventListener('focus', wake);
    window.addEventListener('finance:changed', wake);
    return () => {
      active = false;
      controller?.abort();
      window.removeEventListener('focus', wake);
      window.removeEventListener('finance:changed', wake);
    };
  }, [paused]);

  const finance = financeServiceStatus(financeConnections, financeLoading);
  const financeById = Object.fromEntries(
    FINANCE_CONNECTOR_CATALOG.map(service => [
      service.id,
      financeServiceStatus(
        financeConnections.filter(row => row.provider === service.id),
        financeLoading,
      ),
    ]),
  ) as Record<string, FinanceServiceStatus>;

  return { finance, financeById };
}
