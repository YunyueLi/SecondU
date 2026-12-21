import { useUnsavedChanges } from '../useUnsavedChanges';
import { useEffect, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { api, write, messageOf } from '../api';
import { ErrorNotice, Field, when } from '../components';
import { t } from '../i18n';
import type { DigitalTwinPackage, MemoryLayer } from '../../shared/memory-import';
import type { TwinMcpGrant } from '../../shared/twin-mcp';
import './twin-mcp-settings.css';

const layers = (): Record<MemoryLayer, string> => ({
  facts: t('背景与事实', 'Background'),
  preferences: t('偏好', 'Preferences'),
  goals: t('目标', 'Goals'),
  constraints: t('约束', 'Constraints'),
  values: t('价值取向', 'Values'),
  capabilities: t('能力', 'Capabilities'),
  decisions: t('决定', 'Decisions'),
  notes: t('补充记录', 'Notes'),
});

export function TwinMcpSettings({ active, showcase }: { active: boolean; showcase: boolean }) {
  const [grants, setGrants] = useState<TwinMcpGrant[]>([]),
    [pack, setPack] = useState<DigitalTwinPackage>();
  const [editing, setEditing] = useState(false),
    [clientName, setClientName] = useState(''),
    [selected, setSelected] = useState<string[]>([]);
  const [includeName, setIncludeName] = useState(false),
    [includeEvidence, setIncludeEvidence] = useState(false),
    [ack, setAck] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [copied, setCopied] = useState('');
  useEffect(() => {
    let current = true;
    if (active && !showcase)
      api<TwinMcpGrant[]>('/digital-twin/mcp-grants')
        .then(value => {
          if (current) setGrants(value);
        })
        .catch(error => {
          if (current) setError(messageOf(error));
        });
    return () => {
      current = false;
    };
  }, [active, showcase]);
  useUnsavedChanges({
    unsaved: editing && (!!clientName || selected.length > 0 || includeName || includeEvidence),
    busy,
  });
  async function begin() {
    setBusy(true);
    setError('');
    try {
      setPack(await api<DigitalTwinPackage>('/digital-twin/export'));
      setSelected([]);
      setClientName('');
      setIncludeName(false);
      setIncludeEvidence(false);
      setEditing(true);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!pack) return;
    setBusy(true);
    setError('');
    try {
      const scopes = [
        ...new Set(
          pack.entries.filter(entry => selected.includes(entry.id)).map(entry => entry.layer),
        ),
      ];
      const grant = await write<TwinMcpGrant>('/digital-twin/mcp-grants', {
        clientName,
        baseRevision: pack.revision,
        scopes,
        entryIds: selected,
        includeName: includeName && scopes.includes('facts'),
        includeEvidence,
      });
      setGrants(previous => [...previous, grant]);
      setEditing(false);
      setPack(undefined);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }
  async function toggle(grant: TwinMcpGrant) {
    setBusy(true);
    setError('');
    try {
      const saved = await write<TwinMcpGrant>(
        `/digital-twin/mcp-grants/${grant.id}`,
        {
          revision: grant.revision,
          enabled: !grant.enabled,
          acknowledgeExternal: ack[grant.id] === true,
        },
        'PUT',
      );
      setGrants(previous => previous.map(row => (row.id === saved.id ? saved : row)));
      setAck(previous => ({ ...previous, [grant.id]: false }));
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }
  const confirmed = pack?.entries.filter(entry => entry.status === 'confirmed') ?? [];
  const hasFacts = confirmed.some(entry => entry.layer === 'facts' && selected.includes(entry.id));
  return (
    <section className="twin-mcp-settings" aria-labelledby="twin-mcp-heading">
      <header>
        <div>
          <h3 id="twin-mcp-heading">
            {t('让其他 AI 使用个人上下文', 'Personal context for other AI apps')}
          </h3>
          <p>
            {t(
              '挑选已确认的个人记录，以只读方式共享给其他支持 MCP 的 AI 应用。',
              'Pick confirmed personal entries to share read-only with another MCP-compatible AI app.',
            )}
          </p>
        </div>
        {!showcase && !editing && (
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            loading={busy}
            onClick={() => void begin()}
          >
            {t('创建授权', 'Create grant')}
          </Button>
        )}
      </header>
      {showcase ? (
        <p className="twin-mcp-note">
          {t(
            '切换到个人空间即可配置对外共享。当前为示例空间。',
            'Switch to your personal space to configure sharing with other AI apps.',
          )}
        </p>
      ) : (
        <>
          {!editing && !grants.length && (
            <p className="twin-mcp-note">
              {t(
                '尚未授权任何外部应用。共享默认关闭，仅在你主动启用后生效。',
                'No external apps are authorized yet. Sharing stays off until you enable a grant.',
              )}
            </p>
          )}
          {editing && pack && (
            <form
              className="twin-mcp-form"
              onSubmit={event => {
                event.preventDefault();
                void save();
              }}
            >
              <Field label={t('客户端名称', 'Client name')}>
                <Input
                  required
                  maxLength={100}
                  disabled={busy}
                  value={clientName}
                  onChange={event => setClientName(event.target.value)}
                  placeholder={t(
                    '例如 Claude Desktop 或 Cursor',
                    'For example, Claude Desktop or Cursor',
                  )}
                  aria-label={t('客户端名称', 'Client name')}
                />
              </Field>
              <p className="twin-mcp-note">
                {t(
                  '请逐条确认要共享的内容。授权仅包含当前勾选的已确认记录，日后如需调整范围可新建授权包。',
                  'Review each item to share. Each grant includes only the confirmed entries selected now; create a new grant to update the scope later.',
                )}
              </p>
              <div className="twin-mcp-selection">
                {Object.entries(layers()).map(([layer, label]) => {
                  const entries = confirmed.filter(entry => entry.layer === layer),
                    count = entries.filter(entry => selected.includes(entry.id)).length;
                  return (
                    entries.length > 0 && (
                      <details key={layer}>
                        <summary>
                          <span>{label}</span>
                          <small>
                            {count} / {entries.length}
                          </small>
                        </summary>
                        <Checkbox
                          disabled={busy}
                          label={t('选择此分类', 'Select this category')}
                          checked={
                            count === entries.length ? true : count ? 'indeterminate' : false
                          }
                          onCheckedChange={checked =>
                            setSelected(previous =>
                              checked
                                ? [...new Set([...previous, ...entries.map(entry => entry.id)])]
                                : previous.filter(id => !entries.some(entry => entry.id === id)),
                            )
                          }
                        />
                        {entries.map(entry => (
                          <div key={entry.id}>
                            <Checkbox
                              disabled={busy}
                              label={entry.statement}
                              checked={selected.includes(entry.id)}
                              onCheckedChange={checked =>
                                setSelected(previous =>
                                  checked
                                    ? [...previous, entry.id]
                                    : previous.filter(id => id !== entry.id),
                                )
                              }
                            />
                            <small>
                              {t(`第 ${entry.revision} 版`, `Revision ${entry.revision}`)}
                            </small>
                          </div>
                        ))}
                      </details>
                    )
                  );
                })}
                {!confirmed.length && (
                  <p>
                    {t(
                      '暂无已确认条目。请先在个人画像中核对导入内容。',
                      'No confirmed entries. Review imported context in your personal profile first.',
                    )}
                  </p>
                )}
              </div>
              <div className="twin-mcp-options">
                <Checkbox
                  disabled={busy || !hasFacts}
                  checked={includeName && hasFacts}
                  label={t('包含我的称呼', 'Include my name')}
                  onCheckedChange={checked => setIncludeName(checked === true)}
                />
                <Checkbox
                  disabled={busy}
                  checked={includeEvidence}
                  label={t('包含来源摘录', 'Include source excerpts')}
                  onCheckedChange={checked => setIncludeEvidence(checked === true)}
                />
              </div>
              <p className="twin-mcp-note">
                {t(
                  '新建的授权包默认处于关闭状态；启用前需确认允许该应用向其模型发送所选内容。',
                  'New grants start off. Before enabling, confirm that the app may send the selected entries to its model.',
                )}
              </p>
              <footer>
                <span>{t(`已选 ${selected.length} 条`, `${selected.length} selected`)}</span>
                <Button
                  color="secondary"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setEditing(false)}
                >
                  {t('取消', 'Cancel')}
                </Button>
                <Button
                  color="primary"
                  type="submit"
                  size="sm"
                  loading={busy}
                  disabled={busy || !selected.length || !clientName.trim()}
                >
                  {t('保存授权包', 'Save grant')}
                </Button>
              </footer>
            </form>
          )}
          <div className="twin-mcp-grants">
            {grants.map(grant => (
              <article key={grant.id}>
                <header>
                  <div>
                    <strong>{grant.clientName}</strong>
                    <span>
                      {t(`${grant.entryIds.length} 条内容`, `${grant.entryIds.length} entries`)}
                    </span>
                  </div>
                  <Badge color={grant.enabled ? 'success' : 'secondary'} size="sm">
                    {grant.enabled ? t('已启用', 'Enabled') : t('已关闭', 'Off')}
                  </Badge>
                </header>
                <p>{grant.scopes.map(scope => layers()[scope]).join(t('、', ', '))}</p>
                <small>
                  {t('创建于 ', 'Created ')}
                  {when(grant.createdAt)}
                </small>
                <details className="twin-mcp-configuration">
                  <summary>{t('客户端配置', 'Client configuration')}</summary>
                  <p>
                    {t(
                      '将下方配置复制到该应用的 MCP 设置中，应用会通过本地只读进程读取这份授权包。',
                      'Copy this into the app’s MCP settings so it can read this grant through a local read-only process.',
                    )}
                  </p>
                  <Textarea
                    readOnly
                    rows={7}
                    value={JSON.stringify(grant.configuration, null, 2)}
                    aria-label={t(
                      `${grant.clientName} 的 MCP 配置`,
                      `MCP configuration for ${grant.clientName}`,
                    )}
                  />
                  <Button
                    color="secondary"
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          JSON.stringify(grant.configuration, null, 2),
                        );
                        setCopied(grant.id);
                      } catch {
                        setError(
                          t(
                            '无法复制，请选择上方配置复制。',
                            'Unable to copy. Select the configuration above.',
                          ),
                        );
                      }
                    }}
                  >
                    {copied === grant.id
                      ? t('已复制', 'Copied')
                      : t('复制配置', 'Copy configuration')}
                  </Button>
                </details>
                {!grant.enabled && (
                  <Checkbox
                    disabled={busy}
                    checked={ack[grant.id] === true}
                    label={t(
                      '我允许此客户端及其模型读取上述范围。',
                      'I allow this client and its model to read the scope above.',
                    )}
                    onCheckedChange={checked =>
                      setAck(previous => ({ ...previous, [grant.id]: checked === true }))
                    }
                  />
                )}
                <div className="twin-mcp-grant-actions">
                  <Button
                    color="secondary"
                    variant="outline"
                    size="sm"
                    disabled={busy || (!grant.enabled && !ack[grant.id])}
                    loading={busy}
                    onClick={() => void toggle(grant)}
                  >
                    {grant.enabled ? t('停用', 'Disable') : t('启用授权', 'Enable grant')}
                  </Button>
                </div>
              </article>
            ))}
          </div>
          {grants.length > 0 && (
            <p className="twin-mcp-note">
              {t(
                '客户端名称仅作备注方便区分。停用授权会立即停止后续读取，已获取的内容由目标应用自行管理。',
                'The client name is a label for your reference. Disabling stops future reads; data already retrieved remains in that app.',
              )}
            </p>
          )}
        </>
      )}
      <ErrorNotice error={error} />
    </section>
  );
}
