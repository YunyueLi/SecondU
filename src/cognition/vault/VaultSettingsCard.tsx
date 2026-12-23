import { useEffect, useState, type FormEvent } from 'react';
import { Check, Link, Unlink } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultCapabilities, TwinVaultStatus } from '../../../shared/contracts';
import { ErrorNotice, when } from '../../components';
import { t, useLocale } from '../../i18n';
import { twinVaultApi } from './useTwinVault';
import './VaultStyles.css';

const CAPABILITY_LABELS: Array<{ key: keyof TwinVaultCapabilities; zh: string; en: string }> = [
  { key: 'profile', zh: '个人档案', en: 'Profile' },
  { key: 'todos', zh: '待办清单', en: 'Todos' },
  { key: 'todoWriteBack', zh: '待办回写', en: 'Todo write-back' },
  { key: 'people', zh: '人物图谱', en: 'People' },
  { key: 'conversations', zh: '微信对话', en: 'Chats' },
  { key: 'voiceTimeline', zh: '语音时间线', en: 'Voice timeline' },
  { key: 'voiceAnnotationWriteBack', zh: '语音标注回写', en: 'Voice annotations' },
  { key: 'timeline', zh: '每日时间轴', en: 'Timeline' },
  { key: 'documents', zh: '文档库', en: 'Documents' },
  { key: 'photos', zh: '相册只读', en: 'Photos (read-only)' },
  { key: 'search', zh: '全局检索', en: 'Global search' },
];

export function VaultSettingsCard({
  status,
  embedded = false,
  onUpdated,
}: {
  status: TwinVaultStatus | null;
  embedded?: boolean;
  onUpdated?: (next: TwinVaultStatus) => void;
}) {
  useLocale();
  const [adapterPath, setAdapterPath] = useState(status?.adapterPath || '');
  const [vaultRoot, setVaultRoot] = useState(status?.vaultRoot || '');
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setAdapterPath(status?.adapterPath || '');
    setVaultRoot(status?.vaultRoot || '');
  }, [status?.adapterPath, status?.vaultRoot]);

  const busy = saving || disconnecting;
  const connected = Boolean(status?.connected);
  const activeCapabilities = status?.capabilities
    ? CAPABILITY_LABELS.filter(item => status.capabilities[item.key])
    : [];

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError('');
    setSavedNotice(false);
    try {
      const next = await twinVaultApi.updateConfig({
        adapterPath: adapterPath.trim(),
        vaultRoot: vaultRoot.trim(),
      });
      onUpdated?.(next);
      setSavedNotice(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('保存连接配置失败', 'Failed to save vault configuration'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnect() {
    if (busy) return;
    setDisconnecting(true);
    setError('');
    setSavedNotice(false);
    try {
      const next = await twinVaultApi.updateConfig({ adapterPath: '', vaultRoot: '' });
      setAdapterPath('');
      setVaultRoot('');
      onUpdated?.(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('断开本地记忆库失败', 'Failed to disconnect vault'),
      );
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <section
      className={embedded ? 'vault-settings-card is-embedded' : 'vault-section vault-settings-card'}
      aria-label={t('本地记忆库连接设置', 'Local memory vault settings')}
    >
      <div className="vault-settings-intro">
        <div className="vault-section-head">
          <div className="vault-title-row">
            <span
              className="vault-live-dot"
              aria-hidden="true"
              style={
                connected
                  ? undefined
                  : {
                      background: 'var(--hither-ink-3)',
                      boxShadow: 'none',
                    }
              }
            />
            <h2>
              {connected
                ? status?.name || t('已连接本地记忆库', 'Local memory vault connected')
                : t('未连接本地记忆库', 'No local memory vault connected')}
            </h2>
          </div>
          {status?.lastUpdatedAt && (
            <span className="vault-row-meta">
              {t('更新于', 'Updated')} {when(status.lastUpdatedAt)}
            </span>
          )}
        </div>

        <p className="vault-settings-desc">
          {connected
            ? t(
                '记忆库通过本地适配器实时读取，所有记录仅保留在你的设备中。',
                'Connected directly through your local adapter. All records stay on this device.',
              )
            : t(
                '填写本地适配器脚本与记忆库根目录，即可接入个人档案、待办、聊天与时间轴。',
                'Provide your local adapter script and vault root to browse profile, todos, chats, and timeline.',
              )}
        </p>
      </div>

      <ErrorNotice error={error || status?.error} />

      <form onSubmit={handleSave} className="vault-settings-form">
        <label className="vault-settings-field">
          <span className="vault-settings-label">{t('适配器路径', 'Adapter path')}</span>
          <input
            type="text"
            className="vault-settings-input"
            value={adapterPath}
            onChange={e => {
              setAdapterPath(e.target.value);
              setSavedNotice(false);
            }}
            placeholder={t('/path/to/twin-vault-adapter.mjs', '/path/to/twin-vault-adapter.mjs')}
            disabled={busy}
          />
          <span className="vault-settings-hint">
            {t(
              '本地记忆库适配脚本的绝对路径（如 adapter.mjs）。',
              'Absolute path to the local vault adapter module.',
            )}
          </span>
        </label>

        <label className="vault-settings-field">
          <span className="vault-settings-label">{t('记忆库根目录', 'Vault root directory')}</span>
          <input
            type="text"
            className="vault-settings-input"
            value={vaultRoot}
            onChange={e => {
              setVaultRoot(e.target.value);
              setSavedNotice(false);
            }}
            placeholder={t('/path/to/memory-vault', '/path/to/memory-vault')}
            disabled={busy}
          />
          <span className="vault-settings-hint">
            {t(
              '包含个人档案、当前待办与归档数据的本地文件夹路径。',
              'Local folder containing your profile, todos, and archived records.',
            )}
          </span>
        </label>

        <div className="vault-settings-actions">
          <div className="vault-settings-action-group">
            <button type="submit" className="vault-pill-btn is-active" disabled={busy}>
              {savedNotice ? <Check /> : <Link />}
              <span>
                {saving
                  ? t('正在连接…', 'Connecting…')
                  : connected
                    ? t('保存并重新连接', 'Save & reconnect')
                    : t('连接记忆库', 'Connect vault')}
              </span>
            </button>

            {(connected || Boolean(status?.adapterPath || status?.vaultRoot)) && (
              <button
                type="button"
                className="vault-pill-btn"
                onClick={handleDisconnect}
                disabled={busy}
              >
                <Unlink />
                <span>
                  {disconnecting ? t('正在断开…', 'Disconnecting…') : t('断开连接', 'Disconnect')}
                </span>
              </button>
            )}
          </div>

          {savedNotice && (
            <span className="vault-row-meta" role="status">
              {t('已更新连接配置', 'Connection updated')}
            </span>
          )}
        </div>
      </form>

      {activeCapabilities.length > 0 && (
        <div className="vault-settings-caps">
          <span className="vault-settings-caps-title">
            {t('已启用能力', 'Active capabilities')}
          </span>
          <div className="vault-day-badges">
            {activeCapabilities.map(cap => (
              <span key={cap.key} className="vault-mini-badge">
                {t(cap.zh, cap.en)}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
