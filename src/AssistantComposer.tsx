import { type RefObject } from 'react';
import type { ApprovalMode, Bootstrap, Project, Task } from '../shared/contracts';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { ArrowUp, Stop } from '@openai/apps-sdk-ui/components/Icon';
import { isTaskActivityRunning } from './design-system/taskActivityModel';
import { SetupHint } from './design-system/SetupHint';
import { ExampleExecutionNotice } from './ExampleExecutionNotice';
import { ConnectorPicker } from './connectors/Connectors';
import { ComposerTools, DigitalTwinMode, ComposerContextBar } from './composer/ComposerTools';
import { AttachmentDrafts, type useAttachments } from './composer/attachments';
import { pasteComposerLinks } from './composer/composerInput';
import { ComputerContext } from './composer/ComputerContext';
import { ComposerSurface } from './composer/ComposerSurface';
import { ApprovalPicker, ContextUsage } from './composer/ExecutionControls';
import { ModelPicker } from './composer/ModelPicker';
import { VoiceInput } from './composer/VoiceInput';
import { ProjectPicker } from './ProjectPicker';
import { shouldSend } from './appearance';
import { ErrorNotice } from './components';
import { t } from './i18n';

export type AgentModelSummary = {
  id: string;
  name: string;
  model: string;
  connectionName: string;
  hasKey: boolean;
};

type AssistantComposerProps = {
  data: Bootstrap;
  task?: Task;
  taskId?: string;
  project?: Project;
  projectId?: string;
  mobile: boolean;
  connected: boolean;
  example: boolean;
  exampleRevision: boolean;
  working: boolean;
  busy: boolean;
  controlsLocked: boolean;
  modelReady: boolean;
  configurationMissing: boolean;
  prompt: string;
  error: string;
  exampleNotice: boolean;
  connectorIds: string[];
  digitalTwinEnabled: boolean;
  approvalMode: ApprovalMode | null;
  currentMode: 'demo' | 'live';
  currentConnectionId?: string;
  agentModels: AgentModelSummary[];
  attachments: ReturnType<typeof useAttachments>;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onDismissExampleNotice: () => void;
  onReplacePrompt: (value: string) => void;
  onSetProjectId: (id: string | undefined) => void;
  onSetConnectorIds: (ids: string[]) => void;
  onSetDigitalTwinEnabled: (enabled: boolean) => void;
  onSetAutomaticContext: (automatic: boolean) => void;
  onSetApprovalMode: (value: ApprovalMode | null) => void;
  onUpdateTaskConfig: (body: Record<string, unknown>) => Promise<boolean>;
  onChooseConnection: (id: string | undefined) => Promise<boolean | void>;
  onChooseMode: (value: 'live' | 'demo') => Promise<boolean | void>;
  onSend: () => Promise<void>;
  onStop: () => Promise<void>;
};

export function AssistantComposer({
  data,
  task,
  taskId,
  project,
  projectId,
  mobile,
  connected,
  example,
  exampleRevision,
  working,
  busy,
  controlsLocked,
  modelReady,
  configurationMissing,
  prompt,
  error,
  exampleNotice,
  connectorIds,
  digitalTwinEnabled,
  approvalMode,
  currentMode,
  currentConnectionId,
  agentModels,
  attachments,
  composerRef,
  onDismissExampleNotice,
  onReplacePrompt,
  onSetProjectId,
  onSetConnectorIds,
  onSetDigitalTwinEnabled,
  onSetAutomaticContext,
  onSetApprovalMode,
  onUpdateTaskConfig,
  onChooseConnection,
  onChooseMode,
  onSend,
  onStop,
}: AssistantComposerProps) {
  const contextTools = (
    <>
      <ConnectorPicker
        data={data}
        value={task?.connectorIds || connectorIds}
        onChange={
          controlsLocked
            ? undefined
            : task
              ? ids => {
                  void onUpdateTaskConfig({ connectorIds: ids });
                }
              : onSetConnectorIds
        }
        disabled={controlsLocked}
      />
      <DigitalTwinMode
        enabled={task ? task.digitalTwinEnabled !== false : digitalTwinEnabled}
        onChange={
          controlsLocked
            ? undefined
            : enabled => {
                if (task) {
                  void onUpdateTaskConfig({ digitalTwinEnabled: enabled });
                } else {
                  onSetDigitalTwinEnabled(enabled);
                  onSetAutomaticContext(true);
                }
              }
        }
        disabled={controlsLocked}
      />
    </>
  );

  const compactComposer =
    mobile && !prompt.includes('\n') && prompt.length < 48 && !attachments.items.length;
  const composerAttachments = <AttachmentDrafts controller={attachments} disabled={busy} />;
  const approvalValue = task
    ? Object.hasOwn(task, 'approvalMode')
      ? task.approvalMode
      : 'ask'
    : approvalMode;
  const handleApprovalChange = (value: ApprovalMode | null) => {
    if (task) void onUpdateTaskConfig({ approvalMode: value });
    else onSetApprovalMode(value);
  };

  const composerLeading = (
    <div className="composer-leading">
      <ComposerTools
        presentation={mobile ? 'sheet' : 'popover'}
        onAttach={() => attachments.inputRef.current?.click()}
        disabled={busy}
      >
        {mobile ? (
          <>
            {!task && (
              <ProjectPicker
                data={data}
                value={projectId}
                onChange={onSetProjectId}
                disabled={busy}
              />
            )}{' '}
            {contextTools}
            <ApprovalPicker
              value={approvalValue}
              defaultValue={data.executionSettings?.approvalMode}
              onChange={handleApprovalChange}
              disabled={controlsLocked}
            />
          </>
        ) : (
          task && contextTools
        )}
      </ComposerTools>
      {!mobile && (
        <ApprovalPicker
          value={approvalValue}
          defaultValue={data.executionSettings?.approvalMode}
          onChange={handleApprovalChange}
          disabled={controlsLocked}
        />
      )}
    </div>
  );

  const composerInput = (
    <div className="composer-input">
      <Textarea
        ref={composerRef}
        variant="soft"
        aria-label={
          task ? t('补充任务要求', 'Additional instructions') : t('发送消息', 'Message SecondU')
        }
        placeholder={task ? t('继续对话', 'Message SecondU') : t('询问 SecondU', 'Ask SecondU')}
        rows={!task && !mobile ? 2 : 1}
        maxRows={7}
        autoResize
        disabled={busy}
        value={prompt}
        onPaste={event => {
          if (!attachments.onPaste(event)) pasteComposerLinks(event, prompt, onReplacePrompt);
        }}
        onChange={event => onReplacePrompt(event.target.value)}
        onKeyDown={event => {
          if (shouldSend(event)) {
            event.preventDefault();
            void onSend();
          }
        }}
      />
    </div>
  );

  const composerTrailing = (
    <div className="composer-trailing">
      <ModelPicker
        presentation={mobile ? 'sheet' : 'menu'}
        example={example}
        settings={data.settings}
        connections={data.modelConnections}
        defaultConnectionId={data.defaultConnectionId}
        connectionId={currentConnectionId}
        onConnection={onChooseConnection}
        agentModels={agentModels.length ? agentModels : undefined}
        mode={currentMode}
        onMode={onChooseMode}
        onSettings={() => {
          location.hash = 'settings/model';
        }}
        disabled={controlsLocked}
      />
      <ContextUsage usage={task?.contextUsage} />
      <VoiceInput
        presentation={mobile ? 'sheet' : 'popover'}
        disabled={busy || working}
        contextKey={taskId || 'new'}
        onTranscript={text => {
          onReplacePrompt(`${prompt}${prompt && !/\s$/.test(prompt) ? ' ' : ''}${text}`);
          composerRef.current?.focus({ preventScroll: true });
        }}
      />
      {working ? (
        <Button
          type="button"
          color="primary"
          uniform
          aria-label={t('停止任务', 'Stop task')}
          disabled={busy}
          onClick={() => void onStop()}
        >
          <Stop />
        </Button>
      ) : (
        <Button
          type="submit"
          color="primary"
          uniform
          aria-label={task ? t('发送补充要求', 'Send instructions') : t('发送消息', 'Send message')}
          disabled={
            (!prompt.trim() && !attachments.items.length) ||
            busy ||
            attachments.busy ||
            attachments.hasErrors ||
            configurationMissing
          }
          loading={busy}
        >
          <ArrowUp />
        </Button>
      )}
    </div>
  );

  return (
    <div className="composer-wrap">
      <ErrorNotice error={error} />
      {exampleNotice &&
        (mobile ? (
          <Alert
            color="info"
            variant="soft"
            title={t('这份资料目前开放阅读', 'This material is available to read')}
            description={t(
              '你可以继续查看已有对话与原文。新增消息和任务需要在自己的空间进行。',
              'Read the existing conversations and sources. New messages and tasks need your own workspace.',
            )}
            actions={
              <Button color="secondary" variant="ghost" size="sm" onClick={onDismissExampleNotice}>
                {t('知道了', 'Got it')}
              </Button>
            }
          />
        ) : (
          <ExampleExecutionNotice onClose={onDismissExampleNotice} />
        ))}
      <ComposerSurface
        activity={!exampleRevision && isTaskActivityRunning(task)}
        home={!task && !mobile}
        mobileSlots={
          mobile
            ? {
                attachments: composerAttachments,
                input: composerInput,
                leading: composerLeading,
                trailing: composerTrailing,
              }
            : undefined
        }
        compact={compactComposer}
        context={
          !task &&
          !mobile && (
            <ComposerContextBar>
              <ProjectPicker
                data={data}
                value={projectId}
                onChange={onSetProjectId}
                disabled={busy}
              />
              {contextTools}
              <ComputerContext computer={data.computer} />
            </ComposerContextBar>
          )
        }
        onDragOver={attachments.onDragOver}
        onDrop={event => {
          if (!busy) attachments.onDrop(event);
          else event.preventDefault();
        }}
        onSubmit={event => {
          event.preventDefault();
          void onSend();
        }}
      >
        {composerAttachments}
        {composerLeading}
        {composerInput}
        {composerTrailing}
      </ComposerSurface>
      {configurationMissing && (task || modelReady) && (!mobile || connected) && (
        <SetupHint
          href={!modelReady ? '#settings/model' : '#settings'}
          action={!modelReady ? t('连接模型', 'Connect a model') : t('前往设置', 'Open settings')}
        >
          {project && project.execution.status !== 'ready'
            ? t('请先为项目选择本地目录。', 'Choose a local folder for this project.')
            : !modelReady
              ? t('连接后即可开始对话。', 'Connect to start a conversation.')
              : t('请先启用本机执行环境。', 'Set up the runtime on this computer.')}
        </SetupHint>
      )}
    </div>
  );
}
