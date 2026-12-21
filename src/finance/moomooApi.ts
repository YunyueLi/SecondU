import { financeRequest } from './api';
import { money } from './model';

export type ConnectionStatus = {
  provider: string;
  connected: boolean;
  status: 'disconnected' | 'awaiting_authorization' | 'refresh_required' | 'connected';
  readOnly: boolean;
  scopes?: string[];
  accountSuffixes?: string[];
  expiresAt?: string | null;
  pendingExpiresAt?: string | null;
  lastError?: { code: string; message: string } | null;
  available?: boolean;
  canSync?: boolean;
  lastSyncedAt?: string | null;
  syncStatus?: 'not_synced' | 'current' | 'stale';
  lastSyncError?: { code: string; message: string } | null;
};

export type AppKeyStatus = {
  provider: 'moomoo';
  method: 'appkey';
  configured: boolean;
  connected: boolean;
  status: 'disconnected' | 'configured' | 'connected';
  readOnly: true;
  scopeVerified: false;
  algorithm: string | null;
  lastVerifiedAt: string | null;
  accountSuffixes: string[];
  lastSyncedAt?: string | null;
  syncStatus?: 'not_synced' | 'current' | 'stale';
  lastSyncError?: { code: string; message: string } | null;
  syncedPositionCount?: number;
  available?: boolean;
};

export type Authorization = {
  authorizationUrl: string;
  expiresAt: string;
  scopeSelectionRequired: boolean;
};
export type Value = string | number | null | undefined;
export type PreviewPosition = {
  code: string;
  name: string;
  currency: string | null;
  quantity: Value;
  marketPrice: Value;
  marketValue: Value;
  costPrice: Value;
  holdingPnl: Value;
  holdingPnlPct: Value;
};
export type PreviewAccount = {
  accountRef: string;
  accountSuffix: string;
  cardSuffix?: string | null;
  unifiedCardSuffix?: string | null;
  securityFirm: string | null;
  accountType: string | null;
  funds: Record<string, Value>;
  positions: PreviewPosition[];
};
export type Preview = {
  provider: string;
  mode: 'preview';
  readOnly: boolean;
  persisted: boolean;
  fetchedAt: string;
  accounts: PreviewAccount[];
};
export type SyncResult = {
  synced: true;
  persisted: true;
  readOnly: true;
  fetchedAt: string;
  accountId: string | null;
  unifiedCardSuffix: string | null;
  cardSuffix: string | null;
  positionCount: number;
  readStatus: 'current';
  stateRevision: number | string;
};
export type ConnectionActions = {
  hidden: boolean;
  onBack: () => void;
  onToggleAmounts: () => void;
};

export async function connectionRequest<T>(
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  return financeRequest<T>(`/connections/moomoo/${path}`, body, body ? 'POST' : 'GET', signal);
}

export const isSyncResult = (value: SyncResult) =>
  value?.synced === true &&
  value.persisted === true &&
  value.readOnly === true &&
  Number.isInteger(value.positionCount) &&
  value.positionCount >= 0 &&
  Number.isFinite(new Date(value.fetchedAt).getTime());

export function isPreview(value: Preview) {
  return (
    value?.mode === 'preview' &&
    value.readOnly === true &&
    value.persisted === false &&
    Array.isArray(value.accounts)
  );
}

export function authorizationLink(raw: string) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' &&
      url.hostname === 'webapi.moomoo.com' &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === '443')
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function displayTime(value?: string | null) {
  if (!value) return '时间未提供';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
    : '时间未提供';
}

export function amount(value: Value, hidden: boolean, currency?: Value, quantity = false) {
  if (hidden) return '••••';
  if (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)))
    return '—';
  const raw = String(value);
  const [integer, fraction] = raw.split('.');
  const formatted = quantity
    ? `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction ? `.${fraction}` : ''}`
    : money(value);
  return `${formatted}${currency ? ` ${currency}` : ''}`;
}
