import { useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import {
  ArrowRight,
  Calendar,
  Chat,
  CheckCircle,
  Images,
  Link,
  Sparkles,
  User,
  Users,
} from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultStatus } from '../../../shared/contracts';
import { Dialog } from '../../components';
import { t, useLocale } from '../../i18n';
import { VaultSettingsCard } from './VaultSettingsCard';
import './VaultStyles.css';

export type VaultPlaceholderView =
  'building' | 'self' | 'life' | 'conversations' | 'timeline' | 'photos' | 'relationships';

interface ViewCopy {
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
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
    descZh: '挂载本地记忆库后，统一浏览个人档案、待办近况、聊天记录、时间轴、视觉记忆与关系图谱。',
    descEn:
      'Mount a local memory vault to unify your profile, todos, conversations, timeline, visual memory, and relationships.',
    emptyTitleZh: '连接你的本地记忆库',
    emptyTitleEn: 'Connect your local memory vault',
    emptyDescZh: '指向本地记忆库适配器脚本，所有记录保持在你的设备本机，绝不上传第三方服务。',
    emptyDescEn:
      'Point to a local vault adapter script. Every record remains strictly on your machine.',
    Icon: Sparkles,
  },
  self: {
    titleZh: '个人画像',
    titleEn: 'Profile',
    descZh: '按主题章节阅读你的长期背景、经历、偏好与自我认知档案。',
    descEn: 'Read your long-term background, preferences, and personal profile by section.',
    emptyTitleZh: '尚未挂载个人档案',
    emptyTitleEn: 'No profile vault connected',
    emptyDescZh: '挂载本地记忆库后，这里会直接呈现你的结构化个人档案与章节目录。',
    emptyDescEn: 'Mount your local memory vault to view your structured personal profile here.',
    Icon: User,
  },
  life: {
    titleZh: '待办与近况',
    titleEn: 'Todos & Life',
    descZh: '按分组管理进行中与已完成事项，支持勾选与新增回写到本地记忆库。',
    descEn: 'Manage open and completed items by list with direct local vault write-back.',
    emptyTitleZh: '尚未挂载待办清单',
    emptyTitleEn: 'No todo vault connected',
    emptyDescZh: '挂载本地记忆库后，可在这里按清单浏览、筛选、勾选和新增待办。',
    emptyDescEn: 'Mount your local memory vault to browse, filter, toggle, and add todos here.',
    Icon: CheckCircle,
  },
  conversations: {
    titleZh: '聊天记录',
    titleEn: 'Conversations',
    descZh: '以双浮岛阅读器检索与回看本地消息对话及朋友圈动态。',
    descEn: 'Search and browse local message threads and moments in a split-island reader.',
    emptyTitleZh: '尚未挂载聊天记录库',
    emptyTitleEn: 'No conversation vault connected',
    emptyDescZh: '挂载本地记忆库后，可按联系人、关键词与时间浏览历史对话和朋友圈。',
    emptyDescEn: 'Mount your local memory vault to search and read conversations and moments here.',
    Icon: Chat,
  },
  timeline: {
    titleZh: '时间轴',
    titleEn: 'Timeline',
    descZh: '按日聚合语音录音、活动轨迹、文档更新与每日精选照片。',
    descEn: 'Aggregate voice episodes, daily activities, documents, and photos day by day.',
    emptyTitleZh: '尚未挂载记忆时间轴',
    emptyTitleEn: 'No timeline vault connected',
    emptyDescZh: '挂载本地记忆库后，每天的语音、活动与影像会自动汇成连续时间轴。',
    emptyDescEn: 'Mount your local memory vault to see daily voice, activity, and photo feeds.',
    Icon: Calendar,
  },
  photos: {
    titleZh: '视觉记忆',
    titleEn: 'Visual Memory',
    descZh: '按年、月、日、人物、3D/2D 地点地图与语义搜索浏览相册记忆。',
    descEn: 'Explore photos by years, months, people, 3D/2D places atlas, and semantic search.',
    emptyTitleZh: '尚未挂载视觉记忆库',
    emptyTitleEn: 'No photo vault connected',
    emptyDescZh: '挂载本地记忆库或 Immich 相册后，即可浏览完整视觉记忆与地点足迹。',
    emptyDescEn: 'Mount your local memory vault or Immich library to explore your visual memory.',
    Icon: Images,
  },
  relationships: {
    titleZh: '关系图谱',
    titleEn: 'Relationships',
    descZh: '按人物档案、交互频次与拼音检索浏览你的人际关系网络。',
    descEn: 'Explore people dossiers, interaction history, and your relationship network.',
    emptyTitleZh: '尚未挂载人物与关系库',
    emptyTitleEn: 'No people vault connected',
    emptyDescZh: '挂载本地记忆库后，这里会展示人物图谱、档案详情与往来线索。',
    emptyDescEn: 'Mount your local memory vault to explore people dossiers and network graphs.',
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
  status: TwinVaultStatus | null;
  onRefreshStatus: () => void;
}) {
  useLocale();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const copy = VIEW_COPY[view] || VIEW_COPY.building;
  const Icon = copy.Icon;
  const isHub = view === 'building';

  return (
    <div className="vault-page">
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{t(copy.titleZh, copy.titleEn)}</h1>
          <span className="vault-topbar-meta">
            {t('未挂载本地记忆库', 'Local vault not connected')}
          </span>
        </div>
        {!isHub && (
          <div className="vault-topbar-right">
            <Button
              color="primary"
              variant="solid"
              size="sm"
              pill
              onClick={() => setSettingsOpen(true)}
            >
              <Link />
              {t('挂载记忆库', 'Connect vault')}
            </Button>
          </div>
        )}
      </header>

      <div className="vault-connect-stage">
        <div className="vault-connect-hero">
          <span className="vault-connect-icon" aria-hidden="true">
            <Icon />
          </span>
          <h2>{t(copy.emptyTitleZh, copy.emptyTitleEn)}</h2>
          <p>{t(copy.emptyDescZh, copy.emptyDescEn)}</p>
          {!isHub && (
            <div className="vault-connect-actions">
              <Button
                color="primary"
                variant="solid"
                size="md"
                pill
                onClick={() => setSettingsOpen(true)}
              >
                <Link />
                {t('立即挂载本地记忆库', 'Connect local vault')}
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
                {t('前往分身建设', 'Open Twin setup')}
                <ArrowRight />
              </Button>
            </div>
          )}
        </div>

        {isHub && (
          <>
            <VaultSettingsCard
              status={status}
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
          </>
        )}
      </div>

      {settingsOpen && (
        <Dialog
          title={t('挂载本地记忆库', 'Connect local memory vault')}
          onClose={() => setSettingsOpen(false)}
        >
          <VaultSettingsCard
            status={status}
            embedded
            onUpdated={next => {
              onRefreshStatus();
              if (next.connected) setSettingsOpen(false);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
