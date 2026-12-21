import { useEffect, useRef, useState } from 'react';
import type {
  Bootstrap,
  ConnectorKind,
  ConnectorTestResult,
  SaveConnector,
} from '../../shared/contracts';
import type { ConnectorOAuthStatus } from '../../shared/connectors';
import { resolveCatalogEndpoint, type CatalogService } from '../../shared/connector-catalog.mjs';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { ChevronRight, ChevronDown, ExternalLink } from '@openai/apps-sdk-ui/components/Icon';
import { Dialog, ErrorNotice, Field } from '../components';
import { api, write, messageOf } from '../api';
import { t } from '../i18n';
import { oauthFormConfig } from './connectorOAuthForm';
import { ServiceIcon } from './ConnectorServiceIcon';
import { ConnectorDetail } from './ConnectorDetail';
import {
  external,
  initialService,
  statusLabel,
  type AuthMode,
  type Connection,
  type Editing,
  type OAuthAttempt,
} from './connectorTypes';

export function ServiceDetail({
  service,
  connections,
  onClose,
  onConfigure,
}: {
  service: CatalogService;
  connections: Connection[];
  onClose: () => void;
  onConfigure: (value: Editing) => void;
}) {
  return (
    <ConnectorDetail
      name={service.name}
      description={t(service.description, service.descriptionEn)}
      icon={<ServiceIcon service={service} />}
      onClose={onClose}
    >
      <dl className="connector-detail-facts">
        <div>
          <dt>{t('提供方', 'Provider')}</dt>
          <dd>{t('官方服务', 'Official service')}</dd>
        </div>
        <div>
          <dt>{t('连接方式', 'Connection')}</dt>
          <dd>
            {service.authMethods.includes('oauth')
              ? t('账号授权', 'Account authorization')
              : service.authMethods.includes('none')
                ? t('直接连接', 'Direct connection')
                : t(service.tokenLabel || '访问令牌', service.tokenLabelEn || 'Access token')}
          </dd>
        </div>
        {service.preview && (
          <div>
            <dt>{t('开放阶段', 'Availability')}</dt>
            <dd>{t('开发者预览', 'Developer preview')}</dd>
          </div>
        )}
      </dl>
      {service.requirement && (
        <div className="connector-detail-requirement">
          <h4>{t('连接前准备', 'Before connecting')}</h4>
          <p>{t(service.requirement, service.requirementEn || service.requirement)}</p>
          {service.setupUrl && (
            <a {...external(service.setupUrl)}>
              {t('打开服务商设置', 'Provider setup')}
              <ExternalLink />
            </a>
          )}
        </div>
      )}
      {connections.length > 0 && (
        <div className="connector-detail-existing">
          <h4>{t('已有连接', 'Your connections')}</h4>
          {connections.map(item => (
            <button key={item.id} onClick={() => onConfigure(item)}>
              <span>
                {item.name}
                <small>{statusLabel(item)}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      <div className="connector-detail-links">
        <a {...external(service.docsUrl)}>
          {t('官方说明', 'Official documentation')}
          <ExternalLink />
        </a>
      </div>
      <div className="dialog-actions">
        <Button color="secondary" variant="ghost" onClick={onClose}>
          {t('关闭', 'Close')}
        </Button>
        <Button color="primary" onClick={() => onConfigure(service)}>
          {connections.length
            ? t('添加另一个账号', 'Add another account')
            : service.providerReview || service.localServer || service.endpointTemplate
              ? t('设置连接', 'Set up connection')
              : t('连接', 'Connect')}
        </Button>
      </div>
    </ConnectorDetail>
  );
}

export function ConnectorForm({
  value,
  data,
  onRefresh,
  onClose,
}: {
  value: Editing;
  data: Bootstrap;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const service = initialService(value),
    existing = typeof value !== 'string' && !('authMethods' in value) ? value : undefined;
  const [saved, setSaved] = useState<Connection | undefined>(existing),
    [kind, setKind] = useState<ConnectorKind>(
      existing?.kind || (typeof value === 'string' ? value : 'mcp_http'),
    );
  const [name, setName] = useState(existing?.name || service?.name || ''),
    [url, setUrl] = useState(existing?.url || service?.endpoint || ''),
    [tenantId, setTenantId] = useState(''),
    [projectId, setProjectId] = useState(existing?.projectId || '');
  const [authMode, setAuthMode] = useState<AuthMode>(
    existing?.authMode || (existing?.hasToken ? 'bearer' : service?.authMethods[0] || 'none'),
  );
  const [token, setToken] = useState(''),
    [clearToken, setClearToken] = useState(false),
    [allowLocalhost, setAllowLocalhost] = useState(
      existing?.allowLocalhost || !!service?.localServer,
    );
  const [clientId, setClientId] = useState(existing?.oauth?.clientId || ''),
    [clientSecret, setClientSecret] = useState(''),
    [scopes, setScopes] = useState((existing?.oauth?.scopes || service?.scopes || []).join(' ')),
    [callbackPort, setCallbackPort] = useState(String(existing?.oauth?.callbackPort || 58991));
  const [clearClientSecret, setClearClientSecret] = useState(false);
  const [issuerUrl, setIssuerUrl] = useState(existing?.oauth?.issuerUrl || ''),
    [resourceUrl, setResourceUrl] = useState(existing?.oauth?.resourceUrl || '');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [attempt, setAttempt] = useState<OAuthAttempt>(),
    [attemptStatus, setAttemptStatus] = useState('pending');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const finalUrl =
    service?.endpointTemplate && !existing ? resolveCatalogEndpoint(service, tenantId) : url.trim();
  const tokenLabel = t(service?.tokenLabel || '访问令牌', service?.tokenLabelEn || 'Access token');
  const authOptions = (service?.authMethods || ['none', 'bearer', 'oauth']).map(mode => ({
    value: mode,
    label:
      mode === 'oauth'
        ? t('账号授权', 'Account authorization')
        : mode === 'bearer'
          ? tokenLabel
          : t('无需登录', 'No sign-in'),
  }));
  const manual = service?.oauthRegistration === 'manual';
  const refresh = async () => {
    try {
      await onRefresh();
    } catch {
      if (mounted.current)
        setNotice(t('已保存，请刷新查看。', 'Saved. Refresh to view the update.'));
    }
  };
  useEffect(() => {
    if (!attempt || attemptStatus !== 'pending' || !saved) return;
    let cancelled = false,
      timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await api<ConnectorOAuthStatus>(
          `/connectors/${saved.id}/oauth/status?attemptId=${encodeURIComponent(attempt.attemptId)}`,
        );
        if (cancelled) return;
        if (result.status === 'pending') {
          timer = setTimeout(poll, 2000);
          return;
        }
        setAttemptStatus(result.status);
        if (result.connector) setSaved(result.connector);
        if (result.status === 'connected') {
          setNotice(
            result.connector?.status === 'ready'
              ? t('已连接', 'Connected')
              : t('账号已授权', 'Account authorized'),
          );
          if (result.connector?.status === 'error') setError(result.connector.statusMessage);
          await refresh();
        } else
          setError(
            result.message || t('授权未完成，请重试。', 'Authorization did not finish. Try again.'),
          );
      } catch (e) {
        if (!cancelled) {
          setError(messageOf(e));
          setAttemptStatus('error');
        }
      }
    };
    timer = setTimeout(poll, 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [attempt, attemptStatus, saved?.id]);
  async function save(startAuthorization = false) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const body: SaveConnector = {
        kind,
        name:
          name.trim() ||
          (kind === 'library'
            ? t('我的资料库', 'My library')
            : kind === 'project'
              ? data.projects.find(item => item.id === projectId)?.name ||
                t('本地项目', 'Local project')
              : 'MCP'),
        ...(service ? { catalogId: service.id } : {}),
        ...(kind === 'project' ? { projectId } : {}),
        ...(kind === 'mcp_http'
          ? {
              url: finalUrl,
              allowLocalhost,
              authMode,
              ...(authMode === 'bearer' ? { ...(token ? { token } : {}), clearToken } : {}),
              ...(authMode === 'oauth'
                ? {
                    oauth: oauthFormConfig({
                      clientId,
                      clientSecret,
                      clearClientSecret,
                      scopes,
                      callbackPort,
                      issuerUrl,
                      resourceUrl,
                      defaultIssuer:
                        service?.endpointTemplate && tenantId
                          ? `https://login.microsoftonline.com/${tenantId}/v2.0`
                          : undefined,
                    }),
                  }
                : {}),
            }
          : {}),
      };
      const connector = await write<Connection>(
        saved ? `/connectors/${saved.id}` : '/connectors',
        body,
        saved ? 'PUT' : 'POST',
      );
      setSaved(connector);
      setToken('');
      setClientSecret('');
      setClearClientSecret(false);
      await refresh();
      if (startAuthorization) {
        const next = await write<OAuthAttempt>(`/connectors/${connector.id}/oauth/start`, {});
        setAttempt(next);
        setAttemptStatus('pending');
      } else if (kind === 'mcp_http' && authMode !== 'oauth') {
        const result = await write<ConnectorTestResult>(`/connectors/${connector.id}/test`, {});
        setSaved(result.connector);
        await refresh();
        if (!result.ok) {
          setError(result.message);
          return;
        }
        setNotice(t('已连接', 'Connected'));
      } else if (authMode !== 'oauth') onClose();
      else setNotice(t('已保存', 'Saved'));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    if (!saved) return;
    setBusy(true);
    setError('');
    try {
      setSaved(await write<Connection>(`/connectors/${saved.id}/oauth/disconnect`, {}));
      setAttempt(undefined);
      setNotice(t('已断开账号', 'Account disconnected'));
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={
        service
          ? t(`连接 ${service.name}`, `Connect ${service.name}`)
          : existing
            ? t('连接设置', 'Connection settings')
            : t('添加连接器', 'Add connector')
      }
      className="connector-form-dialog"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={e => {
          e.preventDefault();
          void save(authMode === 'oauth');
        }}
      >
        {service && (
          <div className="connector-form-service">
            <ServiceIcon service={service} />
            <p>{t(service.description, service.descriptionEn)}</p>
          </div>
        )}
        {!existing && !service && (
          <Field label={t('连接类型', 'Connection type')}>
            <Select
              aria-label={t('连接类型', 'Connection type')}
              value={kind}
              onChange={option => setKind(option.value as ConnectorKind)}
              options={[
                { value: 'mcp_http', label: t('MCP 服务', 'MCP server') },
                { value: 'library', label: t('本机资料库', 'Local library') },
                { value: 'project', label: t('本地项目', 'Local project') },
              ]}
            />
          </Field>
        )}
        <Field label={t('名称', 'Name')}>
          <Input
            aria-label={t('连接器名称', 'Connector name')}
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={
              kind === 'library' ? t('我的资料库', 'My library') : t('连接名称', 'Connection name')
            }
            disabled={busy}
          />
        </Field>
        {kind === 'project' && (
          <Field label={t('项目', 'Project')}>
            <Select
              aria-label={t('连接的项目', 'Project to connect')}
              value={projectId}
              onChange={option => setProjectId(option.value)}
              options={data.projects
                .filter(item => !item.archived && item.kind === 'local')
                .map(item => ({ value: item.id, label: item.name }))}
              placeholder={t('选择本地项目', 'Choose a local project')}
            />
            {!data.projects.some(item => item.kind === 'local' && !item.archived) && (
              <a href="#projects" onClick={onClose}>
                {t('先添加本地项目', 'Add a local project first')}
              </a>
            )}
          </Field>
        )}
        {kind === 'mcp_http' && (
          <>
            {service?.endpointTemplate && !existing && (
              <Field label={t('Microsoft 租户 ID', 'Microsoft tenant ID')}>
                <Input
                  aria-label={t('Microsoft 租户 ID', 'Microsoft tenant ID')}
                  value={tenantId}
                  onChange={e => setTenantId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  disabled={busy}
                />
              </Field>
            )}
            {service?.localServer && (
              <p className="connector-form-help">
                {t(
                  '填写已启动的飞书本机服务地址。',
                  'Enter the address of your running local Lark service.',
                )}{' '}
                <a {...external(service.docsUrl)}>{t('查看配置方式', 'Setup guide')}</a>
              </p>
            )}
            {(!service || service.localServer) && (
              <Field label={t('服务地址', 'Server URL')}>
                <Input
                  aria-label={t('MCP 服务地址', 'MCP server URL')}
                  value={url}
                  onChange={e => setUrl(e.target.value)}
                  placeholder={
                    service?.localServer ? 'http://localhost:3000/mcp' : 'https://example.com/mcp'
                  }
                  disabled={busy}
                />
              </Field>
            )}
            {authOptions.length > 1 && (
              <Field label={t('登录方式', 'Sign-in method')}>
                <Select
                  aria-label={t('连接器登录方式', 'Connector sign-in method')}
                  value={authMode}
                  onChange={option => setAuthMode(option.value as AuthMode)}
                  options={authOptions}
                />
              </Field>
            )}
            {authMode === 'bearer' && (
              <Field label={tokenLabel}>
                <Input
                  aria-label={tokenLabel}
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={e => setToken(e.target.value)}
                  placeholder={
                    saved?.hasToken
                      ? t('已保存，留空保留', 'Saved; leave blank to keep')
                      : service?.tokenLabelEn || 'Bearer token'
                  }
                  disabled={busy}
                />
                {saved?.hasToken && (
                  <Switch
                    label={t('清除已保存的令牌', 'Clear saved token')}
                    checked={clearToken}
                    onCheckedChange={setClearToken}
                  />
                )}
              </Field>
            )}
            {authMode === 'oauth' && (
              <details className="connector-oauth-config" open={manual || undefined}>
                <summary>
                  {manual
                    ? t('应用授权设置', 'App authorization setup')
                    : t('高级授权设置', 'Advanced authorization settings')}
                  <ChevronDown />
                </summary>
                <div>
                  {manual && service?.requirement && (
                    <p className="connector-form-help">
                      {t(service.requirement, service.requirementEn || service.requirement)}
                      {service.setupUrl && (
                        <>
                          {' '}
                          <a {...external(service.setupUrl)}>{t('服务商设置', 'Provider setup')}</a>
                        </>
                      )}
                    </p>
                  )}
                  <Field label="Client ID">
                    <Input
                      aria-label="OAuth Client ID"
                      value={clientId}
                      onChange={e => setClientId(e.target.value)}
                      disabled={busy}
                      autoComplete="off"
                      placeholder={
                        manual
                          ? t('填写自己的应用 ID', 'Your app client ID')
                          : t('留空时自动注册', 'Automatic registration when blank')
                      }
                    />
                  </Field>
                  <Field label="Client Secret">
                    <Input
                      aria-label="OAuth Client Secret"
                      type="password"
                      value={clientSecret}
                      onChange={e => {
                        setClientSecret(e.target.value);
                        if (e.target.value) setClearClientSecret(false);
                      }}
                      disabled={busy}
                      autoComplete="off"
                      placeholder={
                        saved?.oauth?.hasClientSecret
                          ? t('已保存，留空保留', 'Saved; leave blank to keep')
                          : t('应用要求时填写', 'If required by your app')
                      }
                    />
                    {saved?.oauth?.hasClientSecret && (
                      <Switch
                        label={t('清除已保存的应用密钥', 'Clear saved app secret')}
                        checked={clearClientSecret}
                        disabled={busy || !!clientSecret}
                        onCheckedChange={setClearClientSecret}
                      />
                    )}
                  </Field>
                  <Field label={t('回调端口', 'Callback port')}>
                    <Input
                      aria-label={t('OAuth 回调端口', 'OAuth callback port')}
                      inputMode="numeric"
                      value={callbackPort}
                      onChange={e => setCallbackPort(e.target.value)}
                      disabled={busy}
                    />
                    <small className="connector-callback-url">
                      http://127.0.0.1:{callbackPort || t('自动分配', 'auto')}/oauth/callback
                    </small>
                  </Field>
                  <Field label={t('授权范围', 'Scopes')}>
                    <Input
                      aria-label={t('OAuth 授权范围', 'OAuth scopes')}
                      value={scopes}
                      onChange={e => setScopes(e.target.value)}
                      disabled={busy}
                      placeholder={t(
                        '留空时使用服务提供的范围',
                        'Use the service’s scopes when blank',
                      )}
                    />
                  </Field>
                  <details className="connector-oauth-endpoints">
                    <summary>
                      {t('手工发现设置', 'Manual discovery')}
                      <ChevronDown />
                    </summary>
                    <div>
                      <Field label={t('授权服务地址', 'Authorization issuer')}>
                        <Input
                          aria-label="OAuth issuer URL"
                          value={issuerUrl}
                          onChange={e => setIssuerUrl(e.target.value)}
                          disabled={busy}
                          placeholder={
                            service?.endpointTemplate && tenantId
                              ? `https://login.microsoftonline.com/${tenantId}/v2.0`
                              : 'https://provider.example.com'
                          }
                        />
                      </Field>
                      <Field label={t('资源标识', 'Resource identifier')}>
                        <Input
                          aria-label="OAuth resource URL"
                          value={resourceUrl}
                          onChange={e => setResourceUrl(e.target.value)}
                          disabled={busy}
                          placeholder={finalUrl || t('通常留空', 'Usually left blank')}
                        />
                      </Field>
                    </div>
                  </details>
                </div>
              </details>
            )}
            {service?.endpoint && !service.localServer && (
              <details className="connector-endpoint-detail">
                <summary>
                  {t('服务地址', 'Server address')}
                  <ChevronDown />
                </summary>
                <code>{finalUrl}</code>
              </details>
            )}
            {!service && (
              <Switch
                label={t('本机服务', 'Local server')}
                checked={allowLocalhost}
                onCheckedChange={setAllowLocalhost}
              />
            )}
          </>
        )}
        {attempt && attemptStatus === 'pending' && (
          <div className="connector-oauth-pending" role="status">
            <strong>{t('在浏览器中完成授权', 'Finish authorization in your browser')}</strong>
            <a {...external(attempt.authorizationUrl)}>
              {t('打开授权页面', 'Open authorization page')}
              <ExternalLink />
            </a>
            <span>
              {t('授权完成后，这里会自动更新。', 'This view updates when authorization finishes.')}
            </span>
          </div>
        )}
        {notice && (
          <p className="connector-form-notice" role="status">
            {notice}
          </p>
        )}
        <ErrorNotice error={error} />
        <div className="dialog-actions">
          {saved?.oauth?.authorized && (
            <Button
              color="secondary"
              variant="ghost"
              disabled={busy}
              onClick={() => void disconnect()}
            >
              {t('断开账号', 'Disconnect account')}
            </Button>
          )}
          <Button color="secondary" variant="ghost" disabled={busy} onClick={onClose}>
            {notice === t('已连接', 'Connected') ? t('完成', 'Done') : t('取消', 'Cancel')}
          </Button>
          <Button
            type="submit"
            color="primary"
            loading={busy}
            disabled={
              busy ||
              (kind === 'mcp_http' && !finalUrl) ||
              (kind === 'project' && !projectId) ||
              (kind === 'mcp_http' && authMode === 'oauth' && manual && !clientId.trim())
            }
          >
            {kind === 'mcp_http' && authMode === 'oauth'
              ? saved?.oauth?.authorized
                ? t('重新授权', 'Authorize again')
                : t('授权账号', 'Authorize account')
              : saved
                ? t('保存并检查', 'Save and check')
                : t('连接', 'Connect')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
