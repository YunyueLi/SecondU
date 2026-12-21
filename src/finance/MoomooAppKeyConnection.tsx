import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import {
  ArrowRight,
  ArrowRotateCw,
  ChevronDown,
  Eye,
  EyeOff,
} from '@openai/apps-sdk-ui/components/Icon';
import { Field } from '../components';
import { BrandIcon } from './BrandIcon';
import { MoomooPreviewAccounts } from './MoomooPreviewAccounts';
import {
  connectionRequest,
  displayTime,
  isPreview,
  isSyncResult,
  type AppKeyStatus,
  type ConnectionActions,
  type Preview,
  type SyncResult,
} from './moomooApi';

export function MoomooAppKeyConnection({ hidden, onBack, onToggleAmounts }: ConnectionActions) {
  const [status, setStatus] = useState<AppKeyStatus | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [appKeyId, setAppKeyId] = useState(''),
    [hasFile, setHasFile] = useState(false),
    [replaceOpen, setReplaceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false),
    [previewOpen, setPreviewOpen] = useState(false);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState<'configure' | 'preview' | 'sync' | null>(null);
  const [error, setError] = useState(''),
    [statusError, setStatusError] = useState('');
  const alive = useRef(false),
    locked = useRef(false),
    file = useRef<File | null>(null),
    fileInput = useRef<HTMLInputElement>(null);
  const statusController = useRef<AbortController | null>(null),
    actionController = useRef<AbortController | null>(null);
  const lastAction = useRef<'configure' | 'preview' | 'sync' | null>(null);

  const loadStatus = useCallback(async () => {
    statusController.current?.abort();
    const controller = new AbortController();
    statusController.current = controller;
    setLoading(true);
    try {
      const next = await connectionRequest<AppKeyStatus>(
        'appkey/status',
        undefined,
        controller.signal,
      );
      if (!alive.current || controller.signal.aborted) return;
      if (
        next.method !== 'appkey' ||
        typeof next.configured !== 'boolean' ||
        typeof next.connected !== 'boolean'
      )
        throw new Error('连接状态返回不完整，请稍后重试。');
      setStatus(next);
      setStatusError('');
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
      if (!locked.current && document.visibilityState === 'visible') void loadStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      alive.current = false;
      statusController.current?.abort();
      actionController.current?.abort();
      file.current = null;
      if (fileInput.current) fileInput.current.value = '';
      window.removeEventListener('focus', onFocus);
    };
  }, [loadStatus]);

  const clearCredentials = () => {
    file.current = null;
    if (fileInput.current) fileInput.current.value = '';
    if (alive.current) {
      setAppKeyId('');
      setHasFile(false);
    }
  };
  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    file.current = null;
    setHasFile(false);
    setError('');
    const selected = event.target.files?.[0];
    if (!selected) return;
    if (!selected.size || selected.size > 16 * 1024) {
      event.target.value = '';
      setError('请选择不超过 16 KiB 的非空私钥文件。');
      return;
    }
    file.current = selected;
    setHasFile(true);
  };
  const fetchPreview = async (controller: AbortController) => {
    const next = await connectionRequest<Preview>(
      'appkey/preview',
      { currency: 'USD' },
      controller.signal,
    );
    if (!isPreview(next)) throw new Error('账户预览返回不完整，请重新读取。');
    if (!alive.current || controller.signal.aborted) return;
    setPreview(next);
    setStatus(current =>
      current
        ? {
            ...current,
            connected: true,
            status: 'connected',
            lastVerifiedAt: next.fetchedAt,
            accountSuffixes: next.accounts.map(account => account.accountSuffix),
          }
        : current,
    );
    await loadStatus();
  };
  const beginAction = (kind: 'configure' | 'preview' | 'sync') => {
    lastAction.current = kind;
    locked.current = true;
    statusController.current?.abort();
    setLoading(false);
    setBusy(kind);
    setError('');
    if (kind === 'preview') {
      setPreview(null);
      setStatus(current =>
        current
          ? {
              ...current,
              connected: false,
              status: current.configured ? 'configured' : 'disconnected',
            }
          : current,
      );
    }
    const controller = new AbortController();
    actionController.current = controller;
    return controller;
  };
  const finishAction = () => {
    locked.current = false;
    actionController.current = null;
    if (alive.current) setBusy(null);
  };

  const configure = async (event: React.FormEvent) => {
    event.preventDefault();
    if (locked.current) return;
    lastAction.current = 'configure';
    if (!/^[A-Za-z0-9._-]{1,200}$/.test(appKeyId.trim())) {
      setError('请输入有效的 AppKey ID。');
      return;
    }
    const selected = file.current;
    if (!selected || selected.size > 16 * 1024) {
      setError('请选择不超过 16 KiB 的私钥文件。');
      return;
    }
    const controller = beginAction('configure');
    let privateKeyPem = '';
    try {
      privateKeyPem = await selected.text();
      if (!alive.current || controller.signal.aborted) return;
      if (!/^-----BEGIN (?:RSA )?PRIVATE KEY-----\r?\n/.test(privateKeyPem))
        throw new Error('请选择 PEM 格式的私钥文件。');
      let next: AppKeyStatus;
      try {
        next = await connectionRequest<AppKeyStatus>(
          'appkey/configure',
          { appKeyId: appKeyId.trim(), privateKeyPem },
          controller.signal,
        );
      } finally {
        privateKeyPem = '';
        clearCredentials();
      }
      if (!alive.current || controller.signal.aborted) return;
      if (next.method !== 'appkey' || next.configured !== true)
        throw new Error('配置结果暂无法确认，请检查连接状态。');
      setStatus(next);
      setStatusError('');
      setPreview(null);
      setReplaceOpen(false);
      setBusy('preview');
      lastAction.current = 'preview';
      await fetchPreview(controller);
      if (alive.current && !controller.signal.aborted) setSettingsOpen(false);
    } catch (failure) {
      if (alive.current && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : '配置或预览未完成，请重试。');
        await loadStatus();
      }
    } finally {
      privateKeyPem = '';
      clearCredentials();
      finishAction();
    }
  };

  const readPreview = async () => {
    if (locked.current) return;
    const controller = beginAction('preview');
    try {
      await fetchPreview(controller);
    } catch (failure) {
      if (alive.current && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : '账户预览读取失败，请重试。');
        await loadStatus();
      }
    } finally {
      finishAction();
    }
  };

  const sync = async () => {
    if (locked.current) return;
    const controller = beginAction('sync');
    try {
      const next = await connectionRequest<SyncResult>('appkey/sync', {}, controller.signal);
      if (!isSyncResult(next)) throw new Error('更新结果暂无法确认，请检查连接状态。');
      if (!alive.current || controller.signal.aborted) return;
      setStatus(current =>
        current
          ? {
              ...current,
              connected: true,
              status: 'connected',
              lastSyncedAt: next.fetchedAt,
              syncStatus: 'current',
              lastSyncError: null,
              syncedPositionCount: next.positionCount,
            }
          : current,
      );
      window.dispatchEvent(new Event('finance:changed'));
      await loadStatus();
    } catch (failure) {
      if (alive.current && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : '工作台更新未完成，请重试。');
        await loadStatus();
      }
    } finally {
      finishAction();
    }
  };

  const connected = status?.connected === true;
  const unavailable = status?.available === false;
  const stale = status?.syncStatus === 'stale';
  const statusLabel = unavailable
    ? '示例空间'
    : busy === 'configure'
      ? '正在连接'
      : busy === 'sync'
        ? '正在更新'
        : busy === 'preview'
          ? '正在读取'
          : loading && !status
            ? '正在检查'
            : statusError
              ? '状态待检查'
              : stale
                ? '更新未完成'
                : connected
                  ? '已连接'
                  : status?.configured
                    ? '待验证'
                    : status
                      ? '未配置'
                      : '状态待检查';
  const visibleError =
    error ||
    statusError ||
    (stale ? status?.lastSyncError?.message || '本次更新未完成，已保留上次数据。' : '');
  const accountCount = status?.accountSuffixes?.length;
  const openSettings = () => {
    setSettingsOpen(true);
    if (status?.configured) setReplaceOpen(true);
  };
  const retryKind = error ? lastAction.current : statusError ? 'status' : stale ? 'sync' : null;
  const retry = () => {
    if (retryKind === 'configure') openSettings();
    else if (retryKind === 'preview') void readPreview();
    else if (retryKind === 'sync') void sync();
    else {
      setError('');
      void loadStatus();
    }
  };

  const form = (
    <div className="connector-form-dialog connections-form">
      <form onSubmit={configure} autoComplete="off">
        <Field label="AppKey ID">
          <Input
            id="connections-appkey-id"
            value={appKeyId}
            onChange={event => {
              setAppKeyId(event.target.value);
              setError('');
            }}
            placeholder="输入 AppKey ID"
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
            disabled={Boolean(busy)}
            required
          />
        </Field>
        <div className="form-field">
          <label className="field-label" htmlFor="connections-appkey-file">
            私钥文件
          </label>
          <input
            ref={fileInput}
            id="connections-appkey-file"
            className="connections-file-input"
            type="file"
            accept=".pem,.key,.txt,text/plain,application/x-pem-file"
            onChange={chooseFile}
            disabled={Boolean(busy)}
            aria-describedby="connections-appkey-file-note"
            required
          />
          <p id="connections-appkey-file-note" className="connector-form-help">
            PEM 格式，最大 16 KiB。
          </p>
        </div>
        <div className="dialog-actions">
          {!status?.configured && (
            <Button color="secondary" variant="ghost" disabled={Boolean(busy)} onClick={onBack}>
              返回
            </Button>
          )}
          <Button
            type="submit"
            color="primary"
            loading={busy === 'configure' || busy === 'preview'}
            disabled={!hasFile || !appKeyId.trim() || loading || busy === 'sync'}
          >
            保存并验证
          </Button>
        </div>
      </form>
    </div>
  );

  if (status && !status.configured && !unavailable)
    return (
      <>
        {form}
        {visibleError && (
          <Alert color="danger" variant="soft" title="连接需要处理" description={visibleError} />
        )}
      </>
    );

  return (
    <>
      <p className="connector-form-help" role="status">
        AppKey：{statusLabel}
      </p>
      <dl className="connector-detail-facts" aria-label="Moomoo 连接概况">
        <div>
          <dt>上次更新</dt>
          <dd>
            {status?.lastSyncedAt ? (
              <time dateTime={status.lastSyncedAt} title="北京时间">
                {displayTime(status.lastSyncedAt)}
              </time>
            ) : status ? (
              '尚未更新'
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div>
          <dt>账户</dt>
          <dd>{accountCount ? `${accountCount} 个` : status?.lastVerifiedAt ? '0 个' : '—'}</dd>
        </div>
        <div>
          <dt>持仓</dt>
          <dd>
            {status?.lastSyncedAt && typeof status.syncedPositionCount === 'number'
              ? `${status.syncedPositionCount} 项`
              : '—'}
          </dd>
        </div>
      </dl>
      <div className="dialog-actions">
        <Button color="secondary" variant="ghost" disabled={Boolean(busy)} onClick={onBack}>
          返回
        </Button>
        {(connected || preview) && (
          <Button color="secondary" variant="ghost" onClick={onToggleAmounts}>
            {hidden ? <EyeOff /> : <Eye />}
            {hidden ? '显示金额' : '隐藏金额'}
          </Button>
        )}
        {status?.configured ? (
          <Button
            color="primary"
            loading={Boolean(busy)}
            disabled={unavailable || (loading && !busy)}
            onClick={() => (connected || stale ? void sync() : void readPreview())}
          >
            <ArrowRotateCw />
            {connected || stale ? '更新账户' : '验证连接'}
          </Button>
        ) : status ? (
          <Button
            color="primary"
            disabled={unavailable || Boolean(busy) || loading}
            onClick={openSettings}
          >
            配置连接
            <ArrowRight />
          </Button>
        ) : (
          <Button
            color="secondary"
            variant="outline"
            loading={loading}
            onClick={() => void loadStatus()}
          >
            <ArrowRotateCw />
            检查连接
          </Button>
        )}
      </div>
      {visibleError && (
        <div className="connections-error">
          <Alert color="danger" variant="soft" title="连接需要处理" description={visibleError} />
          <Button
            color="secondary"
            variant="outline"
            loading={loading || Boolean(busy)}
            onClick={retry}
          >
            {retryKind === 'configure'
              ? '重新填写配置'
              : retryKind === 'preview'
                ? '重新读取'
                : retryKind === 'sync'
                  ? '重新更新'
                  : '重新检查'}
          </Button>
        </div>
      )}
      <details
        className="connector-oauth-config connections-settings"
        open={settingsOpen}
        onToggle={event => setSettingsOpen(event.currentTarget.open)}
      >
        <summary>
          <span>连接设置</span>
          <ChevronDown aria-hidden="true" />
        </summary>
        <div>
          {unavailable ? (
            <p className="connector-form-help">进入个人空间后，可以连接自己的账户。</p>
          ) : status?.configured ? (
            <>
              <div className="connector-form-service">
                <span className="connector-service-icon">
                  <BrandIcon id="moomoo" />
                </span>
                <p>
                  AppKey：
                  {status.lastVerifiedAt
                    ? `最近验证 ${displayTime(status.lastVerifiedAt)}`
                    : '已保存配置，等待验证。'}
                </p>
              </div>
              <div className="dialog-actions">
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
                  检查状态
                </Button>
                <Button
                  color="secondary"
                  variant="outline"
                  loading={busy === 'preview'}
                  disabled={Boolean(busy && busy !== 'preview')}
                  onClick={() => {
                    setPreviewOpen(true);
                    void readPreview();
                  }}
                >
                  读取账户预览
                </Button>
                <Button
                  color="secondary"
                  variant="ghost"
                  disabled={Boolean(busy)}
                  aria-expanded={replaceOpen}
                  aria-controls="connections-replace-form"
                  onClick={() => {
                    clearCredentials();
                    setReplaceOpen(value => !value);
                  }}
                >
                  更换 AppKey
                </Button>
              </div>
              {replaceOpen && <div id="connections-replace-form">{form}</div>}
            </>
          ) : status ? (
            form
          ) : (
            <p className="connector-form-help">先检查连接状态，再配置 AppKey。</p>
          )}
        </div>
      </details>
      {preview && (
        <details
          className="connector-oauth-config"
          open={previewOpen}
          onToggle={event => setPreviewOpen(event.currentTarget.open)}
        >
          <summary>
            <span>
              账户预览
              <span className="connections-summary-meta">{preview.accounts.length} 个账户</span>
            </span>
            <ChevronDown aria-hidden="true" />
          </summary>
          <div>
            <MoomooPreviewAccounts preview={preview} hidden={hidden} />
          </div>
        </details>
      )}
    </>
  );
}
