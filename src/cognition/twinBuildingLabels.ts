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
    queued: t('已保存，等待处理', 'Saved, ready to process'),
    running: t('正在理解这份材料', 'Working through this material'),
    review: t('有理解想和你确认', 'Ready for your review'),
    completed: t('已完成审阅', 'Reviewed'),
    failed: t('处理未完成', 'Processing interrupted'),
  })[capture.status];

export const candidateText = (candidate: TwinCandidate) =>
  'statement' in candidate.value
    ? candidate.value.statement
    : 'name' in candidate.value
      ? candidate.value.name
      : candidate.value.title;

export const candidateKind = (candidate: TwinCandidate) =>
  ({
    fact: t('关于你', 'About you'),
    person: t('与你有关的人', 'A person in your life'),
    event: t('一段经历', 'An experience'),
  })[candidate.kind];

export const reviewLabel = (status: TwinCandidate['status']) =>
  ({
    pending: t('待你确认', 'Awaiting your review'),
    accepted: t('已确认', 'Confirmed'),
    corrected: t('已按你的表述修订', 'Corrected by you'),
    rejected: t('未采用', 'Not adopted'),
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
        '从同一资料库继续，保留每份原文。',
        'Continue from your library, with every original preserved.',
      ),
      kind: 'sources',
      availability: added(data.sources.length > 0),
    },
    {
      id: 'text',
      title: t('文字与笔记', 'Text and notes'),
      description: t('导入文字文件，或粘贴一段笔记。', 'Import a text file or paste a note.'),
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
      description: t(
        '保存真实照片、截图与视频原件。',
        'Save original photos, screenshots and videos.',
      ),
      kind: 'media',
      availability: added(data.sources.some(hasMedia)),
    },
    {
      id: 'chat',
      title: t('聊天记录', 'Conversations'),
      description: t(
        '导入已有聊天，先预览，再保存。',
        'Preview exported conversations before saving.',
      ),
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
        '带入背景与偏好，由你核对后采用。',
        'Bring existing context and review what to keep.',
      ),
      kind: 'memory',
      availability: added(data.sources.some(source => !!source.memoryImport)),
    },
    {
      id: 'connector',
      title: t('连接资料', 'Connect sources'),
      description: t(
        '管理已连接的资料与通信工具。',
        'Manage connected sources and messaging tools.',
      ),
      kind: 'connector',
      availability: (data.connectors || []).some(item => item.enabled && item.status === 'ready')
        ? 'connected'
        : undefined,
    },
    {
      id: 'write',
      title: t('说说自己', 'Tell me about you'),
      description: t(
        '留下一段经历、想法，或最近的变化。',
        'Share an experience, a thought or a recent change.',
      ),
      kind: 'write',
    },
  ];
}
