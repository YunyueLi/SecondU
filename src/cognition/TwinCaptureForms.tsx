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
    <section className="twin-entry-panel" aria-label={t('添加材料', 'Add material')}>
      <div className="twin-entry-panel-heading">
        <h2>{t('最近，有什么想让我知道的？', 'What would you like me to know?')}</h2>
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('收起接入面板', 'Close entry panel')}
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
            aria-label={t('想让 SecondU 了解的材料', 'Material for SecondU')}
            placeholder={t(
              '写下或粘贴一段经历、想法……',
              'Write or paste an experience or thought…',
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
              {canProcess ? t('交给 SecondU', 'Bring to SecondU') : t('保存材料', 'Save material')}
              <ArrowUp />
            </Button>
          </div>
        </form>
        <div
          className="twin-capture-purpose"
          role="group"
          aria-label={t('材料用途', 'How to use this material')}
        >
          <button
            type="button"
            aria-pressed={purpose === 'personal'}
            onClick={() => onChangePurpose('personal')}
            disabled={!!busy}
          >
            {purpose === 'personal' && <Check />}
            {t('用于了解我', 'Help understand me')}
          </button>
          <button
            type="button"
            aria-pressed={purpose === 'session'}
            onClick={() => onChangePurpose('session')}
            disabled={!!busy}
          >
            {purpose === 'session' && <Check />}
            {t('只用于这次', 'Only this time')}
          </button>
        </div>
        <p className="twin-capture-footnote">
          {purpose === 'personal'
            ? t(
                '新的理解先交给你确认，再进入个人画像。',
                'New understanding goes to you for review before joining your profile.',
              )
            : t(
                '保留这次材料和审阅，不加入长期个人画像。',
                'Keep this material and review without adding it to your personal profile.',
              )}
        </p>
        {demo ? (
          <p className="twin-capture-footnote">
            {t(
              '进入个人空间后，可以保存这些经历并开始理解。',
              'Enter your personal space to save these experiences and begin understanding.',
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
                      '材料可以先存下，连接模型后开始理解。',
                      'Save now and connect a model when you are ready.',
                    )
                  : t(
                      '启用本机运行环境后，即可处理材料。',
                      'Enable the local runtime to process your material.',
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
          '视频原件已保存，暂不支持视频理解。',
          'The original video is saved. Video understanding is not yet supported.',
        )}
      </span>
    );
  if (originals.some(item => item.size > 8 * 1024 * 1024))
    return (
      <span className="source-detail-note">
        {t(
          '原件已保存。用于理解的单份附件需小于 8 MiB。',
          'Originals are saved. Each attachment for understanding must be at most 8 MiB.',
        )}
      </span>
    );
  return (
    <div>
      {canProcess ? (
        <Button color="primary" disabled={disabled} onClick={onExplore}>
          {t('从这份材料继续了解', 'Explore this material')}
          <ArrowRight />
        </Button>
      ) : (
        <a href="#settings/model">
          {t('连接模型后探索这份材料', 'Connect a model to explore this material')}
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
