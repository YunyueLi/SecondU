import type { RefObject } from 'react';
import type {
  AgentProfile,
  AgentRoom,
  ApprovalMode,
  Bootstrap,
  ModelConnection,
  Task,
} from '../../shared/contracts';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { ArrowUp, Stop, Document } from '@openai/apps-sdk-ui/components/Icon';
import { ErrorNotice } from '../components';
import { t } from '../i18n';
import { write } from '../api';
import { isTaskActivityRunning } from '../design-system/taskActivityModel';
import { ComposerToolAction } from '../composer/ComposerToolNavigation';
import { ConnectorPicker } from '../connectors/Connectors';
import { ComposerTools, DigitalTwinMode } from '../composer/ComposerTools';
import { ComposerSurface } from '../composer/ComposerSurface';
import { ApprovalPicker, ContextUsage } from '../composer/ExecutionControls';
import { AttachmentDrafts, type useAttachments } from '../composer/attachments';
import { pasteComposerLinks } from '../composer/composerInput';
import { ModelPicker } from '../composer/ModelPicker';
import { VoiceInput } from '../composer/VoiceInput';
import { RoomComposerInput, ReplyReference } from './RoomMentions';
import type { InlineMention } from './mentionQuery';
import type { MessageTarget } from './agentRoomStorage';

export type GroupModelEntry = {
  id: string;
  name: string;
  model: string;
  connectionName: string;
  hasKey: boolean;
  provider?: ModelConnection['provider'];
};

export type AgentRoomComposerProps = {
  mobile: boolean;
  data: Bootstrap;
  room: AgentRoom;
  members: AgentProfile[];
  groupModels?: GroupModelEntry[];
  task?: Task;
  lastTask?: Task;
  workflowReview?: NonNullable<Task['workflowPlans']>[number];
  busy: boolean;
  pending: boolean;
  working: boolean;
  waitingApproval: boolean;
  canContinue: boolean;
  example: boolean;
  contextEnabled: boolean;
  contextLocked: boolean;
  targetingLocked: boolean;
  draft: string;
  visibleError: string;
  composer: RefObject<HTMLTextAreaElement | null>;
  attachments: ReturnType<typeof useAttachments>;
  messageTarget: MessageTarget;
  replyMessage?: AgentRoom['messages'][number];
  messageAuthor: (message: AgentRoom['messages'][number]) => string;
  onRevealMessage: (id: string) => void;
  onSetMessageTarget: (next: MessageTarget) => void;
  onEditDraft: (value: string, chosen?: InlineMention) => void;
  onSend: (asTask?: boolean) => Promise<void>;
  onSetRuntimeConfiguration: (body: {
    digitalTwinEnabled?: boolean;
    connectorIds?: string[];
    mode?: 'demo' | 'live';
    approvalMode?: ApprovalMode | null;
  }) => Promise<void>;
  onChooseDirectConnection: (id: string | undefined) => Promise<boolean | undefined>;
  onShowIdentity: (id: string) => void;
  onAct: (operation: () => Promise<unknown>, roomId?: string) => Promise<boolean | undefined>;
};

export function AgentRoomComposer({
  mobile,
  data,
  room,
  members,
  groupModels,
  task,
  lastTask,
  workflowReview,
  busy,
  pending,
  working,
  waitingApproval,
  canContinue,
  example,
  contextEnabled,
  contextLocked,
  targetingLocked,
  draft,
  visibleError,
  composer,
  attachments,
  messageTarget,
  replyMessage,
  messageAuthor,
  onRevealMessage,
  onSetMessageTarget,
  onEditDraft,
  onSend,
  onSetRuntimeConfiguration,
  onChooseDirectConnection,
  onShowIdentity,
  onAct,
}: AgentRoomComposerProps) {
  const roomApproval = (
    <ApprovalPicker
      value={
        task ? (Object.hasOwn(task, 'approvalMode') ? task.approvalMode : 'ask') : room.approvalMode
      }
      defaultValue={data.executionSettings?.approvalMode}
      onChange={value => {
        void onSetRuntimeConfiguration({ approvalMode: value });
      }}
      disabled={contextLocked}
    />
  );

  const roomComposerAttachments = (
    <>
      <AttachmentDrafts controller={attachments} disabled={busy || waitingApproval} />
      {replyMessage && (
        <ReplyReference
          message={replyMessage}
          author={messageAuthor(replyMessage)}
          onOpen={() => onRevealMessage(replyMessage.id)}
          onClear={
            busy
              ? undefined
              : () => onSetMessageTarget({ ...messageTarget, replyToMessageId: undefined })
          }
        />
      )}
    </>
  );

  const openAsTaskDisabled =
    (!draft.trim() && !attachments.items.length) ||
    attachments.busy ||
    attachments.hasErrors ||
    pending ||
    busy;

  const roomComposerLeading = (
    <div className="composer-leading">
      <ComposerTools
        presentation={mobile ? 'sheet' : 'popover'}
        onAttach={() => attachments.inputRef.current?.click()}
        disabled={busy || waitingApproval}
      >
        <ConnectorPicker
          data={data}
          value={task ? task.connectorIds || [] : room.connectorIds || []}
          onChange={
            contextLocked
              ? undefined
              : ids => {
                  void onSetRuntimeConfiguration({ connectorIds: ids });
                }
          }
          disabled={contextLocked}
        />
        <DigitalTwinMode
          enabled={contextEnabled}
          onChange={
            contextLocked
              ? undefined
              : enabled => {
                  void onSetRuntimeConfiguration({ digitalTwinEnabled: enabled });
                }
          }
          disabled={contextLocked}
        />
        {mobile ? (
          <ComposerToolAction
            icon={<Document />}
            label={t('作为独立任务打开', 'Open as a separate task')}
            onAction={() => void onSend(true)}
            disabled={openAsTaskDisabled}
          />
        ) : (
          <Button
            type="button"
            color="secondary"
            variant="ghost"
            size="sm"
            onClick={() => void onSend(true)}
            disabled={openAsTaskDisabled}
          >
            <Document />
            {t('作为独立任务打开', 'Open as a separate task')}
          </Button>
        )}
        {roomApproval}
      </ComposerTools>
    </div>
  );

  const roomComposerInput = (
    <div className="composer-input">
      <RoomComposerInput
        onPaste={event => {
          if (!attachments.onPaste(event)) pasteComposerLinks(event, draft, onEditDraft);
        }}
        key={room.id}
        inputRef={composer}
        value={draft}
        onChange={onEditDraft}
        members={room.kind === 'group' ? members : []}
        onMention={onEditDraft}
        label={t(`给${room.title}的消息`, `Message ${room.title}`)}
        placeholder={
          canContinue
            ? t('补充要求，继续当前任务', 'Add instructions to continue')
            : t('发送消息', 'Send a message')
        }
        disabled={busy || waitingApproval}
        locked={targetingLocked}
        onSend={() => void onSend()}
      />
    </div>
  );

  const roomComposerTrailing = (
    <div className="composer-trailing">
      <ModelPicker
        presentation={mobile ? 'sheet' : 'menu'}
        example={example}
        settings={data.settings}
        connections={data.modelConnections}
        defaultConnectionId={data.defaultConnectionId}
        connectionId={
          room.kind === 'direct' ? task?.connectionId || members[0]?.connectionId : undefined
        }
        onConnection={room.kind === 'direct' && members[0] ? onChooseDirectConnection : undefined}
        agentModels={groupModels}
        onAgent={id => onShowIdentity(id)}
        mode={task?.mode || room.mode}
        disabled={contextLocked}
        onMode={mode => onSetRuntimeConfiguration({ mode })}
        onSettings={() => {
          location.hash = 'settings/model';
        }}
      />
      <ContextUsage usage={(task || lastTask)?.contextUsage} />
      <VoiceInput
        presentation={mobile ? 'sheet' : 'popover'}
        key={room.id}
        contextKey={`${room.id}:${task?.id || 'new'}`}
        disabled={busy || waitingApproval}
        onTranscript={text => {
          onEditDraft(draft.trim() ? `${draft.trimEnd()}\n${text}` : text);
          requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
        }}
      />
      {working && task ? (
        <Button
          color="primary"
          uniform
          aria-label={t('停止当前任务', 'Stop current task')}
          disabled={busy}
          onClick={() => void onAct(() => write(`/tasks/${task.id}/cancel`))}
        >
          <Stop />
        </Button>
      ) : (
        <Button
          color="primary"
          uniform
          type="submit"
          loading={busy}
          disabled={
            (!draft.trim() && !attachments.items.length) ||
            attachments.busy ||
            attachments.hasErrors ||
            busy ||
            waitingApproval ||
            task?.status === 'queued'
          }
          aria-label={
            canContinue ? t('补充并继续', 'Send and continue') : t('发送消息', 'Send message')
          }
        >
          <ArrowUp />
        </Button>
      )}
    </div>
  );

  return (
    <div className="ag-compose-area" data-workflow-review={!!workflowReview}>
      <div className="ag-compose-column">
        <ErrorNotice error={visibleError} />
        {canContinue && (
          <p className="ag-compose-note">
            {task?.status === 'interrupted'
              ? t(
                  '上一次工作已中断。补充一句话，继续同一项任务。',
                  'The last run was interrupted. Add a message to continue the same task.',
                )
              : t(
                  '助理需要更多信息。补充内容后会继续当前任务。',
                  'The agent needs more information. Add a message to continue this task.',
                )}
          </p>
        )}
        {waitingApproval && (
          <p className="ag-compose-note">
            {workflowReview
              ? t(
                  '确认或修改上方工作流，再继续。',
                  'Confirm or revise the workflow above to continue.',
                )
              : t(
                  '先处理上方的单次批准，再继续这段工作。',
                  'Review the one-time approval above to continue.',
                )}
          </p>
        )}
        {canContinue && (replyMessage || messageTarget.recipientIds.length > 0) && (
          <p className="ag-compose-note">
            {t(
              '收件人与引用已留给下一条新消息，继续当前任务时不会使用。',
              'Recipients and the reply are saved for your next new message, not for continuing this task.',
            )}
          </p>
        )}
        <ComposerSurface
          activity={isTaskActivityRunning(task)}
          mobileSlots={
            mobile
              ? {
                  attachments: roomComposerAttachments,
                  input: roomComposerInput,
                  leading: roomComposerLeading,
                  trailing: roomComposerTrailing,
                }
              : undefined
          }
          compact={
            !draft.includes('\n') && draft.length < 90 && !attachments.items.length && !replyMessage
          }
          className="ag-composer"
          onDragOver={attachments.onDragOver}
          onDrop={event => {
            if (!busy && !waitingApproval) attachments.onDrop(event);
            else event.preventDefault();
          }}
          onSubmit={event => {
            event.preventDefault();
            void onSend();
          }}
        >
          {roomComposerAttachments}
          {roomComposerLeading}
          {roomComposerInput}
          {roomComposerTrailing}
        </ComposerSurface>
      </div>
    </div>
  );
}
