import type { Bootstrap, Source } from '../../shared/contracts';
import type { TwinBuildingSnapshot, TwinCandidate, TwinCapture } from '../../shared/twin-building';
import { t } from '../i18n';
import type { MaterialGalleryItem } from './MaterialGallery';

export const emptySnapshot: TwinBuildingSnapshot = {
  captures: [],
  suggestions: [],
  changes: [],
  proactive: { enabled: false, revision: 1, updatedAt: '' },
};

export const captureLabel = (capture: TwinCapture) =>
  ({
    queued: t('待处理', 'Queued'),
    running: t('正在分析', 'Analyzing'),
    review: t('待确认', 'Pending review'),
    completed: t('已确认', 'Reviewed'),
    failed: t('处理失败', 'Processing failed'),
  })[capture.status];

export const candidateText = (candidate: TwinCandidate) =>
  'statement' in candidate.value
    ? candidate.value.statement
    : 'name' in candidate.value
      ? candidate.value.name
      : candidate.value.title;

export const candidateKind = (candidate: TwinCandidate) =>
  ({
    fact: t('个人画像', 'Profile'),
    person: t('相关人物', 'Person'),
    event: t('事件记录', 'Event'),
  })[candidate.kind];

export const reviewLabel = (status: TwinCandidate['status']) =>
  ({
    pending: t('待确认', 'Pending'),
    accepted: t('已确认', 'Confirmed'),
    corrected: t('已修订', 'Revised'),
    rejected: t('未采用', 'Dismissed'),
  })[status];

export function buildTwinGalleryItems(data: Bootstrap): MaterialGalleryItem[] {
  const mediaIds = new Set(
    (data.attachments || [])
      .filter(item => item.mime.startsWith('image/') || item.mime.startsWith('video/'))
      .map(item => item.id),
  );
  const hasMedia = (source: Source) => source.attachmentIds?.some(id => mediaIds.has(id)) === true;
  const added = (value: boolean): MaterialGalleryItem['availability'] =>
    value ? 'material' : undefined;
  return [
    {
      id: 'sources',
      title: t('已有资料', 'Existing sources'),
      description: t(
        '浏览资料库中的已有文件与原文。',
        'Browse saved files and original records in your library.',
      ),
      kind: 'sources',
      availability: added(data.sources.length > 0),
    },
    {
      id: 'text',
      title: t('文字与笔记', 'Text and notes'),
      description: t('导入文本文件或粘贴笔记内容。', 'Import a text file or paste notes.'),
      kind: 'text',
      availability: added(
        data.sources.some(
          source =>
            (source.kind === 'note' || source.kind === 'document') &&
            !source.memoryImport &&
            !hasMedia(source),
        ),
      ),
    },
    {
      id: 'media',
      title: t('相册', 'Photos and videos'),
      description: t('导入照片、截图或视频文件。', 'Import photos, screenshots, and videos.'),
      kind: 'media',
      availability: added(data.sources.some(hasMedia)),
    },
    {
      id: 'chat',
      title: t('聊天记录', 'Conversations'),
      description: t('导入外部聊天记录并预览内容。', 'Import and preview exported chat records.'),
      kind: 'conversation',
      availability: added(
        data.sources.some(source => source.kind === 'conversation') ||
          data.conversations.length > 0,
      ),
    },
    {
      id: 'memory',
      title: t('已有记忆', 'Existing memory'),
      description: t(
        '导入已整理的背景与偏好，确认后启用。',
        'Import existing background and preferences for review.',
      ),
      kind: 'memory',
      availability: added(data.sources.some(source => !!source.memoryImport)),
    },
    {
      id: 'connector',
      title: t('连接资料', 'Connections'),
      description: t(
        '管理外部数据源与通信连接。',
        'Manage connected data sources and messaging tools.',
      ),
      kind: 'connector',
      availability: (data.connectors || []).some(item => item.enabled && item.status === 'ready')
        ? 'connected'
        : undefined,
    },
    {
      id: 'write',
      title: t('手动输入', 'Manual entry'),
      description: t(
        '记录个人经历、偏好或近期变化。',
        'Add personal background, preferences, or recent updates.',
      ),
      kind: 'write',
    },
  ];
}
