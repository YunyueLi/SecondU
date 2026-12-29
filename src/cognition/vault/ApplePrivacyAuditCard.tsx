import { useState } from 'react';
import {
  ArrowRotateCw,
  Check,
  ChevronDown,
  InfoCircle,
  Link,
  ShieldCheck,
  Unlink,
} from '@openai/apps-sdk-ui/components/Icon';
import type {
  ApplePrivacyAuditFinding,
  ApplePrivacyAuditReport,
  AppleStoreAuditEntry,
  AppleStorePermissionState,
  TwinVaultStatusExtended,
} from '../../../shared/twin-vault-apple';
import { Busy, ErrorNotice } from '../../components';
import { t, useLocale } from '../../i18n';
import { getVaultMode, twinVaultApi, useApplePrivacyAudit } from './useTwinVault';
import { useVaultRedact } from './VaultRedactContext';
import './VaultStyles.css';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function storeStatusLabel(state: AppleStorePermissionState): string {
  if (state === 'readable') return t('可读', 'Readable');
  if (state === 'denied') return t('需权限', 'Permission needed');
  if (state === 'absent') return t('未检测到', 'Not found');
  return t('暂不可读', 'Unavailable');
}

const STORE_LABELS_ZH: Record<string, { name: string; desc: string }> = {
  'ip-graph': {
    name: '系统人物关系图谱',
    desc: '本机自动整理的人物关系、事件与历史变更记录',
  },
  'ip-entity-tagging': {
    name: '亲密度与关系推断',
    desc: '系统自动推算的家人、熟人与联系紧密程度',
  },
  'ip-siri-remembers': {
    name: '跨设备互动记录',
    desc: '来自 iPhone 与 Mac 的近期互动频次与习惯时段',
  },
  'ip-internal-views': {
    name: '人物别名与身份关联',
    desc: '把同一人的通讯录、别名与相册人物对应起来',
  },
  'ip-views': {
    name: '系统衍生索引',
    desc: '系统维护的本地个人视图与监听订阅',
  },
  'ip-life-events': {
    name: '生活事件记录',
    desc: '系统识别的出行、节日与阶段性生活节点',
  },
  'ip-apple-music': {
    name: '听歌记录',
    desc: '本机同步的 Apple Music 曲目与播放频次',
  },
  'apple-biome-sets': {
    name: '系统行为集',
    desc: '新版 macOS 按领域保存的本地设备记录',
  },
  'apple-contacts': {
    name: '通讯录',
    desc: '本机联系人姓名、生日、公司与联系方式',
  },
  'apple-calendar': {
    name: '日历日程',
    desc: '日程安排、地点、参与者与提醒事项',
  },
  'apple-messages': {
    name: '信息记录',
    desc: '本机短信与 iMessage 元数据（自动过滤验证码）',
  },
  'apple-calls': {
    name: '通话记录',
    desc: '来电与去电时间、时长与通话频率',
  },
  'apple-photos': {
    name: '照片与人物面孔',
    desc: '本机相册人物分组、合影共现与拍摄地点',
  },
};

function localizeStoreName(store: AppleStoreAuditEntry, isEn: boolean): string {
  if (isEn) return store.name;
  const backendZh = (store as AppleStoreAuditEntry & { nameZh?: string }).nameZh;
  return backendZh || STORE_LABELS_ZH[store.id]?.name || store.name;
}

function localizeStoreDesc(store: AppleStoreAuditEntry, isEn: boolean): string {
  if (isEn) {
    return store.plaintextHighlights.length > 0
      ? store.plaintextHighlights.join(', ')
      : store.detail;
  }
  const ext = store as AppleStoreAuditEntry & {
    detailZh?: string;
    plaintextHighlightsZh?: string[];
  };
  if (ext.plaintextHighlightsZh && ext.plaintextHighlightsZh.length > 0) {
    return ext.plaintextHighlightsZh.join('，');
  }
  if (ext.detailZh) return ext.detailZh;
  const base = STORE_LABELS_ZH[store.id]?.desc;
  if (store.status === 'denied') {
    return '尚未获得完全磁盘访问权限，暂无法读取';
  }
  if (store.status === 'absent') {
    return '当前 Mac 上未发现此项本地记录';
  }
  if (base) {
    return store.recordCount > 0 ? `${base}（${store.recordCount.toLocaleString()} 条）` : base;
  }
  return store.recordCount > 0 ? `已读取 ${store.recordCount.toLocaleString()} 条本机记录` : '';
}

function localizeFinding(
  finding: ApplePrivacyAuditFinding,
  audit: ApplePrivacyAuditReport,
  isEn: boolean,
): { title: string; detail: string } {
  if (isEn) {
    return { title: finding.title, detail: finding.detail };
  }
  const ext = finding as ApplePrivacyAuditFinding & { titleZh?: string; detailZh?: string };
  if (ext.titleZh && ext.detailZh) {
    return { title: ext.titleZh, detail: ext.detailZh };
  }
  switch (finding.id) {
    case 'fda-required':
      return {
        title: '部分系统数据尚未授权读取',
        detail: `有 ${audit.summary.storesDenied} 项本机记录需要开启「完全磁盘访问权限」后才能查看。`,
      };
    case 'plaintext-footprint':
      return {
        title: 'macOS 已在本机明文保存大量个人档案',
        detail: `当前有 ${audit.summary.storesReadable} 项系统存储可读，共 ${audit.summary.totalPlaintextRecords.toLocaleString()} 条本地记录，开启本机权限后即可直接查阅。`,
      };
    case 'inferred-kinship':
      return {
        title: '系统已自动推算你的人际亲密关系',
        detail: `系统为 ${audit.summary.inferredRelationsCount.toLocaleString()} 位人物生成了关系推测，你可以在关系图谱中一键确认为事实或忽略噪声。`,
      };
    case 'retracted-archive':
      return {
        title: '已变更或撤回的历史记录仍保留在磁盘中',
        detail: `本机归档中仍保留着 ${audit.summary.retractedFactsCount.toLocaleString()} 条历史图谱变更痕迹，可在人物档案中追溯。`,
      };
    case 'biome-sets-active':
      return {
        title: '检测到新版系统行为数据集',
        detail: `已发现 ${audit.summary.biomeSetsCount} 个本机领域数据集，可在系统图谱轮转时自动补充人物与活动上下文。`,
      };
    default:
      return { title: finding.title, detail: finding.detail };
  }
}

export function ApplePrivacyAuditCard({
  status,
  embedded = false,
  compact = false,
  showConnectAction = true,
  onUpdated,
}: {
  status?: TwinVaultStatusExtended | null;
  embedded?: boolean;
  compact?: boolean;
  showConnectAction?: boolean;
  onUpdated?: (next: TwinVaultStatusExtended) => void;
}) {
  const locale = useLocale();
  const isEn = locale === 'en';
  const { redacted } = useVaultRedact();
  const { audit, loading, error: auditError, refresh } = useApplePrivacyAudit(true, redacted);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const currentMode = getVaultMode(status);
  const isAppleConnected = Boolean(status?.connected && currentMode === 'apple-local');

  async function handleConnectApple() {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError('');
    try {
      const next = await twinVaultApi.updateConfig({ mode: 'apple-local' });
      onUpdated?.(next);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t('启用 Mac 本机记忆失败', 'Failed to enable Mac local memory'),
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDisconnectApple() {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError('');
    try {
      const next = await twinVaultApi.updateConfig({ mode: 'none' });
      onUpdated?.(next);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t('断开本机记忆失败', 'Failed to disconnect local memory'),
      );
    } finally {
      setActionBusy(false);
    }
  }

  const needsFda =
    Boolean(audit?.isMacOS) && (!audit?.fdaLikelyGranted || (audit?.summary.storesDenied ?? 0) > 0);

  const fdaSteps = isEn
    ? audit?.fdaGuidance.steps?.length
      ? audit.fdaGuidance.steps
      : [
          'Open System Settings → Privacy & Security → Full Disk Access.',
          'Enable access for SecondU (or your terminal runtime).',
          'Return here and click Refresh to read local macOS stores.',
        ]
    : [
        '打开「系统设置 → 隐私与安全性 → 完全磁盘访问权限」。',
        '开启 SecondU（或当前运行的终端）权限开关。',
        '返回此处点击刷新，系统将自动以只读方式识别本机数据。',
      ];

  return (
    <section
      className={`vault-audit-panel${embedded ? ' is-embedded' : ''}${compact ? ' is-compact' : ''}`}
      aria-label={t('本机数据隐私自检', 'Local privacy self-audit')}
    >
      <div className="vault-audit-bar-head">
        <div className="vault-audit-bar-title">
          <ShieldCheck aria-hidden="true" />
          <span>{t('本机数据自检', 'Local privacy self-audit')}</span>
          <small>{t('仅本机只读，绝不上传', 'Read-only on this Mac, zero uploads')}</small>
        </div>

        <button
          type="button"
          className="vault-icon-pill"
          style={{ width: 28, height: 28 }}
          aria-label={t('重新扫描本机状态', 'Re-scan local stores')}
          title={t('重新扫描本机状态', 'Re-scan local stores')}
          onClick={() => void refresh()}
          disabled={loading}
        >
          <ArrowRotateCw />
        </button>
      </div>

      <ErrorNotice error={actionError || auditError} />

      {loading && !audit ? (
        <Busy label={t('正在只读检查本机存储状态', 'Checking local macOS stores')} />
      ) : audit ? (
        <>
          {!audit.isMacOS ? (
            <p className="vault-audit-quiet-note">
              {t(
                '当前设备不是 macOS，无法读取苹果本机数据；你仍可接入自己的本地记忆库。',
                `Current platform is ${audit.platform}. Mac Local Snapshot is macOS-only; you can still connect a custom local vault.`,
              )}
            </p>
          ) : (
            <>
              {/* Quiet hairline-separated horizontal stat strip (no heavy gray KPI bricks) */}
              <div
                className="vault-audit-strip"
                aria-label={t('本机数据概览', 'Local data summary')}
              >
                <span className="vault-audit-strip-item">
                  <strong>{audit.summary.namedPeopleCount.toLocaleString()}</strong>
                  <span>{t('位人物', 'people')}</span>
                </span>
                <span className="vault-audit-strip-item">
                  <strong>{audit.summary.crossDeviceInteractionsCount.toLocaleString()}</strong>
                  <span>{t('条跨端互动', 'interactions')}</span>
                </span>
                {audit.summary.totalSizeBytes > 0 && (
                  <span className="vault-audit-strip-item">
                    <strong>{formatBytes(audit.summary.totalSizeBytes)}</strong>
                    <span>{t('本机存档', 'on disk')}</span>
                  </span>
                )}
                <span className="vault-audit-strip-item">
                  <strong>
                    {audit.summary.storesReadable}/{audit.summary.storesTotal}
                  </strong>
                  <span>{t('项可读', 'readable')}</span>
                </span>
              </div>

              {/* Guided FDA hint only when permissions are actually missing */}
              {needsFda && (
                <div className="vault-audit-fda-quiet">
                  <h4>
                    <InfoCircle />
                    <span>
                      {t(
                        '需开启「完全磁盘访问权限」以读取受保护的系统数据',
                        'Grant Full Disk Access to read protected macOS stores',
                      )}
                    </span>
                  </h4>
                  <ol className="vault-audit-fda-steps">
                    {fdaSteps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Single clean disclosure toggle — collapsed by default so screen 1 stays effortless */}
              <div className="vault-audit-disclosure">
                <button
                  type="button"
                  className="vault-audit-disclosure-btn"
                  onClick={() => setDetailsExpanded(prev => !prev)}
                  aria-expanded={detailsExpanded}
                >
                  <span>
                    {detailsExpanded
                      ? t('收起苹果本机已记录的数据明细', 'Hide macOS local data details')
                      : t('查看苹果本机已记录的数据明细', 'Inspect macOS local data details')}
                  </span>
                  <ChevronDown
                    style={{
                      transform: detailsExpanded ? 'rotate(180deg)' : 'none',
                      transition: 'transform 160ms var(--ease-continuity)',
                    }}
                  />
                </button>

                {detailsExpanded && (
                  <div className="vault-audit-details">
                    {audit.findings.length > 0 && (
                      <div className="vault-audit-findings-list">
                        {audit.findings.map(item => {
                          const loc = localizeFinding(item, audit, isEn);
                          return (
                            <div key={item.id} className="vault-audit-finding-line">
                              <strong>{loc.title}</strong>
                              <span>{loc.detail}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="vault-audit-stores">
                      {audit.stores.map(store => (
                        <div key={store.id} className="vault-audit-store-row">
                          <div className="vault-audit-store-main">
                            <div className="vault-audit-store-title">
                              <span
                                className={`vault-audit-store-dot${
                                  store.status === 'readable'
                                    ? ' is-ready'
                                    : store.status === 'denied'
                                      ? ' is-blocked'
                                      : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>{localizeStoreName(store, isEn)}</span>
                            </div>
                            <span className="vault-audit-store-desc">
                              {localizeStoreDesc(store, isEn)}
                            </span>
                          </div>
                          <div className="vault-audit-store-right">
                            {store.status === 'readable' && store.sizeBytes > 0 && (
                              <span className="vault-row-meta">{formatBytes(store.sizeBytes)}</span>
                            )}
                            <span className="vault-mini-badge">
                              {storeStatusLabel(store.status)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {audit.biomeSets.length > 0 && (
                      <div className="vault-audit-biome-line">
                        <span>
                          {t(
                            `已检测 ${audit.biomeSets.length} 个本机系统行为数据集`,
                            `${audit.biomeSets.length} macOS Biome sets detected`,
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {showConnectAction && audit.isMacOS && (
            <div className="vault-audit-actions">
              {isAppleConnected ? (
                <div className="vault-settings-action-group">
                  <span className="vault-provenance-badge is-confirmed">
                    <Check />
                    <span>{t('Mac 本机记忆已开启', 'Mac memory active')}</span>
                  </span>
                  <button
                    type="button"
                    className="vault-pill-btn"
                    onClick={() => void handleDisconnectApple()}
                    disabled={actionBusy}
                  >
                    <Unlink />
                    <span>
                      {actionBusy
                        ? t('正在断开…', 'Disconnecting…')
                        : t('断开本机记忆', 'Disconnect')}
                    </span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="vault-pill-btn is-active"
                  onClick={() => void handleConnectApple()}
                  disabled={actionBusy}
                >
                  <Link />
                  <span>
                    {actionBusy
                      ? t('正在开启…', 'Starting…')
                      : t('立即开启本机记忆', 'Start with Mac memory')}
                  </span>
                </button>
              )}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
