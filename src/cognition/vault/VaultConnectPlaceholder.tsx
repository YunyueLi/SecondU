import { useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import {
  ArrowRight,
  Calendar,
  Chat,
  CheckCircle,
  Desktop,
  Images,
  Link,
  ShieldCheck,
  Sparkles,
  User,
  Users,
} from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultStatusExtended } from '../../../shared/twin-vault-apple';
import { Dialog, ErrorNotice } from '../../components';
import { t, useLocale } from '../../i18n';
import { ApplePrivacyAuditCard } from './ApplePrivacyAuditCard';
import { twinVaultApi } from './useTwinVault';
import { VaultRedactToggle } from './VaultRedactContext';
import { VaultSettingsCard } from './VaultSettingsCard';
import './VaultStyles.css';

export type VaultPlaceholderView =
  'building' | 'self' | 'life' | 'conversations' | 'timeline' | 'photos' | 'relationships';

interface ViewCopy {
  titleZh: string;
  titleEn: string;
  emptyTitleZh: string;
  emptyTitleEn: string;
  emptyDescZh: string;
  emptyDescEn: string;
  Icon: typeof Sparkles;
}

const VIEW_COPY: Record<VaultPlaceholderView, ViewCopy> = {
  building: {
    titleZh: '分身建设',
    titleEn: 'Twin setup',
    emptyTitleZh: '开启你的本地数字分身',
    emptyTitleEn: 'Start your local digital twin',
    emptyDescZh: '全部资料仅在本机只读处理，绝不上传云端。',
    emptyDescEn: 'Read-only on this Mac. Zero cloud uploads.',
    Icon: Sparkles,
  },
  self: {
    titleZh: '个人画像',
    titleEn: 'Profile',
    emptyTitleZh: '尚未开启个人画像',
    emptyTitleEn: 'No profile vault connected',
    emptyDescZh: '开启 Mac 本机记忆或接入自有本地库，即可按章节阅读你的个人档案。',
    emptyDescEn:
      'Start with Mac local memory or connect your own local vault to view your profile.',
    Icon: User,
  },
  life: {
    titleZh: '待办与近况',
    titleEn: 'Todos & Life',
    emptyTitleZh: '尚未开启待办与近况',
    emptyTitleEn: 'No todo vault connected',
    emptyDescZh: '开启 Mac 本机记忆或接入自有本地库，集中管理日程与待办事项。',
    emptyDescEn:
      'Start with Mac local memory or connect a local vault to manage todos and schedule.',
    Icon: CheckCircle,
  },
  conversations: {
    titleZh: '聊天记录',
    titleEn: 'Conversations',
    emptyTitleZh: '尚未开启聊天记录',
    emptyTitleEn: 'No conversation vault connected',
    emptyDescZh: '开启 Mac 本机记忆即可只读回看本机消息与通话互动，或接入自有聊天库。',
    emptyDescEn:
      'Start with Mac local memory for read-only messages & calls, or connect a custom vault.',
    Icon: Chat,
  },
  timeline: {
    titleZh: '时间轴',
    titleEn: 'Timeline',
    emptyTitleZh: '尚未开启记忆时间轴',
    emptyTitleEn: 'No timeline vault connected',
    emptyDescZh: '开启 Mac 本机记忆即可按日串联日程、听歌、照片与跨端节奏。',
    emptyDescEn: 'Start with Mac local memory to unite daily schedules, music, photos, and rhythm.',
    Icon: Calendar,
  },
  photos: {
    titleZh: '视觉记忆',
    titleEn: 'Visual Memory',
    emptyTitleZh: '尚未开启视觉记忆',
    emptyTitleEn: 'No photo vault connected',
    emptyDescZh: '开启 Mac 本机记忆即可按人物、时间与足迹浏览本机相册，或接入自有相册库。',
    emptyDescEn: 'Start with Mac local memory to browse photos by people, time, and places.',
    Icon: Images,
  },
  relationships: {
    titleZh: '关系图谱',
    titleEn: 'Relationships',
    emptyTitleZh: '尚未开启关系图谱',
    emptyTitleEn: 'No people vault connected',
    emptyDescZh: '30 秒即可基于本机通讯录、合影与互动脉络点亮关系星图，并区分推测与确认事实。',
    emptyDescEn:
      'Light up your relationship graph in 30 seconds with provenance and shared circles.',
    Icon: Users,
  },
};

const MODULE_PREVIEW = [
  { id: 'self', zh: '个人画像', en: 'Profile', Icon: User },
  { id: 'life', zh: '待办与近况', en: 'Todos', Icon: CheckCircle },
  { id: 'conversations', zh: '聊天记录', en: 'Chats', Icon: Chat },
  { id: 'timeline', zh: '时间轴', en: 'Timeline', Icon: Calendar },
  { id: 'photos', zh: '视觉记忆', en: 'Photos', Icon: Images },
  { id: 'relationships', zh: '关系图谱', en: 'Relationships', Icon: Users },
] as const;

export function VaultConnectPlaceholder({
  view,
  status,
  onRefreshStatus,
}: {
  view: VaultPlaceholderView;
  status: TwinVaultStatusExtended | null;
  onRefreshStatus: () => void;
}) {
  useLocale();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [quickConnecting, setQuickConnecting] = useState(false);
  const [quickError, setQuickError] = useState('');
  const copy = VIEW_COPY[view] || VIEW_COPY.building;
  const Icon = copy.Icon;
  const isHub = view === 'building';

  async function handleQuickConnectApple() {
    if (quickConnecting) return;
    setQuickConnecting(true);
    setQuickError('');
    try {
      await twinVaultApi.updateConfig({ mode: 'apple-local' });
      onRefreshStatus();
    } catch (err) {
      setQuickError(
        err instanceof Error
          ? err.message
          : t('开启 Mac 本机记忆失败', 'Failed to start Mac local memory'),
      );
    } finally {
      setQuickConnecting(false);
    }
  }

  return (
    <div className="vault-page">
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{t(copy.titleZh, copy.titleEn)}</h1>
          <span className="vault-topbar-meta">{t('本机就绪', 'Ready on this Mac')}</span>
        </div>
        <div className="vault-topbar-right">
          <VaultRedactToggle compact />
          {!isHub && (
            <>
              <button type="button" className="vault-pill-btn" onClick={() => setAuditOpen(true)}>
                <ShieldCheck />
                <span>{t('本机自检', 'Self-audit')}</span>
              </button>
              <Button
                color="primary"
                variant="solid"
                size="sm"
                pill
                disabled={quickConnecting}
                onClick={() => void handleQuickConnectApple()}
              >
                <Sparkles />
                {quickConnecting
                  ? t('正在开启…', 'Starting…')
                  : t('开启本机记忆', 'Start Mac memory')}
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="vault-connect-stage is-minimal">
        {/* Clean, airy editorial hero — zero badge clutter */}
        <div className="vault-connect-hero is-minimal">
          <span className="vault-connect-icon" aria-hidden="true">
            <Icon />
          </span>
          <h2>{t(copy.emptyTitleZh, copy.emptyTitleEn)}</h2>
          <p>{t(copy.emptyDescZh, copy.emptyDescEn)}</p>
          <ErrorNotice error={quickError || status?.error} />

          {!isHub && (
            <div className="vault-connect-actions">
              <Button
                color="primary"
                variant="solid"
                size="md"
                pill
                disabled={quickConnecting}
                onClick={() => void handleQuickConnectApple()}
              >
                <Sparkles />
                {quickConnecting
                  ? t('正在开启…', 'Starting…')
                  : t('立即开启本机记忆', 'Start with Mac memory')}
              </Button>
              <Button
                color="secondary"
                variant="outline"
                size="md"
                pill
                onClick={() => setSettingsOpen(true)}
              >
                <Link />
                {t('选择本地库', 'Choose local vault')}
              </Button>
              <Button
                color="secondary"
                variant="ghost"
                size="md"
                pill
                onClick={() => {
                  location.hash = 'building';
                }}
              >
                {t('前往分身建设', 'Twin setup')}
                <ArrowRight />
              </Button>
            </div>
          )}
        </div>

        {/* Above-the-fold Two Clean Choices + Collapsible Privacy Self-Audit */}
        {isHub && (
          <div className="vault-coldstart-column">
            <div className="vault-choice-grid">
              <div className="vault-choice-card is-primary">
                <div className="vault-choice-head">
                  <h3>
                    <Sparkles aria-hidden="true" />
                    <span>{t('Mac 本机快速开启', 'Quick Start on Mac')}</span>
                  </h3>
                  <span className="vault-choice-tag">{t('推荐', 'Recommended')}</span>
                </div>
                <p>
                  {t(
                    '直接读取通讯录、日历、相册与互动记录，30 秒生成初始分身。',
                    'Read Contacts, Calendar, Photos, and interactions to build your twin in 30 seconds.',
                  )}
                </p>
                <div className="vault-choice-cta">
                  <Button
                    color="primary"
                    variant="solid"
                    size="md"
                    pill
                    disabled={quickConnecting}
                    onClick={() => void handleQuickConnectApple()}
                  >
                    {quickConnecting
                      ? t('正在开启本机记忆…', 'Starting Mac memory…')
                      : t('立即开启本机记忆', 'Start with Mac memory')}
                  </Button>
                </div>
              </div>

              <div className="vault-choice-card">
                <div className="vault-choice-head">
                  <h3>
                    <Desktop aria-hidden="true" />
                    <span>{t('接入自有记忆库', 'Connect Local Vault')}</span>
                  </h3>
                </div>
                <p>
                  {t(
                    '连接你已有的个人档案与本地目录，支持待办勾选与语音标注回写。',
                    'Connect your existing personal archive and local directory with write-back support.',
                  )}
                </p>
                <div className="vault-choice-cta">
                  <Button
                    color="secondary"
                    variant="outline"
                    size="md"
                    pill
                    onClick={() => setSettingsOpen(true)}
                  >
                    {t('选择本地库', 'Choose local vault')}
                  </Button>
                </div>
              </div>
            </div>

            {/* Quiet collapsible Privacy Audit Strip right below — no heavy boxes */}
            <ApplePrivacyAuditCard
              status={status}
              compact
              showConnectAction={false}
              onUpdated={() => {
                onRefreshStatus();
              }}
            />

            <div
              className="vault-connect-modules"
              aria-label={t('已支持的数字分身模块', 'Supported digital twin modules')}
            >
              {MODULE_PREVIEW.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="vault-connect-module-pill"
                  onClick={() => {
                    location.hash = item.id;
                  }}
                >
                  <item.Icon />
                  <span>{t(item.zh, item.en)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {settingsOpen && (
        <Dialog
          title={t('接入自有本地记忆库', 'Connect local memory vault')}
          onClose={() => setSettingsOpen(false)}
        >
          <VaultSettingsCard
            status={status}
            embedded
            initialTab="custom"
            onUpdated={next => {
              onRefreshStatus();
              if (next.connected) setSettingsOpen(false);
            }}
          />
        </Dialog>
      )}

      {auditOpen && (
        <Dialog
          title={t('本机数据隐私自检', 'Local privacy self-audit')}
          onClose={() => setAuditOpen(false)}
        >
          <ApplePrivacyAuditCard
            status={status}
            embedded
            onUpdated={next => {
              onRefreshStatus();
              if (next.connected) setAuditOpen(false);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
