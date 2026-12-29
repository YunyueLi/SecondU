import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Desktop,
  Link,
  ShieldCheck,
  Sparkles,
  Unlink,
} from '@openai/apps-sdk-ui/components/Icon';
import type {
  TwinVaultCapabilitiesExtended,
  TwinVaultStatusExtended,
} from '../../../shared/twin-vault-apple';
import { ErrorNotice, when } from '../../components';
import { t, useLocale } from '../../i18n';
import { ApplePrivacyAuditCard } from './ApplePrivacyAuditCard';
import { getVaultMode, twinVaultApi } from './useTwinVault';
import './VaultStyles.css';

const CAPABILITY_LABELS: Array<{
  key: keyof TwinVaultCapabilitiesExtended;
  zh: string;
  en: string;
}> = [
  { key: 'profile', zh: '个人画像', en: 'Profile' },
  { key: 'todos', zh: '待办清单', en: 'Todos' },
  { key: 'todoWriteBack', zh: '待办回写', en: 'Todo write-back' },
  { key: 'people', zh: '关系图谱', en: 'People' },
  { key: 'conversations', zh: '对话记录', en: 'Chats' },
  { key: 'voiceTimeline', zh: '语音时间线', en: 'Voice timeline' },
  { key: 'voiceAnnotationWriteBack', zh: '语音标注回写', en: 'Voice annotations' },
  { key: 'timeline', zh: '时间轴', en: 'Timeline' },
  { key: 'documents', zh: '文档库', en: 'Documents' },
  { key: 'photos', zh: '相册只读', en: 'Photos (ro)' },
  { key: 'calendar', zh: '日程', en: 'Schedule' },
  { key: 'calls', zh: '通话', en: 'Calls' },
  { key: 'music', zh: '听歌', en: 'Listening' },
  { key: 'curation', zh: '事实校准', en: 'Curation' },
  { key: 'redact', zh: '脱敏分享', en: 'Redact mode' },
  { key: 'search', zh: '全局检索', en: 'Search' },
];

export function VaultSettingsCard({
  status,
  embedded = false,
  initialTab,
  onUpdated,
}: {
  status: TwinVaultStatusExtended | null;
  embedded?: boolean;
  initialTab?: 'apple-local' | 'custom';
  onUpdated?: (next: TwinVaultStatusExtended) => void;
}) {
  useLocale();
  const activeMode = getVaultMode(status);
  const [selectedTab, setSelectedTab] = useState<'apple-local' | 'custom'>(() => {
    if (initialTab) return initialTab;
    return activeMode === 'custom' ? 'custom' : 'apple-local';
  });
  const [adapterPath, setAdapterPath] = useState(status?.adapterPath || '');
  const [vaultRoot, setVaultRoot] = useState(status?.vaultRoot || '');
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');
  const [showAuditInCustom, setShowAuditInCustom] = useState(false);

  useEffect(() => {
    setAdapterPath(status?.adapterPath || '');
    setVaultRoot(status?.vaultRoot || '');
  }, [status?.adapterPath, status?.vaultRoot]);

  const busy = saving || disconnecting;
  const connected = Boolean(status?.connected);
  const activeCapabilities = status?.capabilities
    ? CAPABILITY_LABELS.filter(item => Boolean(status.capabilities[item.key]))
    : [];

  async function handleSaveCustom(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError('');
    setSavedNotice(false);
    try {
      const next = await twinVaultApi.updateConfig({
        mode: 'custom',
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
      const next = await twinVaultApi.updateConfig({
        mode: 'none',
        adapterPath: '',
        vaultRoot: '',
      });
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
                ? status?.name ||
                  (activeMode === 'apple-local'
                    ? t('Mac 本机记忆（只读）', 'Mac Local Memory (Read-Only)')
                    : t('已连接自有记忆库', 'Local memory vault connected'))
                : t('记忆库接入方式', 'Memory vault source')}
            </h2>
          </div>
          {status?.lastUpdatedAt && (
            <span className="vault-row-meta">
              {t('更新于', 'Updated')} {when(status.lastUpdatedAt)}
            </span>
          )}
        </div>

        <p className="vault-settings-desc">
          {t(
            '所有资料仅在本机处理，绝不上传云端。可随时在 Mac 本机记忆与自有本地库之间切换。',
            'All data stays on this device with zero cloud uploads. Switch between Mac Local Memory and your own local vault anytime.',
          )}
        </p>
      </div>

      {/* Quiet Mode Switcher */}
      <div
        className="vault-choice-grid is-compact"
        role="radiogroup"
        aria-label={t('记忆库模式切换', 'Vault mode switcher')}
      >
        <button
          type="button"
          role="radio"
          aria-checked={selectedTab === 'apple-local'}
          className={`vault-choice-card is-selectable${selectedTab === 'apple-local' ? ' is-selected' : ''}`}
          onClick={() => setSelectedTab('apple-local')}
        >
          <div className="vault-choice-head">
            <h3>
              <Sparkles aria-hidden="true" />
              <span>{t('Mac 本机快速开启', 'Quick Start on Mac')}</span>
            </h3>
            <span className="vault-choice-tag">
              {activeMode === 'apple-local' && connected
                ? t('当前使用', 'Active')
                : t('推荐', 'Recommended')}
            </span>
          </div>
          <p>
            {t(
              '只读接入通讯录、日历、相册与互动记录，30 秒生成初始分身。',
              'Read-only access to Contacts, Calendar, Photos, and interactions in 30 seconds.',
            )}
          </p>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={selectedTab === 'custom'}
          className={`vault-choice-card is-selectable${selectedTab === 'custom' ? ' is-selected' : ''}`}
          onClick={() => setSelectedTab('custom')}
        >
          <div className="vault-choice-head">
            <h3>
              <Desktop aria-hidden="true" />
              <span>{t('接入自有记忆库', 'Connect Local Vault')}</span>
            </h3>
            {activeMode === 'custom' && connected && (
              <span className="vault-choice-tag">{t('当前使用', 'Active')}</span>
            )}
          </div>
          <p>
            {t(
              '挂载你的本地档案目录与适配器，支持待办与语音标注回写。',
              'Mount your local archive directory and adapter with write-back support.',
            )}
          </p>
        </button>
      </div>

      <ErrorNotice error={error || status?.error} />

      {selectedTab === 'apple-local' ? (
        <ApplePrivacyAuditCard
          status={status}
          embedded={embedded}
          onUpdated={next => {
            onUpdated?.(next);
          }}
        />
      ) : (
        <>
          <form onSubmit={handleSaveCustom} className="vault-settings-form">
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
                placeholder={t(
                  '/path/to/twin-vault-adapter.mjs',
                  '/path/to/twin-vault-adapter.mjs',
                )}
                disabled={busy}
              />
              <span className="vault-settings-hint">
                {t(
                  '本地记忆库适配脚本的绝对路径。',
                  'Absolute path to your local vault adapter module.',
                )}
              </span>
            </label>

            <label className="vault-settings-field">
              <span className="vault-settings-label">
                {t('记忆库根目录', 'Vault root directory')}
              </span>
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
                      : activeMode === 'custom' && connected
                        ? t('保存并重新连接', 'Save & reconnect')
                        : t('连接本地库', 'Connect local vault')}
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
                      {disconnecting
                        ? t('正在断开…', 'Disconnecting…')
                        : t('断开连接', 'Disconnect')}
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

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="vault-link-btn"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setShowAuditInCustom(prev => !prev)}
            >
              <ShieldCheck />
              <span>
                {showAuditInCustom
                  ? t('收起本机数据隐私自检', 'Hide local privacy self-audit')
                  : t('查看本机数据隐私自检', 'Inspect local privacy self-audit')}
              </span>
            </button>
            {showAuditInCustom && (
              <ApplePrivacyAuditCard status={status} embedded compact showConnectAction={false} />
            )}
          </div>
        </>
      )}

      {activeCapabilities.length > 0 && (
        <div className="vault-settings-caps">
          <span className="vault-settings-caps-title">{t('已启用模块', 'Active modules')}</span>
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
