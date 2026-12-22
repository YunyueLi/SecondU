import type { RefObject } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import {
  ArrowRight,
  ArrowUp,
  Check,
  CloseBold,
  Paperclip,
} from '@openai/apps-sdk-ui/components/Icon';
import type { Bootstrap, Source } from '../../shared/contracts';
import type { CapturePurpose } from '../../shared/twin-building';
import { AttachmentDrafts, type useAttachments } from '../composer/attachments';
import { previewableVideo } from '../composer/attachmentState';
import { t } from '../i18n';
import { MemoryImport } from './MemoryImport';
import { ConversationFileImport } from './ConversationFileImport';
import { SourceDetail } from './SourceDetail';
import { SourceTextImport } from './SourceImport';
import { SourceMediaImport } from './SourceMediaImport';

export function TwinCaptureEntryPanel({
  composer,
  attachments,
  text,
  purpose,
  busy,
  demo,
  canProcess,
  modelConfigured,
  onChangeText,
  onChangePurpose,
  onClose,
  onSave,
}: {
  composer: RefObject<HTMLTextAreaElement | null>;
  attachments: ReturnType<typeof useAttachments>;
  text: string;
  purpose: CapturePurpose;
  busy: string;
  demo: boolean;
  canProcess: boolean;
  modelConfigured: boolean;
  onChangeText: (value: string) => void;
  onChangePurpose: (value: CapturePurpose) => void;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  return (
    <section className="twin-entry-panel" aria-label={t('添加资料', 'Add source')}>
      <div className="twin-entry-panel-heading">
        <h2>{t('添加个人资料', 'Add personal context')}</h2>
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('关闭面板', 'Close panel')}
          onClick={onClose}
        >
          <CloseBold />
        </Button>
      </div>
      <div className="twin-capture-area">
        <form
          className="twin-capture-composer"
          onSubmit={event => {
            event.preventDefault();
            void onSave();
          }}
          onDragOver={attachments.onDragOver}
          onDrop={event => {
            if (!busy) attachments.onDrop(event);
            else event.preventDefault();
          }}
        >
          <AttachmentDrafts controller={attachments} disabled={!!busy} />
          <Textarea
            ref={composer}
            variant="soft"
            rows={3}
            maxRows={9}
            autoResize
            aria-label={t('输入资料内容', 'Source content')}
            placeholder={t(
              '输入或粘贴背景信息、笔记或近期变化…',
              'Enter or paste background notes or recent updates…',
            )}
            value={text}
            disabled={!!busy}
            onChange={event => onChangeText(event.target.value)}
            onPaste={event => {
              if (!busy) attachments.onPaste(event);
            }}
          />
          <div className="twin-capture-toolbar">
            <Button
              type="button"
              color="secondary"
              variant="ghost"
              size="sm"
              disabled={!!busy}
              onClick={() => attachments.inputRef.current?.click()}
            >
              <Paperclip />
              {t('图片或文件', 'Photo or file')}
            </Button>
            <Button
              type="submit"
              color="primary"
              size="md"
              loading={busy === 'capture'}
              disabled={
                !!busy ||
                demo ||
                (!text.trim() && !attachments.attachmentIds.length) ||
                attachments.busy ||
                attachments.hasErrors
              }
            >
              {canProcess ? t('保存并分析', 'Save and analyze') : t('保存资料', 'Save source')}
              <ArrowUp />
            </Button>
          </div>
        </form>
        <div
          className="twin-capture-purpose"
          role="group"
          aria-label={t('使用范围', 'Usage scope')}
        >
          <button
            type="button"
            aria-pressed={purpose === 'personal'}
            onClick={() => onChangePurpose('personal')}
            disabled={!!busy}
          >
            {purpose === 'personal' && <Check />}
            {t('更新个人画像', 'Update profile')}
          </button>
          <button
            type="button"
            aria-pressed={purpose === 'session'}
            onClick={() => onChangePurpose('session')}
            disabled={!!busy}
          >
            {purpose === 'session' && <Check />}
            {t('仅限本次使用', 'This session only')}
          </button>
        </div>
        <p className="twin-capture-footnote">
          {purpose === 'personal'
            ? t(
                '提取结果经你确认后写入个人画像。',
                'Extracted items are added to your profile after confirmation.',
              )
            : t(
                '仅保留本次分析记录，作为临时上下文使用。',
                'Kept for this session as temporary context.',
              )}
        </p>
        {demo ? (
          <p className="twin-capture-footnote">
            {t(
              '切换到个人空间后可保存并分析资料。',
              'Switch to your personal space to save and analyze sources.',
            )}{' '}
            <a href={`${location.pathname}?space=personal#building`}>
              {t('进入个人空间', 'Open personal space')}
            </a>
          </p>
        ) : (
          !canProcess && (
            <div className="twin-model-entry">
              <span>
                {!modelConfigured
                  ? t(
                      '可先保存资料，连接模型后即可开始分析。',
                      'Save now and connect a model to analyze.',
                    )
                  : t(
                      '启用本机运行环境后即可分析资料。',
                      'Enable the local runtime to analyze sources.',
                    )}
              </span>
              <a href={!modelConfigured ? '#settings/model' : '#settings/computer'}>
                {!modelConfigured
                  ? t('连接模型', 'Connect model')
                  : t('查看运行环境', 'Open runtime settings')}
                <ArrowRight />
              </a>
            </div>
          )
        )}
      </div>
    </section>
  );
}

function SourceAction({
  source,
  attachments,
  alreadyCaptured,
  canProcess,
  disabled,
  onExplore,
}: {
  source: Source;
  attachments: NonNullable<Bootstrap['attachments']>;
  alreadyCaptured: boolean;
  canProcess: boolean;
  disabled: boolean;
  onExplore: () => void;
}) {
  if (alreadyCaptured) return null;
  const originals = attachments.filter(item => source.attachmentIds?.includes(item.id));
  if (originals.some(item => previewableVideo(item.mime)))
    return (
      <span className="source-detail-note">
        {t(
          '视频已保存，暂不支持视频内容解析。',
          'Video saved. Video content analysis is not supported yet.',
        )}
      </span>
    );
  if (originals.some(item => item.size > 8 * 1024 * 1024))
    return (
      <span className="source-detail-note">
        {t(
          '原件已保存，单份分析附件上限为 8 MiB。',
          'Original saved. Analysis supports attachments up to 8 MiB.',
        )}
      </span>
    );
  return (
    <div>
      {canProcess ? (
        <Button color="primary" disabled={disabled} onClick={onExplore}>
          {t('分析此资料', 'Analyze source')}
          <ArrowRight />
        </Button>
      ) : (
        <a href="#settings/model">
          {t('连接模型以分析', 'Connect a model to analyze')}
          <ArrowRight />
        </a>
      )}
    </div>
  );
}

export function TwinImportModals({
  data,
  profileHref,
  importMode,
  selectedSource,
  alreadyCaptured,
  canProcess,
  busy,
  onCloseImport,
  onCloseSource,
  onRefresh,
  onReadSource,
  onCreateTask,
  onNotice,
  onExploreSource,
}: {
  data: Bootstrap;
  profileHref: string;
  importMode: 'chat' | 'memory' | 'text' | 'media' | null;
  selectedSource?: Source;
  alreadyCaptured: boolean;
  canProcess: boolean;
  busy: boolean;
  onCloseImport: () => void;
  onCloseSource: () => void;
  onRefresh: () => Promise<void>;
  onReadSource: (id: string) => void;
  onCreateTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
  ) => void | Promise<void>;
  onNotice: (message: string) => void;
  onExploreSource: (source: Source) => void;
}) {
  return (
    <>
      {importMode === 'text' && (
        <SourceTextImport
          onClose={onCloseImport}
          onRefresh={onRefresh}
          onImported={source => onReadSource(source.id)}
        />
      )}
      {importMode === 'media' && (
        <SourceMediaImport
          onClose={onCloseImport}
          onRefresh={onRefresh}
          onImported={source => onReadSource(source.id)}
        />
      )}
      {importMode === 'memory' && (
        <MemoryImport onClose={onCloseImport} onRefresh={onRefresh} onPrepareTask={onCreateTask} />
      )}
      {importMode === 'chat' && (
        <ConversationFileImport
          onClose={onCloseImport}
          onSaved={onRefresh}
          onImported={() =>
            onNotice(
              t(
                '聊天原文已保存到同一资料库。',
                'Original conversations are saved in your library.',
              ),
            )
          }
        />
      )}
      {selectedSource && (
        <SourceDetail
          source={selectedSource}
          attachments={data.attachments}
          facts={data.facts}
          onClose={onCloseSource}
          action={
            data.profile.demo ? (
              <ButtonLink as="a" href={profileHref} color="primary">
                {t('查看个人画像', 'View personal profile')}
                <ArrowRight />
              </ButtonLink>
            ) : (
              <SourceAction
                source={selectedSource}
                attachments={data.attachments || []}
                alreadyCaptured={alreadyCaptured}
                canProcess={canProcess}
                disabled={busy}
                onExplore={() => onExploreSource(selectedSource)}
              />
            )
          }
        />
      )}
    </>
  );
}
