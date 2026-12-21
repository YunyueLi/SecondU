import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { ArrowRight, ArrowRotateCw, Eye, EyeOff } from '@openai/apps-sdk-ui/components/Icon';
import { BrandIcon } from './BrandIcon';
import { MoomooPreviewAccounts } from './MoomooPreviewAccounts';
import {
  authorizationLink,
  connectionRequest,
  displayTime,
  isSyncResult,
  type Authorization,
  type ConnectionActions,
  type ConnectionStatus,
  type Preview,
  type SyncResult,
} from './moomooApi';

export function MoomooOAuthConnection({
  hidden,
  onToggleAmounts,
}: Pick<ConnectionActions, 'hidden' | 'onToggleAmounts'>) {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [authorization, setAuthorization] = useState<Authorization | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'start' | 'preview' | 'sync' | null>(null);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const alive = useRef(false),
    statusController = useRef<AbortController | null>(null);

  const loadStatus = useCallback(async () => {
    statusController.current?.abort();
    const controller = new AbortController();
    statusController.current = controller;
    setLoading(true);
    try {
      const next = await connectionRequest<ConnectionStatus>(
        'status',
        undefined,
        controller.signal,
      );
      if (!alive.current || controller.signal.aborted) return;
      setStatus(next);
      setStatusError('');
      if (next.status === 'connected') setAuthorization(null);
      if (!next.connected) setPreview(null);
    } catch (failure) {
      if (alive.current && !controller.signal.aborted)
        setStatusError(failure instanceof Error ? failure.message : '连接状态暂不可用。');
    } finally {
      if (alive.current && !controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void loadStatus();
    const onFocus = () => {
      if (document.visibilityState === 'visible') void loadStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      alive.current = false;
      statusController.current?.abort();
      window.removeEventListener('focus', onFocus);
    };
  }, [loadStatus]);

  useEffect(() => {
    if (!authorization) return;
    const remaining = new Date(authorization.expiresAt).getTime() - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) {
      setAuthorization(null);
      return;
    }
    const timer = window.setTimeout(
      () => {
        setAuthorization(null);
        void loadStatus();
      },
      Math.min(remaining, 2_147_483_647),
    );
    return () => window.clearTimeout(timer);
  }, [authorization, loadStatus]);

  const start = async () => {
    setBusy('start');
    setError('');
    setAuthorization(null);
    try {
      const next = await connectionRequest<Authorization>('start', {});
      if (!authorizationLink(next.authorizationUrl))
        throw new Error('未取得有效的 Moomoo 官方授权链接，请重试。');
      if (
        !Number.isFinite(new Date(next.expiresAt).getTime()) ||
        new Date(next.expiresAt).getTime() <= Date.now()
      )
        throw new Error('授权链接已过期，请重新准备连接。');
      if (alive.current) {
        setAuthorization(next);
        setPreview(null);
        await loadStatus();
      }
    } catch (failure) {
      if (alive.current)
        setError(failure instanceof Error ? failure.message : '未能准备连接，请重试。');
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const readPreview = async () => {
    setBusy('preview');
    setError('');
    try {
      const next = await connectionRequest<Preview>('preview', { currency: 'USD' });
      if (
        next.mode !== 'preview' ||
        next.readOnly !== true ||
        next.persisted !== false ||
        !Array.isArray(next.accounts)
      )
        throw new Error('账户预览返回不完整，请重新读取。');
      if (alive.current) setPreview(next);
    } catch (failure) {
      if (alive.current) {
        setError(failure instanceof Error ? failure.message : '账户预览读取失败，请重试。');
        await loadStatus();
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const sync = async () => {
    if (busy) return;
    setBusy('sync');
    setError('');
    try {
      const next = await connectionRequest<SyncResult>('sync', {});
      if (!isSyncResult(next)) throw new Error('更新结果暂无法确认，请检查连接状态。');
      if (!alive.current) return;
      setStatus(current =>
        current
          ? {
              ...current,
              connected: true,
              status: 'connected',
              lastSyncedAt: next.fetchedAt,
              syncStatus: 'current',
              lastSyncError: null,
            }
          : current,
      );
      window.dispatchEvent(new Event('finance:changed'));
      await loadStatus();
    } catch (failure) {
      if (alive.current) {
        setError(failure instanceof Error ? failure.message : '账户更新未完成，请重试。');
        await loadStatus();
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const awaiting = status?.status === 'awaiting_authorization';
  const connected = status?.connected === true && status.readOnly === true && !awaiting;
  const unavailable = status?.available === false;
  const href = authorization && authorizationLink(authorization.authorizationUrl);
  const canSync = status?.canSync === true;
  const statusLabel = unavailable
    ? '示例空间'
    : busy === 'sync'
      ? '正在更新'
      : loading && !status
        ? '正在检查'
        : statusError
          ? '状态待检查'
          : status?.syncStatus === 'stale'
            ? '更新未完成'
            : awaiting || authorization
              ? '等待授权'
              : status?.status === 'refresh_required'
                ? '需重新授权'
                : connected
                  ? '已授权'
                  : status
                    ? '未授权'
                    : '状态待检查';
  const visibleError =
    error || statusError || status?.lastSyncError?.message || status?.lastError?.message;

  return (
    <>
      <div className="connector-form-service">
        <span className="connector-service-icon">
          <BrandIcon id="moomoo" />
        </span>
        <p>
          网页登录授权：<span role="status">{statusLabel}</span>
        </p>
      </div>
      <p className="connector-form-help">
        {status?.lastSyncedAt
          ? `上次更新 ${displayTime(status.lastSyncedAt)}`
          : canSync
            ? '授权后可预览并更新账户与持仓。'
            : '当前连接支持账户预览，更新账户请使用 AppKey。'}
      </p>
      {unavailable ? (
        <p className="connector-form-help">进入个人空间后，可以连接自己的账户。</p>
      ) : (
        !connected && (
          <p className="connector-form-help connections-scope">
            授权时选择具体账户和 <code>trade:read</code>，<code>quote:read</code>{' '}
            可选；取消交易、写入和“全部账户”权限。
          </p>
        )
      )}
      {connected && Boolean(status?.accountSuffixes?.length) && (
        <p className="connector-form-help">已授权 {status?.accountSuffixes?.length} 个账户</p>
      )}
      <div className="dialog-actions">
        {(connected || preview) && (
          <Button color="secondary" variant="ghost" onClick={onToggleAmounts}>
            {hidden ? <EyeOff /> : <Eye />}
            {hidden ? '显示金额' : '隐藏金额'}
          </Button>
        )}
        {connected && canSync && (
          <Button
            color="primary"
            loading={busy === 'sync'}
            disabled={Boolean(busy && busy !== 'sync')}
            onClick={() => void sync()}
          >
            <ArrowRotateCw />
            更新账户
          </Button>
        )}
        {connected ? (
          <Button
            color="secondary"
            variant="outline"
            loading={busy === 'preview'}
            disabled={Boolean(busy && busy !== 'preview')}
            onClick={() => void readPreview()}
          >
            {preview ? '重新读取预览' : '读取账户预览'}
          </Button>
        ) : href ? (
          <ButtonLink
            color="secondary"
            variant="outline"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            external
          >
            前往 Moomoo 授权
            <ArrowRight />
          </ButtonLink>
        ) : (
          <Button
            color="secondary"
            variant="outline"
            loading={busy === 'start'}
            disabled={unavailable || loading || Boolean(busy && busy !== 'start')}
            onClick={() => void start()}
          >
            {awaiting || status?.status === 'refresh_required' ? '重新授权' : '准备授权'}
          </Button>
        )}
        <Button
          color="secondary"
          variant="ghost"
          loading={loading}
          disabled={Boolean(busy)}
          onClick={() => {
            setError('');
            void loadStatus();
          }}
        >
          <ArrowRotateCw />
          检查授权
        </Button>
      </div>
      {authorization && (
        <p className="connector-form-help">
          链接有效至 {displayTime(authorization.expiresAt)}。授权后返回读取预览。
        </p>
      )}
      {awaiting && !authorization && (
        <p className="connector-form-help">完成授权后点击“检查授权”；链接失效时可重新授权。</p>
      )}
      {visibleError && (
        <div className="connections-error">
          <Alert color="danger" variant="soft" title="预览连接未完成" description={visibleError} />
          <Button
            color="secondary"
            variant="outline"
            loading={loading || Boolean(busy)}
            onClick={() => {
              if (statusError) {
                setError('');
                void loadStatus();
              } else if (connected) void readPreview();
              else void start();
            }}
          >
            {statusError ? '重新检查' : connected ? '重新读取' : '重新授权'}
          </Button>
        </div>
      )}
      {preview && <MoomooPreviewAccounts preview={preview} hidden={hidden} />}
    </>
  );
}
